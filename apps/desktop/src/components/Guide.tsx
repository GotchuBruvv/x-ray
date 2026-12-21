import { useEffect, useState } from "react";
import type { Service, SetupLine, SetupState } from "@xray/engine";
import { api, type Account, type Connectors } from "../lib/api";
import { getHub, plainErr, type BrowserProfile } from "../lib/hub";
import { SERVICE_ICON } from "../lib/serviceIcons";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import "./guide.css";

const NAMES: Record<Service, string> = { github: "GitHub", vercel: "Vercel", cloudflare: "Cloudflare", supabase: "Supabase", hostinger: "Hostinger" };
const ALL = Object.keys(NAMES) as Service[];
const SAYS: Record<SetupLine["state"], string> = { waiting: "Waiting", looking: "Looking", browser: "Working", mail: "Reading mail", you: "Needs you", checking: "Checking", done: "Connected", failed: "Not connected" };
const PREF = "setup.choices.v2";
interface Choices { agent: string; model: string; session: string; find: boolean; mail: boolean; skip: Service[] }
function saved(): Choices {
  const c = { agent: "", model: "", session: "x-ray", find: true, mail: false, skip: [] as Service[] };
  try {
    const o = JSON.parse(localStorage.getItem(PREF) ?? "{}");
    for (const k of ["agent", "model", "session"] as const) if (typeof o[k] === "string" && o[k].length <= 120) c[k] = o[k];
    for (const k of ["find", "mail"] as const) if (typeof o[k] === "boolean") c[k] = o[k];
    if (Array.isArray(o.skip)) c.skip = ALL.filter(s => o.skip.includes(s));
  } catch { /* start with the usual choices */ }
  return c;
}

/** Finds the person's accounts, and makes and stores the tokens that are missing. The work itself happens in the main process and goes on when this page is left. */
export function Guide({ enabled, onChange }: { enabled: boolean; onChange: (on: boolean) => void }) {
  const [c, setC] = useState(saved);
  const [agents, setAgents] = useState<Account[] | null>(null);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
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
    progress(); void accounts();
    void api.buildAgents().then(rows => { if (alive) setAgents(rows.filter(a => a.found && a.signedIn !== false && ["claude-code", "codex"].includes(a.id))); }).catch(() => { if (alive) setAgents([]); });
    void getHub()?.profiles().then(p => { if (alive) setProfiles(p.profiles.filter(x => x.linked)); }).catch(() => {});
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

  const who = (s: Service) => { const p = view?.profiles.find(x => x.service === s && x.signedIn); return p ? p.who || p.name : ""; };
  const open = ALL.filter(s => !who(s)), chosen = open.filter(s => !c.skip.includes(s));
  const session = c.session === "x-ray" || profiles.some(p => p.hutchProfile === c.session) ? c.session : "x-ray";
  const start = async (services: Service[]) => {
    setBusy(true); setError("");
    try { setSetup(await api.setupGuide("start", { agent, model: models.some(m => m.id === c.model) ? c.model : "", services, session, find: c.find, mail: c.mail })); }
    catch (e) { setError(plainErr(e)); }
    finally { setBusy(false); }
  };
  const stop = async () => { setBusy(true); try { setSetup(await api.setupGuide("cancel")); } catch (e) { setError(plainErr(e)); } finally { setBusy(false); } };

  const why = running ? "" : !view ? "Checking your accounts." : !open.length ? "Everything is connected." : !agents ? "Looking for your assistants." : !agent ? "Sign in to Claude Code or Codex first. Until then you can add tokens under Accounts." : !chosen.length ? "Choose at least one service." : "";
  const needsYou = setup?.lines.find(l => l.state === "you");
  return <section className="setup-guide" aria-label="Automatic account setup">
    <header className="guide-head">
      <div><b>Connect your accounts automatically</b>
        <p className="muted">X-RAY looks for accounts on this computer first. For the rest, your assistant finds its way through each website in a separate Chrome and makes a token. X-RAY checks it and stores it encrypted. The assistant never sees a token or a code.</p></div>
      <span className={"badge " + (view && !open.length ? "ok" : "")}>{view ? `${ALL.length - open.length} of ${ALL.length} connected` : "Checking"}</span>
    </header>

    <ul className="guide-list">
      {ALL.map(s => {
        const line = setup?.lines.find(l => l.service === s), name = who(s), live = running && line && line.state !== "done", on = !c.skip.includes(s);
        const state = name ? "done" : live ? line.state : line?.state === "failed" ? "failed" : "none";
        return <li key={s} data-state={state}>
          <label className="guide-pick">
            <input type="checkbox" className="sr-only" aria-label={`Set up ${NAMES[s]}`} checked={!!name || on} disabled={!!name || running} onChange={() => change({ skip: on ? [...c.skip, s] : c.skip.filter(x => x !== s) })} />
            <span className={"check " + (name || on ? "on" : "")} aria-hidden="true" />
            <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={SERVICE_ICON[s]} /></svg>
            <b>{NAMES[s]}</b>
          </label>
          <span className="guide-note">{name ? (line?.state === "done" && line.note) || `Connected as ${name}.` : live || line?.state === "failed" ? line!.note : !view ? "" : on ? "Will be set up." : "Left out."}</span>
          <span className={"badge " + (state === "done" ? "ok" : state === "you" ? "limited" : "")}>{state === "none" ? (view ? "Not connected" : "Checking") : SAYS[state as SetupLine["state"]]}</span>
        </li>;
      })}
    </ul>

    <fieldset className="guide-options" disabled={running || busy}>
      <legend className="sr-only">How setup works</legend>
      <div className="guide-fields">
        <label className="field"><span>Assistant</span><select className="btn" value={agent} onChange={e => change({ agent: e.target.value, model: "" })}>
          {!agents?.length && <option value="">{agents ? "None signed in" : "Looking..."}</option>}
          {agents?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="field"><span>Model</span><select className="btn" value={models.some(m => m.id === c.model) ? c.model : ""} onChange={e => change({ model: e.target.value })}>
          <option value="">Its usual model</option>{models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="field"><span>Browser profile</span><select className="btn" value={session} onChange={e => change({ session: e.target.value })}>
          <option value="x-ray">X-RAY (shared)</option>{profiles.map(p => <option key={p.id} value={p.hutchProfile}>{p.name}{p.account ? ` (${p.account})` : ""}</option>)}</select></label>
      </div>
      <Switch on={c.find} set={find => change({ find })} name="Use tokens that are on this computer" text="Looks in the environment and in the .env files of your watched folders, only for the names these five services use. A token goes only to its own service, to check it." />
      <Switch on={c.mail} set={mail => change({ mail })} name="Read sign-in codes from my Gmail" text="When a service sends a code by mail, X-RAY opens Gmail in the same Chrome, reads the newest mail from that service and types the code. Sign in to Gmail there once." />
    </fieldset>

    <HutchSetupStep interactive on={enabled} onChange={onChange} />

    <p className="muted guide-small">Passwords, passkeys, CAPTCHAs and codes from an app or by text message always stay with you. X-RAY waits in the open Chrome window and goes on by itself. Tokens are made for 90 days where the service allows it.</p>
    {needsYou && <div className="callout warn" role="status"><b>Your turn.</b> {needsYou.note}</div>}
    {(error || (!running && setup?.note)) && <div className="callout err" role="alert">{error || setup!.note}</div>}
    <div className="actions guide-actions">
      {running ? <button type="button" className="btn" disabled={busy} onClick={() => void stop()}>{busy ? "Stopping..." : "Stop"}</button>
        : <button type="button" className="btn primary" disabled={busy || !!why} onClick={() => void start(chosen)}>{chosen.length && chosen.length < open.length ? `Connect ${chosen.length} automatically` : "Connect automatically"}</button>}
      <button type="button" className="btn ghost" disabled={running || busy} onClick={() => { setBusy(true); void accounts(true).finally(() => setBusy(false)); }}>Check again</button>
      <span className="muted" role="status">{running ? "Working in the background. You can leave this page." : why}</span>
    </div>
  </section>;
}

function Switch({ on, set, name, text }: { on: boolean; set: (on: boolean) => void; name: string; text: string }) {
  return <div className="auto-row"><button type="button" className="switch" role="switch" aria-checked={on} aria-label={name} onClick={() => set(!on)}><i /></button><div><b>{name}</b><p className="muted">{text}</p></div></div>;
}
