import type { Builds, Teams, Working } from "@xray/remote";
import type { GraphState } from "@xray/graph";
import { sortItems, type Item } from "@xray/engine";
import { seatOf } from "../../../packages/engine/src/seat.ts"; // the phone check knows only the progress part of the engine
import { doingNow, whoWorks } from "../src/lib/working.ts";
import type { TermInfo } from "./terminals.ts";
import type { Limit } from "./limits.ts";

type Live = Pick<GraphState, "nodes" | "edges"> | null;
/** The same rows as "Who is working" on the computer, with the names of files and without their folders. */
function teamOf(t: TermInfo, paused: Set<string>, live: Live): Working[] | undefined {
  const plan = t.plan, asks = t.asking || t.progress?.ask === "plan";
  if (!plan?.lead || t.exit !== null) return;
  return whoWorks({ ...plan, workers: plan.workers ?? [] }, t.progress?.tasks ?? [], live, t.folder, t.startedAt).map((r) => ({
    agent: r.agent, profile: r.profile, lead: r.lead, models: r.models, tool: r.tool, doing: r.doing.map((x) => x.text), done: r.done, total: r.total, files: r.files,
    state: doingNow(r, { on: true, paused: paused.has(t.id), waits: asks, limit: t.waitUntil !== null }).state,
    changes: r.changes.map(({ name, added, removed }) => ({ name, added, removed })),
  }));
}
export const phoneTeams = (terms: TermInfo[], paused: Set<string>, live: Live): Teams =>
  ({ builds: terms.filter((t) => t.plan).slice(0, 8).flatMap((t) => { const team = teamOf(t, paused, live); return team ? [{ id: t.id, team }] : []; }) });

export function phoneBuilds(terms: TermInfo[], usage: Limit[], paused = new Set<string>(), projects: Builds["projects"] = [], live: Live = null): Builds {
  const builds = terms.filter(t => t.plan).slice(0, 8).map(t => {
    const p = t.progress, goals = p?.goals ?? [], tasks = p?.tasks ?? [];
    const all = [...goals, ...tasks];
    const share = all.length ? Math.round(100 * all.filter(x => x.state === "done").length / all.length) : 0;
    // What is being done comes first, so that a long list is cut at its finished end.
    const waits = (kind: "goal" | "task") => (t.asked ?? []).filter((x) => x?.note === kind).map(({ id, text, state }) => ({ id, text, state, who: "", waits: true }));
    const items = (list: Item[], kind: "goal" | "task") => [...waits(kind), ...sortItems(list).map(({ id, text, state, who }) => ({ id, text, state, who }))].slice(0, 60);
    const running = t.exit === null;
    return {
      id: t.id, title: t.title, name: t.name, edit: true, began: t.startedAt, project: t.folder.split(/[\\/]/).filter(Boolean).pop() ?? "",
      running, agent: t.plan?.lead?.agent, helpers: (t.plan?.workers ?? []).map(w => w.agent), paused: running && paused.has(t.id),
      now: p?.now ?? "", share, goals: items(goals, "goal"), tasks: items(tasks, "task"),
      asking: running && (t.asking || p?.ask === "plan"), waitUntil: t.waitUntil, auto: !!t.plan?.auto, team: teamOf(t, paused, live),
    };
  });
  const limits = usage.map(({ agent, profile, name, used, resetsAt }) => ({ agent: seatOf({ agent, profile }), name, used, resetsAt }));
  return { builds, limits, projects };
}

export function throttleBuilds(send: () => void, ms = 1000) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      send();
    }, ms);
  };
}
