import { pool } from "@/lib/db";
import { rateLimitHash } from "@/lib/security";

/** Atomic database-backed fixed-window limiter shared by app instances. Callers fail closed on errors. */
export async function allowRequest(scope: string, ip: string | null, limit: number, windowSeconds: number) {
  if (!/^[a-z0-9-]{1,32}$/.test(scope) || !Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) {
    throw new Error("Invalid rate-limit parameters");
  }
  const hash = rateLimitHash(scope, ip ?? "unknown");
  const result = await pool.query<{ request_count: number }>(
    `INSERT INTO api_rate_limits (bucket_hash, window_started_at, request_count, updated_at)
     VALUES ($1, now(), 1, now())
     ON CONFLICT (bucket_hash) DO UPDATE SET
       window_started_at = CASE
         WHEN api_rate_limits.window_started_at + ($2::int * interval '1 second') <= now()
         THEN now() ELSE api_rate_limits.window_started_at END,
       request_count = CASE
         WHEN api_rate_limits.window_started_at + ($2::int * interval '1 second') <= now()
         THEN 1 ELSE api_rate_limits.request_count + 1 END,
       updated_at = now()
     RETURNING request_count`,
    [hash, windowSeconds],
  );
  return Number(result.rows[0]?.request_count) <= limit;
}
