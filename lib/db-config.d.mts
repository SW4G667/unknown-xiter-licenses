export interface DbEnvironment {
  DATABASE_URL?: string;
  PGSSLMODE?: string;
  NODE_ENV?: string;
}
export interface PostgresOptions {
  connectionString: string;
  ssl: 'verify-full';
  channel_binding: 'require';
  max: number;
  idle_timeout: number;
  connect_timeout: number;
  connection: { application_name: string; statement_timeout: number };
}
export function createPoolOptions(env: DbEnvironment): PostgresOptions;
