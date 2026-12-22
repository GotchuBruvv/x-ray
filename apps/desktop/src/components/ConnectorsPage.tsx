import { Social } from "./Social";
import { LinkIcon } from "./LinkIcon";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import { BrowserCard } from "./BrowserCard";
import { Guide } from "./Guide";
import { useEffect, useState } from "react";
import type { Service } from "@xray/engine";
import { api, embedded, hasBridge, type AppState, type Connectors } from "../lib/api";
import { SERVICE_ICON } from "../lib/serviceIcons";
import { McpTab } from "./hub/McpTab";
import { ProvidersTab } from "./hub/ProvidersTab";
import { ProfilesTab } from "./hub/ProfilesTab";
import { ProjectBrowser } from "./ProjectBrowser";
import { MarketTab } from "./hub/MarketTab";

type ConnTab = "guide" | "accounts" | "mcp" | "providers" | "profiles" | "marketplace";
const CONN_TABS: [ConnTab, string][] = [
  ["accounts", "Accounts"],
  ["guide", "Automatic setup"],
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

type FeedbackTone = "ok" | "err" | "info";
function ConnFeedback({ tone, text, onDismiss }: { tone: FeedbackTone; text: string; onDismiss?: () => void }) {
  return (
    <div className={"feedback-bar " + tone} role={tone === "err" ? "alert" : "status"}>
      <span>{text}</span>
      {onDismiss && <button type="button" className="feedback-close" aria-label="Dismiss message" onClick={onDismiss}>×</button>}
    </div>
  );
}

/** Connectors hub: Accounts, MCP servers, AI providers, Browser profiles, and Marketplace. */
export function ConnectorsPage({ say, onTerminal, first = "accounts", only, app, onAuto }: { /** one of the four parts on a page of its own */ only?: "accounts" | "auto" | "profiles" | "hutch"; app?: AppState | null; onAuto?: () => void; say: (m: string) => void; onTerminal: () => void; /** the section that is open at first */ first?: "accounts" | "guide" }) {
  const [enabled, setEnabled] = useState(false);
  const [tab, setTab] = useState<ConnTab>(first);

  if (only) return (
    <div className="view connectors">
      {only === "accounts" && <Accounts say={say} onTerminal={onTerminal} onAuto={() => onAuto?.()} />}
      {only === "auto" && <><h2>Automatic setup</h2><Guide enabled={enabled} onChange={setEnabled} /></>}
      {only === "profiles" && <><h2>Browser profiles</h2><ProfilesTab say={say} /></>}
      {only === "hutch" && <>
        <h2>Browser automation</h2>
        <p className="lede">Builds use Hutch, a separate Chrome with its own profiles, for work on websites. The browser extension shows on the map which pages your AI opens in your own browser.</p>
        <div className="card"><HutchSetupStep interactive on={enabled} onChange={setEnabled} /></div>
        <BrowserCard enabled={app?.settings.browserEnabled ?? false} status={app?.collectors.find(c => c.id === "browser")} />
      </>}
    </div>
  );
  const tabs = CONN_TABS;
  const onTabKey = (e: React.KeyboardEvent, idx: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = tabs[next][0];
    setTab(id);
    window.setTimeout(() => document.getElementById(`conn-tab-${id}`)?.focus(), 0);
  };

  return (
    <div className="view connectors">
      <div className="pc-head"><h2>Connectors</h2></div>
      <p className="lede">Manage service accounts, MCP servers, AI provider keys, browser profiles, and directory apps in one place.</p>
      <div className="hub-tabs" role="tablist" aria-label="Connector sections">
        {tabs.map(([id, label], idx) => (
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
            <span style={{display:"inline-flex",alignItems:"center",gap:7}}><LinkIcon name={id} />{label}</span>
          </button>
        ))}
      </div>

      <div id="conn-panel-accounts" role="tabpanel" aria-labelledby="conn-tab-accounts" hidden={tab !== "accounts"} className="hub-tabpanel">
        {tab === "accounts" && <AccountsTab say={say} onTerminal={onTerminal} onAuto={() => setTab("guide")} />}
      </div>
      <div id="conn-panel-guide" role="tabpanel" aria-labelledby="conn-tab-guide" hidden={tab !== "guide"} className="hub-tabpanel">
        {tab === "guide" && (hasBridge ? <Guide enabled={enabled} onChange={setEnabled} /> :
          <p className="muted">Open the X-RAY desktop app to connect your accounts automatically.</p>)}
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

/** All accounts: those that bots use for the person, and those that projects are built and put online with. */
function Accounts(p: { say: (m: string) => void; onTerminal: () => void; onAuto: () => void }) {
  const [part, show] = useState<"apps" | "work">(embedded ? "apps" : "work");
  return <><h2>Accounts</h2>
    {embedded && <div className="seg accounts-parts" role="group" aria-label="Which accounts"><button type="button" aria-pressed={part === "apps"} onClick={() => show("apps")}>Apps and mail</button><button type="button" aria-pressed={part === "work"} onClick={() => show("work")}>For projects</button></div>}
    {part === "apps" ? <Social /> : <><p className="lede">GitHub, Vercel, Cloudflare, Supabase and Hostinger, and which project uses which.</p><AccountsTab {...p} />
      {embedded && <details className="more-options"><summary>Options</summary><div className="actions">{([["auto", "Automatic setup"], ["profiles", "Browser profiles"], ["hutch", "Browser automation"]] as const).map(([id, name]) => <button key={id} type="button" className="btn small" onClick={() => void api.hostPage(id)}>{name}</button>)}</div></details>}</>}
  </>;
}

/** Every account in one place, and which project uses which. */
function AccountsTab({ say, onTerminal, onAuto }: { say: (m: string) => void; onTerminal: () => void; onAuto: () => void }) {
  const [v, setV] = useState<Connectors | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [adding, setAdding] = useState<Service | null>(null);
  const [addErr, setAddErr] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [feedback, setFeedback] = useState<{ tone: FeedbackTone; text: string } | null>(null);

  const report = (text: string, tone: FeedbackTone = "err") => {
    setFeedback({ tone, text });
    say(text);
  };

  const load = (again = false) => {
    setBusy(true);
    void api.connectors(again)
      .then((next) => { setV(next); setLoadErr(""); })
      .catch((e) => {
        const msg = plain(e);
        setLoadErr(msg);
        say(msg);
      })
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    if (!hasBridge) return;
    load();
    const back = () => load(true);
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, []);

  const pick = async (folder: string, service: Service, id: string) => {
    const key = `pick:${folder}:${service}`;
    const serviceName = SERVICES.find((s) => s.id === service)?.name ?? service;
    setSavingKey(key);
    setFeedback(null);
    try {
      await api.connectorPick({ folder, service, id: id || null });
      report(
        id === "-"
          ? `Disabled ${serviceName} account for ${last(folder)}.`
          : id
            ? `Saved ${serviceName} account selection for ${last(folder)}.`
            : `Reset ${serviceName} selection for ${last(folder)} to automatic.`,
        "ok",
      );
      load();
    } catch (e) {
      report(plain(e), "err");
    } finally {
      setSavingKey(null);
    }
  };

  const remove = async (id: string, label: string) => {
    setSavingKey(`rm:${id}`);
    setFeedback(null);
    try {
      const ok = await api.connectorRemove(id);
      if (ok) {
        report(`Removed ${label}.`, "ok");
        load(true);
      } else {
        report(`Could not remove ${label}.`, "err");
      }
    } catch (e) {
      report(plain(e), "err");
    } finally {
      setSavingKey(null);
    }
  };

  const open = async (work: Promise<string | null>, key: string) => {
    setSavingKey(key);
    setFeedback(null);
    try {
      if (await work) onTerminal();
    } catch (e) {
      report(plain(e), "err");
    } finally {
      setSavingKey(null);
    }
  };

  if (!hasBridge) return <p className="hub-panel muted">Open the X-RAY desktop app to check and manage service accounts.</p>;
  if (!v && loadErr) {
    return (
      <div className="hub-panel">
        <ConnFeedback tone="err" text={`Could not load accounts: ${loadErr}`} />
        <div className="actions">
          <button type="button" className="btn small" disabled={busy} onClick={() => load(true)}>{busy ? "Retrying..." : "Retry"}</button>
        </div>
      </div>
    );
  }
  if (!v) return <p className="muted" role="status">Asking your accounts...</p>;

  const people = (s: Service) => v.profiles.filter((p) => p.service === s);
  const who = (p: Connectors["profiles"][number]) => p.who || p.name;
  const connectedCount = v.profiles.filter((p) => p.signedIn).length;
  const openChoices = v.projects.reduce((sum, p) => sum + p.uses.filter((u) => !u.profile && u.why !== "unused").length, 0);

  return (
    <div className="hub-panel">
      <div className="hub-bar">
        <p className="muted">Your accounts, and which project uses which. X-RAY reads the project's own files to choose, and never changes who is signed in on this computer.</p>
        <div className="actions">
          {SERVICES.some((x) => !v.profiles.some((p) => p.service === x.id && p.signedIn)) && <button type="button" className="btn small primary" onClick={onAuto}>Connect automatically</button>}
          <button type="button" className="btn small" disabled={busy} onClick={() => load(true)}>{busy ? "Checking..." : "Check again"}</button>
        </div>
      </div>

      {loadErr && <ConnFeedback tone="err" text={`Refresh failed: ${loadErr}`} onDismiss={() => setLoadErr("")} />}
      {feedback && <ConnFeedback tone={feedback.tone} text={feedback.text} onDismiss={() => setFeedback(null)} />}

      <div className="conn-summary" role="list" aria-label="Account summary">
        <div className="stat" role="listitem"><div className="v">{v.projects.length}</div><div className="l">{v.projects.length === 1 ? "Project" : "Projects"}</div></div>
        <div className="stat" role="listitem"><div className="v">{connectedCount}</div><div className="l">Connected {connectedCount === 1 ? "account" : "accounts"}</div></div>
        <div className="stat" role="listitem"><div className="v" style={openChoices > 0 ? { color: "var(--warn)" } : undefined}>{openChoices}</div><div className="l">{openChoices === 1 ? "Needs selection" : "Need selection"}</div></div>
      </div>

      <section className="conn-section" aria-labelledby="conn-h-projects">
        <div className="conn-sec-head">
          <h3 id="conn-h-projects">Projects</h3>
          <span className="badge">{v.projects.length}</span>
        </div>
        {!v.projects.length && <p className="muted">Add a folder in Settings to see its accounts here.</p>}
        {v.projects.length > 0 && (
          <ul className="conn-projects">
            {v.projects.map((p) => (
              <li key={p.folder}>
                <div className="conn-proj-meta">
                  <strong>{last(p.folder)}</strong>
                  <span className="mono muted">{p.folder}</span>
                  <ProjectBrowser folder={p.folder} onChange={() => load()} onError={(text) => setFeedback({ tone: "err", text })} />
                </div>
                <div className="conn-uses">
                  {!p.uses.length && <span className="muted">No online service found in this project.</span>}
                  {p.uses.map((u) => {
                    const svc = SERVICES.find((s) => s.id === u.service)!;
                    const needsChoice = !u.profile && u.why !== "unused";
                    const pickKey = `pick:${p.folder}:${u.service}`;
                    const statusLabel = needsChoice ? "Needs selection" : u.why === "unused" ? "Disabled" : u.why === "picked" ? "Manual" : "Automatic";
                    return (
                      <div key={u.service} className="conn-use-item" data-open={needsChoice || undefined}>
                        <div className="conn-use-head">
                          <Mark s={u.service} size={18} />
                          <b>{u.found || svc.name}</b>
                          <span className={"badge " + (needsChoice ? "limited" : u.why === "unused" ? "" : "ok")}>{statusLabel}</span>
                        </div>
                        <select
                          aria-label={`${svc.name} account for ${last(p.folder)}`}
                          disabled={savingKey === pickKey}
                          value={u.why === "picked" ? u.profile ?? "" : u.why === "unused" ? "-" : ""}
                          onChange={(e) => void pick(p.folder, u.service, e.target.value)}
                        >
                          <option value="">
                            {u.profile && u.why !== "picked"
                              ? `${who(v.profiles.find((x) => x.id === u.profile)!)} (automatic)`
                              : u.why === "ambiguous"
                                ? "Several fit: choose one"
                                : u.why === "picked" || u.why === "unused"
                                  ? "Choose automatically"
                                  : "No matching account"}
                          </option>
                          <option value="-">Use no account</option>
                          {people(u.service).map((x) => <option key={x.id} value={x.id}>{who(x)}</option>)}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="conn-section" aria-labelledby="conn-h-accounts">
        <div className="conn-sec-head">
          <h3 id="conn-h-accounts">Accounts</h3>
          <span className="badge">{v.profiles.length}</span>
        </div>
        <div className="conn-services">
          {SERVICES.map((s) => {
            const list = people(s.id);
            const isOpen = adding === s.id;
            return (
              <section key={s.id} className="conn-service-card">
                <header>
                  <Mark s={s.id} size={22} />
                  <b>{s.name}</b>
                  {list.length > 0 && <span className="badge">{list.length}</span>}
                  <button
                    type="button"
                    className="btn small"
                    aria-expanded={isOpen}
                    onClick={() => { setAddErr(""); setAdding(isOpen ? null : s.id); }}
                  >
                    {isOpen ? "Close" : "Add"}
                  </button>
                </header>
                {list.map((p) => (
                  <div key={p.id} className="conn-person">
                    <span className={"dot " + (p.signedIn ? "live" : "")} aria-hidden="true" />
                    <div>
                      <b>{who(p)}</b>
                      <small>
                        {p.signedIn
                          ? (p.usedBy.length ? `Used by ${p.usedBy.map(last).join(", ")}` : "Connected")
                          : p.problem || (p.signedIn === false ? "Not signed in" : "Not checked")}
                        {p.who && p.name !== p.who ? `. ${p.name}` : ""}
                      </small>
                    </div>
                    {!p.id.startsWith("gh-") && p.kind !== "own" && (
                      <button
                        type="button"
                        className="btn ghost small danger"
                        disabled={savingKey === `rm:${p.id}`}
                        onClick={() => void remove(p.id, who(p))}
                      >
                        {savingKey === `rm:${p.id}` ? "Removing..." : "Remove"}
                      </button>
                    )}
                  </div>
                ))}
                {!list.length && !isOpen && <p className="muted conn-service-hint">No account yet. {s.hint}</p>}
                {isOpen && (
                  <Add
                    s={s}
                    safe={v.safe}
                    busy={savingKey === `add:${s.id}`}
                    error={addErr}
                    onCancel={() => { setAddErr(""); setAdding(null); }}
                    canSignIn={s.id === "github" ? v.tools.gh : s.id === "vercel" ? v.tools.vercel : false}
                    onSignIn={(name) => void open(api.connectorAdd({ service: s.id, name }), `add:${s.id}`)}
                    onToken={async (name, token) => {
                      setSavingKey(`add:${s.id}`);
                      setAddErr("");
                      try {
                        await api.connectorAdd({ service: s.id, name, token });
                        setAdding(null);
                        report(`Saved ${s.name} token for ${name}.`, "ok");
                        load(true);
                      } catch (e) {
                        const msg = plain(e);
                        setAddErr(msg);
                        say(msg);
                      } finally {
                        setSavingKey(null);
                      }
                    }}
                  />
                )}
              </section>
            );
          })}
        </div>
        <p className="muted conn-foot-note">Tokens are stored encrypted by {navigator.userAgent.includes("Mac") ? "the Mac's keychain" : "Windows"}. They reach a build only when you allow it to push and deploy, and the AI in that terminal could then read them. Give each token no more rights than it needs.</p>
      </section>

      {!embedded && <section className="conn-section" aria-labelledby="conn-h-browser">
        <div className="conn-sec-head">
          <h3 id="conn-h-browser">Browser</h3>
          <span className={"badge " + (v.browser ? "ok" : "")}>{v.browser ? "Ready" : "Not installed"}</span>
        </div>
        <div className="conn-browser">
          <div>
            <b>Hutch</b>
            <p className="muted">A separate Chrome that Claude Code and Codex can use during a build, with a profile of its own, so your tabs and sign-ins stay out of it. You sign in to a site once and the profile remembers it. Pages that ask for a password, a code or a CAPTCHA are handed to you.</p>
          </div>
          {v.browser
            ? <span className="badge ok">Ready</span>
            : <button type="button" className="btn small primary" disabled={savingKey === "hutch"} onClick={() => void open(api.browserInstall(), "hutch")}>{savingKey === "hutch" ? "Starting..." : "Install"}</button>}
        </div>
        <p className="muted conn-foot-note">Hutch is a separate open-source project by Abdur Rahman (MIT license). Turn it on for a build under Build, How.</p>
      </section>}
    </div>
  );
}

function Add({ s, safe, busy, error, canSignIn, onCancel, onSignIn, onToken }: {
  s: (typeof SERVICES)[number];
  safe: boolean;
  busy: boolean;
  error: string;
  canSignIn: boolean;
  onCancel: () => void;
  onSignIn: (name: string) => void;
  onToken: (name: string, token: string) => void;
}) {
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const nameId = `conn-add-name-${s.id}`;
  const tokId = `conn-add-token-${s.id}`;
  return (
    <form
      className="conn-add"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !token.trim() || busy || !safe) return;
        const t = token.trim();
        setToken("");
        onToken(name.trim(), t);
      }}
    >
      {canSignIn && s.id === "github" && (
        <div className="conn-add-sso">
          <button type="button" className="btn small primary" disabled={busy} onClick={() => onSignIn("GitHub")}>Sign in with GitHub</button>
          <p className="muted">Opens a terminal. GitHub's own tool then also uses this account by default outside X-RAY.</p>
        </div>
      )}
      <label className="conn-add-field" htmlFor={nameId}>
        <span>Account name</span>
        <input id={nameId} placeholder="Work, Personal, etc." value={name} maxLength={40} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </label>
      {canSignIn && s.id === "vercel" && (
        <button type="button" className="btn small primary" disabled={!name.trim() || busy} onClick={() => onSignIn(name.trim())}>Sign in with Vercel</button>
      )}
      <label className="conn-add-field" htmlFor={tokId}>
        <span>Access token</span>
        <input id={tokId} type="password" autoComplete="off" placeholder="Paste token" value={token} onChange={(e) => setToken(e.target.value)} disabled={!safe || busy} />
      </label>
      {error && <ConnFeedback tone="err" text={error} />}
      <div className="actions">
        <button type="submit" className="btn small primary" disabled={!safe || busy || !name.trim() || !token.trim()}>{busy ? "Saving..." : "Save token"}</button>
        <button type="button" className="btn ghost small" onClick={() => void api.openExternal(s.tokens)}>Make a token</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
      {!safe && <p className="muted">This computer cannot store tokens safely, so only signing in works.</p>}
    </form>
  );
}
