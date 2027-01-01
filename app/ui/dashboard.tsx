"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
type License = {
licenseId: string;
key_prefix: string;
label: string;
created_at: string;
expires_at: string;
revoked_at: string | null;
activated_at: string | null;
last_seen_at: string | null;
};
type IssuedKey = { id: string; key: string };
type ApiPayload = {
error?: string;
licenses?: License[];
keys?: IssuedKey[];
key?: string;
id?: string;
};
const DAY = 86_400_000;
const fmt = (value: string | null) =>
value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bahia" }) : "—";
const MAX_BATCH = 50;
function expiryText(item: License, now: number) {
if (item.revoked_at) return `Desativada em ${fmt(item.revoked_at)}`;
const remaining = new Date(item.expires_at).getTime() - now;
if (!Number.isFinite(remaining) || remaining <= 0) return "Prazo encerrado";
if (remaining < DAY) {
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  return `Expira em ${hours} h ${minutes} min`;
}
const days = Math.ceil(remaining / DAY);
return `${days} ${days === 1 ? "dia restante" : "dias restantes"}`;
}
export default function Dashboard({ email }: { email: string }) {
const [licenses, setLicenses] = useState<License[]>([]);
const [loading, setLoading] = useState(true);
const [error, setError] = useState("");
const [busy, setBusy] = useState(false);
const [duration, setDuration] = useState("30");
const [unit, setUnit] = useState<"days" | "hours">("days");
const [count, setCount] = useState("1");
const [label, setLabel] = useState("");
const [issuedKeys, setIssuedKeys] = useState<IssuedKey[]>([]);
const [query, setQuery] = useState("");
const [now, setNow] = useState(() => Date.now());
const busyRef = useRef(false);
const maxDuration = unit === "days" ? 3650 : 87600;
const reload = useCallback(async () => {
  setLoading(true);
  setError("");
  try {
    const response = await fetch("/api/admin/licenses", { cache: "no-store" });
    const data = await response.json().catch(() => ({})) as ApiPayload;
    if (response.status === 401) {
      location.reload();
      return;
    }
    if (!response.ok) throw new Error(data.error || "Falha ao carregar as licenças.");
    setLicenses(Array.isArray(data.licenses) ? data.licenses : []);
  } catch (cause) {
    setError(cause instanceof Error ? cause.message : "Falha de rede ao carregar as licenças.");
  } finally {
    setLoading(false);
  }
}, []);
useEffect(() => { void reload(); }, [reload]);
useEffect(() => {
  const timer = window.setInterval(() => setNow(Date.now()), 60_000);
return () => window.clearInterval(timer);
}, []);
async function mutate(method: "POST" | "PATCH" | "DELETE", body?: Record<string, unknown>) {
if (busyRef.current) return null;
busyRef.current = true;
setBusy(true);
setError("");
try {
const response = await fetch("/api/admin/licenses", {
method,
...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
});
const data = await response.json().catch(() => ({})) as ApiPayload;
if (response.status === 401) {
location.reload();
return null;
}
if (!response.ok) {
if ((method === "PATCH" || method === "DELETE") && response.status === 405) {
throw new Error("Este servidor ainda não implementa a operação solicitada. Aguarde a atualização da API; nenhuma alteração foi confirmada.");
}
throw new Error(data.error || `Operação recusada (HTTP ${response.status}).`);
}
return data;
} catch (cause) {
setError(cause instanceof Error ? cause.message : "Falha de rede. Confirme o estado antes de tentar novamente.");
return null;
} finally {
busyRef.current = false;
setBusy(false);
}
}
async function issue(event: FormEvent) {
event.preventDefault();
const result = await mutate("POST", { action: "issue", [unit]: Number(duration), count: Number(count), label });
if (result) {
const created = Array.isArray(result.keys) ? result.keys : (result.key && result.id ? [{ key: result.key, id: result.id }] : []);
setIssuedKeys(created);
setLabel("");
await reload();
}
}
async function renew(item: License) {
const answer = window.prompt("Quantos dias adicionar? (1 a 3650)", "30");
if (answer === null) return;
const days = Number(answer);
if (!Number.isInteger(days) || days < 1 || days > 3650) {
setError("Informe um número inteiro de 1 a 3650 dias.");
return;
}
const result = await mutate("POST", { action: "renew", id: item.licenseId, days });
if (result) await reload();
}
async function deactivate(item: License) {
if (!window.confirm(`Desativar a licença ${item.key_prefix}… (${item.licenseId})? Ela deixará de ser aceita pelo app. Será possível remover o registro depois; esta ação afeta somente esta licença.`)) return;
const result = await mutate("PATCH", { id: item.licenseId });
if (result) await reload();
}
async function deleteLicense(item: License) {
if (!window.confirm(`EXCLUSÃO PERMANENTE\n\nExcluir somente a licença ${item.key_prefix}…\nID: ${item.licenseId}\n\nO registro será removido e não poderá ser recuperado. Esta ação não pode ser desfeita. Continuar?`)) return;
const result = await mutate("DELETE", { id: item.licenseId });
if (result) await reload();
}
async function logout() {
if (busyRef.current) return;
setError("");
try {
const response = await fetch("/api/admin/logout", { method: "POST" });
if (!response.ok) throw new Error("Não foi possível revogar a sessão; tente novamente.");
location.reload();
} catch (cause) {
setError(cause instanceof Error ? cause.message : "Falha ao sair.");
}
}
const active = licenses.filter(item => !item.revoked_at && new Date(item.expires_at).getTime() > now).length;
const expiringSoon = licenses.filter(item => {
const expires = new Date(item.expires_at).getTime();
return !item.revoked_at && expires > now && expires <= now + 7 * DAY;
}).length;
const filteredLicenses = licenses.filter(item =>
`${item.licenseId} ${item.key_prefix} ${item.label}`.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")),
);
return (
<main className="shell">
<header className="topbar">
<a className="brand" href="/" aria-label="Externa HS">
<span className="brand-mark small"><img src="/external-hs-logo.svg" alt="" aria-hidden="true" /></span>
<span>Externa HS</span>
</a>
<div className="top-actions">
<span className="user-pill" title={email}>{email}</span>
<button className="ghost" onClick={logout}>Sair</button>
</div>
</header>
<section className="dashboard-heading" aria-labelledby="page-title">
<div>
<p className="eyebrow">PAINEL DE LICENÇAS</p>
<h1 id="page-title">Gerenciar keys</h1>
<p className="muted">Emita, acompanhe e controle o acesso das licenças.</p>
</div>
<div className="summary" aria-label="Resumo das licenças">
<div><span>Ativas</span><strong>{active}</strong></div>
<div><span>Total</span><strong>{licenses.length}</strong></div>
<div className={expiringSoon ? "summary-warning" : ""}><span>A vencer em 7 dias</span><strong>{expiringSoon}</strong></div>
</div>
</section>
{expiringSoon > 0 && (
<section className="expiry-alert" role="status">
<strong>{expiringSoon} licença{expiringSoon === 1 ? " vence" : "s vencem"} nos próximos 7 dias.</strong>
<span>Confira a validade e renove se necessário.</span>
</section>
)}
<section className="create-card" aria-labelledby="issue-title">
<div className="section-intro">
<p className="eyebrow">NOVA KEY</p>
<h2 id="issue-title">Emitir chaves</h2>
<p className="muted">A validade começa na emissão. As chaves completas aparecem uma única vez.</p>
</div>
<form className="issue-form" onSubmit={issue}>
<label>Rótulo (opcional)<input value={label} onChange={event => setLabel(event.target.value)} placeholder="Ex.: dispositivo da loja" maxLength={80} /></label>
<label>Validade<input type="number" min={1} max={maxDuration} step={1} required value={duration} onChange={event => setDuration(event.target.value)} /></label>
<label>Unidade<select value={unit} onChange={event => setUnit(event.target.value as "days" | "hours")}><option value="days">Dias</option><option value="hours">Horas</option></select></label>
<label>Quantidade<input type="number" min={1} max={MAX_BATCH} step={1} required value={count} onChange={event => setCount(event.target.value)} /></label>
<button className="primary" disabled={busy}>＋ Emitir {count === "1" ? "chave" : "chaves"}</button>
</form>
</section>
<details className="info-disclosure">
<summary>Privacidade e armazenamento</summary>
<p>O ID público identifica a licença e aparece no app somente após uma validação autorizada. Ele não é uma chave nem autoriza alterações administrativas; renovar, desativar e excluir continuam exigindo uma sessão de administrador. O painel não exibe identificador do dispositivo nem endereço IP.</p>
<p>As chaves completas aparecem uma única vez; o banco armazena apenas hashes SHA-256.</p>
</details>
{issuedKeys.length > 0 && (
<section className="key-reveal" aria-labelledby="issued-title">
<div>
<span className="eyebrow" id="issued-title">{issuedKeys.length === 1 ? "CHAVE CRIADA" : `${issuedKeys.length} CHAVES CRIADAS`} · COPIE AGORA</span>
<ol className="issued-list">
{issuedKeys.map(item => <li key={item.id}><code>{item.key}</code><button type="button" className="secondary" onClick={() => void navigator.clipboard.writeText(item.key)}>Copiar</button></li>)}
</ol>
<p>Por segurança, estas chaves não poderão ser consultadas novamente.</p>
</div>
<button type="button" className="icon-button" aria-label="Fechar chaves recém-criadas" onClick={() => setIssuedKeys([])}>×</button>
</section>
)}
{error && <p className="error banner" role="alert">{error}</p>}
<section className="list-head" aria-labelledby="licenses-title">
<div>
<p className="eyebrow">GERENCIAMENTO</p>
<h2 id="licenses-title">Keys emitidas <span className="count-badge">{licenses.length}</span></h2>
</div>
<button className="secondary refresh-button" onClick={() => void reload()} disabled={loading || busy} aria-label="Atualizar lista de licenças">↻ Atualizar</button>
</section>
<section className="table-card" aria-label="Lista de keys">
<label className="license-filter">Localizar por ID, chave ou rótulo
<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Digite para filtrar" />
</label>
{loading ? <div className="empty" role="status">Carregando keys…</div> : licenses.length === 0 ? <div className="empty">Nenhuma key emitida ainda.</div> : filteredLicenses.length === 0 ? <div className="empty">Nenhuma key corresponde à busca.</div> : (
<div className="table-scroll">
<table>
<thead><tr><th>ID DA LICENÇA</th><th>CHAVE / RÓTULO</th><th>STATUS</th><th>VALIDADE</th><th>EMITIDA</th><th>ATIVAÇÃO</th><th>ÚLTIMA VALIDAÇÃO</th><th>AÇÕES</th></tr></thead>
<tbody>
{filteredLicenses.map(item => {
const expired = new Date(item.expires_at).getTime() <= now;
const state = item.revoked_at ? "Desativada" : expired ? "Expirada" : "Ativa";
const statusClass = item.revoked_at ? "desativada" : expired ? "expirada" : "ativa";
return (
<tr key={item.licenseId}>
<td data-label="ID da licença"><code className="mono license-id">{item.licenseId}</code></td>
<td data-label="Chave / rótulo"><b className="mono">{item.key_prefix}…</b><small>{item.label || "Sem rótulo"}</small></td>
<td data-label="Status"><span className={`status ${statusClass}`}>{state}</span></td>
<td data-label="Validade">{fmt(item.expires_at)}<small>{expiryText(item, now)}</small></td>
<td data-label="Emitida">{fmt(item.created_at)}</td>
<td data-label="Ativação">{fmt(item.activated_at)}</td>
<td data-label="Última validação">{fmt(item.last_seen_at)}</td>
<td data-label="Ações"><div className="row-actions">
<button className="text-button" disabled={busy || !!item.revoked_at} onClick={() => void renew(item)} aria-label={`Renovar licença ${item.key_prefix}`}>Renovar</button>
<button className="text-button danger-text" disabled={busy || !!item.revoked_at} onClick={() => void deactivate(item)} aria-label={`Desativar ou revogar licença ${item.key_prefix}`}>Desativar</button>
<button className="text-button delete-text" disabled={busy} onClick={() => void deleteLicense(item)} aria-label={`Excluir permanentemente licença ${item.key_prefix}`}>Excluir</button>
</div></td>
</tr>
);
})}
</tbody>
</table>
</div>
)}
</section>
<footer>Externa HS · Chaves armazenadas como hashes SHA-256 · Painel administrativo privado</footer>
</main>
);
}
