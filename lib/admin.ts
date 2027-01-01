import type { NextRequest } from "next/server";
import { verifySession } from "@/lib/session";
export async function authorizedAdmin(request: NextRequest) {
  return verifySession(request.cookies.get("ulp_admin")?.value);
}
