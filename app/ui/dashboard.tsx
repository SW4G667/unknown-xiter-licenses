"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
type License = { licenseId: string; key_prefix: string; label: string; created_at: string; expires_at: string; revoked_at: string | null; activated_at: string | null; last_seen_at: string | null };
type IssuedKey = { id: string; key: string };
const fmt = (value: string | null) => value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short" }) : "—";
const MAX_BATCH = 50;
export default function Dashboard({ email }: { email: string }) {
  const [licenses, setLicenses] = useState<License[]>([]); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [duration, setDuration] = useState("30"); const [unit, setUnit] = useState<"days" | "hours">("days"); const [count, setCount] = useState("1");
  const [label, setLabel] = useState(""); const [issuedKeys, setIssuedKeys] = useState<IssuedKey[]>([]); const [query, setQuery] = useState("");
  const maxDuration = unit === "days" ? 3650 : 87600;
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
  async function issue(event: FormEvent) {
    event.preventDefault();
    const body = { action: "issue", [unit]: Number(duration), count: Number(count), label };
    const result = await mutate(body);
    if (result) {
      const created = Array.isArray(result.keys) ? result.keys as IssuedKey[] : [{ key: result.key as string, id: result.id as string }];
      setIssuedKeys(created); setLabel(""); await reload();
    }
  }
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
    <header className="topbar"><a className="brand" href="/" aria-label="Externa HS"><span className="brand-mark small"><img src="/external-hs-logo.svg" alt="" aria-hidden="true" /></span><span>Externa HS</span></a><div className="top-actions"><span className="user-pill">{email}</span><button className="ghost" onClick={logout}>Sair</button></div></header>
    <section className="hero"><div><p className="eyebrow">ADMINISTRAÇÃO · LICENÇAS</p><h1>Acesso do aplicativo, <em>sob controle.</em></h1><p className="muted">Emita chaves, ajuste a validade e revogue acessos em um só lugar.</p></div><div className="stat-card"><span>LICENÇAS ATIVAS</span><strong>{active}</strong><small>de {licenses.length} registradas</small></div></section>
    <section className="privacy-note"><span className="privacy-icon">i</span><div><strong>ID público da licença</strong><p>O ID identifica a licença e aparece no app somente após uma validação autorizada. Ele não é uma chave nem autoriza alterações administrativas; renovar e revogar continuam exigindo uma sessão de administrador. O painel não exibe identificador do dispositivo nem endereço IP.</p></div></section>
    {expiringSoon > 0 && <section className="expiry-alert" role="status"><strong>Atenção: {expiringSoon} licença{expiringSoon === 1 ? "" : "s"} vence{expiringSoon === 1 ? "" : "m"} nos próximos 7 dias.</strong><span>Confira a coluna de validade e renove se necessário.</span></section>}
    <section className="create-card"><div><p className="eyebrow">NOVA LICENÇA</p><h2>Emitir chaves</h2><p className="muted">As chaves completas aparecem uma única vez. A validade começa na emissão.</p></div>
      <form className="issue-form" onSubmit={issue}>
        <label>Rótulo (opcional)<input value={label} onChange={e => setLabel(e.target.value)} placeholder="Ex.: dispositivo da loja" maxLength={80} /></label>
        <label>Validade<input type="number" min={1} max={maxDuration} step={1} required value={duration} onChange={e => setDuration(e.target.value)} /></label>
        <label>Unidade<select value={unit} onChange={e => setUnit(e.target.value as "days" | "hours")}><option value="days">Dias</option><option value="hours">Horas</option></select></label>
        <label>Quantidade<input type="number" min={1} max={MAX_BATCH} step={1} required value={count} onChange={e => setCount(e.target.value)} /></label>
        <button className="primary" disabled={busy}>＋ Emitir {count === "1" ? "chave" : "chaves"}</button>
      </form>
    </section>
    {issuedKeys.length > 0 && <section className="key-reveal"><div><span className="eyebrow">{issuedKeys.length === 1 ? "CHAVE CRIADA" : `${issuedKeys.length} CHAVES CRIADAS`} · COPIE AGORA</span><ol className="issued-list">{issuedKeys.map(item => <li key={item.id}><code>{item.key}</code><button className="secondary" onClick={() => void navigator.clipboard.writeText(item.key)}>Copiar</button></li>)}</ol><p>Por segurança, o banco guarda apenas os hashes. Estas chaves não poderão ser consultadas novamente.</p></div><button className="icon-button" aria-label="Fechar" onClick={() => setIssuedKeys([])}>×</button></section>}
    {error && <p className="error banner" role="alert">{error}</p>}
    <section className="list-head"><div><p className="eyebrow">REGISTRO</p><h2>Licenças emitidas</h2></div><button className="secondary" onClick={() => void reload()} disabled={loading}>↻ Atualizar</button></section>
    <section className="table-card">{loading ? <div className="empty">Carregando licenças…</div> : licenses.length === 0 ? <div className="empty">Nenhuma chave emitida ainda.</div> : <><label className="license-filter">Localizar por ID, chave ou rótulo<input value={query} onChange={event => setQuery(event.target.value)} placeholder="UUID, prefixo da chave ou rótulo" /></label>{filteredLicenses.length === 0 ? <div className="empty">Nenhuma licença corresponde à busca.</div> : <div className="table-scroll"><table><thead><tr><th>ID DA LICENÇA</th><th>CHAVE / RÓTULO</th><th>STATUS</th><th>VALIDADE</th><th>ATIVAÇÃO</th><th>ÚLTIMA VALIDAÇÃO</th><th>AÇÕES</th></tr></thead><tbody>{filteredLicenses.map(item => { const expired = new Date(item.expires_at).getTime() <= Date.now(); const state = item.revoked_at ? "Revogada" : expired ? "Expirada" : "Ativa"; return <tr key={item.licenseId}><td><code className="mono license-id">{item.licenseId}</code></td><td><b className="mono">{item.key_prefix}…</b><small>{item.label || "Sem rótulo"}</small></td><td><span className={`status ${state.toLowerCase()}`}>{state}</span></td><td>{fmt(item.expires_at)}<small>{item.revoked_at ? "Revogada" : expired ? "Expirada" : `${Math.max(1, Math.ceil((new Date(item.expires_at).getTime() - Date.now()) / 86_400_000))} dias restantes`}</small></td><td>{fmt(item.activated_at)}</td><td>{fmt(item.last_seen_at)}</td><td><div className="row-actions"><button className="text-button" disabled={busy || !!item.revoked_at} onClick={() => void renew(item)}>Renovar</button><button className="text-button danger-text" disabled={busy || !!item.revoked_at} onClick={() => void revoke(item)}>Revogar</button></div></td></tr>; })}</tbody></table></div>}</>}</section>
    <footer>Externa HS · Chaves armazenadas como hashes SHA-256 · Painel administrativo privado</footer>
  </main>;
}
