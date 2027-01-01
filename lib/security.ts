import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value || Buffer.byteLength(value, "utf8") < 32) throw new Error("SESSION_SECRET ausente ou curto demais (mínimo 32 bytes)");
  return value;
};
export const licenseHash = (key: string) => createHash("sha256").update(key, "utf8").digest("hex");
export const newLicenseKey = () => `ULP-${randomBytes(24).toString("base64url")}`;
export const ipHash = (ip: string) => createHmac("sha256", secret()).update(`login-ip:${ip}`).digest("hex");
export const rateLimitHash = (scope: string, ip: string) => createHmac("sha256", secret()).update(`rate-limit:${scope}:${ip}`).digest("hex");
export async function verifyAdminPassword(password: string): Promise<boolean> {
  const encoded = process.env.ADMIN_PASSWORD_HASH ?? "";
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (N !== 32768 || r !== 8 || p !== 1) return false;
  try {
    const salt = Buffer.from(parts[4], "base64url"), expected = Buffer.from(parts[5], "base64url");
    if (salt.length < 16 || expected.length !== 64) return false;
    const actual = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 }, (error, key) => {
        if (error) reject(error);
        else resolve(key);
      });
    });
    return timingSafeEqual(actual, expected);
  } catch { return false; }
}
export type SessionClaims = { e: string; exp: number; sid: string };
export function parseSessionToken(token?: string | null): SessionClaims | null {
  if (!token) return null;
  try {
    const [payload, sig, extra] = token.split(".");
    if (!payload || !sig || extra) return null;
    const expected = createHmac("sha256", secret()).update(payload).digest();
    const provided = Buffer.from(sig, "base64url");
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<SessionClaims>;
    if (data.e !== process.env.ADMIN_EMAIL?.trim().toLowerCase() || typeof data.exp !== "number" || !Number.isFinite(data.exp) || data.exp <= Date.now() || typeof data.sid !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.sid)) return null;
    return data as SessionClaims;
  } catch { return null; }
}
export function signSessionToken(claims: SessionClaims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
export function originAllowed(request: Request) {
  const origin = request.headers.get("origin");
  const configured = process.env.APP_ORIGIN?.replace(/\/$/, "");
  if (!origin || origin === "null") return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  if (process.env.NODE_ENV === "production") {
    if (!configured) return false;
    try {
      const expected = new URL(configured);
      return expected.origin === configured && expected.protocol === "https:" && origin === expected.origin;
    } catch { return false; }
  }
  if (configured) return origin === configured;
  try { return origin === new URL(request.url).origin; } catch { return false; }
}
export function clientIp(request: Request) {
  // Vercel overwrites these edge headers. Require both to agree; otherwise do not trust them.
  // On non-Vercel production, no request header is trusted without an independently secured proxy contract.
  if (process.env.NODE_ENV === "production" && process.env.VERCEL !== "1") return null;
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (process.env.NODE_ENV === "production") {
    const vercelIp = request.headers.get("x-vercel-forwarded-for")?.trim();
    return realIp && vercelIp && realIp === vercelIp && isIP(realIp) ? realIp : null;
  }
  return realIp && isIP(realIp) ? realIp : null;
}
export function adminEmailConfigured() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
