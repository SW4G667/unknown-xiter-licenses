import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { clientIp, licenseHash } from "@/lib/security";
import { allowRequest } from "@/lib/rate-limit";
import { isJsonObject, readJsonBody } from "@/lib/request";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const ip = clientIp(request);
    if (process.env.NODE_ENV === "production" && !ip) {
      return NextResponse.json({ valid: false, message: "Validação indisponível; origem de rede não confiável." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (!await allowRequest("license-validate", ip, 60, 60)) {
      return NextResponse.json({ valid: false, message: "Muitas solicitações; tente novamente em instantes." }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
    }
    const parsed = await readJsonBody(request, 4096);
    if (!parsed.ok) return NextResponse.json({ valid: false, message: parsed.status === 413 ? "Solicitação inválida." : "JSON inválido." }, { status: parsed.status, headers: { "Cache-Control": "no-store" } });
    if (!isJsonObject(parsed.value)) return NextResponse.json({ valid: false, message: "JSON inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    const key = typeof parsed.value.key === "string" ? parsed.value.key : "";
    const deviceId = typeof parsed.value.deviceId === "string" ? parsed.value.deviceId : "";
    if (!/^ULP-[A-Za-z0-9_-]{32}$/.test(key) || deviceId.length < 8 || deviceId.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(deviceId)) {
      return NextResponse.json({ valid: false, message: "Chave ou identificador do app inválido." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(`SELECT id,expires_at,(expires_at > clock_timestamp()) AS unexpired,revoked_at,device_id FROM licenses WHERE key_hash=$1 FOR UPDATE`, [licenseHash(key)]);
      if (!result.rowCount) { await client.query("ROLLBACK"); return NextResponse.json({ valid: false, message: "Licença não encontrada." }, { status: 403, headers: { "Cache-Control": "no-store" } }); }
      const license = result.rows[0];
      if (license.revoked_at) { await client.query("ROLLBACK"); return NextResponse.json({ valid: false, message: "Licença revogada." }, { status: 403, headers: { "Cache-Control": "no-store" } }); }
      if (!license.unexpired) { await client.query("ROLLBACK"); return NextResponse.json({ valid: false, message: "Licença expirada." }, { status: 403, headers: { "Cache-Control": "no-store" } }); }
      if (license.device_id && license.device_id !== deviceId) { await client.query("ROLLBACK"); return NextResponse.json({ valid: false, message: "Licença ativada em outro dispositivo." }, { status: 403, headers: { "Cache-Control": "no-store" } }); }
      const ip = clientIp(request);
      await client.query(`UPDATE licenses SET device_id=COALESCE(device_id,$2), activated_at=COALESCE(activated_at,now()), last_seen_at=now(), last_seen_ip=$3::inet, activation_ip=COALESCE(activation_ip,$3::inet) WHERE id=$1`, [license.id, deviceId, ip]);
      await client.query("COMMIT");
      const expiry = new Date(license.expires_at);
      return NextResponse.json({ valid: true, licenseId: license.id, expiresAt: expiry.toISOString(), message: `Licença válida até ${expiry.toLocaleString("pt-BR", { timeZone: "America/Bahia" })}.` }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("license validation database failure", error instanceof Error ? error.message : "unknown");
      return NextResponse.json({ valid: false, message: "Validação indisponível; tente novamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    } finally { client.release(); }
  } catch (error) {
    console.error("license validation request failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ valid: false, message: "Validação indisponível; tente novamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
