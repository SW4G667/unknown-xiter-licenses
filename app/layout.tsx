import type { Metadata } from "next";
import "./styles.css";
export const metadata: Metadata = { title: "EXTERNAL HS · Painel de licenças", description: "Administração de licenças EXTERNAL HS" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
