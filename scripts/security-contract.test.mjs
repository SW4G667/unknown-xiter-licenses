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
  const ipLookup = source.indexOf("const ip = clientIp(request)");
  const ipFailClosed = source.indexOf('process.env.NODE_ENV === "production" && !ip');
  const rateLimit = source.indexOf('allowRequest("admin-login-account"');
  assert.ok(ipLookup >= 0 && ipLookup < ipFailClosed && ipFailClosed < rateLimit, "production must reject missing trusted IP before rate-limit or password work");
  assert.match(source.slice(ipFailClosed, rateLimit), /status: 503/);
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

test("panel branding is exactly Externa HS on login, dashboard, and document title", () => {
  assert.ok(read("app/layout.tsx").includes('title: "Externa HS'));
  assert.ok(read("app/ui/login.tsx").includes("Externa HS"));
  assert.ok(read("app/ui/dashboard.tsx").includes("Externa HS"));
  assert.equal(read("app/ui/dashboard.tsx").includes("beta.painel-keylist"), false);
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

test("licenseId is returned only after successful validation and carries no device or IP data", () => {
  const route = read("app/api/license/validate/route.ts");
  const success = route.indexOf("valid: true, licenseId: outcome.id");
  assert.ok(success > route.indexOf("await pool.transaction"));
  for (const rejection of ["license.revoked_at", "license.unexpired", "license.device_id !== deviceId"]) {
    assert.ok(route.indexOf(rejection) >= 0 && route.indexOf(rejection) < success, `${rejection} must be checked before returning licenseId`);
  }
  assert.match(route, /return NextResponse\.json\(\{ valid: true, licenseId: outcome\.id, expiresAt:/);
});

test("admin can find and renew by licenseId without exposing device or IP fields", () => {
  const api = read("app/api/admin/licenses/route.ts");
  const dashboard = read("app/ui/dashboard.tsx");
  assert.ok(api.indexOf("authorizedAdmin(request)") < api.indexOf('SELECT id AS "licenseId"'));
  assert.match(api, /SELECT id AS "licenseId"/);
  assert.doesNotMatch(api, /device_id|activation_ip|last_seen_ip/);
  assert.match(dashboard, /item\.licenseId/);
  assert.match(dashboard, /Localizar por ID, chave ou rótulo/);
  assert.match(dashboard, /action: "renew", id: item\.licenseId/);
  assert.doesNotMatch(dashboard, /device_id|activation_ip|last_seen_ip/);
});

test("license UUID does not bypass authenticated admin mutations", () => {
  const source = read("app/api/admin/licenses/route.ts");
  const authCheck = source.indexOf("if (!await authorizedAdmin(request))");
  const firstAction = source.indexOf('if (body.action === "issue")');
  assert.ok(authCheck >= 0 && authCheck < firstAction);
  assert.match(source, /if \(body\.action === "renew"\)[\s\S]*uuidOk\(body\.id\)/);
});


test("batch issuance preserves admin protection, one-key response fields, and atomic writes", () => {
  const api = read("app/api/admin/licenses/route.ts");
  const input = read("lib/license-input.mjs");
  const insert = read("lib/license-issuance.mjs");
  const post = api.indexOf("export async function POST");
  const auth = api.indexOf("if (!await authorizedAdmin(request))", post);
  const parse = api.indexOf("parseIssueInput(body)", post);
  const transaction = api.indexOf("await pool.transaction(async (tx) => insertLicenseBatch(tx, rows, input))", post);
  const firstInsert = insert.indexOf("INSERT INTO licenses");
  assert.ok(auth >= 0 && auth < parse, "admin session must be checked before mutation inputs are processed");
  assert.ok(parse < transaction && transaction >= 0 && firstInsert >= 0, "the shared batch insert must run inside an explicit transaction");
  assert.match(insert, /items\.map\(\(item, index\) =>/);
  assert.match(insert, /values\.join\(","\)/);
  assert.match(api, /key: items\[0\]\.key, id: items\[0\]\.id, keys: items/);
  assert.match(api, /licenseHash\(key\)/);
  assert.match(insert, /interval '1 \$\{interval\}'/);
  assert.match(input, /MAX_BATCH = 50/);
  assert.match(input, /MAX_DAYS = 3650/);
  assert.match(input, /MAX_HOURS = MAX_DAYS \* 24/);
  assert.match(read("app/ui/dashboard.tsx"), /A validade começa na emissão/);
});
