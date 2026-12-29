import { useEffect, useRef, useState } from "react";
import type { AiApps } from "../../electron/aiApps";
import { api, embedded, hasBridge } from "../lib/api";
import { plainErr } from "../lib/hub";
import { newerVersion } from "../lib/version";
import { seatName } from "../../../../packages/engine/src/team";
import { hasProfiles } from "../../../../packages/engine/src/seat";
import { useProfiles, useTitles } from "../lib/profiles";
import { brandOf, logoStyle } from "../lib/logos";
import { ProviderIcon } from "./Icon";
import { LinkIcon } from "./LinkIcon";

/** Reads the apps again when one was added, signed in or updated. */
export function useAiApps(): [(AiApps & { keepNew: boolean }) | null, () => void] {
  const [all, setAll] = useState<(AiApps & { keepNew: boolean }) | null>(null);
  const read = () => { if (!hasBridge) return; void api.aiApps(true).then((q) => setAll((a) => a ?? q)).catch(() => {}); void api.aiApps().then(setAll).catch(() => {}); };
  useEffect(() => { read(); return hasBridge ? api.onAiChanged(read) : undefined; }, []);
  return [all, read];
}

/** The one plus button for AI: installs an app, signs in, adds a service such as DeepSeek, or updates what is there. */
export function AddAi({ onTerminal, label = "Add AI", className = "btn small" }: { onTerminal: (id: string) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className + " add-ai"} aria-haspopup="dialog" onClick={() => setOpen(true)}><span aria-hidden="true">+</span>{label}</button>
    {open && <AddAiDialog onClose={() => setOpen(false)} onTerminal={(id) => { setOpen(false); onTerminal(id); }} />}
  </>;
}

/** Second sign-ins of an app, such as a work account beside a private one. */
function Profiles({ apps, onTerminal, onError }: { apps: AiApps["apps"]; onTerminal: (id: string) => void; onError: (e: string) => void }) {
  const title = useTitles(), list = useProfiles(), can = apps.filter((a) => a.found && hasProfiles(a.id)), [hidden, setHidden] = useState(0);
  const [app, setApp] = useState(""), [name, setName] = useState(""), [busy, setBusy] = useState(false), agent = app || can[0]?.id || "";
  useEffect(() => { void api.aiProfiles().then((r) => setHidden(r.hidden)).catch(() => {}); }, [list]);
  if (!can.length) return null;
  const ask = async (o: Parameters<typeof api.aiProfile>[0]) => { onError(""); setBusy(true); try { const t = await api.aiProfile(o); if (t) onTerminal(t); } catch (e) { onError(plainErr(e)); } finally { setBusy(false); } };
  return <>
    <h3>Profiles</h3>
    <p className="muted">A second sign-in of the same app, with limits of its own. X-RAY finds those that you use in a terminal, such as a command claude2. Antigravity can keep only one.</p>
    <ul className="add-ai-list">{(list ?? []).map((p) => <li key={`${p.agent}:${p.name}`}><ProviderIcon provider={p.agent} profile={p.name} size={30} />
      <div><b>{title({ agent: p.agent, profile: p.name })}</b><p className="muted" title={p.folder}>{p.signedIn === false ? "Not signed in" : p.plan || (p.signedIn ? "Signed in" : p.folder)}</p></div>
      <button type="button" className="btn small" disabled={busy} onClick={() => void ask({ what: "signin", agent: p.agent, name: p.name })}>Sign in</button>
      <button type="button" className="btn small" disabled={busy} title="Its folder and its sign-in stay on this computer" onClick={() => void ask({ what: "forget", agent: p.agent, name: p.name })}>Take off the list</button></li>)}</ul>
    <form className="add-ai-profile" onSubmit={(e) => { e.preventDefault(); void ask({ what: "add", agent, name: name.trim() }); }}>
      <select className="btn small logos" style={logoStyle(agent)} aria-label="App of the new profile" value={agent} onChange={(e) => setApp(e.target.value)}>{can.map((a) => <option key={a.id} value={a.id} style={logoStyle(a.id)}>{a.name}</option>)}</select>
      <input aria-label="Name of the new profile" placeholder="Name, such as work" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn small" disabled={busy || !name.trim()}>Add profile</button>
      {hidden > 0 && <button type="button" className="btn small" disabled={busy} onClick={() => void ask({ what: "all" })}>Show all again</button>}
    </form>
  </>;
}

function AddAiDialog({ onClose, onTerminal }: { onClose: () => void; onTerminal: (id: string) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className="modal add-ai-dialog" aria-labelledby="add-ai-title" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} onKeyDown={(e) => e.stopPropagation()}>
      <header><h2 id="add-ai-title">Add AI</h2><div className="actions">{embedded && <button type="button" className="btn small" onClick={() => { box.current?.close(); void api.hostPage("ai"); }}><LinkIcon name="settings" />Settings</button>}<button type="button" className="btn small" onClick={() => box.current?.close()}>Close</button></div></header>
      <AiPanel onTerminal={onTerminal} />
    </dialog>
  );
}

/** The same panel as a page of the settings. */
export function AiPage({ onTerminal }: { onTerminal: (id: string) => void }) {
  return <div className="view ai-page"><h2>AI apps &amp; services</h2><p className="lede">Install an AI app, sign in, add a second profile, or connect a service with your own key.</p><AiPanel onTerminal={onTerminal} /></div>;
}

/** Everything about the AI apps of this computer: what is installed, who is signed in, and the services behind OpenCode. */
function AiPanel({ onTerminal }: { onTerminal: (id: string) => void }) {
  const [all, again] = useAiApps();
  const [find, setFind] = useState(""), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [said, setSaid] = useState("");
  const connect = async (what: "install" | "signin" | "service", id: string) => { setErr(""); try { onTerminal(await api.aiConnect({ what, id })); } catch (e) { setErr(plainErr(e)); } };
  const update = async (id: string | null) => {
    setBusy(id ?? "all"); setErr(""); setSaid("");
    try { const names = await api.aiUpdate(id); setSaid(names.length ? `Updated: ${names.join(", ")}.` : "Everything is on the newest version."); again(); } catch (e) { setErr(plainErr(e)); } finally { setBusy(""); }
  };
  const title = useTitles();
  const has = (t: string) => t.toLowerCase().includes(find.trim().toLowerCase()), openCode = all?.apps.find((a) => a.id === "opencode");
  const services = (all?.services ?? []).filter((s) => has(`${s.name} ${s.about}`));
  return (
    <>
      <input type="search" className="add-ai-find" aria-label="Find an app or service" placeholder="Find DeepInfra, DeepSeek, OpenRouter, Grok..." value={find} onChange={(e) => setFind(e.target.value)} />
      {err && <p className="callout err" role="alert">{err}</p>}
      <div className="add-ai-scroll">
        <div className="add-ai-head"><h3>Apps that build</h3><button type="button" className="btn small" disabled={!!busy || !all} onClick={() => void update(null)}>{busy === "all" ? "Updating..." : "Update all"}</button></div>
        {said && <p className="muted" role="status">{said}</p>}
        {!all && <p className="muted">Looking...</p>}
        <ul className="add-ai-list">{(all?.apps ?? []).filter((a) => has(`${a.name} ${a.about}`)).map((a) => {
          const old = a.found && !!a.latest && !!a.version && newerVersion(a.latest, a.version);
          return <li key={a.id}><ProviderIcon provider={a.id} size={30} />
            <div><b>{a.id === "claude-code" ? title({ agent: a.id }) : a.name}</b><p className="muted">{!a.found ? a.about : old ? `${a.version}, and ${a.latest} is out` : a.version ? `${a.version}${a.latest ? ", the newest" : ""}` : a.about}</p></div>
            {a.found ? <>{old && <button type="button" className="btn small" disabled={!!busy} onClick={() => void update(a.id)}>{busy === a.id ? "Updating..." : "Update"}</button>}<button type="button" className="btn small" onClick={() => void connect("signin", a.id)}>{a.id === "opencode" ? "Add any service" : "Sign in"}</button></>
              : a.canInstall ? <button type="button" className="btn small primary" onClick={() => void connect("install", a.id)}>Install</button>
              : <button type="button" className="btn small" onClick={() => void api.openExternal("https://antigravity.google/")}>Get it</button>}</li>; })}</ul>
        {all && <label className="filter-row add-ai-keep"><input type="checkbox" className="sr-only" checked={all.keepNew} onChange={(e) => { const on = e.target.checked; void api.aiKeepNew(on).then(again).catch((x) => setErr(plainErr(x))); }} /><span className={"check " + (all.keepNew ? "on" : "")} aria-hidden="true" />Keep them on the newest version, while nothing is being built</label>}
        {all && !find.trim() && <Profiles apps={all.apps} onTerminal={onTerminal} onError={setErr} />}
        <h3>Services through OpenCode</h3>
        <p className="muted">{openCode && !openCode.found ? "Install OpenCode above first. It runs the models of all these services." : "Their models then appear in Build. You enter the key in OpenCode's own terminal: X-RAY does not see it."}</p>
        <ul className="add-ai-services">{services.map((s) => <li key={s.id}><button type="button" disabled={!openCode?.found} onClick={() => void connect("service", s.id)}><ProviderIcon provider={brandOf(s.id) ?? "opencode"} size={30} /><span><b>{s.name}</b><small>{s.about}</small></span></button></li>)}{all && !services.length && <li className="muted">Nothing found. OpenCode knows more: choose "Add any service" above.</li>}</ul>
        {embedded && <><h3>For the bots</h3><div className="add-ai-head"><p className="muted">Bots have a list of their own, with DeepSeek, OpenRouter, Grok, Copilot, Kimi, Mistral, Cursor and others.</p><button type="button" className="btn small" onClick={() => void api.hostPage("ai-providers")}>Open it</button></div></>}
      </div>
    </>
  );
}
