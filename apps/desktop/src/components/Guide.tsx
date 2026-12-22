import { useEffect, useMemo, useState } from "react";
import type { Service, SetupLine, SetupState } from "@xray/engine";
import { api, type Account, type Connectors } from "../lib/api";
import { getHub, plainErr, type BrowserProfile } from "../lib/hub";
import { SERVICE_ICON } from "../lib/serviceIcons";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import "./guide.css";

const NAMES: Record<Service, string> = { github: "GitHub", vercel: "Vercel", supabase: "Supabase", cloudflare: "Cloudflare", hostinger: "Hostinger" };
const ALL = Object.keys(NAMES) as Service[];
const SAYS: Record<SetupLine["state"], string> = { waiting: "Waiting", looking: "Looking", browser: "Working", mail: "Reading mail", you: "Needs you", checking: "Checking", done: "Connected", failed: "Not connected" };
const SHARED = "x-ray", PREF = "setup.choices.v3";
type Way = "hutch" | "chrome" | "hand";
const fresh = () => { try { return !localStorage.getItem(PREF); } catch { return true; } };
const WAYS: [Way, string, string][] = [
  ["hutch", "Separate Chrome (Hutch)", "All profiles side by side. You sign in once in each window, and X-RAY remembers it. The assistant never sees a token."],
  ["chrome", "My own Chrome, with Claude", "Uses your real Chrome profile, where you are signed in already. X-RAY adds the Claude extension when it is missing. Claude sees the page, also the new token."],
  ["hand", "My own Chrome, by hand", "Opens the right page in your real Chrome profile. You make the token and copy it, and X-RAY stores it."],
];
interface Choices { agent: string; model: string; profiles: string[]; way: Way; find: boolean; mail: boolean; skip: Service[] }
function saved(): Choices {
  const c: Choices = { agent: "", model: "", profiles: [], way: "hutch", find: true, mail: false, skip: ["hostinger"] };
  try {
    const o = JSON.parse(localStorage.getItem(PREF) ?? "{}");
    for (const k of ["agent", "model"] as const) if (typeof o[k] === "string" && o[k].length <= 120) c[k] = o[k];
    for (const k of ["find", "mail"] as const) if (typeof o[k] === "boolean") c[k] = o[k];
    if (WAYS.some(([w]) => w === o.way)) c.way = o.way;
    if (Array.isArray(o.profiles)) c.profiles = o.profiles.filter((x: unknown) => typeof x === "string").slice(0, 30);
    if (Array.isArray(o.skip)) c.skip = ALL.filter(s => o.skip.includes(s));
  } catch { /* start with the usual choices */ }
  return c;
}

/** Gives every chosen browser profile accounts of its own. The work itself happens in the main process and goes on when this page is left. */
export function Guide({ enabled, onChange }: { enabled: boolean; onChange: (on: boolean) => void }) {
  const [c, setC] = useState(saved);
  const [agents, setAgents] = useState<Account[] | null>(null);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [profiles, setProfiles] = useState<BrowserProfile[] | null>(null);
  const [view, setView] = useState<Connectors>();
  const [setup, setSetup] = useState<SetupState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = (patch: Partial<Choices>) => setC(old => {
    const next = { ...old, ...patch };
    try { localStorage.setItem(PREF, JSON.stringify(next)); } catch { /* only this time then */ }
    return next;
  });

  const accounts = (again = false) => api.connectors(again).then(setView).catch(e => setError(plainErr(e)));
  useEffect(() => {
    let alive = true;
    const progress = () => void api.setupGuide("state").then(s => { if (alive) setSetup(s); }).catch(() => {});
    const found = () => void (getHub()?.profiles() ?? Promise.reject()).then(p => { if (!alive) return; setProfiles(p.profiles); const own = p.profiles.filter(x => x.browser === "chrome"), first = own.find(x => x.linked) ?? own[0]; if (fresh() && first) setC(old => ({ ...old, profiles: [first.id] })); }).catch(() => { if (alive) setProfiles([]); });
    progress(); found(); void accounts();
    void api.buildAgents().then(rows => { if (alive) { if (fresh() && rows.some(a => a.id === "claude-code" && a.found && a.signedIn !== false)) setC(old => ({ ...old, way: "chrome" })); setAgents(rows.filter(a => a.found && a.signedIn !== false && ["claude-code", "codex"].includes(a.id))); } }).catch(() => { if (alive) setAgents([]); });
    const off = getHub()?.onChange(progress);
    return () => { alive = false; off?.(); };
  }, []);
  const running = !!setup?.running, count = setup?.lines.filter(l => l.state === "done").length ?? 0;
  useEffect(() => { if (setup && !running || count) void accounts(); }, [running, count]);

  const agent = agents?.some(a => a.id === c.agent) ? c.agent : agents?.[0]?.id ?? "";
  useEffect(() => {
    let alive = true;
    setModels([]);
    if (agent) void api.buildModels(agent).then(rows => { if (alive) setModels(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [agent]);

  const chosen = useMemo(() => c.profiles.filter(id => profiles?.some(p => p.id === id)), [c.profiles, profiles]);
  /** Without a chosen profile there is one set of accounts for everything. */
  const rows = chosen.length ? chosen : [SHARED];
  const nameOf = (id: string) => id === SHARED ? "This computer" : profiles?.find(p => p.id === id)?.name ?? id;
  const mailOf = (id: string) => profiles?.find(p => p.id === id)?.account ?? "";
  const who = (profile: string, s: Service) => { const p = view?.profiles.find(x => x.service === s && x.signedIn && (profile === SHARED || x.browser === profile)); return p ? p.who || p.name : ""; };
  const wanted = ALL.filter(s => !c.skip.includes(s));
  const open = rows.flatMap(p => wanted.filter(s => !who(p, s)).map(s => [p, s] as const));
  const way = rows[0] === SHARED ? "hutch" : c.way;

  const start = async (list: string[], services: Service[], how: Way = way) => {
    setBusy(true); setError("");
    try {
      const fresh = list.filter(id => id !== SHARED && !profiles?.find(p => p.id === id)?.linked);
      if (fresh.length) setProfiles(await getHub()!.profilesLink(fresh));
      setSetup(await api.setupGuide("start", { agent: agent || "claude-code", model: models.some(m => m.id === c.model) ? c.model : "", services, profiles: list, way: how, find: c.find, mail: c.mail }));
    } catch (e) { setError(plainErr(e)); }
    finally { setBusy(false); }
  };
  const stop = async () => { setBusy(true); try { setSetup(await api.setupGuide("cancel")); } catch (e) { setError(plainErr(e)); } finally { setBusy(false); } };

  const needsAgent = way !== "hand" && !agent, noClaude = way === "chrome" && !agents?.some(a => a.id === "claude-code");
  const why = running ? "" : !view || !profiles ? "Checking your accounts." : !wanted.length ? "Choose at least one service." : !open.length ? "Everything is connected." : way !== "hand" && !agents ? "Looking for your assistants." : noClaude ? "This way needs Claude Code. Sign in to it first, or choose another way." : needsAgent ? "Sign in to Claude Code or Codex first, or make the tokens by hand." : "";
  const yours = setup?.lines.filter(l => running && l.state === "you") ?? [];
  const connected = rows.reduce((n, p) => n + wanted.filter(s => who(p, s)).length, 0), total = rows.length * wanted.length;

  return <section className="setup-guide" aria-label="Automatic account setup">
    <header className="guide-head">
      <div><b>Accounts for each browser profile</b>
        <p className="muted">Choose the profiles you work with. Each one gets its own GitHub, Vercel, Supabase and Cloudflare account. A project then pushes and deploys with the accounts of its profile, also while others build at the same time.</p></div>
      <span className={"badge " + (view && total && connected === total ? "ok" : "")}>{view ? `${connected} of ${total} connected` : "Checking"}</span>
    </header>

    <fieldset className="guide-options" disabled={running || busy}>
      <legend>1. Browser profiles</legend>
      <div className="guide-profiles">
        {!profiles && <span className="muted">Looking for browser profiles...</span>}
        {profiles?.map(p => { const on = c.profiles.includes(p.id); return <label key={p.id} data-on={on || undefined}>
          <input type="checkbox" className="sr-only" checked={on} onChange={() => change({ profiles: on ? c.profiles.filter(x => x !== p.id) : [...c.profiles, p.id] })} />
          <span className={"check " + (on ? "on" : "")} aria-hidden="true" /><span><b>{p.name}</b><small className="muted">{p.account || p.browser}</small></span></label>; })}
        {profiles && !profiles.length && <span className="muted">No Chrome, Edge or Brave profiles were found. X-RAY uses one set of accounts for everything.</span>}
      </div>
      {!!profiles?.length && !chosen.length && <p className="muted guide-small">None chosen: X-RAY uses one set of accounts for everything on this computer.</p>}
    </fieldset>

    <div className="guide-table" role="table" aria-label="Accounts">
      <div role="row" className="guide-tr guide-th"><span role="columnheader">2. Accounts</span>
        {ALL.map(s => { const on = !c.skip.includes(s); return <label role="columnheader" key={s} data-on={on || undefined} title={on ? `Leave out ${NAMES[s]}` : `Set up ${NAMES[s]}`}>
          <input type="checkbox" className="sr-only" aria-label={`Set up ${NAMES[s]}`} checked={on} disabled={running} onChange={() => change({ skip: on ? [...c.skip, s] : c.skip.filter(x => x !== s) })} />
          <span className={"check " + (on ? "on" : "")} aria-hidden="true" /><svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={SERVICE_ICON[s]} /></svg><span>{NAMES[s]}</span></label>; })}
      </div>
      {rows.map(p => <div role="row" className="guide-tr" key={p}>
        <span role="rowheader"><b>{nameOf(p)}</b><small className="muted">{mailOf(p)}</small></span>
        {ALL.map(s => {
          const line = setup?.lines.find(l => l.service === s && l.profile === p), name = who(p, s), live = running && line && line.state !== "done", off = c.skip.includes(s);
          const state = name ? "done" : live ? line.state : line?.state === "failed" && !off ? "failed" : "none";
          return <div role="cell" key={s} data-state={off && !name ? "off" : state} title={live || state === "failed" ? line?.note : undefined}>
            <b className="guide-svc">{NAMES[s]}</b>
            {name ? <span className="guide-who">{name}</span> : off ? <span className="muted">Left out</span> : <span>{state === "none" ? view ? "Not connected" : "Checking" : SAYS[state as SetupLine["state"]]}</span>}
            {!name && !off && !running && p !== SHARED && <button type="button" className="btn ghost small" disabled={busy} onClick={() => void start([p], [s], "hand")}>By hand</button>}
          </div>;
        })}
      </div>)}
    </div>
    {!running && setup?.lines.some(l => l.state === "failed") && <ul className="guide-failed">{setup.lines.filter(l => l.state === "failed" && !who(l.profile, l.service)).map(l => <li key={l.profile + l.service}><b>{nameOf(l.profile)}, {NAMES[l.service]}:</b> {l.note} <button className="btn ghost small" disabled={busy} onClick={() => void start([l.profile], [l.service])}>Try again</button></li>)}</ul>}

    <details className="more-options"><summary>Options</summary><fieldset className="guide-options" disabled={running || busy}>
      <legend>How</legend>
      {rows[0] !== SHARED && <div className="guide-ways" role="radiogroup" aria-label="How accounts are connected">{WAYS.map(([id, name, text]) => <label key={id} data-on={way === id || undefined}><input type="radio" name="way" className="sr-only" checked={way === id} onChange={() => change({ way: id })} /><b>{name}</b><span className="muted">{text}</span></label>)}</div>}
      {way !== "hand" && <div className="guide-fields">
        <label className="field"><span>Assistant</span><select className="btn" value={way === "chrome" ? "claude-code" : agent} disabled={way === "chrome"} onChange={e => change({ agent: e.target.value, model: "" })}>
          {!agents?.length && <option value="">{agents ? "None signed in" : "Looking..."}</option>}
          {agents?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="field"><span>Model</span><select className="btn" value={models.some(m => m.id === c.model) ? c.model : ""} onChange={e => change({ model: e.target.value })}>
          <option value="">Its usual model</option>{models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      </div>}
      {rows[0] === SHARED && <Switch on={c.find} set={find => change({ find })} name="Use tokens that are on this computer" text="Looks in the environment and in the .env files of your watched folders, only for the names these five services use. A token goes only to its own service, to check it." />}
      {way === "hutch" && <Switch on={c.mail} set={mail => change({ mail })} name="Read sign-in codes from my Gmail" text="When a service sends a code by mail, X-RAY opens Gmail in the same Chrome, reads the newest mail from that service and types the code. Sign in to Gmail there once." />}
    </fieldset>

    {way === "hutch" && <HutchSetupStep interactive on={enabled} onChange={onChange} />}
    </details>

    <p className="muted guide-small">Passwords, passkeys, CAPTCHAs and codes from an app or by text message always stay with you. X-RAY waits and goes on by itself. Tokens are made for 90 days where the service allows it, and stored encrypted on this computer.</p>
    {yours.length > 0 && <div className="callout warn" role="status"><b>Your turn.</b>{yours.map(l => <p key={l.profile + l.service}>{nameOf(l.profile)}: {l.note}</p>)}</div>}
    {(error || (!running && setup?.note)) && <div className="callout err" role="alert">{error || setup!.note}</div>}
    <div className="actions guide-actions">
      {running ? <button type="button" className="btn" disabled={busy} onClick={() => void stop()}>{busy ? "Stopping..." : "Stop"}</button>
        : <button type="button" className="btn primary" disabled={busy || !!why} onClick={() => void start(rows, wanted)}>{open.length ? `Connect ${open.length} ${open.length === 1 ? "account" : "accounts"}` : "Connect accounts"}</button>}
      <button type="button" className="btn ghost" disabled={running || busy} onClick={() => { setBusy(true); void accounts(true).finally(() => setBusy(false)); }}>Check again</button>
      <span className="muted" role="status">{running ? "Working in the background. You can leave this page." : why}</span>
    </div>
  </section>;
}

function Switch({ on, set, name, text }: { on: boolean; set: (on: boolean) => void; name: string; text: string }) {
  return <div className="auto-row"><button type="button" className="switch" role="switch" aria-checked={on} aria-label={name} onClick={() => set(!on)}><i /></button><div><b>{name}</b><p className="muted">{text}</p></div></div>;
}
