const MAX_BATCH = 50;
const MAX_DAYS = 3650;
const MAX_HOURS = MAX_DAYS * 24;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{64}$/;

/** Insert a validated license batch in one parameterized statement. The caller owns the transaction. */
export async function insertLicenseBatch(tx, items, input) {
  if (!tx || typeof tx.query !== "function") throw new TypeError("transaction query is required");
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_BATCH) throw new RangeError("license batch size is invalid");
  if (!input || input.count !== items.length || !Number.isInteger(input.duration) || input.duration < 1) {
    throw new TypeError("license batch input is invalid");
  }
  const interval = input.unit === "days" ? "day" : input.unit === "hours" ? "hour" : null;
  const maxDuration = input.unit === "days" ? MAX_DAYS : input.unit === "hours" ? MAX_HOURS : 0;
  if (!interval || input.duration > maxDuration || typeof input.label !== "string" || [...input.label].length > 80 || input.label.includes("\u0000")) {
    throw new TypeError("license batch input is invalid");
  }

  const parameters = [];
  const values = items.map((item, index) => {
    if (!item || !UUID_RE.test(item.id) || !HASH_RE.test(item.keyHash) || typeof item.keyPrefix !== "string" || item.keyPrefix.length > 16) {
      throw new TypeError("license batch item is invalid");
    }
    const first = index * 5 + 1;
    parameters.push(item.id, item.keyHash, item.keyPrefix, input.label, input.duration);
    return `($${first}::uuid,$${first + 1}::char(64),$${first + 2}::varchar(16),$${first + 3}::varchar(80),now()+($${first + 4}::int * interval '1 ${interval}'))`;
  });

  return tx.query(
    `INSERT INTO licenses (id,key_hash,key_prefix,label,expires_at) VALUES ${values.join(",")}`,
    parameters,
  );
}
