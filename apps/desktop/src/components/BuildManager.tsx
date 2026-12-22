import { useEffect, useState } from "react";
import type { Project } from "../../electron/manager";
import type { Builder, Worker } from "@xray/engine";
import { NAME } from "../../../../packages/engine/src/team";
import { api, type Account, type AppState, type TermInfo } from "../lib/api";
import { getHub, plainErr, type BrowserProfile } from "../lib/hub";
import { ProviderIcon } from "./Icon";
import { AddAi } from "./AddAi";
import { ModelSelect } from "./ModelSelect";
import { WorkerPicker, type Models } from "./WorkerPicker";

const FEW = 12;
const LEAD = "manager.lead", HELPERS = "manager.helpers";
const IDEAS = ["Fix the failing tests", "Make it work well on phones", "Bring the readme up to date", "Find and fix what is slow"];
const ago = (t: number) => { const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? "Changed today" : d === 1 ? "Changed yesterday" : `Changed ${d} days ago`; };

/** The Build Manager's own page: one request on top, what runs because of it below, and every project it knows. */
export function ManagerPage({ app, terms, say, onApp, onOpen }: { app: AppState | null; terms: TermInfo[]; say: (m: string) => void; onApp: (a: AppState) => void; onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null), [names, setNames] = useState<BrowserProfile[]>([]);
  const [text, setText] = useState(""), [picked, setPicked] = useState<string[]>([]), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [all, setAll] = useState(false);
  const builds = terms.filter((t) => t.plan), busyIn = builds.filter((t) => t.exit === null || t.waitUntil !== null).map((t) => t.folder).join("|"), roots = app?.settings.roots ?? [];
  useEffect(() => { let on = true; void api.projects().then((l) => { if (on) setProjects(l); }).catch(() => { if (on) setProjects([]); }); return () => { on = false; }; }, [busyIn, roots.join("|")]);
  useEffect(() => { let on = true; void getHub()?.profiles().then((p) => { if (on) setNames(p.profiles); }).catch(() => {}); return () => { on = false; }; }, []);
  const [apps, setApps] = useState<Account[]>([]), [models, setModels] = useState<Models>({}), [turn, setTurn] = useState(0);
  const [lead, setLead] = useState<{ agent: Builder | ""; model: string }>(() => { try { const l = JSON.parse(localStorage.getItem(LEAD) ?? "null"); return l && (l.agent === "" || Object.hasOwn(NAME, l.agent)) && typeof l.model === "string" ? l : { agent: "", model: "" }; } catch { return { agent: "", model: "" }; } });
  const [helpers, setHelpers] = useState<Worker[]>(() => { try { const l = JSON.parse(localStorage.getItem(HELPERS) ?? "[]"); return Array.isArray(l) ? l.filter((w) => w && Object.hasOwn(NAME, w.agent) && typeof w.model === "string").slice(0, 12) : []; } catch { return []; } });
  const help = (l: Worker[]) => { setHelpers(l); try { localStorage.setItem(HELPERS, JSON.stringify(l)); } catch { /* chosen again next time */ } };
  useEffect(() => api.onAiChanged(() => setTurn((n) => n + 1)), []);
  useEffect(() => {
    let on = true; void api.buildAgents().then((l) => { if (on) setApps(l); }).catch(() => {});
    for (const a of Object.keys(NAME)) void api.buildModels(a).then((m) => { if (on) setModels((x) => ({ ...x, [a]: m })); }).catch(() => {});
    return () => { on = false; };
  }, [turn]);
  const choose = (l: { agent: Builder | ""; model: string }) => { setLead(l); try { localStorage.setItem(LEAD, JSON.stringify(l)); } catch { /* chosen again next time */ } };
  const usable = (Object.keys(NAME) as Builder[]).filter((a) => apps.some((x) => x.id === a && x.found && x.signedIn !== false));
  const able = helpers.filter((w) => usable.includes(w.agent)).slice(0, 12);
  const list = projects ?? [], there = picked.filter((f) => list.some((p) => p.folder === f && !p.building)), lost = there.length < picked.length;
  const add = async () => { try { const r = await api.pickRoot(); if (r && app && !roots.includes(r)) onApp(await api.saveSetup({ ...app.settings, roots: [...roots, r] })); } catch (e) { setErr(plainErr(e)); } };
  const start = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api.manage({ request: text, folders: there, ...(lead.agent ? { lead: { agent: lead.agent, model: lead.model } } : {}), ...(able.length ? { helpers: able } : {}) });
      if (!r) return;
      setText(""); setPicked([]);
      say(r.failed.length ? `${r.started.length} started, ${r.failed.length} could not: ${r.failed[0].why}` : r.started.length === 1 ? "The build started." : `${r.started.length} builds started.`);
    } catch (e) { setErr(plainErr(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="view manager-page">
      <header><h2><svg viewBox="0 0 16 16" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M7 1h2v3h1v2h5v2h-2v2h-1v2h1v3h-2v-1H9v-1H7v1H5v1H3v-3h1v-2H3V8H1V6h5V4h1z" /></svg>Build Manager</h2>
        <p className="lede">Say what you want once. It knows your projects, picks the right ones and lets your AI apps build in all of them at the same time.</p></header>
      <section className="manager-ask" aria-label="New request">
        <textarea rows={4} autoFocus aria-label="What should be built" value={text} maxLength={12000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim() && !busy && !lost) void start(); }} placeholder="For example: add dark mode to the shop, and fix the sign-in of the blog" />
        {!text && <div className="manager-ideas" role="group" aria-label="Ideas">{IDEAS.map((i) => <button key={i} type="button" className="btn ghost small" onClick={() => setText(i)}>{i}</button>)}</div>}
        {err && <p className="callout err" role="alert">{err}</p>}
        <div className="manager-foot">
        <div className="manager-team" role="group" aria-label="Who builds">
          <span className="muted">Led by</span>
          <button type="button" className="btn small" aria-pressed={!lead.agent} onClick={() => choose({ agent: "", model: "" })}>Whoever has most left</button>
          {usable.map((a) => <button key={a} type="button" className="btn small" aria-pressed={lead.agent === a} onClick={() => choose({ agent: a, model: "" })}><ProviderIcon provider={a} size={16} />{NAME[a]}</button>)}
          <AddAi label="Add" onTerminal={onOpen} />
          {lead.agent && <ModelSelect models={models[lead.agent]} value={lead.model} onChange={(model) => choose({ agent: lead.agent, model })} label="Model for the lead" usual={lead.agent === "opencode" ? "A free model" : undefined} />}
        </div>
          <button type="button" className="btn primary" disabled={busy || lost || !text.trim() || !projects} onClick={() => void start()}>{busy ? there.length ? "Starting..." : "Choosing the projects..." : there.length > 1 ? `Start in ${there.length} projects` : "Start"}</button></div>
        <details className="model-pool manager-pool"><summary>{able.length ? `Helpers: ${able.length} ${able.length === 1 ? "model" : "models"} you chose` : "Helpers: it chooses from every app"}</summary>
          {able.length > 0 && <button type="button" className="btn small" onClick={() => help([])}>Use every app again</button>}
          <WorkerPicker team={{ workers: able, atOnce: 4 }} fixed agent={lead.agent} model={lead.model} models={models} change={(x) => { if (x.workers) help(x.workers); }} missing={(a) => !usable.includes(a)} /></details>
        <p className="muted manager-say">{lost ? <>A project you chose is being built in now, or is gone. <button type="button" className="btn small" onClick={() => setPicked(there)}>Go on without it</button></> : there.length ? `Only in ${there.map((f) => list.find((p) => p.folder === f)?.name).join(", ")}.` : "It chooses the projects and the helpers from your request. To choose the projects yourself, press them below."}</p>
      </section>
      {builds.length > 0 && <section aria-labelledby="manager-runs"><h3 id="manager-runs">Builds</h3>
        <ul className="manager-builds">{builds.map((t) => {
          const items = [...(t.progress?.goals ?? []), ...(t.progress?.tasks ?? [])], done = items.filter((x) => x.state === "done").length, share = items.length ? Math.round((done / items.length) * 100) : 0;
          const state = t.waitUntil !== null ? "Waits for a limit" : t.exit !== null ? (share === 100 ? "Finished" : "Ended") : t.asking ? "Asks you" : "Working";
          return <li key={t.id} data-state={t.exit !== null ? "ended" : t.asking ? "asks" : "runs"}>
            <ProviderIcon provider={t.agent} size={26} live={t.exit === null} />
            <div><b>{t.folder.split(/[\\/]/).filter(Boolean).at(-1)}</b><p className="muted">{t.exit === null ? t.progress?.now || t.plan!.goal : t.plan!.goal}</p><div className="bar" role="img" aria-label={`${share}% done`}><i style={{ width: `${share}%` }} /></div></div>
            <span className="state-chip">{state}</span><span className="mono">{share}%</span>
            <button type="button" className="btn small" onClick={() => onOpen(t.id)}>Open</button>
          </li>; })}</ul></section>}
      <section aria-labelledby="manager-projects"><div className="row"><h3 id="manager-projects">Projects</h3><button type="button" className="btn small" disabled={!app} onClick={() => void add()}>Add a folder</button></div>
        {projects && !list.length && <p className="muted">Add a folder with your projects, and it finds them by itself.</p>}
        <div className="manager-grid">{(all ? list : list.slice(0, FEW)).map((p) => { const on = there.includes(p.folder), who = names.find((n) => n.id === p.browser); return (
          <button key={p.folder} type="button" aria-pressed={on} disabled={busy || p.building || (!on && there.length >= 6)} title={p.folder} onClick={() => setPicked(on ? there.filter((f) => f !== p.folder) : [...there, p.folder])}>
            <b>{p.name}</b><small>{p.building ? <><span className="dot live" aria-hidden="true" />Building now</> : ago(p.changed)}</small><small>{who ? `Pushes with ${who.name}` : "Does not push"}</small></button>); })}</div>
        {list.length > FEW && <button type="button" className="btn ghost small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
      </section>
    </div>
  );
}
