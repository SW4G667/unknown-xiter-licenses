import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(resolve(root, file), "utf8");

test("login performs rate checks before password work and holds no transaction", () => {
  const source = read("app/api/admin/login/route.ts");
  assert.match(source, /allowRequest\("admin-login-account",\s*email,\s*20,\s*300\)/);
  assert.match(source, /allowRequest\("admin-login-ip",\s*ip,\s*8,\s*300\)/);
  assert.ok(source.indexOf("admin-login-account") < source.indexOf("verifyAdminPassword(password)"));
  assert.doesNotMatch(source, /\bBEGIN\b|\bFOR UPDATE\b|pool\.connect\(/i);
  assert.match(source, /originAllowed\(request\)/);
});

test("session tokens are persisted, checked for expiry, and deletable", () => {
  const auth = read("lib/session.ts");
  const schema = read("db/schema.sql");
  assert.match(auth, /INSERT INTO admin_sessions/);
  assert.match(auth, /expires_at > now\(\)/);
  assert.match(auth, /DELETE FROM admin_sessions/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS admin_sessions/);
  assert.match(read("app/api/admin/logout/route.ts"), /await revokeSession/);
});

test("production client IP requires agreeing valid Vercel edge headers", () => {
  const security = read("lib/security.ts");
  assert.match(security, /process\.env\.VERCEL !== "1"/);
  assert.match(security, /realIp === vercelIp && isIP\(realIp\)/);
  assert.doesNotMatch(security, /x-forwarded-for/);
  for (const route of ["app/api/license/validate/route.ts", "app/api/admin/licenses/route.ts"]) {
    assert.match(read(route), /NODE_ENV === "production" && !ip/);
  }
});

test("origin policy and HSTS are explicit", () => {
  const security = read("lib/security.ts");
  assert.match(security, /expected\.protocol === "https:" && origin === expected\.origin/);
  assert.match(security, /fetchSite !== "same-origin" && fetchSite !== "none"/);
  assert.match(read("app/api/admin/login/route.ts"), /originAllowed\(request\)/);
  assert.match(read("app/api/admin/logout/route.ts"), /originAllowed\(request\)/);
  assert.match(read("next.config.ts"), /Strict-Transport-Security/);
});

test("rate limit keys are HMACed and upserted in PostgreSQL", () => {
  const source = read("lib/rate-limit.ts");
  assert.match(source, /rateLimitHash\(/);
  assert.match(source, /ON CONFLICT/);
  assert.match(source, /RETURNING/);
});

test("admin API throttles before database session verification", () => {
  const source = read("app/api/admin/licenses/route.ts");
  assert.ok(source.indexOf("allowRequest(\"admin-licenses\"") < source.indexOf("authorizedAdmin(request)"));
  assert.match(source, /NODE_ENV === "production" && !ip/);
});
