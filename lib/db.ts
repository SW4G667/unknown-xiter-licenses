import { Pool } from "pg";
import { createPoolOptions } from "@/lib/db-config.mjs";

const globalForPg = globalThis as unknown as { licensePool?: Pool };
export const pool = globalForPg.licensePool ?? new Pool(createPoolOptions(process.env));

if (!globalForPg.licensePool) {
  pool.on("error", (error: Error & { code?: string }) => {
    console.error("PostgreSQL idle pool client error", error.code ?? "unknown");
  });
  if (process.env.NODE_ENV !== "production") globalForPg.licensePool = pool;
}
