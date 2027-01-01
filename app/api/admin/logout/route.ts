import { NextRequest, NextResponse } from "next/server";
import { originAllowed } from "@/lib/security";
import { revokeSession } from "@/lib/session";
export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  try {
    await revokeSession(request.cookies.get("ulp_admin")?.value);
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set("ulp_admin", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    console.error("logout revocation failure", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Não foi possível revogar a sessão; tente novamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
