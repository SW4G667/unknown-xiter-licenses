import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL não configurada");
const globalForPg = globalThis as unknown as { licensePool?: Pool };
export const pool = globalForPg.licensePool ?? new Pool({
  connectionString,
  ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true },
  // Bound each serverless instance; use the provider's pooled DATABASE_URL in production.
  max: process.env.NODE_ENV === "production" ? 1 : 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 5_000,
});
if (process.env.NODE_ENV !== "production") globalForPg.licensePool = pool;
