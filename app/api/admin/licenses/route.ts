import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authorizedAdmin } from "@/lib/admin";
import { clientIp, licenseHash, newLicenseKey, originAllowed } from "@/lib/security";
import { parseIssueInput } from "@/lib/license-input.mjs";
import { isJsonObject, readJsonBody } from "@/lib/request";
import { allowRequest } from "@/lib/rate-limit";
export const runtime = "nodejs";
const daysOk = (n: unknown): n is number => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= 3650;
const uuidOk = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
export async function GET(request: NextRequest) {
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return NextResponse.json({ error: "Não autenticado." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const result = await pool.query(`SELECT id AS "licenseId", key_prefix, label, created_at, expires_at, revoked_at, activated_at, last_seen_at FROM licenses ORDER BY created_at DESC LIMIT 500`);
    return NextResponse.json({ licenses: result.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("license list failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Falha ao consultar licenças." }, { status: 503 });
  }
}
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) return NextResponse.json({ error: "Serviço indisponível; origem de rede não confiável." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if (!await allowRequest("admin-licenses", ip, 120, 60)) return NextResponse.json({ error: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
    if (!await authorizedAdmin(request)) return NextResponse.json({ error: "Não autenticado." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const parsed = await readJsonBody(request, 8192);
  if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Solicitação muito grande." : "JSON inválido." }, { status: parsed.status, headers: { "Cache-Control": "no-store" } });
  if (!isJsonObject(parsed.value)) return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const body = parsed.value;
  try {
    if (body.action === "issue") {
      const input = parseIssueInput(body);
      if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400, headers: { "Cache-Control": "no-store" } });
      const items = Array.from({ length: input.count }, () => ({ key: newLicenseKey(), id: randomUUID() }));
      const interval = input.unit === "days" ? "day" : "hour";
      await pool.transaction(async (tx) => {
        for (const item of items) {
          await tx.query(
            `INSERT INTO licenses (id,key_hash,key_prefix,label,expires_at) VALUES ($1,$2,$3,$4,now()+($5::int * interval '${interval}'))`,
            [item.id, licenseHash(item.key), item.key.slice(0, 12), input.label, input.duration],
          );
        }
      });
      // Keep the original single-issue response fields for existing callers.
      return NextResponse.json({ ok: true, key: items[0].key, id: items[0].id, keys: items }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "renew") {
      if (!uuidOk(body.id) || !daysOk(body.days)) return NextResponse.json({ error: "ID ou dias inválidos." }, { status: 400 });
      const result = await pool.query(`UPDATE licenses SET expires_at=GREATEST(expires_at,now())+($2::int * interval '1 day') WHERE id=$1 AND revoked_at IS NULL RETURNING id,expires_at`, [body.id, body.days]);
      if (!result.rowCount) return NextResponse.json({ error: "Licença inexistente ou revogada." }, { status: 404 });
      return NextResponse.json({ ok: true, license: result.rows[0] }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "revoke") {
      if (!uuidOk(body.id)) return NextResponse.json({ error: "ID inválido." }, { status: 400 });
      const result = await pool.query(`UPDATE licenses SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 RETURNING id,revoked_at`, [body.id]);
      if (!result.rowCount) return NextResponse.json({ error: "Licença não encontrada." }, { status: 404 });
      return NextResponse.json({ ok: true, license: result.rows[0] }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error) {
    console.error("license mutation failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Falha ao salvar licença." }, { status: 503 });
  }
}
