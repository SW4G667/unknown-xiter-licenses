import test, { describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  test("PostgreSQL integration tests require DATABASE_URL", () => {
    assert.fail("DATABASE_URL is not configured; refusing to skip database integration tests");
  });
} else {
  const parsedUrl = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(parsedUrl.protocol)) {
    throw new Error("DATABASE_URL must use the postgres: or postgresql: protocol");
  }

  const { Pool } = await import("pg");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const schemaSql = await readFile(resolve(root, "db/schema.sql"), "utf8");
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true },
    max: 8,
    idleTimeoutMillis: 1_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 7_000,
  });

  const insertedLicenseIds = new Set();
  const insertedRateBuckets = new Set();

  describe("PostgreSQL behavioral integration", { timeout: 30_000 }, () => {
    before(async () => {
      // The schema is intentionally applied twice; it contains only CREATE IF NOT EXISTS.
      await pool.query(schemaSql);
      await pool.query(schemaSql);
    });

    after(async () => {
      try {
        for (const id of insertedLicenseIds) {
          await pool.query("DELETE FROM licenses WHERE id = $1", [id]);
        }
        for (const bucket of insertedRateBuckets) {
          await pool.query("DELETE FROM api_rate_limits WHERE bucket_hash = $1", [bucket]);
        }
      } finally {
        await pool.end();
      }
    });

    test("schema application is idempotent and required indexes exist", async () => {
      const tables = await pool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = current_schema()
           AND table_name = ANY($1::text[])`,
        [["licenses", "admin_login_attempts", "api_rate_limits", "admin_sessions"]],
      );
      assert.deepEqual(new Set(tables.rows.map((row) => row.table_name)), new Set([
        "licenses", "admin_login_attempts", "api_rate_limits", "admin_sessions",
      ]));

      const indexes = await pool.query(
        `SELECT indexname FROM pg_indexes
         WHERE schemaname = current_schema()
           AND indexname = ANY($1::text[])`,
        [[
          "licenses_status_idx",
          "admin_login_attempts_updated_at_idx",
          "api_rate_limits_updated_at_idx",
          "admin_sessions_expires_at_idx",
        ]],
      );
      assert.equal(indexes.rowCount, 4);
    });

    test("concurrent fixed-window updates allow exactly the configured number", async () => {
      const makeBucket = () => randomBytes(32).toString("hex");
      let bucket;
      // Claim an unused test key before any update so cleanup can only target our row.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = makeBucket();
        const claimed = await pool.query(
          `INSERT INTO api_rate_limits (bucket_hash, window_started_at, request_count, updated_at)
           VALUES ($1, now(), 1, now()) ON CONFLICT (bucket_hash) DO NOTHING
           RETURNING bucket_hash`,
          [candidate],
        );
        if (claimed.rowCount === 1) {
          bucket = candidate;
          insertedRateBuckets.add(bucket);
          break;
        }
      }
      assert.ok(bucket, "could not allocate a unique test rate bucket");

      const limit = 7;
      const windowSeconds = 60;
      const concurrentCalls = 32;
      const sql = `INSERT INTO api_rate_limits (bucket_hash, window_started_at, request_count, updated_at)
        VALUES ($1, now(), 1, now())
        ON CONFLICT (bucket_hash) DO UPDATE SET
          window_started_at = CASE
            WHEN api_rate_limits.window_started_at + ($2::int * interval '1 second') <= now()
            THEN now() ELSE api_rate_limits.window_started_at END,
          request_count = CASE
            WHEN api_rate_limits.window_started_at + ($2::int * interval '1 second') <= now()
            THEN 1 ELSE api_rate_limits.request_count + 1 END,
          updated_at = now()
        RETURNING request_count`;

      const results = await Promise.all(
        Array.from({ length: concurrentCalls }, () => pool.query(sql, [bucket, windowSeconds])),
      );
      const allowedCount = results.reduce(
        (count, result) => count + (Number(result.rows[0]?.request_count) <= limit ? 1 : 0),
        1, // The safely-claimed seed row is request number one.
      );
      assert.equal(allowedCount, limit);

      const stored = await pool.query(
        "SELECT request_count FROM api_rate_limits WHERE bucket_hash = $1",
        [bucket],
      );
      assert.equal(Number(stored.rows[0]?.request_count), concurrentCalls + 1);
    });

    test("license activation, renewal, revocation, and expiry transitions persist", async () => {
      const createLicense = async (expiresSql) => {
        const id = randomUUID();
        const keyHash = randomBytes(32).toString("hex");
        const result = await pool.query(
          `INSERT INTO licenses (id, key_hash, key_prefix, label, expires_at)
           VALUES ($1, $2, 'TEST-ONLY', 'integration-test', ${expiresSql}) RETURNING id`,
          [id, keyHash],
        );
        assert.equal(result.rowCount, 1);
        insertedLicenseIds.add(id);
        return { id, keyHash };
      };

      const valid = await createLicense("now() + interval '1 day'");
      const expired = await createLicense("now() - interval '1 day'");

      // Mirror the route's row-lock/update lifecycle without importing or exercising crypto.
      const activate = async (id, deviceId) => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const selected = await client.query(
            `SELECT id, expires_at, (expires_at > clock_timestamp()) AS unexpired,
                    revoked_at, device_id
             FROM licenses WHERE id = $1 FOR UPDATE`,
            [id],
          );
          if (!selected.rowCount) {
            await client.query("ROLLBACK");
            return "missing";
          }
          const row = selected.rows[0];
          if (row.revoked_at) {
            await client.query("ROLLBACK");
            return "revoked";
          }
          if (!row.unexpired) {
            await client.query("ROLLBACK");
            return "expired";
          }
          if (row.device_id && row.device_id !== deviceId) {
            await client.query("ROLLBACK");
            return "device-mismatch";
          }
          await client.query(
            `UPDATE licenses
             SET device_id = COALESCE(device_id, $2),
                 activated_at = COALESCE(activated_at, now()),
                 last_seen_at = now(),
                 last_seen_ip = '192.0.2.10'::inet,
                 activation_ip = COALESCE(activation_ip, '192.0.2.10'::inet)
             WHERE id = $1`,
            [id, deviceId],
          );
          await client.query("COMMIT");
          return "valid";
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      };

      const deviceA = `test-${randomUUID()}`;
      const deviceB = `test-${randomUUID()}`;
      const parallelActivation = await Promise.all([
        activate(valid.id, deviceA),
        activate(valid.id, deviceB),
      ]);
      assert.deepEqual(parallelActivation.slice().sort(), ["device-mismatch", "valid"]);
      const winner = parallelActivation[0] === "valid" ? deviceA : deviceB;
      assert.equal(await activate(valid.id, winner), "valid");
      assert.equal(await activate(valid.id, winner === deviceA ? deviceB : deviceA), "device-mismatch");
      assert.equal(await activate(expired.id, `test-${randomUUID()}`), "expired");

      const beforeRenewal = await pool.query(
        "SELECT expires_at FROM licenses WHERE id = $1",
        [valid.id],
      );
      const renewed = await pool.query(
        `UPDATE licenses
         SET expires_at = GREATEST(expires_at, now()) + (2::int * interval '1 day')
         WHERE id = $1 AND revoked_at IS NULL RETURNING expires_at`,
        [valid.id],
      );
      assert.equal(renewed.rowCount, 1);
      assert.ok(new Date(renewed.rows[0].expires_at) > new Date(beforeRenewal.rows[0].expires_at));

      const revoked = await pool.query(
        `UPDATE licenses SET revoked_at = COALESCE(revoked_at, now())
         WHERE id = $1 RETURNING revoked_at`,
        [valid.id],
      );
      assert.equal(revoked.rowCount, 1);
      assert.equal(await activate(valid.id, winner), "revoked");
      const renewRevoked = await pool.query(
        `UPDATE licenses SET expires_at = GREATEST(expires_at, now()) + interval '1 day'
         WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
        [valid.id],
      );
      assert.equal(renewRevoked.rowCount, 0);
    });
  });
}
