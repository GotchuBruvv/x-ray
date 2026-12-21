import { useEffect, useState } from "react";
import type { Service } from "@xray/engine";
import { api, type Connectors } from "../lib/api";
import { SERVICE_ICON } from "../lib/serviceIcons";
import { McpTab } from "./hub/McpTab";
import { ProvidersTab } from "./hub/ProvidersTab";
import { ProfilesTab } from "./hub/ProfilesTab";
import { MarketTab } from "./hub/MarketTab";

type ConnTab = "accounts" | "mcp" | "providers" | "profiles" | "marketplace";
const CONN_TABS: [ConnTab, string][] = [
  ["accounts", "Accounts"],
  ["mcp", "MCP servers"],
  ["providers", "AI providers"],
  ["profiles", "Browser profiles"],
  ["marketplace", "Marketplace"],
];

const SERVICES: { id: Service; name: string; tokens: string; hint: string }[] = [
  { id: "github", name: "GitHub", tokens: "https://github.com/settings/tokens", hint: "X-RAY knows its projects by their Git address." },
  { id: "vercel", name: "Vercel", tokens: "https://vercel.com/account/settings/tokens", hint: "X-RAY knows its projects by the .vercel folder." },
  { id: "cloudflare", name: "Cloudflare", tokens: "https://dash.cloudflare.com/profile/api-tokens", hint: "X-RAY knows its projects by the Wrangler file." },
  { id: "supabase", name: "Supabase", tokens: "https://supabase.com/dashboard/account/tokens", hint: "X-RAY knows its projects by the supabase folder." },
  { id: "hostinger", name: "Hostinger", tokens: "https://hpanel.hostinger.com/profile/api", hint: "Its projects say nothing about it, so you choose the account for each one." },
];
const plain = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
const Mark = ({ s, size = 20 }: { s: Service; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={SERVICE_ICON[s]} /></svg>;
const last = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1);

/** Connectors hub: Accounts, MCP servers, AI providers, Browser profiles, and Marketplace. */
export function ConnectorsPage({ say, onTerminal }: { say: (m: string) => void; onTerminal: () => void }) {
  const [tab, setTab] = useState<ConnTab>("accounts");

  const onTabKey = (e: React.KeyboardEvent, idx: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % CONN_TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + CONN_TABS.length) % CONN_TABS.length;
    if (next < 0) return;
    e.preventDefault();
    const id = CONN_TABS[next][0];
    setTab(id);
    window.setTimeout(() => document.getElementById(`conn-tab-${id}`)?.focus(), 0);
  };

  return (
    <div className="view connectors">
      <div className="pc-head"><h2>Connectors</h2></div>
      <div className="hub-tabs" role="tablist" aria-label="Connector sections">
        {CONN_TABS.map(([id, label], idx) => (
          <button
            key={id}
            type="button"
            className="tab"
            role="tab"
            id={`conn-tab-${id}`}
            tabIndex={tab === id ? 0 : -1}
            aria-selected={tab === id}
            aria-controls={`conn-panel-${id}`}
            onClick={() => setTab(id)}
            onKeyDown={(e) => onTabKey(e, idx)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="conn-panel-accounts" role="tabpanel" aria-labelledby="conn-tab-accounts" hidden={tab !== "accounts"} className="hub-tabpanel">
        {tab === "accounts" && <AccountsTab say={say} onTerminal={onTerminal} />}
      </div>
      <div id="conn-panel-mcp" role="tabpanel" aria-labelledby="conn-tab-mcp" hidden={tab !== "mcp"} className="hub-tabpanel">
        {tab === "mcp" && <McpTab say={say} />}
      </div>
      <div id="conn-panel-providers" role="tabpanel" aria-labelledby="conn-tab-providers" hidden={tab !== "providers"} className="hub-tabpanel">
        {tab === "providers" && <ProvidersTab say={say} />}
      </div>
      <div id="conn-panel-profiles" role="tabpanel" aria-labelledby="conn-tab-profiles" hidden={tab !== "profiles"} className="hub-tabpanel">
        {tab === "profiles" && <ProfilesTab say={say} />}
      </div>
      <div id="conn-panel-marketplace" role="tabpanel" aria-labelledby="conn-tab-marketplace" hidden={tab !== "marketplace"} className="hub-tabpanel">
        {tab === "marketplace" && <MarketTab say={say} />}
      </div>
    </div>
  );
}

/** Every account in one place, and which project uses which. */
function AccountsTab({ say, onTerminal }: { say: (m: string) => void; onTerminal: () => void }) {
  const [v, setV] = useState<Connectors | null>(null), [busy, setBusy] = useState(false), [adding, setAdding] = useState<Service | null>(null);
  const load = (again = false) => { setBusy(true); void api.connectors(again).then(setV).catch((e) => say(plain(e))).finally(() => setBusy(false)); };
  useEffect(() => { load(); const back = () => load(true); window.addEventListener("focus", back); return () => window.removeEventListener("focus", back); }, []);
  const pick = async (folder: string, service: Service, id: string) => { await api.connectorPick({ folder, service, id: id || null }).catch((e) => say(plain(e))); load(); };
  const open = async (work: Promise<string | null>) => { try { if (await work) onTerminal(); } catch (e) { say(plain(e)); } };
  if (!v) return <p className="muted">Asking your accounts...</p>;
  const people = (s: Service) => v.profiles.filter((p) => p.service === s), who = (p: Connectors["profiles"][number]) => p.who || p.name;
  return (
    <div>
      <div className="hub-bar">
        <p className="muted">Your accounts, and which project uses which. X-RAY reads the project's own files to choose, and never changes who is signed in on this computer.</p>
        <button className="btn small" disabled={busy} onClick={() => load(true)}>{busy ? "Checking..." : "Check again"}</button>
      </div>

      <h3>Projects</h3>
      {!v.projects.length && <p className="muted">Add a folder in Settings to see its accounts here.</p>}
      <ul className="conn-projects">{v.projects.map((p) => (
        <li key={p.folder}><div><strong>{last(p.folder)}</strong><span className="mono muted">{p.folder}</span></div>
          <div className="conn-uses">{!p.uses.length && <span className="muted">No online service found in this project.</span>}
            {p.uses.map((u) => <label key={u.service} data-open={(!u.profile && u.why !== "unused") || undefined}><Mark s={u.service} /><span><b>{u.found || SERVICES.find((s) => s.id === u.service)!.name}</b>
              <select aria-label={`${SERVICES.find((s) => s.id === u.service)!.name} account for ${last(p.folder)}`} value={u.why === "picked" ? u.profile ?? "" : u.why === "unused" ? "-" : ""} onChange={(e) => void pick(p.folder, u.service, e.target.value)}>
                <option value="">{u.profile && u.why !== "picked" ? `${who(v.profiles.find((x) => x.id === u.profile)!)} (automatic)` : u.why === "ambiguous" ? "Several fit: choose one" : u.why === "picked" || u.why === "unused" ? "Choose automatically" : "No matching account"}</option>
                <option value="-">Use no account</option>
                {people(u.service).map((x) => <option key={x.id} value={x.id}>{who(x)}</option>)}</select></span></label>)}
          </div></li>))}</ul>

      <h3>Accounts</h3>
      <div className="conn-services">{SERVICES.map((s) => (
        <section key={s.id}><header><Mark s={s.id} size={24} /><b>{s.name}</b><button className="btn small" aria-expanded={adding === s.id} onClick={() => setAdding(adding === s.id ? null : s.id)}>{adding === s.id ? "Close" : "Add"}</button></header>
          {people(s.id).map((p) => <div key={p.id} className="conn-person"><span className={"dot " + (p.signedIn ? "live" : "")} /><div><b>{who(p)}</b><small>{p.signedIn ? (p.usedBy.length ? `Used by ${p.usedBy.map(last).join(", ")}` : "Connected") : p.problem || (p.signedIn === false ? "Not signed in" : "Not checked")}{p.who && p.name !== p.who ? `. ${p.name}` : ""}</small></div>
            {!p.id.startsWith("gh-") && p.kind !== "own" && <button className="btn ghost small" onClick={() => void api.connectorRemove(p.id).then((ok) => { if (ok) load(true); })}>Remove</button>}</div>)}
          {!people(s.id).length && adding !== s.id && <p className="muted">No account yet. {s.hint}</p>}
          {adding === s.id && <Add s={s} safe={v.safe} canSignIn={s.id === "github" ? v.tools.gh : s.id === "vercel" ? v.tools.vercel : false} onSignIn={(name) => void open(api.connectorAdd({ service: s.id, name }))} onToken={async (name, token) => { try { await api.connectorAdd({ service: s.id, name, token }); setAdding(null); load(true); } catch (e) { say(plain(e)); } }} />}
        </section>))}</div>
      <p className="muted">Tokens are stored encrypted by {navigator.userAgent.includes("Mac") ? "the Mac's keychain" : "Windows"}. They reach a build only when you allow it to push and deploy, and the AI in that terminal could then read them. Give each token no more rights than it needs.</p>

      <h3>Browser</h3>
      <div className="conn-browser"><div><b>Hutch</b><p className="muted">A separate Chrome that Claude Code and Codex can use during a build, with a profile of its own, so your tabs and sign-ins stay out of it. You sign in to a site once and the profile remembers it. Pages that ask for a password, a code or a CAPTCHA are handed to you.</p></div>
        {v.browser ? <span className="badge ok">Ready</span> : <button className="btn" onClick={() => void open(api.browserInstall())}>Install</button>}</div>
      <p className="muted">Hutch is a separate open-source project by Abdur Rahman (MIT license). Turn it on for a build under Build, How.</p>
    </div>
  );
}

function Add({ s, safe, canSignIn, onSignIn, onToken }: { s: (typeof SERVICES)[number]; safe: boolean; canSignIn: boolean; onSignIn: (name: string) => void; onToken: (name: string, token: string) => void }) {
  const [name, setName] = useState(""), [token, setToken] = useState("");
  return (
    <form className="conn-add" onSubmit={(e) => { e.preventDefault(); const t = token.trim(); setToken(""); onToken(name.trim(), t); }}>
      {canSignIn && s.id === "github" && <><button type="button" className="btn small primary" onClick={() => onSignIn("GitHub")}>Sign in with GitHub</button><p className="muted">It opens a terminal. GitHub's own tool then also uses this account by default outside X-RAY.</p></>}
      <input aria-label="Name for this account" placeholder="Name, such as Work" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      {canSignIn && s.id === "vercel" && <button type="button" className="btn small primary" disabled={!name.trim()} onClick={() => onSignIn(name.trim())}>Sign in with Vercel</button>}
      <input aria-label="Token" type="password" autoComplete="off" placeholder="Token" value={token} onChange={(e) => setToken(e.target.value)} disabled={!safe} />
      <div className="actions"><button className="btn small" disabled={!name.trim() || !token.trim()}>Save token</button><button type="button" className="btn ghost small" onClick={() => void api.openExternal(s.tokens)}>Make a token</button></div>
      {!safe && <p className="muted">This computer cannot store tokens safely, so only signing in works.</p>}
    </form>
  );
}
