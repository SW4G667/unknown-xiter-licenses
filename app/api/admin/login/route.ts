import { NextRequest, NextResponse } from "next/server";
import { adminEmailConfigured, clientIp, originAllowed, verifyAdminPassword } from "@/lib/security";
import { createSession } from "@/lib/session";
import { allowRequest } from "@/lib/rate-limit";
import { isJsonObject, readJsonBody } from "@/lib/request";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const email = adminEmailConfigured();
  if (!email || !process.env.ADMIN_PASSWORD_HASH || Buffer.byteLength(process.env.SESSION_SECRET ?? "", "utf8") < 32) return NextResponse.json({ error: "Configuração administrativa incompleta." }, { status: 503 });
  const parsed = await readJsonBody(request, 4096);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: { "Cache-Control": "no-store" } });
  if (!isJsonObject(parsed.value)) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const submittedEmail = typeof parsed.value.email === "string" ? parsed.value.email.trim().toLowerCase() : "";
  const password = typeof parsed.value.password === "string" ? parsed.value.password : "";
  if (Buffer.byteLength(password, "utf8") > 1024 || !submittedEmail || !password) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const ip = clientIp(request);
    // Production login must have the trusted edge IP so the per-IP bucket is never silently skipped.
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    // A global bucket keyed by the configured admin identity limits distributed guessing
    // without trusting any client-supplied email or proxy IP. Enforced for valid-shaped attempts.
    const accountAllowed = await allowRequest("admin-login-account", email, 20, 300);
    const ipAllowed = !ip || await allowRequest("admin-login-ip", ip, 8, 300);
    if (!accountAllowed || !ipAllowed) return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });

    // No transaction, row lock, or checked-out DB client is held during scrypt.
    const passwordValid = await verifyAdminPassword(password);
    if (submittedEmail !== email || !passwordValid) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });

    const token = await createSession(email);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set("ulp_admin", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 8 * 60 * 60 });
    return response;
  } catch (error) {
    console.error("login failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Falha temporária de autenticação." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}import { NextRequest, NextResponse } from "next/server";
import { adminEmailConfigured, clientIp, originAllowed, verifyAdminPassword } from "@/lib/security";
import { createSession } from "@/lib/session";
import { allowRequest } from "@/lib/rate-limit";
import { isJsonObject, readJsonBody } from "@/lib/request";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const email = adminEmailConfigured();
  if (!email || !process.env.ADMIN_PASSWORD_HASH || Buffer.byteLength(process.env.SESSION_SECRET ?? "", "utf8") < 32) return NextResponse.json({ error: "Configuração administrativa incompleta." }, { status: 503 });
  const parsed = await readJsonBody(request, 4096);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: { "Cache-Control": "no-store" } });
  if (!isJsonObject(parsed.value)) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const submittedEmail = typeof parsed.value.email === "string" ? parsed.value.email.trim().toLowerCase() : "";
  const password = typeof parsed.value.password === "string" ? parsed.value.password : "";
  if (Buffer.byteLength(password, "utf8") > 1024 || !submittedEmail || !password) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    // A global bucket keyed by the configured admin identity limits distributed guessing
    // without trusting any client-supplied email or proxy IP. Enforced for valid-shaped attempts.
    const accountAllowed = await allowRequest("admin-login-account", email, 20, 300);
    const ip = clientIp(request);
    const ipAllowed = !ip || await allowRequest("admin-login-ip", ip, 8, 300);
    if (!accountAllowed || !ipAllowed) return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });

    // No transaction, row lock, or checked-out DB client is held during scrypt.
    const passwordValid = await verifyAdminPassword(password);
    if (submittedEmail !== email || !passwordValid) return NextResponse.json({ error: "Credenciais inválidas." }, { status: 401, headers: { "Cache-Control": "no-store" } });

    const token = await createSession(email);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set("ulp_admin", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 8 * 60 * 60 });
    return response;
  } catch (error) {
    console.error("login failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Falha temporária de autenticação." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
