"use client";
import { FormEvent, useState } from "react";
export default function Login() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível entrar.");
      location.reload();
    } catch (e) { setError(e instanceof Error ? e.message : "Falha de conexão."); }
    finally { setBusy(false); }
  }
  return <main className="login-wrap"><section className="login-card">
    <div className="brand-mark"><img src="/external-hs-logo.svg" alt="Símbolo de beta.painel-keylist" /></div><p className="eyebrow">beta.painel-keylist · CONTROLE DE ACESSO</p>
    <h1>Entrar no painel</h1><p className="muted">Use a conta administrativa configurada pelo operador.</p>
    <form onSubmit={submit} className="stack">
      <label>E-mail<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Senha<input type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary full" disabled={busy}>{busy ? "Verificando…" : "Acessar painel"}</button>
    </form><p className="login-foot">Sessão protegida · acesso administrativo</p>
  </section></main>;
}
