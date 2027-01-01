import test from 'node:test';
import assert from 'node:assert/strict';
import { createDbClient } from '../lib/db-client.mjs';

const resultRows = (rows, count) => Object.assign(rows, { count });

test('query maps postgres.js arrays and count to the existing pg-style shape', async () => {
  const calls = [];
  const sql = {
    async unsafe(text, params) {
      calls.push({ text, params });
      return resultRows([{ value: 42 }], 1);
    },
    begin: async () => { throw new Error('unexpected transaction'); },
    end: async () => {},
  };
  const db = createDbClient(sql);
  const result = await db.query('SELECT $1::int AS value', [42]);
  assert.deepEqual(Array.from(result.rows), [{ value: 42 }]);
  assert.equal(result.rowCount, 1);
  assert.deepEqual(calls, [{ text: 'SELECT $1::int AS value', params: [42] }]);
});

test('transaction gives the callback a transaction-scoped query wrapper', async () => {
  const calls = [];
  const txSql = {
    async unsafe(text, params) {
      calls.push({ text, params });
      return resultRows([{ ok: true }], 1);
    },
  };
  const sql = {
    unsafe: async () => resultRows([], 0),
    async begin(callback) { return callback(txSql); },
    async end() {},
  };
  const db = createDbClient(sql);
  const value = await db.transaction(async (tx) => {
    const result = await tx.query('SELECT $1::boolean AS ok', [true]);
    return result.rows[0].ok;
  });
  assert.equal(value, true);
  assert.deepEqual(calls, [{ text: 'SELECT $1::boolean AS ok', params: [true] }]);
});

test('query errors are propagated unchanged', async () => {
  const failure = new Error('database unavailable');
  const db = createDbClient({ unsafe: async () => { throw failure; }, begin: async () => {}, end: async () => {} });
  await assert.rejects(db.query('SELECT 1'), (error) => error === failure);
});
