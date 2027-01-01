import postgres, { type Sql } from "postgres";
import { createPoolOptions } from "@/lib/db-config.mjs";
import { createDbClient } from "@/lib/db-client.mjs";

const globalForPostgres = globalThis as unknown as { licenseSql?: Sql };
const options = createPoolOptions(process.env);
const { connectionString, ...postgresOptions } = options;
const sql = globalForPostgres.licenseSql ?? postgres(connectionString, {
  ...postgresOptions,
  onclose(_connectionId, error) {
    const code = (error as Error & { code?: string })?.code;
    if (error && code !== "CONNECTION_CLOSED" && code !== "CONNECTION_DESTROYED") {
      console.error("PostgreSQL connection closed", code ?? "unknown");
    }
  },
});

if (!globalForPostgres.licenseSql && process.env.NODE_ENV !== "production") {
  globalForPostgres.licenseSql = sql;
}

export const pool = createDbClient(sql);
