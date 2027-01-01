export function createPoolOptions(env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL não configurada");
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error("DATABASE_URL inválida"); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error("DATABASE_URL deve usar postgres: ou postgresql:");
  const seen = new Set();
  let enableChannelBinding = false;
  for (const [key, value] of [...url.searchParams.entries()]) {
    const name = key.toLowerCase();
    // Only explicit, understood parameters are permitted, preventing URI options
    // from overriding the strict application TLS policy.
    if (!['sslmode', 'channel_binding', 'application_name'].includes(name) || name !== key) {
      throw new Error(`DATABASE_URL contém parâmetro não permitido: ${key}`);
    }
    if (seen.has(name)) throw new Error(`DATABASE_URL contém ${name} duplicado`);
    seen.add(name);
    if (name === 'sslmode') {
      if (!['require', 'verify-full'].includes(value.toLowerCase())) throw new Error('sslmode inseguro');
      url.searchParams.delete(key);
    }
    if (name === 'channel_binding') {
      if (!['disable', 'prefer', 'require'].includes(value)) throw new Error('channel_binding inválido');
      // pg 8.23.1 only supports opportunistic binding, not a required mode.
      if (value === 'require') throw new Error('channel_binding=require não é suportado pelo driver');
      enableChannelBinding = value === 'prefer';
      url.searchParams.delete(key);
    }
  }
  const sslMode = (env.PGSSLMODE ?? '').trim().toLowerCase();
  if (sslMode === 'disable' && !['development', 'test'].includes(env.NODE_ENV)) {
    throw new Error('PGSSLMODE=disable permitido apenas em desenvolvimento ou teste');
  }
  return {
    connectionString: url.toString(),
    ssl: sslMode === 'disable' ? false : { rejectUnauthorized: true },
    enableChannelBinding,
    max: env.NODE_ENV === 'production' ? 1 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
  };
}
