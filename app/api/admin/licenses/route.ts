import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authorizedAdmin } from "@/lib/admin";
import { clientIp, licenseHash, newLicenseKey, originAllowed } from "@/lib/security";
import { parseIssueInput } from "@/lib/license-input.mjs";
import { insertLicenseBatch } from "@/lib/license-issuance.mjs";
import { isJsonObject, readJsonBody } from "@/lib/request";
import { allowRequest } from "@/lib/rate-limit";
export const runtime = "nodejs";
const daysOk = (n: unknown): n is number => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= 3650;
const uuidOk = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const noStore = { "Cache-Control": "no-store" };
const errorResponse = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });

export async function GET(request: NextRequest) {
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: noStore });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { ...noStore, "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return errorResponse("Não autenticado.", 401);
    const result = await pool.query(`SELECT id AS "licenseId", key_prefix, label, created_at, expires_at, revoked_at, activated_at, last_seen_at FROM licenses ORDER BY created_at DESC LIMIT 500`);
    return NextResponse.json({ licenses: result.rows }, { headers: noStore });
  } catch {
    console.error("license list failure");
    return errorResponse("Falha ao consultar licenças.", 503);
  }
}
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return errorResponse("Origem não autorizada.", 403);
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: noStore });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { ...noStore, "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return errorResponse("Não autenticado.", 401);
  } catch {
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503, headers: noStore });
  }
  const parsed = await readJsonBody(request, 8192);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: noStore });
  if (!isJsonObject(parsed.value)) return errorResponse("JSON inválido.", 400);
  const body = parsed.value;
  try {
    if (body.action === "issue") {
      const input = parseIssueInput(body);
      if (!input.ok) return errorResponse(input.error, 400);
      const items = Array.from({ length: input.count }, () => ({ key: newLicenseKey(), id: randomUUID() }));
      const rows = items.map(({ id, key }) => ({ id, keyHash: licenseHash(key), keyPrefix: key.slice(0, 12) }));
      await pool.transaction(async (tx) => insertLicenseBatch(tx, rows, input));
      // Keep the original single-issue response fields for existing callers.
      return NextResponse.json({ ok: true, key: items[0].key, id: items[0].id, keys: items }, { status: 201, headers: noStore });
    }
    if (body.action === "renew") {
      if (!uuidOk(body.id) || !daysOk(body.days)) return errorResponse("ID ou dias inválidos.", 400);
      const result = await pool.query(`UPDATE licenses SET expires_at=GREATEST(expires_at,now())+($2::int * interval '1 day') WHERE id=$1 AND revoked_at IS NULL RETURNING id,expires_at`, [body.id, body.days]);
      if (!result.rowCount) return errorResponse("Licença inexistente ou revogada.", 404);
      return NextResponse.json({ ok: true, license: result.rows[0] }, { headers: noStore });
    }
    if (body.action === "revoke") {
      if (!uuidOk(body.id)) return errorResponse("ID inválido.", 400);
      const result = await pool.query(`UPDATE licenses SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 RETURNING id,revoked_at`, [body.id]);
      if (!result.rowCount) return errorResponse("Licença não encontrada.", 404);
      return NextResponse.json({ ok: true, license: result.rows[0] }, { headers: noStore });
    }
    return errorResponse("Ação inválida.", 400);
  } catch {
    console.error("license mutation failure");
    return errorResponse("Falha ao salvar licença.", 503);
  }
}

/** PATCH accepts exactly one UUID and idempotently deactivates only that license. */
export async function PATCH(request: NextRequest) {
  if (!originAllowed(request)) return errorResponse("Origem não autorizada.", 403);
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: noStore });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { ...noStore, "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return errorResponse("Não autenticado.", 401);
  } catch {
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503, headers: noStore });
  }
  const parsed = await readJsonBody(request, 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: noStore });
  if (!isJsonObject(parsed.value) || Object.keys(parsed.value).length !== 1 || !uuidOk(parsed.value.id)) return errorResponse("Envie somente um ID de licença válido.", 400);
  try {
    const result = await pool.query(`UPDATE licenses SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 RETURNING id,revoked_at`, [parsed.value.id]);
    if (!result.rowCount) return errorResponse("Licença não encontrada.", 404);
    return NextResponse.json({ ok: true, license: result.rows[0] }, { headers: noStore });
  } catch {
    console.error("license deactivation failure");
    return errorResponse("Falha ao desativar licença.", 503);
  }
}

/** DELETE is intentionally single-record only; no key, wildcard, or bulk form is accepted. */
export async function DELETE(request: NextRequest) {
  if (!originAllowed(request)) return errorResponse("Origem não autorizada.", 403);
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: noStore });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { ...noStore, "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return errorResponse("Não autenticado.", 401);
  } catch {
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503, headers: noStore });
  }
  const parsed = await readJsonBody(request, 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: noStore });
  if (!isJsonObject(parsed.value) || Object.keys(parsed.value).length !== 1 || !uuidOk(parsed.value.id)) return errorResponse("Envie somente um ID de licença válido.", 400);
  try {
    const result = await pool.query(`DELETE FROM licenses WHERE id=$1 RETURNING id`, [parsed.value.id]);
    if (!result.rowCount) return errorResponse("Licença não encontrada.", 404);
    return NextResponse.json({ ok: true, licenseId: result.rows[0].id }, { headers: noStore });
  } catch {
    console.error("license deletion failure");
    return errorResponse("Falha ao excluir licença.", 503);
  }
}
