import { useState } from "react";
import type { BuildPlan, Worker } from "@xray/engine";
import { modelName, seatName } from "../../../../packages/engine/src/team";
import { seatFrom, seatOf, type Seat } from "../../../../packages/engine/src/seat";
import { api, type TermInfo } from "../lib/api";
import { plainErr } from "../lib/hub";
import { choiceKey, choiceModels, choiceName, choices } from "../lib/choices";
import { logoStyle, modelBrand } from "../lib/logos";
import { WorkerPicker, type Models } from "./WorkerPicker";

type Model = Pick<Worker, "agent" | "model" | "profile">;
export const keyOf = (m: Model) => `${seatOf(m)}|${m.model}`;
export const ofKey = (k: string): Model => { const at = k.indexOf("|"); return { ...seatFrom(k.slice(0, at)), model: k.slice(at + 1) }; };

/** Every model of every app in one list. */
export function AnyModel({ models, agents, value, onChange, label, none }: { models: Models; agents: Seat[]; value: string; onChange: (key: string) => void; label: string; none: string }) {
  const known = agents.some((s) => value === `${seatOf(s)}|` || models[s.agent]?.some((m) => `${seatOf(s)}|${m.id}` === value));
  return <select className="btn small model-select logos" style={logoStyle(value ? modelBrand(ofKey(value).agent, ofKey(value).model) : null)} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{none}</option>{value && !known && <option value={value}>{modelName(ofKey(value))}</option>}
    {choices(agents, models).map((s) => <optgroup key={choiceKey(s)} label={choiceName(s)}>{!s.service && <option value={`${seatOf(s)}|`} style={logoStyle(s.agent)}>{seatName(s)}: {s.agent === "opencode" ? "a free model" : "usual model"}</option>}{choiceModels(s, models).filter((m) => m.id).map((m) => <option key={m.id} value={`${seatOf(s)}|${m.id}`} style={logoStyle(modelBrand(s.agent, m.id))}>{m.name}</option>)}</optgroup>)}
  </select>;
}

/** Before a build: which model does which of the listed tasks. */
export function TaskOwners({ tasks, owners = [], models, agents, onChange }: { tasks: string[]; owners?: BuildPlan["owners"]; models: Models; agents: Seat[]; onChange: (o: NonNullable<BuildPlan["owners"]>) => void }) {
  const list = [...new Set(tasks.map((t) => t.trim()).filter(Boolean))];
  if (!list.length) return null;
  return <div className="task-owners" role="group" aria-label="Who does which task"><span className="muted">Give a task to a certain model, or leave it to the lead.</span>
    {list.map((task) => { const by = owners.find((o) => o.task === task); return <div key={task}><span title={task}>{task}</span>
      <AnyModel models={models} agents={agents} value={by ? keyOf(by) : ""} none="The lead decides" label={`Who does: ${task}`} onChange={(k) => onChange([...owners.filter((o) => o.task !== task && list.includes(o.task)), ...(k ? [{ task, ...ofKey(k) }] : [])])} /></div>; })}</div>;
}

/** While a build runs: which models may help, and tasks for one of them. */
export function TeamPanel({ info, models, agents, say, typed }: { info: TermInfo; models: Models; agents: Seat[]; say: (m: string) => void; typed: () => void }) {
  const plan = info.plan!, [draft, setDraft] = useState<Worker[] | null>(null), [to, setTo] = useState(""), [picked, setPicked] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const open = (info.progress?.tasks ?? []).filter((t) => t.state !== "done"), chosen = picked.filter((id) => open.some((t) => t.id === id));
  const send = async (o: Omit<Parameters<typeof api.buildTeam>[0], "id">, after: () => void) => {
    setBusy(true);
    try { const r = await api.buildTeam({ id: info.id, ...o }); after(); say(r === "later" ? "Saved. The lead is asking you something first: answer that below. It reads the change before it gives out more work." : "It is typed in the terminal below. Press Enter there to send it now."); typed(); } catch (e) { say(plainErr(e)); } finally { setBusy(false); }
  };
  return <details className="model-pool team-panel"><summary>Models and who does what <span className="muted">{plan.workers.length ? `${plan.workers.length} may help` : "nobody helps"}</span></summary>
    <h4>Give tasks to a model</h4>
    {open.length ? <><div className="team-tasks">{open.map((t) => <label key={t.id}><input type="checkbox" checked={chosen.includes(t.id)} onChange={() => setPicked(chosen.includes(t.id) ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])} /><span><b>{t.id}</b> {t.text}{t.who && <small className="muted"> {t.who}</small>}</span></label>)}</div>
      <div className="actions"><AnyModel models={models} agents={agents} value={to} onChange={setTo} label="Model for these tasks" none="Choose a model" /><button type="button" className="btn small primary" disabled={busy || !to || !chosen.length} onClick={() => void send({ give: { tasks: chosen, ...ofKey(to) } }, () => { setPicked([]); setDraft((d) => d && !d.some((w) => keyOf(w) === to) && keyOf(plan.lead) !== to ? [...d, { ...ofKey(to), job: "any" }] : d); })}>{chosen.length > 1 ? `Give it ${chosen.length} tasks` : "Give it this task"}</button></div></>
      : <p className="muted">Open tasks appear here once the lead has written its plan.</p>}
    <h4>Models that may help</h4>
    <WorkerPicker team={{ workers: draft ?? plan.workers, atOnce: plan.atOnce }} fixed lead={plan.lead} models={models} missing={(s) => !agents.some((a) => seatOf(a) === seatOf(s))} change={(x) => { if (x.workers) setDraft(x.workers); }} />
    {draft && <div className="actions"><button type="button" className="btn small primary" disabled={busy} onClick={() => void send({ workers: draft }, () => setDraft(null))}>Use these models from now on</button><button type="button" className="btn small" onClick={() => setDraft(null)}>Cancel</button></div>}
  </details>;
}
