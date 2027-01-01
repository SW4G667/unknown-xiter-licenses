import test from "node:test";
import assert from "node:assert/strict";
import { parseIssueInput, ISSUE_LIMITS } from "../lib/license-input.mjs";

const issue = (overrides = {}) => parseIssueInput({ action: "issue", days: 30, ...overrides });

test("legacy one-key days payload remains valid with default count", () => {
  assert.deepEqual(issue(), { ok: true, count: 1, duration: 30, unit: "days", label: "" });
});

test("hours and configurable batches validate at the supported limits", () => {
  assert.deepEqual(issue({ days: undefined, hours: 4, count: 5, label: "  equipe  " }), {
    ok: true, count: 5, duration: 4, unit: "hours", label: "equipe",
  });
  assert.equal(issue({ days: undefined, hours: ISSUE_LIMITS.maxHours }).ok, true);
  assert.equal(issue({ count: ISSUE_LIMITS.maxBatch }).ok, true);
});

test("batch count must be an integer from 1 through 50", () => {
  for (const count of [0, -1, 51, 1.5, "5", null]) {
    assert.equal(issue({ count }).ok, false, `count ${String(count)} must be rejected`);
  }
});

test("duration must be a positive bounded integer in exactly one unit", () => {
  for (const payload of [
    { days: 0 }, { days: 3651 }, { days: 1.25 },
    { days: undefined, hours: 0 }, { days: undefined, hours: 87601 },
    { days: undefined, hours: 2.5 }, { days: 1, hours: 2 },
    { days: undefined, hours: undefined },
  ]) assert.equal(issue(payload).ok, false, JSON.stringify(payload));
});

test("label enforces the existing 80-character and NUL limits", () => {
  assert.equal(issue({ label: "x".repeat(80) }).ok, true);
  assert.equal(issue({ label: "x".repeat(81) }).ok, false);
  assert.equal(issue({ label: "bad\u0000label" }).ok, false);
});
