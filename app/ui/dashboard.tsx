"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
type License = { licenseId: string; key_prefix: string; label: string; created_at: string; expires_at: string; revoked_at: string | null; activated_at: string | null; last_seen_at: string | null };
const fmt = (value: string | null) => value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short" }) : "—";
export default function Dashboard({ email }: { email: string }) {
  const [licenses, setLicenses] = useState<License[]>([]); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [days, setDays] = useState("30"); const [label, setLabel] = useState(""); const [issuedKey, setIssuedKey] = useState(""); const [query, setQuery] = useState("");
  const reload = useCallback(async () => {
    setLoading(true); setError("");
    try { const r = await fetch("/api/admin/licenses", { cache: "no-store" }); const d = await r.json(); if (r.status === 401) { location.reload(); return; } if (!r.ok) throw new Error(d.error || "Falha ao carregar."); setLicenses(d.licenses); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha de rede."); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  async function mutate(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try { const r = await fetch("/api/admin/licenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const d = await r.json(); if (!r.ok) throw new Error(d.error || "Operação recusada."); return d; }
    catch (e) { setError(e instanceof Error ? e.message : "Falha de rede."); return null; }
    finally { setBusy(false); }
  }
  async function issue(event: FormEvent) { event.preventDefault(); const result = await mutate({ action: "issue", days: Number(days), label }); if (result) { setIssuedKey(result.key); setLabel(""); await reload(); } }
  async function renew(item: License) { const answer = window.prompt("Quantos dias adicionar? (1 a 3650)", "30"); if (answer === null) return; const result = await mutate({ action: "renew", id: item.licenseId, days: Number(answer) }); if (result) await reload(); }
  async function revoke(item: License) { if (!window.confirm(`Revogar ${item.key_prefix}…? A ação interrompe a próxima validação e não pode ser desfeita.`)) return; const result = await mutate({ action: "revoke", id: item.licenseId }); if (result) await reload(); }
  async function logout() {
    setError("");
    try {
      const response = await fetch("/api/admin/logout", { method: "POST" });
      if (!response.ok) throw new Error("Não foi possível revogar a sessão; tente novamente.");
      location.reload();
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao sair."); }
  }
  const active = licenses.filter(x => !x.revoked_at && new Date(x.expires_at).getTime() > Date.now()).length;
  const expiringSoon = licenses.filter(x => !x.revoked_at && new Date(x.expires_at).getTime() > Date.now() && new Date(x.expires_at).getTime() <= Date.now() + 7 * 86_400_000).length;
  const filteredLicenses = licenses.filter(item => `${item.licenseId} ${item.key_prefix} ${item.label}`.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  return <main className="shell">
    <header className="topbar"><a className="brand" href="/" aria-label="beta.painel-keylist"><span className="brand-mark small"><img src="/external-hs-logo.svg" alt="" aria-hidden="true" /></span><span>beta.painel-keylist</span></a><div className="top-actions"><span className="user-pill">{email}</span><button className="ghost" onClick={logout}>Sair</button></div></header>
    <section className="hero"><div><p className="eyebrow">ADMINISTRAÇÃO · LICENÇAS</p><h1>Acesso do aplicativo, <em>sob controle.</em></h1><p className="muted">Emita chaves, ajuste a validade e revogue acessos em um só lugar.</p></div><div className="stat-card"><span>LICENÇAS ATIVAS</span><strong>{active}</strong><small>de {licenses.length} registradas</small></div></section>
    <section className="privacy-note"><span className="privacy-icon">i</span><div><strong>ID público da licença</strong><p>O ID identifica a licença e aparece no app somente após uma validação autorizada. Ele não é uma chave nem autoriza alterações administrativas; renovar e revogar continuam exigindo uma sessão de administrador. O painel não exibe identificador do dispositivo nem endereço IP.</p></div></section>
    {expiringSoon > 0 && <section className="expiry-alert" role="status"><strong>Atenção: {expiringSoon} licença{expiringSoon === 1 ? "" : "s"} vence{expiringSoon === 1 ? "" : "m"} nos próximos 7 dias.</strong><span>Confira a coluna de validade e renove se necessário.</span></section>}
    <section className="create-card"><div><p className="eyebrow">NOVA LICENÇA</p><h2>Emitir uma chave</h2><p className="muted">A chave completa aparece uma única vez. Guarde-a em local seguro.</p></div><form className="issue-form" onSubmit={issue}><label>Rótulo (opcional)<input value={label} onChange={e => setLabel(e.target.value)} placeholder="Ex.: dispositivo da loja" maxLength={80} /></label><label>Validade<select value={days} onChange={e => setDays(e.target.value)}>{[7,30,60,90,180,365].map(n => <option key={n} value={n}>{n} dias</option>)}</select></label><button className="primary" disabled={busy}>＋ Emitir chave</button></form></section>
    {issuedKey && <section className="key-reveal"><div><span className="eyebrow">CHAVE CRIADA · COPIE AGORA</span><code>{issuedKey}</code><p>Por segurança, o banco guarda apenas o hash. Esta chave não poderá ser consultada novamente.</p></div><button className="secondary" onClick={() => navigator.clipboard.writeText(issuedKey)}>Copiar chave</button><button className="icon-button" aria-label="Fechar" onClick={() => setIssuedKey("")}>×</button></section>}
    {error && <p className="error banner" role="alert">{error}</p>}
    <section className="list-head"><div><p className="eyebrow">REGISTRO</p><h2>Licenças emitidas</h2></div><button className="secondary" onClick={() => void reload()} disabled={loading}>↻ Atualizar</button></section>
    <section className="table-card">{loading ? <div className="empty">Carregando licenças…</div> : licenses.length === 0 ? <div className="empty">Nenhuma chave emitida ainda.</div> : <><label className="license-filter">Localizar por ID, chave ou rótulo<input value={query} onChange={event => setQuery(event.target.value)} placeholder="UUID, prefixo da chave ou rótulo" /></label>{filteredLicenses.length === 0 ? <div className="empty">Nenhuma licença corresponde à busca.</div> : <div className="table-scroll"><table><thead><tr><th>ID DA LICENÇA</th><th>CHAVE / RÓTULO</th><th>STATUS</th><th>VALIDADE</th><th>ATIVAÇÃO</th><th>ÚLTIMA VALIDAÇÃO</th><th>AÇÕES</th></tr></thead><tbody>{filteredLicenses.map(item => { const expired = new Date(item.expires_at).getTime() <= Date.now(); const state = item.revoked_at ? "Revogada" : expired ? "Expirada" : "Ativa"; return <tr key={item.licenseId}><td><code className="mono license-id">{item.licenseId}</code></td><td><b className="mono">{item.key_prefix}…</b><small>{item.label || "Sem rótulo"}</small></td><td><span className={`status ${state.toLowerCase()}`}>{state}</span></td><td>{fmt(item.expires_at)}<small>{item.revoked_at ? "Revogada" : expired ? "Expirada" : `${Math.max(1, Math.ceil((new Date(item.expires_at).getTime() - Date.now()) / 86_400_000))} dias restantes`}</small></td><td>{fmt(item.activated_at)}</td><td>{fmt(item.last_seen_at)}</td><td><div className="row-actions"><button className="text-button" disabled={busy || !!item.revoked_at} onClick={() => void renew(item)}>Renovar</button><button className="text-button danger-text" disabled={busy || !!item.revoked_at} onClick={() => void revoke(item)}>Revogar</button></div></td></tr>; })}</tbody></table></div>}</>}</section>
    <footer>As chaves são armazenadas como hashes SHA-256 · Painel administrativo privado</footer>
  </main>;
}
