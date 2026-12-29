import { Fragment, useEffect, useRef, useState } from "react";
import { destination, Handoff, remoteApp, useMachines, Where } from "./Machines";
import type { BuildPlan, Builder, EarlierSession, Item, ItemState } from "@xray/engine";
import { api, type Account, type AppState, type TermInfo } from "../lib/api";
import type { Project } from "../../electron/manager";
import { ProviderIcon } from "./Icon";
import { NAME, seatName, taskCounts } from "../../../../packages/engine/src/team";
import { sameModel, seatOf, type Seat } from "../../../../packages/engine/src/seat";
import { seats, useProfiles, useTitles } from "../lib/profiles";
import { selectTeam, ShareSwitch, WorkerPicker, type Models } from "./WorkerPicker";
import { ResizeHandle } from "./ResizeHandle";
import { getHub } from "../lib/hub";
import { BuildAccounts } from "./BuildAccounts";
import { ProjectBrowser } from "./ProjectBrowser";
import { AddAi } from "./AddAi";
import { ModelSelect } from "./ModelSelect";
import { DashIcon } from "./DashIcon";
import { choiceBrand, choiceFrom, choiceKey, choiceModel, choiceModels, choiceName, choiceOf, choices, choiceSeat, keepModel, type Choice } from "../lib/choices";
import { logoStyle } from "../lib/logos";
import { draftGone, dropDraft, hasText, keepDraft, readDraft } from "../lib/draft";
import { TaskOwners, TeamPanel } from "./TeamPanel";
import { WhoWorks, type Live } from "./WhoWorks";
import { besideOf, SideForm, SideTabs, TermScreen, useBeside } from "./BesideTerminals";

const AGENTS = Object.entries(NAME) as [Builder, string][];
const KEY = "build.plan";
const BROWSER_PREF = "build.browser.v1";
const PROGRESS_PREF = "build.progress.v1";

type SortMode = "status" | "original" | "todo-first";
type BasisMode = "all" | "goals" | "tasks";
type FilterMode = "all" | "active" | "todo" | "blocked" | "done";

const ORDER_STATUS: Record<ItemState, number> = { doing: 0, todo: 1, blocked: 2, done: 3 };
const ORDER_TODO: Record<ItemState, number> = { todo: 0, doing: 1, blocked: 2, done: 3 };

function sortByMode(list: Item[], mode: SortMode): Item[] {
  if (mode === "original") return list;
  const order = mode === "todo-first" ? ORDER_TODO : ORDER_STATUS;
  return list.slice().sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
}

function loadProgressPrefs(): { basis: BasisMode; sort: SortMode } {
  try {
    const raw = JSON.parse(localStorage.getItem(PROGRESS_PREF) ?? "null");
    return {
      basis: raw?.basis === "goals" || raw?.basis === "tasks" ? raw.basis : "all",
      sort: raw?.sort === "original" || raw?.sort === "todo-first" ? raw.sort : "status",
    };
  } catch { return { basis: "all", sort: "status" }; }
}

/** The helpers that were chosen by hand for an earlier build. Older plans do not say it: there, every app with its usual model means that nobody chose. */
const poolOf = (p: Partial<BuildPlan>) => p.pool ? p.pool : p.autoTeam && p.workers?.some((w) => w.model || w.profile) ? p.workers : [];
/** A plan says only what is switched on. What it leaves out must not stay from the plan before. */
const teamOf = (p: BuildPlan) => ({ pool: poolOf(p), autoTeam: p.autoTeam === true || !!p.pool, shareEqually: p.shareEqually });
type ExtPlan = BuildPlan & { yesMode?: boolean; fullPermissions?: boolean };
const FRESH: ExtPlan = {
  folder: "", goal: "", goals: [], tasks: [], resume: false, autoSwitch: true, planFirst: true, auto: false, outside: false, browser: true, yesMode: false, fullPermissions: false, sessions: [], lead: { agent: "claude-code", model: "", effort: "" },
  workers: [{ agent: "codex", model: "", job: "any" }, { agent: "antigravity", model: "", job: "check" }], autoTeam: true, atOnce: 4, crossCheck: true, branch: true, freedom: "ask",
};
function savedBrowserPref(): boolean {
  try {
    const v = localStorage.getItem(BROWSER_PREF);
    if (v === "0") return false;
    if (v === "1") return true;
  } catch { /* ignore */ }
  return true;
}
function remembered(): ExtPlan {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return p && p.lead && Array.isArray(p.workers)
      ? { ...FRESH, ...p, browser: savedBrowserPref(), goal: "", goals: [], tasks: [], sessions: [], resume: false, auto: false, outside: false, fullPermissions: false }
      : { ...FRESH, browser: savedBrowserPref() };
  } catch {
    return { ...FRESH, browser: savedBrowserPref() };
  }
}


const known = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
const plain = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
const CYCLE_STATE: Record<ItemState, ItemState> = { todo: "doing", doing: "done", blocked: "doing", done: "todo" };

/** What was open here before the person looked at another page, and the last wish from outside that was followed. */
let openBefore: string | null = null, followed = 0, formFor = "", formAt: string | undefined;
/** Lines that are being written for a build that runs, until they are sent. */
const unsent = new Map<string, string>();

/** The right-hand pane for building: choose who does what, start, then follow and steer it in the terminal. */
export function BuildPane({ live, beat, app, terms, say, onStarted, folder, openTermId, wish = 0, planHeightPct = 48, onResizePlan }: {
  folder?: string; openTermId?: string | null; /** counts up when another page asks for a build or a folder */ wish?: number; app: AppState | null; terms: TermInfo[]; say: (m: string) => void; onStarted: () => void;
  planHeightPct?: number; onResizePlan?: (pct: number) => void;
} & Live) {
  /** the build that runs in the chosen folder: its goals and tasks come first, a new one is a press away */
  const runs = () => terms.filter((t) => t.agent && t.exit === null && (!folder || t.folder === folder)).at(-1)?.id;
  const [open, setOpen] = useState<string>(() => wish === followed && openBefore && (openBefore === "new" || terms.some((t) => t.id === openBefore)) ? openBefore
    : openTermId && terms.some((t) => t.id === openTermId) ? openTermId : runs() ?? (folder ? "new" : terms.at(-1)?.id ?? "new"));
  useEffect(() => {
    if (wish === followed) return;
    followed = wish;
    if (openTermId) setOpen(openTermId); // shown as soon as the list knows it
    else if (openTermId === null) setOpen(runs() ?? "new");
  }, [wish]);
  useEffect(() => { openBefore = open; }, [open]);
  useEffect(() => api.onSwitched((s) => { if (s.id) setOpen(s.id); say(s.to === s.from ? `${s.from} stopped before the goal was reached, so it starts again.` : s.to ? `${s.from} used up its limit. ${s.to} carries on.` : s.problem ? `${s.from} used up its limit, but nobody could take over. ${s.problem}` : `Every limit is used up.${s.at ? ` The build goes on by itself at ${clock(s.at)}.` : ""}`); }), []);
  useEffect(() => api.onGoal((g) => say(g.what === "done" ? `${g.title} says the goal is reached. Have a look.` : g.what === "blocked" ? `${g.title} did what it could. The rest needs you: see the tasks marked stuck.` : `${g.title} is not getting any further. It may be asking something in the terminal.`)), []);
  /** the build that a terminal stands beside: it is shown there, and has a tab of its own once that build has ended */
  const inBuild = (t: TermInfo) => t.beside && terms.find((b) => b.plan && b.exit === null && b.folder === t.folder);
  const asked = terms.find((t) => t.id === open), shown = !asked ? "new" : (inBuild(asked) || asked).id;
  return (
    <div className="build">
      <div className="build-tabs" role="tablist" aria-label="Builds">
        <button role="tab" aria-selected={shown === "new"} onClick={() => setOpen("new")}>New build</button>
        {terms.filter((t) => !inBuild(t)).map((t) => <BuildTab key={t.id} t={t} on={shown === t.id} say={say} onOpen={() => setOpen(t.id)} />)}
      </div>
      {shown === "new"
        ? <Plan key={folder} chosen={folder} wish={`${wish}|${folder ?? ""}`} busyIn={terms.filter((t) => t.exit === null || t.waitUntil !== null).map((t) => t.folder).join("|")} app={app} say={say} onOpen={(id, build) => { setOpen(id); if (build) onStarted(); }} />
        : <Term key={shown} info={terms.find((t) => t.id === shown)!} sides={besideOf(terms, terms.find((t) => t.id === shown)!)} live={live} beat={beat} say={say} onOpen={setOpen} onClose={() => setOpen("new")} planHeightPct={planHeightPct} onResizePlan={onResizePlan} />}
    </div>
  );
}

/** One build or terminal: a cross closes it, a right click changes its name. */
export function BuildTab({ t, on, say, onOpen }: { t: TermInfo; on: boolean; say: (m: string) => void; onOpen: () => void }) {
  const [naming, setNaming] = useState(false), [closing, setClosing] = useState(false), dropped = useRef(false);
  const name = t.name || t.title;
  const close = async () => { if (closing) return; setClosing(true); try { await api.termClose(t.id); } catch (e) { say(plain(e)); } setClosing(false); };
  const rename = () => { dropped.current = false; setNaming(true); };
  const keep = (text: string) => { setNaming(false); if (!dropped.current && text.trim() !== name) void api.termRename(t.id, text.trim() === t.title ? "" : text).catch((e) => say(plain(e))); };
  return <div className="build-tab" role="presentation" data-on={on || undefined} onContextMenu={(e) => { e.preventDefault(); rename(); }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); void close(); } }}>
    {naming
      ? <input autoFocus aria-label="Name of this build" defaultValue={name} maxLength={60} onFocus={(e) => e.target.select()} onBlur={(e) => keep(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { dropped.current = true; e.currentTarget.blur(); } }} />
      : <button type="button" role="tab" aria-selected={on} title={`${t.folder}\nRight click to change the name`} onClick={onOpen} onKeyDown={(e) => { if (e.key === "F2") rename(); if (e.key === "Delete") void close(); }}><span className={"dot " + (t.exit === null ? "live" : "")} />{name}{t.asking && <small className="asks">asks you</small>}</button>}
    <button type="button" className="tab-close" aria-label={`Close ${name}`} title="Close" disabled={closing} onClick={() => void close()}>×</button>
  </div>;
}

function Plan({ app, say, onOpen, chosen, wish, busyIn }: { chosen?: string; /** changes when a folder is chosen outside this form */ wish: string; /** the folders where something is being built */ busyIn: string; app: AppState | null; say: (m: string) => void; onOpen: (id: string, build: boolean) => void }) {
  /** A folder that was just chosen outside comes first, and otherwise what the person was busy with here. */
  const [at] = useState(() => wish === formFor ? formAt : chosen), [before] = useState(() => readDraft(at) as ExtPlan | null);
  const [p, setP] = useState<ExtPlan>(() => ({ ...remembered(), ...(at ? { folder: at } : {}), ...before, fullPermissions: false }));
  /** The person changed something here, now or before they went to another page: it is kept, and nothing is filled in over it. */
  const touched = useRef(false), [own, setOwn] = useState(!!before), filled = useRef(own);
  const [models, setModels] = useState<Models>({});
  const [hutchOn, setHutchOn] = useState<boolean | null>(() => getHub() ? null : true); // null: not known yet
  useEffect(() => {
    const hub = getHub();
    if (!hub) return;
    let active = true;
    const read = () => void hub.hutch().then((h) => { if (active) setHutchOn(h.on); }).catch(() => {});
    read();
    const off = hub.onChange(read);
    return () => { active = false; off(); };
  }, []);
  const [found, setFound] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState("");
  const [last, setLast] = useState<Awaited<ReturnType<typeof api.buildLast>>>(null);
  const watched = app?.settings.roots ?? [];
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => { let on = true; void api.projects().then((l) => { if (on) setProjects(l); }).catch(() => {}); return () => { on = false; }; }, [watched.join("|"), busyIn]);
  const roots = [...new Set([...watched, ...(p.folder && (own || !projects.length) ? [p.folder] : []), ...projects.map((x) => x.folder)])];
  const folder = roots.includes(p.folder) ? p.folder : roots[0] ?? "";
  const machines = useMachines(say), machine = destination(machines, p.machine), remote = machines?.machines.find(m => m.id === machine)?.health;
  const account = (a: Builder) => found?.find((x) => x.id === a);
  const profiles = useProfiles(), row = (s: Seat) => profiles?.find((x) => x.agent === s.agent && x.name === s.profile);
  const title = useTitles();
  /** its key was taken out of OpenCode; not said while the models are not known */
  const noKey = (s: Choice) => !!s.service && !remote && !!models.opencode?.length && !choiceModels(s, models).length;
  const missing = (s: Choice) => { const a = s.agent; if (noKey(s)) return true; return remote ? !!s.profile || remoteApp(remote, a) !== "Installed" : !!found && (!account(a)?.found || (s.profile ? !!profiles && (!row(s) || row(s)?.signedIn === false) : account(a)?.signedIn === false)); };
  const about = (s: Choice) => { const a = s.agent; if (s.service && !remote) { const n = choiceModels(s, models).length; return noKey(s) ? "Not connected any more" : n ? `${n} ${n === 1 ? "model" : "models"}, through OpenCode` : "Through OpenCode"; } if (remote && s.service && remoteApp(remote, a) === "Installed") return "Needs its key there too"; if (remote) return s.profile ? "Only on this computer" : remoteApp(remote, a); if (s.profile) { const x = row(s); return !x ? "" : x.signedIn === false ? "Not signed in" : x.plan || "Signed in"; } const x = account(a); return !x ? "" : !x.found ? "Not installed" : x.signedIn === false ? "Not signed in" : x.plan || (x.signedIn ? "Signed in" : "Installed"); };
  useEffect(() => { let on = true; setLast(null); if (folder) void api.buildLast(folder).then((l) => { if (on) setLast(l); }).catch(() => {}); return () => { on = false; }; }, [folder]);
  /** The answers of the last build of this project come back by themselves, so that nobody chooses them twice. */
  const [kept, setKept] = useState<{ agreed: boolean } | null>(null);
  useEffect(() => {
    let on = true; setKept(null);
    if (folder && typeof api.buildChoices === "function") void api.buildChoices(folder).then((c) => { if (!on) return; if (c?.plan) setKept({ agreed: c.agreed }); if (filled.current) return; // a project without choices of its own does not get the right to deploy from the one before
      setP((x) => x.resume ? x : { ...x, ...(c?.plan ? { ...c.plan, ...teamOf(c.plan as BuildPlan) } : { outside: false }), fullPermissions: false }); }).catch(() => {});
    return () => { on = false; };
  }, [folder]);
  const [earlier, setEarlier] = useState<EarlierSession[]>([]);
  useEffect(() => { let on = true; setEarlier([]); if (folder) void api.sessions(folder).then((l) => { if (on) setEarlier(l); }).catch(() => {}); return () => { on = false; }; }, [folder]);
  useEffect(() => { formFor = wish; formAt = folder || undefined; }, [wish, folder]);
  const move = (to: string) => {
    if (to === folder) return;
    const there = readDraft(to) as ExtPlan | null, text = hasText(p) && !p.resume;
    filled.current = !!there && (hasText(there) || !text);
    if (there) { // what was chosen and written for that project; without a text there, this one goes along
      touched.current = true; setOwn(true); setPreview("");
      const along = filled.current ? {} : { goal: p.goal, goals: p.goals, tasks: p.tasks, owners: p.owners, from: folder };
      filled.current = true; return setP({ ...FRESH, ...there, ...along, fullPermissions: false });
    }
    // the text goes along, and stays with the project it was written for until one of the two starts
    change({ folder: to, sessions: [], fullPermissions: false, outside: false, ...(text ? { from: folder } : {}), ...(p.resume ? { resume: false, goal: "", goals: [], tasks: [] } : {}) });
    filled.current = false; // the choices of that project's last build may come in
  };
  useEffect(() => { if (touched.current && (p.folder || folder)) keepDraft({ ...p, folder: p.folder || folder }); }, [p, folder]);
  /** The model each lead had in this form, for each project. Only one that is chosen by hand is remembered everywhere: a model that came with a draft or an earlier build is not. */
  const had = useRef<Record<string, string>>({});
  const forget = () => { for (const k of Object.keys(had.current)) if (k.startsWith(`${folder}|`)) delete had.current[k]; };
  const clear = () => { forget(); touched.current = false; filled.current = false; dropDraft(folder); dropDraft(p.folder); setOwn(false); setPreview(""); setP({ ...remembered(), folder }); };
  // started or cleared in another window of X-RAY: the same text goes here too, so that it is not written back
  useEffect(() => {
    const gone = (e: StorageEvent) => { if (draftGone(e, folder, p)) { forget(); touched.current = false; filled.current = false; setOwn(false); setPreview(""); setP({ ...remembered(), folder }); } };
    window.addEventListener("storage", gone); return () => window.removeEventListener("storage", gone);
  }, [p, folder]);
  const goal = p.goal.trim() || (p.sessions.length ? CARRY_ON : "");
  const left = last ? [...last.progress.goals, ...last.progress.tasks].filter((x) => x.state !== "done").length : 0;
  const change = (x: Partial<ExtPlan>) => { touched.current = true; if (Object.keys(x).some((k) => !["goal", "goals", "tasks", "owners", "sessions"].includes(k))) filled.current = true; setOwn(true); const next = { ...p, ...x }; setP({ ...next, ...selectTeam(next, next.lead) }); setPreview(""); };
  const [turn, setTurn] = useState(0);
  useEffect(() => api.onAiChanged(() => setTurn((n) => n + 1)), []);
  useEffect(() => {
    void api.buildAgents().then((all) => {
      setFound(all);
      if (known() || turn || filled.current) return;
      const ready = all.filter((a) => a.canLead && a.found && a.signedIn !== false).map((a) => a.id as Builder);
      if (ready.length) setP((x) => ({ ...x, lead: { ...x.lead, agent: ready[0] }, workers: ready.slice(1).map((agent) => ({ agent, model: "", job: "any" as const })) }));
    }).catch(() => {});
    for (const [a] of AGENTS) void api.buildModels(a).then((m) => setModels((x) => ({ ...x, [a]: m }))).catch(() => {});
  }, [turn]);
  const leads = choiceOf(p.lead);
  const hadKey = (c: Choice) => `${folder}|${choiceKey(c)}`;
  const auto = !!p.autoTeam && !p.shareEqually, ready = seats(profiles).filter((s) => remote || found ? !missing(s) : s.agent !== "opencode" && !s.profile);
  /** left to the lead: every app that is ready, with its usual model and sign-in. Another profile helps only when it was chosen. */
  const pool = (p.pool ?? []).filter((w) => !missing(choiceOf(w))), usual = ready.filter((s) => !s.profile), base = auto ? p.pool?.length ? pool : usual.map(({ agent }) => ({ agent, model: "", job: "any" as const })) : p.workers.filter(w => !missing(choiceOf(w)));
  // whoever gets a task belongs to the team
  const asked = p.tasks.map((t) => t.trim()), owners = p.resume ? [] : (p.owners ?? []).filter((o) => asked.includes(o.task) && ready.some((s) => seatOf(s) === seatOf(o)) && !noKey(choiceOf(o)));
  const team = owners.reduce((l, o) => l.some((w) => sameModel(w, o)) ? l : [...l, { agent: o.agent, model: o.model, ...(o.profile ? { profile: o.profile } : {}), job: "any" as const }], base);
  const { from: _from, ...form } = p as ExtPlan & { from?: string };
  const plan: ExtPlan = { ...form, goal, folder, machine, ...selectTeam(p, p.lead, team), owners, pool: auto ? p.pool ?? [] : undefined, autoTeam: auto && (pool.length > 0 || team.length > 1) };
  /** Tasks for a profile or a service that is gone or signed out: the person decides who does them instead. */
  const lost = p.resume ? [] : (p.owners ?? []).filter((o) => asked.includes(o.task) && (noKey(choiceOf(o)) || (!!found || !!remote) && !!profiles && o.profile && !ready.some((s) => seatOf(s) === seatOf(o))));
  const start = async () => {
    setBusy(true); setErr("");
    try { localStorage.setItem(KEY, JSON.stringify({ ...plan, machine: undefined, goal: "", goals: [], tasks: [], owners: [], sessions: [], fullPermissions: false })); const id = await api.buildStart(plan); if (id) { touched.current = false; for (const f of new Set([folder, p.folder])) dropDraft(f, undefined, p); onOpen(id, true); } }
    catch (e) { setErr(plain(e)); }
    finally { setBusy(false); }
  };
  return (
    <div inert={busy} className="build-form">
      <h2>Build</h2>
      <div className="auto-row"><button type="button" className="switch" role="switch" aria-checked={p.auto} aria-label="Work on its own" onClick={() => change({ auto: !p.auto, ...(!p.auto ? { autoSwitch: true } : {}) })}><i /></button><div><b>Work on its own</b><p className="muted">It makes every decision itself and goes on until the goal is reached, without asking you. It starts again when it stops early.</p></div></div>
      <div className="auto-row"><button type="button" className="switch" role="switch" aria-checked={!!p.yesMode} aria-label="Yes mode" onClick={() => change({ yesMode: !p.yesMode })}><i /></button><div><b>Yes mode</b><p className="muted">Answers ordinary interactive prompts (folder trust, plan approval, y/n) automatically. Never answers passwords, sign-ins, codes, CAPTCHAs, or delete prompts.</p></div></div>
      <ShareSwitch team={plan} change={(x) => change({ ...x, ...(x.shareEqually ? { autoTeam: false, workers: plan.workers } : {}) })} />
      {!!left && !p.resume && <div className="callout"><b>There is unfinished work in this folder.</b> {left} {left === 1 ? "thing is" : "things are"} left: {last!.plan.goal.slice(0, 140)}<div className="actions" style={{ marginTop: 10 }}><button className="btn small" onClick={() => { touched.current = true; setOwn(true); setP({ ...FRESH, ...last!.plan, ...teamOf(last!.plan), freedom: p.freedom, auto: p.auto, yesMode: p.yesMode, outside: p.outside, planFirst: p.planFirst, browser: p.browser, folder, fullPermissions: false }); }}>Continue it</button></div></div>}
      {p.resume && <div className="callout"><b>Continuing the last build.</b> It keeps the goals and tasks that are already there. Choose who carries on below.<div className="actions" style={{ marginTop: 10 }}><button className="btn small" onClick={() => change({ resume: false, goal: "", goals: [], tasks: [] })}>Start something new instead</button></div></div>}
      {kept && !p.resume && <div className="callout"><b>Your answers for this project are filled in.</b> {kept.agreed ? "It starts without asking you again." : ""}{kept.agreed && <div className="actions" style={{ marginTop: 10 }}><button type="button" className="btn small" onClick={() => void api.buildChoices(folder, true).then(() => setKept({ agreed: false })).catch((e) => say(plain(e)))}>Ask me again</button></div>}</div>}
      <label className="field"><span><DashIcon name="project" size={18} />Project folder</span>
        <div className="actions">{roots.length > 0 && <select className="btn small grow" value={folder} onChange={(e) => move(e.target.value)}>{roots.map((r) => <option key={r} value={r}>{r}</option>)}</select>}
          <button className="btn small" onClick={async () => { const r = await api.pickRoot(); if (!r || !app) return; if (!watched.includes(r)) await api.saveSetup({ ...app.settings, roots: [...watched, r] }).catch((e) => say(String(e))); move(r); }}>Open a project</button></div>
      </label>
      <Where view={machines} value={machine} change={machine => change({ machine })} />
      {!p.resume && <Sessions list={earlier} chosen={p.sessions} onChange={(sessions) => change({ sessions })} />}
      <label className="field"><span><DashIcon name="sparkle" size={18} />{p.sessions.length ? <>What next? <span className="muted">(optional)</span></> : "What should it build?"}</span><textarea rows={5} value={p.goal} onChange={(e) => change({ goal: e.target.value })} placeholder={p.sessions.length ? "Leave this empty to finish what those sessions began, or say what should be different." : "Describe the result you want, and anything it must not touch."} /></label>
      <label className="field" hidden={p.resume}><span><DashIcon name="goal" size={18} />Goals <span className="muted">(optional)</span></span><textarea rows={3} value={p.goals.join("\n")} onChange={(e) => change({ goals: e.target.value.split("\n") })} placeholder={"One per line. For example:\nAll tests pass\nIt opens in under two seconds"} /></label>
      {!p.resume && <label className="field"><span><DashIcon name="posted" size={18} />Tasks <span className="muted">(optional)</span></span><textarea rows={3} value={p.tasks.join("\n")} onChange={(e) => change({ tasks: e.target.value.split("\n") })} placeholder="Small things you already know, one per line. The lead adds the rest, and you can add more while it works." /></label>}
      {!p.resume && <TaskOwners tasks={p.tasks} owners={p.owners} models={models} agents={ready} onChange={(owners) => change({ owners })} />}

      {lost.length > 0 && <p className="callout">{choiceName(choiceOf(lost[0]!))} is not ready. Choose somebody else for: {lost.map((o) => o.task).join(", ")}</p>}

      <fieldset><legend><DashIcon name="agents" size={18} />Who leads?</legend>
        <p className="muted">The lead plans, hands out work and puts it together.</p>
        <div className={"choice" + (!remote && seats(profiles).some((s) => title(s) !== seatName(s)) ? " wide" : "")}>{choices(seats(profiles), models, [p.lead]).map((s) => <button type="button" key={choiceKey(s)} aria-pressed={choiceKey(leads) === choiceKey(s)} disabled={missing(s)} onClick={() => { if (choiceKey(leads) === choiceKey(s)) return; had.current[hadKey(leads)] = p.lead.model; change({ lead: { ...choiceSeat(s), model: choiceModel(s, models, had.current[hadKey(s)]), effort: p.lead.effort }, workers: p.workers }); }}><ProviderIcon provider={choiceBrand(s)} profile={s.profile} size={22} /><span>{choiceName(s)}{!remote && !s.service && title(s) !== seatName(s) && <small className="mail">{title(s).slice(seatName(s).length + 1).split("@").map((x, i) => i ? <Fragment key={i}><wbr />@{x}</Fragment> : x)}</small>}<small>{about(s)}</small></span></button>)}<AddAi className="choice-add" onTerminal={(id) => onOpen(id, false)} /></div>
        <div className="actions"><ModelSelect agent={p.lead.agent} models={choiceModels(leads, models)} must={!!leads.service} value={p.lead.model} onChange={(model) => { keepModel(leads, model); change({ lead: { ...p.lead, model } }); }} label="Model for the lead" usual={p.lead.agent === "opencode" ? "A free model" : undefined} />
          {p.lead.agent !== "opencode" && <select className="btn small" aria-label="How hard it thinks" value={p.lead.effort} onChange={(e) => change({ lead: { ...p.lead, effort: e.target.value as BuildPlan["lead"]["effort"] } })}><option value="">Usual thinking</option><option value="low">Thinks briefly</option><option value="medium">Thinks</option><option value="high">Thinks hard</option><option value="xhigh">Thinks very hard</option></select>}</div>
      </fieldset>

      <fieldset><legend><DashIcon name="accounts" size={18} />Who helps?</legend>
        <div className="auto-row"><button type="button" className="switch" role="switch" aria-checked={auto} aria-label="Choose helpers by itself" onClick={() => change(auto ? { autoTeam: false } : { autoTeam: true, shareEqually: false })}><i /></button><div><b>Choose helpers by itself</b><p className="muted">The lead decides from your request whom it needs: nobody for a small change, several at once for a large one. {p.pool?.length ? pool.length ? `It may use the ${plan.workers.length} ${plan.workers.length === 1 ? "model" : "models"} you chose.` : "The models you chose are not ready. Choose others below, or it works alone." : `It may use ${usual.filter((s) => seatOf(s) !== choiceKey(leads)).map(seatName).join(", ") || "nobody yet: add an AI above"}.`}</p></div></div>
        {auto && <details className="model-pool"><summary>{p.pool?.length ? "Change the models it may use" : "Choose the models it may use"}</summary>
          {!!p.pool?.length && <button type="button" className="btn small" onClick={() => change({ pool: [] })}>Use every app again</button>}
          <WorkerPicker names={remote ? seatName : undefined} team={{ workers: p.pool ?? [], atOnce: p.atOnce }} lead={p.lead} models={models} change={(x) => change({ ...(x.workers ? { pool: x.workers } : {}), ...(x.atOnce ? { atOnce: x.atOnce } : {}) })} missing={missing} about={about} /></details>}
        {!auto && <WorkerPicker names={remote ? seatName : undefined} team={plan} lead={p.lead} models={models} change={change} missing={missing} about={about} />}
        {!!found?.some((x) => !x.canLead && x.found) && <p className="muted">Also found: {found.filter((x) => !x.canLead && x.found).map((x) => x.name).join(", ")}. X-RAY can watch {found.filter((x) => !x.canLead && x.found).length === 1 ? "it" : "them"}, but not give {found.filter((x) => !x.canLead && x.found).length === 1 ? "it" : "them"} work yet.</p>}
      </fieldset>

      <fieldset><legend><DashIcon name="power" size={18} />How?</legend>
        {!p.auto && <div className="line"><span>May it change files?</span><div className="seg"><button aria-pressed={p.freedom === "ask"} onClick={() => change({ freedom: "ask" })}>Ask me first</button><button aria-pressed={p.freedom === "edits"} onClick={() => change({ freedom: "edits" })}>Yes</button></div></div>}
        {!plan.shareEqually && plan.workers.length > 0 && <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.crossCheck} onChange={() => change({ crossCheck: !p.crossCheck })} /><span className={"check " + (p.crossCheck ? "on" : "")} aria-hidden="true" />A different AI checks every change</label>}
        {!p.auto && <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.planFirst} onChange={() => change({ planFirst: !p.planFirst })} /><span className={"check " + (p.planFirst ? "on" : "")} aria-hidden="true" />Show me the plan before anything is changed</label>}
        <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.outside} onChange={() => change({ outside: !p.outside })} /><span className={"check " + (p.outside ? "on" : "")} aria-hidden="true" />May push and deploy this project with the accounts chosen in Connectors</label>
        {p.outside && folder && <BuildAccounts key={folder} folder={folder} />}
        {p.outside && <ProjectBrowser folder={folder} onError={say} />}
        {p.lead.agent !== "antigravity" && <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.browser && !!hutchOn} disabled={!hutchOn} onChange={() => { const next = !p.browser; try { localStorage.setItem(BROWSER_PREF, next ? "1" : "0"); } catch { /* ignore */ } change({ browser: next }); }} /><span className={"check " + (p.browser && hutchOn ? "on" : "")} aria-hidden="true" />{hutchOn === false ? "Hutch is off in Settings" : "Uses Hutch for browser work"}</label>}
        <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.branch} onChange={() => change({ branch: !p.branch })} /><span className={"check " + (p.branch ? "on" : "")} aria-hidden="true" />Keep the work on its own Git branch</label>
        {plan.workers.length > 0 && <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.autoSwitch} onChange={() => change({ autoSwitch: !p.autoSwitch })} /><span className={"check " + (p.autoSwitch ? "on" : "")} aria-hidden="true" />Keep going until every AI is used up</label>}
        <label className="filter-row"><input type="checkbox" className="sr-only" checked={!!p.fullPermissions} onChange={() => change({ fullPermissions: !p.fullPermissions })} /><span className={"check " + (p.fullPermissions ? "on" : "")} aria-hidden="true" />Full permissions (skip agent approval prompts for this build)</label>
        {p.fullPermissions && <p className="callout warn">Passes skip-permission / sandbox-bypass flags for this build only. X-RAY still asks you to confirm before starting.</p>}
        {plan.workers.length > 0 && p.autoSwitch && <p className="muted">At 95% the lead stops, and the helper with the most left takes over with the goals, tasks, notes and the end of the terminal.</p>}
      </fieldset>


      {err && <p className="callout err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn primary" disabled={busy || !goal || !folder || missing(leads) || lost.length > 0} onClick={() => void start()}>{busy ? "Starting..." : p.auto ? "Start on its own" : p.planFirst ? "Make the plan" : p.resume ? "Continue building" : "Start building"}</button>
        <button className="btn" disabled={!goal || !folder} onClick={async () => { try { setPreview(preview ? "" : await api.buildPreview(plan)); } catch (e) { setErr(plain(e)); } }}>{preview ? "Hide instructions" : "See its instructions"}</button>
        <button className="btn" disabled={!folder} onClick={async () => { try { const id = await api.termShell(folder); if (id) onOpen(id, false); } catch (e) { setErr(plain(e)); } }}>Just a terminal</button>
        {own && <button type="button" className="btn ghost" title="Empties this form" onClick={clear}>Clear</button>}
      </div>
      {preview && <pre className="code">{preview}</pre>}
    </div>
  );
}

function Term({ sides, live, beat, info, say, onOpen, onClose, planHeightPct, onResizePlan }: {
  /** the terminals that stand beside this build */ sides: TermInfo[];
  onOpen: (id: string) => void; info: TermInfo; say: (m: string) => void; onClose: () => void;
  planHeightPct: number; onResizePlan?: (pct: number) => void;
} & Live) {
  const term = useRef<{ focus(): void } | null>(null), beside = useBeside(info.id, sides);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [prefs, setPrefs] = useState<{ basis: BasisMode; sort: SortMode }>(loadProgressPrefs);
  const [models, setModels] = useState<Models>({});
  const [next, setNext] = useState(() => info.plan?.workers[0] ? choiceKey(choiceOf(info.plan.workers[0])) : "codex"), after = choiceFrom(next), profiles = useProfiles();
  const title = useTitles();
  const [nextModel, setNextModel] = useState(info.plan?.workers[0]?.model ?? "");
  /** the models chosen here to switch to: they come before those of the plan */
  const nextPicks = useRef<Record<string, string>>({});
  const [moving, setMoving] = useState(false);
  const [here, setHere] = useState<Account[] | null>(null);
  const [pendingAdds, setPendingAdds] = useState<{ id: string; kind: "goal" | "task"; text: string }[]>([]);
  const on = info.exit === null;
  const planExt = info.plan as ExtPlan | null;
  const yesMode = !!planExt?.yesMode;

  useEffect(() => {
    try { localStorage.setItem(PROGRESS_PREF, JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs]);

  useEffect(() => {
    for (const [a] of AGENTS) void api.buildModels(a).then((m) => setModels((x) => ({ ...x, [a]: m }))).catch(() => {});
    void api.buildAgents().then((l) => setHere(l.filter((x) => x.canLead && x.found))).catch(() => {});
  }, []);

  // Drop optimistic adds once they show up in progress.json or info.asked.
  useEffect(() => {
    if (!pendingAdds.length) return;
    const knownTexts = new Set([
      ...(info.progress?.goals ?? []).map((x) => x.text),
      ...(info.progress?.tasks ?? []).map((x) => x.text),
      ...info.asked.map((x) => x.text),
    ]);
    setPendingAdds((prev) => prev.filter((a) => !knownTexts.has(a.text)));
  }, [info.progress, info.asked]);

  const act = async (what: "stop" | "pause" | "resume") => {
    const r = await api.termAct(info.id, what).catch(() => "failed");
    if (r === "ok" || r === "partly") setPaused(what === "pause"); else if (r !== "cancelled") say("That did not work.");
  };

  const handOver = async () => {
    if (info.plan && next === choiceKey(choiceOf(info.plan.lead)) && nextModel === info.plan.lead.model) {
      say("Choose a different agent or model to switch to.");
      return;
    }
    setMoving(true);
    try {
      const id = await api.buildHandOver(info.id, after.agent, nextModel, after.profile);
      if (id) onOpen(id);
    } catch (e) { say(plain(e)); }
    finally { setMoving(false); }
  };

  const toggleYes = async () => {
    if (typeof api.buildYesMode !== "function") { say("Yes mode is not available in this build."); return; }
    setMoving(true);
    try { await api.buildYesMode(info.id, !yesMode); }
    catch (e) { say(plain(e)); }
    finally { setMoving(false); }
  };

  const p = info.progress, builds = !!info.agent, auto = !!info.plan?.auto;
  const setAuto = async () => { setMoving(true); try { const id = await api.buildAuto(info.id, !auto); if (id) onOpen(id); } catch (e) { say(plain(e)); } finally { setMoving(false); } };
  const waits = on && p?.ask === "plan" && !!info.plan?.planFirst;

  const optGoals: Item[] = pendingAdds.filter((a) => a.kind === "goal").map((a) => ({ id: a.id, text: a.text, state: "todo", who: "", note: "Adding..." }));
  const optTasks: Item[] = pendingAdds.filter((a) => a.kind === "task").map((a) => ({ id: a.id, text: a.text, state: "todo", who: "", note: "Adding..." }));
  const rawGoals = [...(p?.goals ?? []), ...optGoals];
  const rawTasks = [...(p?.tasks ?? []), ...optTasks];
  const goals = sortByMode(rawGoals, prefs.sort);
  const tasks = sortByMode(rawTasks, prefs.sort);

  const basisItems = prefs.basis === "goals" ? rawGoals : prefs.basis === "tasks" ? rawTasks : [...rawGoals, ...rawTasks];
  const counts = {
    done: basisItems.filter((x) => x.state === "done").length,
    doing: basisItems.filter((x) => x.state === "doing").length,
    blocked: basisItems.filter((x) => x.state === "blocked").length,
    todo: basisItems.filter((x) => x.state === "todo").length,
  };
  const total = Math.max(0, basisItems.length);
  const share = total ? Math.round((counts.done / total) * 100) : 0;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : "0%");

  const doneCount = (l: Item[]) => l.filter((x) => x.state === "done").length;
  const shown = (l: Item[]) => l.filter((x) => filter === "all" ? true : filter === "active" ? x.state === "doing" : x.state === filter);

  const mapPlanDelta = (startVal: number, deltaPx: number) => {
    const h = wrapRef.current?.clientHeight || 600;
    const available = Math.max(120, h - 90);
    return startVal + (deltaPx / available) * 100;
  };

  return (
    <div
      ref={wrapRef}
      className={"term" + (builds ? " with-plan" : "")}
      style={builds ? { gridTemplateRows: `auto minmax(180px, ${planHeightPct}%) auto minmax(140px, 1fr) auto` } : undefined}
    >
      <div className="term-head"><span className="mono muted">{info.folder}</span>
        {on ? <div className="actions">{info.plan && <button className="btn small" aria-label="Open another terminal beside this build" title="Open another terminal beside this build" aria-expanded={beside.adding} onClick={() => beside.setAdding(!beside.adding)}>+ Terminal</button>}<button className="btn small" onClick={() => void act(paused ? "resume" : "pause")}>{paused ? "Resume" : "Pause"}</button><button className="btn small danger" onClick={() => void act("stop")}>Stop</button></div>
          : <div className="actions"><span className="muted">Ended</span><button className="btn small" onClick={() => { void api.termClose(info.id).then((gone) => { if (gone) onClose(); }); }}>Close</button></div>}</div>
      {builds && <section className="plan-pane" aria-label="Progress">
        <div className="plan-now">
          <b>{share}%</b>
          <div className="plan-progress-wrap">
            <div className="bar stacked" role="img" aria-label={`${counts.done} done, ${counts.doing} working, ${counts.blocked} stuck, ${counts.todo} to do`}>
              <i className="seg-done" style={{ width: pct(counts.done) }} />
              {counts.doing > 0 && <i className="seg-doing" style={{ width: pct(counts.doing) }} />}
              <i className="seg-blocked" style={{ width: pct(counts.blocked) }} />
            </div>
            <div className="progress-meta">
              <span className="muted">{counts.done} done · {counts.doing} active · {counts.blocked} stuck · {counts.todo} to do</span>
              <span className="mono faint">{p?.at ? `updated ${new Date(p.at).toLocaleTimeString([], { hour12: false })}` : ""}</span>
            </div>
            <p aria-live="polite">{!on ? (share === 100 && total > 0 ? "Finished" : "It ended before everything was done") : p?.now === "Starting" ? "Starting. If it asks something below, such as whether you trust this folder, answer it there." : p?.now || "Reading the project"}</p>
          </div>
        </div>
        {info.waitUntil === -1 && <div className="callout warn"><b>Nobody could take over.</b> X-RAY tries again every few minutes. You can also continue it yourself below.</div>}
        {info.waitUntil !== null && info.waitUntil >= 0 && <div className="callout"><b>Every limit is used up.</b> {info.waitUntil ? `The first one starts again at ${clock(info.waitUntil)}, and X-RAY then goes on by itself. Keep it open.` : "X-RAY goes on by itself when one of them has room again. Keep it open."}</div>}
        {!!info.needs?.length && <BuildAccounts key={info.id} folder={info.folder} needs={info.needs} />}
        {on && info.asking && !waits && <div className="callout answer"><b>{info.title} is asking you something.</b><p>Answer it in the terminal below.{yesMode ? " Yes mode handles ordinary prompts automatically, never passwords or codes." : ""}</p></div>}
        {waits && <Answer id={info.id} say={say} typed={() => { say("It is typed in the terminal below. Press Enter there to send it."); term.current?.focus(); }} />}
        <div className="plan-list-bar">
          <div className="seg" role="group" aria-label="Show goals or tasks">
            {([["all", "All"], ["goals", `Goals ${doneCount(rawGoals)}/${rawGoals.length}`], ["tasks", `Tasks ${doneCount(rawTasks)}/${rawTasks.length}`]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={prefs.basis === k} onClick={() => setPrefs((x) => ({ ...x, basis: k }))}>{l}</button>)}
          </div>
          <select className="btn small" aria-label="Sort order" value={prefs.sort} onChange={(e) => setPrefs((x) => ({ ...x, sort: e.target.value as SortMode }))}>
            <option value="status">Sort: active first</option>
            <option value="todo-first">Sort: to do first</option>
            <option value="original">Sort: original order</option>
          </select>
          <div className="hub-chips" role="group" aria-label="Filter items">
            {(["all", "active", "todo", "blocked", "done"] as FilterMode[]).map((f) => (
              <button key={f} type="button" className="btn small" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
        </div>
        {([["goal", goals], ["task", tasks]] as const).map(([kind, all]) => <section key={kind} hidden={prefs.basis !== "all" && prefs.basis !== `${kind}s`} /* kept, with what is being typed in it */ className="plan-items" aria-label={kind === "goal" ? "Goals" : "Tasks"}>
          {prefs.basis === "all" && <h4>{kind === "goal" ? "Goals" : "Tasks"}</h4>}
          <Items
            kind={kind}
            items={shown(all)}
            asked={filter === "all" || filter === "todo" ? info.asked.filter((a) => a.note === kind) : []}
            on={on}
            id={info.id}
            say={say}
            onOptimisticAdd={(text) => setPendingAdds((prev) => [...prev, { id: `tmp-${Date.now()}`, kind, text }])}
            onRevertAdd={(text) => setPendingAdds((prev) => prev.filter((a) => a.text !== text))}
            typed={() => { term.current?.focus(); }}
          />
        </section>)}
        {on && info.plan && (
          <div className="build-switches">
            <div className="auto-row small"><button type="button" className="switch" role="switch" aria-checked={auto} aria-label="Work on its own" disabled={moving} onClick={() => void setAuto()}><i /></button><span>{auto ? "Working on its own" : "Work on its own"}</span></div>
            <div className="auto-row small"><button type="button" className="switch" role="switch" aria-checked={yesMode} aria-label="Yes mode" disabled={moving || typeof api.buildYesMode !== "function"} onClick={() => void toggleYes()}><i /></button><span>{yesMode ? "Yes mode on" : "Yes mode"}</span></div>
          </div>
        )}
        {on && info.plan && <Handoff id={info.id} say={say} onTerminal={onOpen} />}
        {info.plan && <WhoWorks info={info} paused={paused} live={live} beat={beat} />}
        {info.plan?.shareEqually && <div className="model-counts" aria-label="Tasks done out of total">
          <span className="muted">Done / total</span>
          {taskCounts(info.plan, p?.tasks ?? []).map(row => <span key={row.name}>{row.name} <b>{row.done}/{row.total}</b></span>)}
        </div>}
        {on && info.plan && <TeamPanel key={info.id} info={info} models={models} agents={seats(profiles?.filter((x) => x.signedIn !== false) ?? null).filter((s) => !here || here.some((x) => x.id === s.agent && (s.profile || x.signedIn !== false)))} say={say} typed={() => term.current?.focus()} />}
        {(info.spent || !on) && (info.waitUntil ?? -1) < 0 && share < 100 && <div className="callout">{info.spent ? <><b>{info.title} seems to have used up its limit.</b> </> : null}Another AI or model can carry on with what is left.</div>}
        {info.plan && (
          <div className="actions">
            <span className="muted">{on ? "Switch to" : "Continue with"}</span>
            <select className="btn small logos" style={logoStyle(choiceBrand(after))} aria-label="Who carries on" value={next} onChange={(e) => {
              const key = e.target.value;
              setNext(key);
              setNextModel(nextPicks.current[key] ?? [...info.plan!.workers, info.plan!.lead].find(w => choiceKey(choiceOf(w)) === key)?.model ?? choiceModel(choiceFrom(key), models));
            }}>
              {choices(seats(profiles), models, [info.plan!.lead, ...info.plan!.workers]).map((s) => <option key={choiceKey(s)} value={choiceKey(s)} style={logoStyle(choiceBrand(s))}>{choiceName(s, title)}{choiceKey(s) === choiceKey(choiceOf(info.plan!.lead)) ? ", leads now" : ""}</option>)}
            </select>
            <ModelSelect agent={after.agent} models={choiceModels(after, models)} must={!!after.service} value={nextModel} onChange={(model) => { nextPicks.current[next] = model; keepModel(after, model); setNextModel(model); }} label="Model to switch to" />
            <button className={"btn small" + (info.spent || !on ? " primary" : "")} disabled={moving || (!!after.service && (!nextModel || !!models.opencode?.length && !choiceModels(after, models).length))} onClick={() => void handOver()}>{moving ? "Switching..." : on ? "Switch / Hand over" : "Continue"}</button>
          </div>
        )}
      </section>}
      {builds && onResizePlan && (
        <ResizeHandle
          direction="horizontal"
          label="Plan and terminal split"
          value={planHeightPct}
          min={24}
          max={76}
          keyStep={4}
          toValue={mapPlanDelta}
          onChange={onResizePlan}
        />
      )}
      {info.phone && <p className="muted term-hint" role="status">Your phone looks at this terminal, so it has the width of the phone until you close it there.</p>}
      <div className="term-area">
        {on && info.plan && beside.adding && <SideForm build={info} agents={seats(profiles?.filter((x) => x.signedIn !== false) ?? null).filter((s) => !here || here.some((x) => x.id === s.agent && (s.profile || x.signedIn !== false)))} models={models} say={say} onDone={beside.opened} />}
        {sides.length > 0 && <SideTabs build={info} sides={sides} view={beside} say={say} />}
        <div className="term-screens" data-two={(sides.length > 0 && beside.both) || undefined}>
          <TermScreen id={info.id} hidden={!beside.lead} hold={term} />
          {beside.side && <TermScreen key={beside.side.id} id={beside.side.id} />}
        </div>
      </div>
      {on && info.agent && <p className="muted term-hint">Type here to answer it or change its course.</p>}
    </div>
  );
}

const clock = (t: number) => new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
const CARRY_ON = "Finish what the earlier sessions in this project set out to do.";
const FROM: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", "gemini-cli": "Gemini CLI" };

function Sessions({ list, chosen, onChange }: { list: EarlierSession[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 4);
  return (
    <fieldset className="sessions"><legend>Continue earlier work <span className="muted">({list.length} {list.length === 1 ? "session" : "sessions"} found here)</span></legend>
      <p className="muted">The lead gets what you asked there, the task lists, the changed files and the last answers.</p>
      {shown.map((s) => { const on = chosen.includes(s.id); return (
        <label key={s.id} className="filter-row"><input type="checkbox" className="sr-only" checked={on} disabled={!on && chosen.length >= 30} onChange={() => onChange(on ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])} /><span className={"check " + (on ? "on" : "")} aria-hidden="true" /><ProviderIcon provider={s.agent} size={20} />
          <span className="session"><b>{s.title}</b><small>{[FROM[s.agent], s.open ? "active now" : clock(s.at), s.total ? `${s.done} of ${s.total} tasks done` : "", s.files ? `${s.files} ${s.files === 1 ? "file" : "files"} changed` : ""].filter(Boolean).join(" · ")}</small></span></label>); })}
      {list.length > 4 && <div><button type="button" className="btn small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button></div>}
      {chosen.some((id) => list.find((s) => s.id === id)?.open) && <p className="callout warn">One of these is still active. Stop it first, or two AIs may change the same files.</p>}
    </fieldset>
  );
}

function Answer({ id, say, typed }: { id: string; say: (m: string) => void; typed: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const send = async (t: string | null) => { setBusy(true); try { await api.buildAnswer(id, t); setText(""); typed(); } catch (e) { say(plain(e)); } finally { setBusy(false); } };
  return (
    <div className="callout answer" role="group" aria-label="The plan is ready"><b>The plan is ready. Is it right?</b><p>Look at the goals and tasks below. Your answer is typed in the terminal, and you send it with Enter.</p>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send(text.trim()); }}><input aria-label="What should be different" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Add something, or say what should be different" /><button className="btn small" disabled={busy || !text.trim()}>Change it</button></form>
      <div className="actions"><button className="btn small primary" disabled={busy} onClick={() => void send(null)}>Start with this plan</button></div>
    </div>
  );
}

const STATE: Record<Item["state"], string> = { todo: "To do", doing: "Working on it", done: "Done", blocked: "Stuck" };

/** Dynamic goals/tasks: one-click status cycling, dirty-field inline edits, optimistic adds, and goal <-> task shifting. */
function Items({ kind, items, asked, on, id, say, onOptimisticAdd, onRevertAdd, typed }: {
  typed: () => void; kind: "goal" | "task"; items: Item[]; asked: Item[]; on: boolean; id: string; say: (m: string) => void;
  onOptimisticAdd: (text: string) => void; onRevertAdd: (text: string) => void;
}) {
  const line = `${id}|${kind}`, [text, setLine] = useState(() => unsent.get(line) ?? "");
  const setText = (t: string) => { if (t) unsent.set(line, t); else unsent.delete(line); setLine(t); };
  const [editId, setEditId] = useState<string | null>(null);
  /** pressed once: the second press removes it */
  const [sure, setSure] = useState("");
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(""), 4000); return () => clearTimeout(t); }, [sure]);
  const remove = async (item: string) => {
    if (sure !== item) return setSure(item);
    setSure("");
    try { await api.buildRemoveItem(id, kind, item); if (on) typed(); } catch (e) { say(plain(e)); }
  };
  const removeButton = (x: Item) => <button type="button" className={"btn ghost small" + (sure === x.id ? " danger" : "")} aria-label={`${sure === x.id ? "Press again to remove" : "Remove"} ${x.text}`} onClick={() => void remove(x.id)}>{sure === x.id ? "Press again" : "Remove"}</button>;
  const [orig, setOrig] = useState<{ text: string; state: ItemState }>({ text: "", state: "todo" });
  const [draftText, setDraftText] = useState("");
  const [draftState, setDraftState] = useState<ItemState>("todo");
  const editSeq = useRef(0);
  const canEdit = typeof api.buildEditItem === "function";
  const canMove = typeof api.buildMoveItem === "function";

  const add = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText("");
    onOptimisticAdd(trimmed);
    try {
      await api.buildAdd(id, kind, trimmed);
      typed();
    } catch (e) {
      onRevertAdd(trimmed);
      say(plain(e));
    }
  };

  const startEdit = (item: Item) => {
    editSeq.current++;
    setEditId(item.id);
    setOrig({ text: item.text, state: item.state });
    setDraftText(item.text);
    setDraftState(item.state);
  };

  const saveEdit = async (itemId: string) => {
    if (!canEdit) { say("Editing items is not available here."); return; }
    const trimmed = draftText.trim();
    if (!trimmed) return;
    const patch: { text?: string; state?: ItemState } = {};
    if (trimmed !== orig.text) patch.text = trimmed;
    if (draftState !== orig.state) patch.state = draftState;
    if (patch.text === undefined && patch.state === undefined) { setEditId(null); return; }
    const mySeq = ++editSeq.current;
    try {
      await api.buildEditItem(id, kind, itemId, patch);
      if (editSeq.current === mySeq) setEditId(null);
      typed();
    } catch (e) { say(plain(e)); }
  };

  const cycle = async (item: Item) => {
    if (!canEdit || item.id.startsWith("tmp-")) return;
    try {
      await api.buildEditItem(id, kind, item.id, { state: CYCLE_STATE[item.state] });
    } catch (e) { say(plain(e)); }
  };

  const shift = async (itemId: string) => {
    if (!canMove || itemId.startsWith("tmp-")) return;
    try {
      await api.buildMoveItem(id, kind, itemId);
      typed();
    } catch (e) { say(plain(e)); }
  };

  return <>
    <ul className="items">
      {!items.length && !asked.length && <li className="muted">{kind === "goal" ? "No matching goals." : "No matching tasks."}</li>}
      {items.map((x) => {
        const isTmp = x.id.startsWith("tmp-");
        return (
          <li key={x.id} data-state={x.state}>
            <button
              type="button"
              className="state-dot-btn"
              title={canEdit && !isTmp ? `Click to mark as ${STATE[CYCLE_STATE[x.state]]}` : STATE[x.state]}
              aria-label={`${x.text}: ${STATE[x.state]}${canEdit && !isTmp ? ". Click to change status" : ""}`}
              disabled={!canEdit || isTmp}
              onClick={() => void cycle(x)}
            >
              <i aria-hidden="true" />
            </button>
            {editId === x.id ? (
              <form className="item-edit" onSubmit={(e) => { e.preventDefault(); void saveEdit(x.id); }}>
                <input aria-label="Edit item text" value={draftText} maxLength={400} onChange={(e) => setDraftText(e.target.value)} />
                <div className="actions">
                  <select className="btn small" aria-label="Item state" value={draftState} onChange={(e) => setDraftState(e.target.value as ItemState)}>
                    <option value="doing">Working on it</option>
                    <option value="todo">To do</option>
                    <option value="blocked">Stuck</option>
                    <option value="done">Done</option>
                  </select>
                  <button type="submit" className="btn small primary" disabled={!draftText.trim()}>Save</button>
                  <button type="button" className="btn ghost small" onClick={() => setEditId(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <>
                <div><b>{x.text}</b><span className="muted">{[STATE[x.state], x.who, x.note].filter(Boolean).join(" · ")}</span></div>
                {!isTmp && (
                  <div className="item-actions">
                    {canEdit && <button type="button" className="btn ghost small" onClick={() => startEdit(x)}>Edit</button>}
                    {canMove && <button type="button" className="btn ghost small" onClick={() => void shift(x.id)}>{kind === "goal" ? "To task" : "To goal"}</button>}
                    {removeButton(x)}
                  </div>
                )}
              </>
            )}
          </li>
        );
      })}
      {asked.map((x) => <li key={x.id} data-state="todo"><i aria-hidden="true" /><div><b>{x.text}</b><span className="muted">Waiting for the lead to pick it up</span></div><div className="item-actions">{removeButton(x)}</div></li>)}
    </ul>
    {on && <form className="add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(); }}><input aria-label={kind === "goal" ? "New goal" : "New task"} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "goal" ? "Add a goal" : "Add a small change, such as: make the title bigger"} maxLength={4000} /><button className="btn small" disabled={!text.trim()}>Add</button></form>}
  </>;
}
