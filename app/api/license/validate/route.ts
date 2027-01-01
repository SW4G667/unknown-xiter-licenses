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
    try {
      const outcome = await pool.transaction(async (tx) => {
        const result = await tx.query(`SELECT id,expires_at,(expires_at > clock_timestamp()) AS unexpired,revoked_at,device_id FROM licenses WHERE key_hash=$1 FOR UPDATE`, [licenseHash(key)]);
        if (!result.rowCount) return { state: "missing" as const };
        const license = result.rows[0];
        if (license.revoked_at) return { state: "revoked" as const };
        if (!license.unexpired) return { state: "expired" as const };
        if (license.device_id && license.device_id !== deviceId) return { state: "device-mismatch" as const };
        const ip = clientIp(request);
        await tx.query(`UPDATE licenses SET device_id=COALESCE(device_id,$2), activated_at=COALESCE(activated_at,now()), last_seen_at=now(), last_seen_ip=$3::inet, activation_ip=COALESCE(activation_ip,$3::inet) WHERE id=$1`, [license.id, deviceId, ip]);
        return { state: "valid" as const, id: license.id, expiresAt: license.expires_at };
      });
      if (outcome.state !== "valid") {
        const messages = {
          missing: "Licença não encontrada.",
          revoked: "Licença revogada.",
          expired: "Licença expirada.",
          "device-mismatch": "Licença ativada em outro dispositivo.",
        };
        return NextResponse.json({ valid: false, message: messages[outcome.state] }, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      const expiry = new Date(outcome.expiresAt);
      return NextResponse.json({ valid: true, licenseId: outcome.id, expiresAt: expiry.toISOString(), message: `Licença válida até ${expiry.toLocaleString("pt-BR", { timeZone: "America/Bahia" })}.` }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("license validation database failure", error instanceof Error ? error.message : "unknown");
      return NextResponse.json({ valid: false, message: "Validação indisponível; tente novamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  } catch (error) {
    console.error("license validation request failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ valid: false, message: "Validação indisponível; tente novamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
