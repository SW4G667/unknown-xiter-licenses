export function createPoolOptions(env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL não configurada");
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error("DATABASE_URL inválida"); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error("DATABASE_URL deve usar postgres: ou postgresql:");
  const seen = new Set();
  let applicationName = 'external-hs-license-panel';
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
      if (value !== 'require') throw new Error('channel_binding=require é obrigatório');
      url.searchParams.delete(key);
    }
    if (name === 'application_name') {
      if (!/^[A-Za-z0-9_.-]{1,63}$/.test(value)) throw new Error('application_name inválido');
      applicationName = value;
      url.searchParams.delete(key);
    }
  }
  const sslMode = (env.PGSSLMODE ?? '').trim().toLowerCase();
  if (sslMode === 'disable') throw new Error('TLS obrigatório: PGSSLMODE=disable não é permitido');
  return {
    connectionString: url.toString(),
    ssl: 'verify-full',
    channel_binding: 'require',
    max: env.NODE_ENV === 'production' ? 1 : 5,
    idle_timeout: 10,
    connect_timeout: 5,
    connection: { application_name: applicationName, statement_timeout: 5_000 },
  };
}
