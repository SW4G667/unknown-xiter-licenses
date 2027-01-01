export interface DbEnvironment {
  DATABASE_URL?: string;
  PGSSLMODE?: string;
  NODE_ENV?: string;
}
export interface PgPoolOptions {
  connectionString: string;
  ssl: false | { rejectUnauthorized: true };
  enableChannelBinding: boolean;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  statement_timeout: number;
}
export function createPoolOptions(env: DbEnvironment): PgPoolOptions;
