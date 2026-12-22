import type { Builder, BuildPlan, Worker } from "@xray/engine";
import { NAME } from "../../../../packages/engine/src/team";
import { ProviderIcon } from "./Icon";

export type Team = Pick<BuildPlan, "workers" | "shareEqually" | "atOnce">;
export type Models = Record<string, { id: string; name: string }[]>;

export function selectTeam(team: Team, agent: string, model: string, list = team.workers): Team {
  const workers = list.filter(w => w.agent !== agent || w.model !== model);
  const shareEqually = !!team.shareEqually && workers.length > 0;
  return { workers, shareEqually, atOnce: shareEqually && workers.length !== team.workers.length ? Math.min(12, workers.length + 1) : team.atOnce };
}

export function ShareSwitch({ team, change }: { team: Team; change: (patch: Partial<Team>) => void }) {
  const disabled = !team.workers.length;
  return <div className="auto-row">
    <button type="button" className="switch" role="switch" aria-checked={!!team.shareEqually} disabled={disabled} aria-label="Share the work equally"
      onClick={() => change({ shareEqually: !team.shareEqually, atOnce: team.shareEqually ? team.atOnce : Math.min(12, team.workers.length + 1) })}><i /></button>
    <div><b>Share the work equally</b><p className="muted">The lead gives every chosen model about the same number of tasks and keeps them all busy at the same time.</p>
      {disabled && <p>Choose at least two models. The lead counts as one.</p>}</div>
  </div>;
}

export function WorkerPicker({ team, agent, model, models, change, missing = () => false, about, fixed = false }: {
  team: Team; agent: string; model: string; models: Models; change: (patch: Partial<Team>) => void;
  missing?: (a: Builder) => boolean; about?: (a: Builder) => string; /** without the choice of how many at once */ fixed?: boolean;
}) {
  return <>
    {(Object.keys(NAME) as Builder[]).map(a => {
      const chosen = team.workers.filter(w => w.agent === a);
      const choices = new Map([["", a === "opencode" ? "A free model" : "Its usual model"]]);
      for (const m of models[a] ?? []) if (m.id) choices.set(m.id, m.name || m.id);
      for (const w of chosen) if (!choices.has(w.model)) choices.set(w.model, w.model);
      if (agent === a && !choices.has(model)) choices.set(model, model);
      const update = (list: Worker[]) => change(selectTeam(team, agent, model, [...team.workers.filter(w => w.agent !== a), ...list]));
      const make = (id: string): Worker => chosen.find(w => w.model === id) ?? { agent: a, model: id, job: "any" };
      return <details className="model-group" key={a}>
        <summary><ProviderIcon provider={a} size={20} /> {NAME[a]} &middot; {chosen.length} {chosen.length === 1 ? "helper" : "helpers"} <small className="muted">{about?.(a)}</small></summary>
        {!missing(a) && <>
          <div className="actions">
            <button type="button" className="btn small" onClick={() => update([...choices.keys()].slice(0, 20).map(make))}>All</button>
            <button type="button" className="btn small" onClick={() => update([])}>None</button>
          </div>
          {[...choices].map(([id, name]) => {
            const lead = agent === a && model === id, w = chosen.find(x => x.model === id);
            return <div className="worker" key={id}>
              <label title={id}><input type="checkbox" disabled={lead} checked={lead || !!w} aria-label={NAME[a] + " " + name}
                onChange={() => update(w ? chosen.filter(x => x !== w) : [...chosen, make(id)])} /> {name}{lead && " (lead)"}</label>
              {w && !team.shareEqually && <select className="btn small" aria-label={`Work for ${NAME[a]} ${name}`} value={w.job}
                onChange={e => update(chosen.map(x => x === w ? { ...w, job: e.target.value as Worker["job"] } : x))}>
                <option value="any">Any work</option><option value="build">Building</option><option value="check">Testing and checking</option>
              </select>}
            </div>;
          })}
        </>}
      </details>;
    })}
    {!fixed && !!team.workers.length && <label className="line">Workers at once
      <select className="btn small" value={team.atOnce} onChange={e => change({ atOnce: Number(e.target.value) })}>
        {Array.from({ length: 12 }, (_, i) => <option key={i}>{i + 1}</option>)}
      </select>
    </label>}
  </>;
}
