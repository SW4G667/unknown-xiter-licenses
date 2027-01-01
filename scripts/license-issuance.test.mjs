import test from "node:test";
import assert from "node:assert/strict";
import { insertLicenseBatch } from "../lib/license-issuance.mjs";

const item = (n) => ({
  id: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  keyHash: String(n).padStart(64, "a"),
  keyPrefix: "ULP-test-key",
});

for (const [unit, duration, max] of [["days", 3650, 3650], ["hours", 87600, 87600]]) {
  test(`batch builder parameterizes 50 licenses at ${unit} maximum`, async () => {
    let calls = 0;
    let captured;
    const tx = { async query(text, params) { calls += 1; captured = { text, params }; return { rowCount: 50 }; } };
    const items = Array.from({ length: 50 }, (_, i) => item(i + 1));
    const result = await insertLicenseBatch(tx, items, { count: 50, duration, unit, label: "batch test" });
    assert.equal(result.rowCount, 50);
    assert.equal(calls, 1, "the batch must be one database statement, not 50 round trips");
    assert.equal(captured.params.length, 250);
    assert.equal(captured.text.match(/\([\s\S]*?interval/g)?.length, 50);
    assert.match(captured.text, new RegExp(`interval '1 ${unit === "days" ? "day" : "hour"}'`));
    assert.equal(captured.params.at(-1), duration);
    assert.ok(captured.params.includes(items[0].id));
    assert.ok(captured.params.includes(items[49].keyHash));
    assert.doesNotMatch(captured.text, /batch test|10000000-/);
  });
}

test("rejects malformed and oversized batches before issuing SQL", async () => {
  let calls = 0;
  const tx = { async query() { calls += 1; return { rowCount: 0 }; } };
  const one = [item(1)];
  for (const [items, input] of [
    [[], { count: 0, duration: 1, unit: "days", label: "" }],
    [Array.from({ length: 51 }, (_, i) => item(i + 1)), { count: 51, duration: 1, unit: "days", label: "" }],
    [one, { count: 2, duration: 1, unit: "days", label: "" }],
    [one, { count: 1, duration: 1, unit: "months", label: "" }],
    [one, { count: 1, duration: 3651, unit: "days", label: "" }],
    [[{ ...item(1), keyHash: "x'); DROP TABLE licenses; --" }], { count: 1, duration: 1, unit: "days", label: "" }],
  ]) {
    await assert.rejects(insertLicenseBatch(tx, items, input));
  }
  assert.equal(calls, 0);
});
