import type { BuildPlan, Worker } from "@xray/engine";
import { sameModel, seatOf, type Seat } from "../../../../packages/engine/src/seat";
import { seats, useProfiles, useTitles } from "../lib/profiles";
import { choiceBrand, choiceKey, choiceModels, choiceName, choiceOf, choices, choiceSeat, type Choice } from "../lib/choices";
import { modelBrand } from "../lib/logos";
import { ProviderIcon } from "./Icon";

export type Team = Pick<BuildPlan, "workers" | "shareEqually" | "atOnce">;
export type Models = Record<string, { id: string; name: string }[]>;

export type Lead = Seat & { model: string };

export function selectTeam(team: Team, lead: Lead, list = team.workers): Team {
  const workers = list.filter(w => !sameModel(w, lead));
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

export function WorkerPicker({ team, lead: leader, models, change, missing = () => false, about, names, fixed = false }: {
  team: Team; lead: Lead; models: Models; change: (patch: Partial<Team>) => void;
  missing?: (s: Choice) => boolean; about?: (s: Choice) => string; /** other names than those of this computer */ names?: (s: Seat) => string; /** without the choice of how many at once */ fixed?: boolean;
}) {
  const title = useTitles(), profiles = useProfiles(), known = seats(profiles).map(seatOf);
  // one that was chosen and is gone stays visible, so that it can be taken out
  const gone = team.workers.filter((w, i, all) => profiles && w.profile && !known.includes(seatOf(w)) && all.findIndex((x) => seatOf(x) === seatOf(w)) === i);
  return <>
    {choices([...seats(profiles), ...gone.map(({ agent, profile }) => ({ agent, profile }))], models, [leader, ...team.workers]).map(s => {
      const a = s.agent, key = choiceKey(s), leads = choiceKey(choiceOf(leader)) === key, model = leader.model, chosen = team.workers.filter(w => choiceKey(choiceOf(w)) === key);
      const offered = new Map(s.service ? [] : [["", a === "opencode" ? "A free model" : "Its usual model"]]);
      for (const m of choiceModels(s, models)) if (m.id) offered.set(m.id, s.service ? m.name.replace(/^[^:]+: /, "") : m.name || m.id);
      for (const w of chosen) if (!offered.has(w.model)) offered.set(w.model, w.model);
      if (leads && !offered.has(model)) offered.set(model, model);
      const update = (list: Worker[]) => change(selectTeam(team, leader, [...team.workers.filter(w => choiceKey(choiceOf(w)) !== key), ...list]));
      const make = (id: string): Worker => chosen.find(w => w.model === id) ?? { ...choiceSeat(s), model: id, job: "any" };
      return <details className="model-group" key={key}>
        <summary><ProviderIcon provider={choiceBrand(s)} profile={s.profile} size={20} /> {choiceName(s, names ?? title)} &middot; {chosen.length} {chosen.length === 1 ? "helper" : "helpers"} <small className="muted">{gone.some(w => choiceKey(choiceOf(w)) === key) ? "Not on this computer any more" : about?.(s)}</small></summary>
        {(!missing(s) || chosen.length > 0) && <>
          <div className="actions">
            <button type="button" className="btn small" onClick={() => update([...offered.keys()].slice(0, 20).map(make))}>All</button>
            <button type="button" className="btn small" onClick={() => update([])}>None</button>
          </div>
          {[...offered].map(([id, name]) => {
            const lead = leads && model === id, w = chosen.find(x => x.model === id);
            return <div className="worker" key={id}>
              <label title={id}><input type="checkbox" disabled={lead} checked={lead || !!w} aria-label={choiceName(s) + " " + name}
                onChange={() => update(w ? chosen.filter(x => x !== w) : [...chosen, make(id)])} /> <ProviderIcon provider={modelBrand(a, id)} profile={s.profile} size={18} /> {name}{lead && " (lead)"}</label>
              {w && !team.shareEqually && <select className="btn small" aria-label={`Work for ${choiceName(s)} ${name}`} value={w.job}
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
