import test, { describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPoolOptions } from "../lib/db-config.mjs";
import { createDbClient } from "../lib/db-client.mjs";

// Hard guard: this functional suite may only touch the ephemeral CI database.
if (process.env.NODE_ENV !== "test") throw new Error("batch route integration suite requires NODE_ENV=test");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required; refusing to skip batch route integration tests");
const parsedUrl = new URL(databaseUrl);
if (!["postgres:", "postgresql:"].includes(parsedUrl.protocol) || parsedUrl.hostname !== "localhost" || parsedUrl.port !== "5432" || decodeURIComponent(parsedUrl.pathname.slice(1)) !== "license_ci" || decodeURIComponent(parsedUrl.username) !== "ci") {
  throw new Error("refusing to run batch route tests outside localhost:5432/license_ci as ci");
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const origin = "https://ci.example.invalid";
const adminEmail = "batch-route-ci@example.invalid";
const password = "CI-only-functional-test-password-2027";
const rejectedLabel = "ci-batch-rollback-reject";
const ordinaryLabels = [`ci-batch-days-${randomUUID()}`, `ci-batch-hours-${randomUUID()}`];
const options = createPoolOptions(process.env);
const { connectionString, ...postgresOptions } = options;
const postgres = (await import("postgres")).default;
const sql = postgres(connectionString, { ...postgresOptions, max: 2, idle_timeout: 1, connect_timeout: 5, query_timeout: 10 });
const pool = createDbClient(sql);
const schema = await readFile(resolve(root, "db/schema.sql"), "utf8");
let server;
let serverStderr = "";
let baseUrl;
let adminCookie;
let sessionId;

function testPasswordHash() {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$8$1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

async function freePort() {
  const socket = createServer();
  await new Promise((resolveListen, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolveListen));
  const { port } = socket.address();
  await new Promise((resolveClose, reject) => socket.close((error) => error ? reject(error) : resolveClose()));
  return port;
}

const trustedHeaders = { "x-real-ip": "192.0.2.41", "x-vercel-forwarded-for": "192.0.2.41" };
async function post(path, body, { cookie = adminCookie, requestOrigin = origin, fetchSite = "same-origin" } = {}) {
  const headers = { "content-type": "application/json", ...trustedHeaders };
  if (requestOrigin !== null) headers.origin = requestOrigin;
  if (fetchSite !== null) headers["sec-fetch-site"] = fetchSite;
  if (cookie) headers.cookie = cookie;
  return fetch(`${baseUrl}${path}`, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" });
}

async function startApplication() {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const secret = randomBytes(48).toString("base64");
  server = spawn(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "start", "--port", String(port)], {
    cwd: root,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      NODE_ENV: "production",
      VERCEL: "1",
      PORT: String(port),
      APP_ORIGIN: origin,
      SESSION_SECRET: secret,
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD_HASH: testPasswordHash(),
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  server.stderr.setEncoding("utf8");
  server.stderr.on("data", (chunk) => { serverStderr = (serverStderr + chunk).slice(-8_192); });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Next server exited during startup (${server.exitCode})`);
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1_000) });
      if (response.status < 500) return;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error("Next server did not become ready within 60 seconds");
}

const testIds = [];
describe("built admin license batch route (local CI PostgreSQL only)", { timeout: 120_000 }, () => {
  before(async () => {
    await pool.query(schema);
    await pool.query(`ALTER TABLE licenses DROP CONSTRAINT IF EXISTS ci_batch_rollback_test`);
    await pool.query(`ALTER TABLE licenses ADD CONSTRAINT ci_batch_rollback_test CHECK (label <> '${rejectedLabel}')`);
    await startApplication();
    const response = await post("/api/admin/login", { email: adminEmail, password }, { cookie: null });
    assert.equal(response.status, 200, "test admin must authenticate against the running route");
    const setCookie = response.headers.get("set-cookie");
    assert.ok(setCookie?.startsWith("ulp_admin="), "login must issue the HttpOnly session cookie");
    adminCookie = setCookie.split(";", 1)[0];
    const payload = JSON.parse(Buffer.from(adminCookie.slice("ulp_admin=".length).split(".")[0], "base64url").toString("utf8"));
    sessionId = payload.sid;
  });

  after(async () => {
    if (server && server.exitCode === null) {
      server.kill("SIGTERM");
      await new Promise((resolveExit) => {
        if (server.exitCode !== null) return resolveExit();
        const timer = setTimeout(() => { server.kill("SIGKILL"); resolveExit(); }, 5_000);
        server.once("exit", () => { clearTimeout(timer); resolveExit(); });
      });
    }
    try {
      if (testIds.length) await pool.query("DELETE FROM licenses WHERE id = ANY($1::uuid[])", [testIds]);
      await pool.query("DELETE FROM licenses WHERE label = ANY($1::text[])", [[...ordinaryLabels, rejectedLabel]]);
      if (sessionId) await pool.query("DELETE FROM admin_sessions WHERE session_id = $1", [sessionId]);
      await pool.query("ALTER TABLE licenses DROP CONSTRAINT IF EXISTS ci_batch_rollback_test");
    } finally {
      await pool.end();
    }
  });

  test("enforces Origin/Fetch Metadata and admin session before issuing", async () => {
    const crossSite = await post("/api/admin/licenses", { action: "issue", days: 1 }, { cookie: null, fetchSite: "cross-site" });
    assert.equal(crossSite.status, 403);
    const noOrigin = await post("/api/admin/licenses", { action: "issue", days: 1 }, { cookie: null, requestOrigin: null });
    assert.equal(noOrigin.status, 403);
    const wrongOrigin = await post("/api/admin/licenses", { action: "issue", days: 1 }, { cookie: null, requestOrigin: "https://attacker.invalid" });
    assert.equal(wrongOrigin.status, 403);
    const unauthenticated = await post("/api/admin/licenses", { action: "issue", days: 1 }, { cookie: null });
    assert.equal(unauthenticated.status, 401);
    const invalidLoginOrigin = await post("/api/admin/login", { email: adminEmail, password }, { cookie: null, requestOrigin: "https://attacker.invalid" });
    assert.equal(invalidLoginOrigin.status, 403);
  });

  test("issues one day license and 50 hour licenses through the real route", async () => {
    const oneLabel = ordinaryLabels[0];
    const oneResponse = await post("/api/admin/licenses", { action: "issue", days: 1, count: 1, label: oneLabel });
    const one = await oneResponse.json();
    const routeError = serverStderr.split("\n").filter((line) => line.includes("license mutation failure")).at(-1) ?? "no route mutation log";
    assert.equal(oneResponse.status, 201, `single issue failed: ${JSON.stringify(one)}; ${routeError}`);
    assert.equal(one.ok, true);
    assert.equal(one.keys.length, 1);
    assert.equal(one.key, one.keys[0].key);
    assert.equal(one.id, one.keys[0].id);
    assert.match(one.key, /^ULP-[A-Za-z0-9_-]{32}$/);
    assert.match(one.id, /^[0-9a-f-]{36}$/i);
    testIds.push(one.id);

    const fiftyLabel = ordinaryLabels[1];
    const batchResponse = await post("/api/admin/licenses", { action: "issue", hours: 12, count: 50, label: fiftyLabel });
    const batch = await batchResponse.json();
    assert.equal(batchResponse.status, 201, `batch issue failed: ${JSON.stringify(batch)}`);
    assert.equal(batch.keys.length, 50);
    assert.equal(new Set(batch.keys.map((item) => item.key)).size, 50);
    assert.equal(new Set(batch.keys.map((item) => item.id)).size, 50);
    assert.equal(batch.key, batch.keys[0].key);
    assert.equal(batch.id, batch.keys[0].id);
    for (const item of batch.keys) {
      assert.match(item.key, /^ULP-[A-Za-z0-9_-]{32}$/);
      testIds.push(item.id);
    }

    const persisted = await pool.query(
      `SELECT id::text AS id, key_hash, label, extract(epoch FROM expires_at - created_at)::int AS ttl
       FROM licenses WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [testIds],
    );
    assert.equal(persisted.rowCount, 51);
    const byId = new Map(persisted.rows.map((row) => [row.id, row]));
    for (const item of [one.keys[0], ...batch.keys]) {
      const row = byId.get(item.id);
      assert.ok(row, `missing persisted license ${item.id}`);
      assert.equal(row.key_hash, createHash("sha256").update(item.key, "utf8").digest("hex"));
      assert.equal(row.label, item.id === one.id ? oneLabel : fiftyLabel);
      assert.ok(Math.abs(Number(row.ttl) - (item.id === one.id ? 86400 : 43200)) <= 2, `unexpected persisted duration ${row.ttl}`);
    }
  });

  test("rejects invalid count and ambiguous duration without partial writes", async () => {
    for (const body of [
      { action: "issue", days: 1, count: 0, label: "bad" },
      { action: "issue", days: 1, count: 51, label: "bad" },
      { action: "issue", days: 1, hours: 1, count: 1, label: "bad" },
      { action: "issue", days: 3651, count: 1, label: "bad" },
      { action: "issue", hours: 87601, count: 1, label: "bad" },
    ]) {
      const response = await post("/api/admin/licenses", body);
      assert.equal(response.status, 400);
    }
  });

  test("real PostgreSQL constraint failure rolls back every row in a 50-key issue", async () => {
    const response = await post("/api/admin/licenses", { action: "issue", hours: 1, count: 50, label: rejectedLabel });
    assert.equal(response.status, 503, "database constraint failure must fail closed");
    const body = await response.json();
    assert.equal(body.ok, undefined);
    assert.equal(body.keys, undefined, "failed batch must not disclose generated keys");
    const rows = await pool.query("SELECT count(*)::int AS count FROM licenses WHERE label = $1", [rejectedLabel]);
    assert.equal(Number(rows.rows[0].count), 0, "no row from the failed PostgreSQL batch may persist");
  });
});
