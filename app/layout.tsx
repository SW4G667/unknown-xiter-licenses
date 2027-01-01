import type { Metadata } from "next";
import "./styles.css";
export const metadata: Metadata = { title: "beta.painel-keylist · Painel de licenças", description: "Administração de licenças beta.painel-keylist" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
