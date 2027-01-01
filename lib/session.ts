import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { parseSessionToken, signSessionToken } from "@/lib/security";

const SESSION_MS = 8 * 60 * 60 * 1000;

export async function createSession(email: string): Promise<string> {
  const sid = randomUUID();
  const exp = Date.now() + SESSION_MS;
  await pool.query("INSERT INTO admin_sessions (session_id, expires_at) VALUES ($1,$2)", [sid, new Date(exp)]);
  return signSessionToken({ e: email, exp, sid });
}

export async function verifySession(token?: string | null): Promise<string | null> {
  const claims = parseSessionToken(token);
  if (!claims) return null;
  try {
    const result = await pool.query("SELECT 1 FROM admin_sessions WHERE session_id=$1 AND expires_at > now()", [claims.sid]);
    return result.rowCount ? claims.e : null;
  } catch { return null; }
}

export async function revokeSession(token?: string | null): Promise<void> {
  const claims = parseSessionToken(token);
  if (!claims) return;
  await pool.query("DELETE FROM admin_sessions WHERE session_id=$1", [claims.sid]);
}
