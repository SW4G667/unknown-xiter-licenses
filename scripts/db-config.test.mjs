import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoolOptions } from '../lib/db-config.mjs';
const base = 'postgresql://user:password@ep-example-pooler.neon.tech/app?sslmode=require&channel_binding=require';

test('produção requer TLS verify-full e binding obrigatório', () => {
  const o = createPoolOptions({ DATABASE_URL: base, NODE_ENV: 'production' });
  assert.equal(o.ssl, 'verify-full');
  assert.equal(o.channel_binding, 'require');
  assert.equal(o.max, 1);
  assert.equal(o.idle_timeout, 10);
  assert.equal(o.connect_timeout, 5);
  assert.equal(o.connection.statement_timeout, 5000);
  assert.equal(new URL(o.connectionString).searchParams.has('sslmode'), false);
  assert.equal(new URL(o.connectionString).searchParams.has('channel_binding'), false);
  for (const m of ['disable', ' DISABLE ']) assert.throws(() => createPoolOptions({ DATABASE_URL: base, NODE_ENV: 'production', PGSSLMODE: m }));
});

test('TLS obrigatório: disable é rejeitado em qualquer ambiente', () => {
  for (const mode of [undefined, '', 'development', 'test', 'staging', 'production']) {
    assert.throws(() => createPoolOptions({ DATABASE_URL: base, NODE_ENV: mode, PGSSLMODE: 'disable' }), /TLS obrigatório/);
  }
});

test('parâmetros inseguros ou ambíguos são rejeitados', () => {
  for (const p of ['sslmode=disable','sslmode=allow','sslmode=prefer','sslmode=verify-ca','sslmode=require&sslmode=verify-full','sslcert=x','sslkey=x','sslrootcert=x','uselibpqcompat=true','ssl=true','SSLmode=require','channel_binding=disable','channel_binding=prefer','channel_binding=foo','channel_binding=require&channel_binding=prefer','application_name=','application_name=x&application_name=y']) {
    assert.throws(() => createPoolOptions({ DATABASE_URL: `postgresql://u:p@localhost/db?${p}`, NODE_ENV: 'production' }), undefined, p);
  }
});

test('application_name é movido para a configuração validada', () => {
  const o = createPoolOptions({ DATABASE_URL: `${base}&application_name=panel-test`, NODE_ENV: 'production' });
  assert.equal(o.connection.application_name, 'panel-test');
  assert.equal(new URL(o.connectionString).searchParams.has('application_name'), false);
});

test('modo seguro e URLs inválidas', () => {
  for (const p of ['', '?sslmode=require', '?sslmode=verify-full']) assert.equal(createPoolOptions({ DATABASE_URL: `postgresql://u:p@localhost/db${p}`, NODE_ENV: 'production' }).ssl, 'verify-full');
  for (const u of ['', 'not a url', 'mysql://localhost/db']) assert.throws(() => createPoolOptions({ DATABASE_URL: u }));
});
