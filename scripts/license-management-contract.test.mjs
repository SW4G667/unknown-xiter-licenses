import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const admin = read("app/api/admin/licenses/route.ts");
const ui = read("app/ui/dashboard.tsx");
const validation = read("app/api/license/validate/route.ts");
function handler(method) {
  const start = admin.indexOf(`export async function ${method}(`);
  assert.notEqual(start, -1, `${method} handler must exist`);
  const end = admin.indexOf("\nexport async function ", start + 1);
  return admin.slice(start, end < 0 ? undefined : end);
}
function securedSingleIdMutation(method) {
  const source = handler(method);
  const checks = ["originAllowed(request)", 'allowRequest("admin-licenses"', "authorizedAdmin(request)", "readJsonBody(request, 1024)", "pool.query("];
  const positions = checks.map((s) => source.indexOf(s));
  assert.ok(positions.every((p) => p >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.match(source, /Object\.keys\(parsed\.value\)\.length !== 1/);
  assert.match(source, /!uuidOk\(parsed\.value\.id\)/);
  assert.equal((source.match(/pool\.query\(/g) ?? []).length, 1);
  assert.match(source, /\[parsed\.value\.id\]/);
  return source;
}

test("PATCH deactivates only one authenticated, origin-checked license", () => {
  const source = securedSingleIdMutation("PATCH");
  assert.match(source, /UPDATE licenses SET revoked_at=COALESCE\(revoked_at,now\(\)\) WHERE id=\$1 RETURNING id,revoked_at/);
  assert.match(source, /license deactivation failure/);
});

test("DELETE removes only one authenticated, origin-checked license", () => {
  const source = securedSingleIdMutation("DELETE");
  assert.match(source, /DELETE FROM licenses WHERE id=\$1 RETURNING id/);
  assert.doesNotMatch(source, /\b(?:TRUNCATE|CASCADE)\b/i);
  assert.match(source, /license deletion failure/);
});

test("dashboard exposes individual deactivate/delete actions and handles unsupported APIs", () => {
  assert.match(ui, /mutate\("PATCH", \{ id: item\.licenseId \}\)/);
  assert.match(ui, /mutate\("DELETE", \{ id: item\.licenseId \}\)/);
  assert.match(ui, /response\.status === 405/);
  assert.match(ui, /EXCLUSÃO PERMANENTE/);
});

test("public validation hides private fields and fails closed on DB errors", () => {
  assert.match(validation, /licenseHash\(key\)/);
  assert.match(validation, /WHERE key_hash=\$1 FOR UPDATE/);
  assert.match(validation, /license validation database failure/);
  assert.match(validation, /status: 503/);
  assert.doesNotMatch(validation, /console\.error\([^\n]*(?:error\.message|deviceId|key)/);
});
