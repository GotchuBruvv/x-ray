import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { BuildPlan, Builder, Item, Worker } from "@xray/engine";
import { api, type AppState, type TermInfo } from "../lib/api";
import { ProviderIcon } from "./Icon";

const AGENTS: [Builder, string][] = [["claude-code", "Claude Code"], ["codex", "Codex"], ["antigravity", "Antigravity"]];
const KEY = "build.plan";
const FRESH: BuildPlan = {
  folder: "", goal: "", goals: [], lead: { agent: "claude-code", model: "", effort: "" },
  workers: [{ agent: "codex", model: "", job: "any" }, { agent: "antigravity", model: "", job: "check" }], atOnce: 2, crossCheck: true, branch: true, freedom: "ask",
};
function remembered(): BuildPlan {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? "null"); return p && p.lead && Array.isArray(p.workers) ? { ...FRESH, ...p, goal: "", goals: [] } : FRESH; } catch { return FRESH; }
}

type Models = Record<string, { id: string; name: string }[]>;
type Found = Record<string, boolean>;

/** The right-hand pane for building: choose who does what, start, then follow and steer it in the terminal. */
export function BuildPane({ app, terms, say, onStarted }: { app: AppState | null; terms: TermInfo[]; say: (m: string) => void; onStarted: () => void }) {
  const [open, setOpen] = useState<string>(() => terms.at(-1)?.id ?? "new");
  const shown = terms.some((t) => t.id === open) ? open : "new";
  return (
    <div className="build">
      <div className="build-tabs" role="tablist" aria-label="Builds">
        <button role="tab" aria-selected={shown === "new"} onClick={() => setOpen("new")}>New build</button>
        {terms.map((t) => <button key={t.id} role="tab" aria-selected={shown === t.id} onClick={() => setOpen(t.id)}><span className={"dot " + (t.exit === null ? "live" : "")} />{t.title}</button>)}
      </div>
      {shown === "new" ? <Plan app={app} say={say} onOpen={(id, build) => { setOpen(id); if (build) onStarted(); }} /> : <Term key={shown} info={terms.find((t) => t.id === shown)!} say={say} onClose={() => setOpen("new")} />}
    </div>
  );
}

function Plan({ app, say, onOpen }: { app: AppState | null; say: (m: string) => void; onOpen: (id: string, build: boolean) => void }) {
  const [p, setP] = useState(remembered);
  const [models, setModels] = useState<Models>({});
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState("");
  const roots = app?.settings.roots ?? [];
  const folder = roots.includes(p.folder) ? p.folder : roots[0] ?? "";
  const change = (x: Partial<BuildPlan>) => { setP({ ...p, ...x }); setPreview(""); };
  useEffect(() => { void api.buildAgents().then(setFound); for (const [a] of AGENTS) void api.buildModels(a).then((m) => setModels((x) => ({ ...x, [a]: m }))); }, []);
  const plan = { ...p, folder };
  const worker = (a: Builder) => p.workers.find((w) => w.agent === a);
  const setWorker = (a: Builder, x: Partial<Worker> | null) => change({ workers: AGENTS.flatMap(([id]) => id === a ? (x ? [{ agent: a, model: "", job: "any" as const, ...worker(a), ...x }] : []) : worker(id) ?? []) });
  const pick = (a: Builder, value: string, set: (m: string) => void, label: string) => (
    <select className="btn small" aria-label={label} value={value} onChange={(e) => set(e.target.value)}><option value="">Its usual model</option>{(models[a] ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
  );
  const missing = (a: Builder) => found && !found[a];
  const start = async () => {
    setBusy(true); setErr("");
    try { localStorage.setItem(KEY, JSON.stringify({ ...plan, goal: "", goals: [] })); onOpen(await api.buildStart(plan), true); }
    catch (e) { setErr(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "")); }
    finally { setBusy(false); }
  };
  return (
    <div className="build-form">
      <h2>Build</h2>
      <label className="field"><span>What should it build?</span><textarea rows={5} value={p.goal} onChange={(e) => change({ goal: e.target.value })} placeholder="Describe the result you want, and anything it must not touch." /></label>
      <label className="field"><span>Goals <span className="muted">(optional)</span></span><textarea rows={3} value={p.goals.join("\n")} onChange={(e) => change({ goals: e.target.value.split("\n") })} placeholder={"One per line. For example:\nAll tests pass\nIt opens in under two seconds"} /></label>
      <label className="field"><span>Where?</span>
        <div className="actions">{roots.length > 0 && <select className="btn small grow" value={folder} onChange={(e) => change({ folder: e.target.value })}>{roots.map((r) => <option key={r} value={r}>{r}</option>)}</select>}
          <button className="btn small" onClick={async () => { const r = await api.pickRoot(); if (!r || !app) return; if (!roots.includes(r)) await api.saveSetup({ ...app.settings, roots: [...roots, r] }).catch((e) => say(String(e))); change({ folder: r }); }}>Choose folder</button></div>
      </label>

      <fieldset><legend>Who leads?</legend>
        <p className="muted">The lead plans, hands out work and puts it together.</p>
        <div className="choice">{AGENTS.map(([a, l]) => <button key={a} aria-pressed={p.lead.agent === a} disabled={!!missing(a)} title={missing(a) ? "Not installed" : undefined} onClick={() => change({ lead: { agent: a, model: "", effort: p.lead.effort }, workers: p.workers })}><ProviderIcon provider={a} size={22} />{l}</button>)}</div>
        <div className="actions">{pick(p.lead.agent, p.lead.model, (model) => change({ lead: { ...p.lead, model } }), "Model for the lead")}
          <select className="btn small" aria-label="How hard it thinks" value={p.lead.effort} onChange={(e) => change({ lead: { ...p.lead, effort: e.target.value as BuildPlan["lead"]["effort"] } })}><option value="">Usual thinking</option><option value="low">Thinks briefly</option><option value="medium">Thinks</option><option value="high">Thinks hard</option><option value="xhigh">Thinks very hard</option></select></div>
      </fieldset>

      <fieldset><legend>Who may it use?</legend>
        <p className="muted">It decides when to use them. Each one runs on your own account and counts towards its limit.</p>
        {AGENTS.map(([a, l]) => { const w = worker(a); return (
          <div key={a} className="worker">
            <label className="filter-row"><input type="checkbox" className="sr-only" checked={!!w} disabled={!!missing(a)} onChange={() => setWorker(a, w ? null : {})} /><span className={"check " + (w ? "on" : "")} aria-hidden="true" /><ProviderIcon provider={a} size={20} />{l}{missing(a) && <span className="muted">not installed</span>}</label>
            {w && <div className="actions">{pick(a, w.model, (model) => setWorker(a, { model }), `Model for ${l}`)}<select className="btn small" aria-label={`Work for ${l}`} value={w.job} onChange={(e) => setWorker(a, { job: e.target.value as Worker["job"] })}><option value="any">Any work</option><option value="build">Building</option><option value="check">Testing and checking</option></select></div>}
          </div>); })}
      </fieldset>

      <fieldset><legend>How?</legend>
        <div className="line"><span>May it change files?</span><div className="seg"><button aria-pressed={p.freedom === "ask"} onClick={() => change({ freedom: "ask" })}>Ask me first</button><button aria-pressed={p.freedom === "edits"} onClick={() => change({ freedom: "edits" })}>Yes</button></div></div>
        {p.freedom === "edits" && <p className="muted">It can edit files in the folder and start the workers above without asking. For other commands it still follows its own rules for asking you.</p>}
        {p.workers.length > 0 && <div className="line"><span>Workers at once</span><div className="seg">{[1, 2, 3, 4].map((n) => <button key={n} aria-pressed={p.atOnce === n} onClick={() => change({ atOnce: n })}>{n}</button>)}</div></div>}
        {p.workers.length > 0 && <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.crossCheck} onChange={() => change({ crossCheck: !p.crossCheck })} /><span className={"check " + (p.crossCheck ? "on" : "")} aria-hidden="true" />A different AI checks every change</label>}
        <label className="filter-row"><input type="checkbox" className="sr-only" checked={p.branch} onChange={() => change({ branch: !p.branch })} /><span className={"check " + (p.branch ? "on" : "")} aria-hidden="true" />Keep the work on its own Git branch</label>
      </fieldset>

      {err && <p className="callout err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn primary" disabled={busy || !p.goal.trim() || !folder || !!missing(p.lead.agent)} onClick={() => void start()}>{busy ? "Starting…" : "Start building"}</button>
        <button className="btn" disabled={!p.goal.trim() || !folder} onClick={async () => { try { setPreview(preview ? "" : await api.buildPreview(plan)); } catch (e) { setErr(String((e as Error).message)); } }}>{preview ? "Hide instructions" : "See its instructions"}</button>
        <button className="btn" disabled={!folder} onClick={async () => { try { onOpen(await api.termShell(folder), false); } catch (e) { setErr(String((e as Error).message)); } }}>Just a terminal</button>
      </div>
      {preview && <pre className="code">{preview}</pre>}
    </div>
  );
}

function Term({ info, say, onClose }: { info: TermInfo; say: (m: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [list, setList] = useState<"goals" | "tasks">("goals");
  const on = info.exit === null;
  useEffect(() => {
    const css = getComputedStyle(document.documentElement), c = (n: string) => css.getPropertyValue(n).trim();
    const t = new Terminal({ fontFamily: '"Geist Mono Variable", Consolas, monospace', fontSize: 12, lineHeight: 1.2, cursorBlink: true, scrollback: 8000, theme: { background: c("--bg"), foreground: c("--text"), cursor: c("--text"), selectionBackground: "#7d7d7866" } });
    const fit = new FitAddon();
    t.loadAddon(fit); t.open(box.current!);
    let live = false; const early: string[] = [];
    const off = api.onTerm((id, d) => { if (id !== info.id) return; if (live) t.write(d); else early.push(d); });
    void api.termText(info.id).then((text) => { t.write(text); live = true; }); // the text already holds what came early
    const typed = t.onData((d) => void api.termWrite(info.id, d));
    // Ctrl+C copies when something is selected and otherwise reaches the program, as in Windows Terminal
    t.attachCustomKeyEventHandler((e) => { if (e.type === "keydown" && e.ctrlKey && !e.altKey && e.code === "KeyC" && t.hasSelection()) { void navigator.clipboard.writeText(t.getSelection()); t.clearSelection(); return false; } return true; });
    const size = () => { if (!box.current?.clientWidth) return; fit.fit(); void api.termResize(info.id, t.cols, t.rows); };
    const ro = new ResizeObserver(size); ro.observe(box.current!);
    size(); t.focus();
    return () => { off(); typed.dispose(); ro.disconnect(); t.dispose(); };
  }, [info.id]);
  const act = async (what: "stop" | "pause" | "resume") => {
    const r = await api.termAct(info.id, what).catch(() => "failed");
    if (r === "ok" || r === "partly") setPaused(what === "pause"); else if (r !== "cancelled") say("That did not work.");
  };
  const p = info.progress, builds = !!info.agent;
  const done = (l: Item[]) => l.filter((x) => x.state === "done").length;
  const goals = p?.goals ?? [], tasks = p?.tasks ?? [], share = goals.length + tasks.length ? Math.round(((done(goals) + done(tasks)) / (goals.length + tasks.length)) * 100) : 0;
  return (
    <div className={"term" + (builds ? " with-plan" : "")}>
      <div className="term-head"><span className="mono muted">{info.folder}</span>
        {on ? <div className="actions"><button className="btn small" onClick={() => void act(paused ? "resume" : "pause")}>{paused ? "Resume" : "Pause"}</button><button className="btn small danger" onClick={() => void act("stop")}>Stop</button></div>
          : <div className="actions"><span className="muted">Ended</span><button className="btn small" onClick={() => { void api.termClose(info.id); onClose(); }}>Close</button></div>}</div>
      {builds && <section className="plan-pane" aria-label="Progress">
        <div className="plan-now"><b>{share}%</b><div><div className="bar" role="img" aria-label={`${share}% done`}><i style={{ width: `${share}%` }} /></div><p aria-live="polite">{!on ? (share === 100 ? "Finished" : "It ended before everything was done") : p?.now === "Starting" ? "Starting. If it asks something below, such as whether you trust this folder, answer it there." : p?.now || "Reading the project"}</p></div></div>
        <div className="seg" role="tablist" aria-label="Plan">{([["goals", `Goals ${done(goals)}/${goals.length}`], ["tasks", `Tasks ${done(tasks)}/${tasks.length}`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={list === k} aria-pressed={list === k} onClick={() => setList(k)}>{l}</button>)}</div>
        <Items key={list} kind={list === "goals" ? "goal" : "task"} items={list === "goals" ? goals : tasks} asked={info.asked.filter((a) => a.note === (list === "goals" ? "goal" : "task"))} on={on} id={info.id} say={say} />
      </section>}
      <div className="term-box" ref={box} onKeyDown={(e) => e.stopPropagation()} />
      {on && info.agent && <p className="muted term-hint">Type here to answer it or change its course.</p>}
    </div>
  );
}

const STATE: Record<Item["state"], string> = { todo: "To do", doing: "Working on it", done: "Done", blocked: "Stuck" };

/** Goals or tasks as the lead reports them, and a box to add one while it works. */
function Items({ kind, items, asked, on, id, say }: { kind: "goal" | "task"; items: Item[]; asked: Item[]; on: boolean; id: string; say: (m: string) => void }) {
  const [text, setText] = useState("");
  const add = async () => { try { await api.buildAdd(id, kind, text); setText(""); } catch (e) { say(String((e as Error).message).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "")); } };
  return <>
    <ul className="items">
      {!items.length && !asked.length && <li className="muted">{kind === "goal" ? "No goals yet." : "The lead is still planning. You can already add tasks."}</li>}
      {items.map((x) => <li key={x.id} data-state={x.state}><i aria-hidden="true" /><div><b>{x.text}</b><span className="muted">{[STATE[x.state], x.who, x.note].filter(Boolean).join(" · ")}</span></div>{on && x.state !== "done" && <button className="btn ghost small" onClick={() => void api.buildDrop(id, x.id)}>Drop</button>}</li>)}
      {asked.map((x) => <li key={x.id} data-state="todo"><i aria-hidden="true" /><div><b>{x.text}</b><span className="muted">Sent to the lead</span></div></li>)}
    </ul>
    {on && <form className="add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(); }}><input aria-label={kind === "goal" ? "New goal" : "New task"} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "goal" ? "Add a goal" : "Add a small change, such as: make the title bigger"} maxLength={4000} /><button className="btn small" disabled={!text.trim()}>Add</button></form>}
  </>;
}
