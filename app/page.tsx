import { cookies } from "next/headers";
import { verifySession } from "@/lib/session";
import Login from "@/app/ui/login";
import Dashboard from "@/app/ui/dashboard";
export const dynamic = "force-dynamic";
export default async function Home() {
  const jar = await cookies();
  const email = await verifySession(jar.get("ulp_admin")?.value);
  return email ? <Dashboard email={email} /> : <Login />;
}
