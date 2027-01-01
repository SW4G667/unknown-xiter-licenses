import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoolOptions } from '../lib/db-config.mjs';
const base = 'postgresql://user:password@ep-example-pooler.neon.tech/app?sslmode=require&channel_binding=prefer';
test('produção exige TLS validado', () => {
  const o = createPoolOptions({ DATABASE_URL: base, NODE_ENV: 'production' });
  assert.deepEqual(o.ssl, { rejectUnauthorized: true });
  assert.equal(o.max, 1);
  assert.equal(new URL(o.connectionString).searchParams.has('sslmode'), false);
  assert.equal(new URL(o.connectionString).searchParams.has('channel_binding'), false);
  assert.equal(o.enableChannelBinding, true);
  for (const m of ['disable', ' DISABLE ']) assert.throws(() => createPoolOptions({ DATABASE_URL: base, NODE_ENV: 'production', PGSSLMODE: m }));
});
test('TLS só pode ser desativado explicitamente em desenvolvimento ou teste', () => {
  for (const mode of ['development', 'test']) assert.equal(createPoolOptions({ DATABASE_URL: base, NODE_ENV: mode, PGSSLMODE: 'disable' }).ssl, false);
  for (const mode of [undefined, '', 'staging', 'production']) assert.throws(() => createPoolOptions({ DATABASE_URL: base, NODE_ENV: mode, PGSSLMODE: 'disable' }));
});
test('parâmetros inseguros ou ambíguos são rejeitados', () => {
  for (const p of ['sslmode=disable','sslmode=allow','sslmode=prefer','sslmode=verify-ca','sslmode=require&sslmode=verify-full','sslcert=x','sslkey=x','sslrootcert=x','uselibpqcompat=true','ssl=true','SSLmode=require','channel_binding=require','channel_binding=foo','channel_binding=prefer&channel_binding=disable']) {
    assert.throws(() => createPoolOptions({ DATABASE_URL: `postgresql://u:p@localhost/db?${p}`, NODE_ENV: 'production' }), undefined, p);
  }
});
test('modo seguro e URLs inválidas', () => {
  for (const p of ['', '?sslmode=require', '?sslmode=verify-full']) assert.deepEqual(createPoolOptions({ DATABASE_URL: `postgresql://u:p@localhost/db${p}`, NODE_ENV: 'production' }).ssl, { rejectUnauthorized: true });
  for (const u of ['', 'not a url', 'mysql://localhost/db']) assert.throws(() => createPoolOptions({ DATABASE_URL: u }));
});
