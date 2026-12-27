import type { GEdge, GNode, GraphState } from "@xray/graph";
import type { Builder, BuildPlan, Item } from "@xray/engine";
import { NAME } from "../../../../packages/engine/src/team";
import { seatOf } from "../../../../packages/engine/src/seat";

export interface Change { path: string; name: string; at: number; added?: number; removed?: number }
export interface Working { agent: Builder; /** a second sign-in of that app */ profile?: string; lead: boolean; models: string[]; doing: Item[]; done: number; total: number; /** the tool it uses right now */ tool: string; changes: Change[]; files: number; at: number }

/** "Codex", "Codex (gpt-6.1)" and "Claude Code + Codex" all name Codex; "Codexter" does not, and "Codex work" is the profile work of it. */
const names = (who: string, agent: Builder, profile: string | undefined, others: string[]) => new RegExp(`(^|[^a-z0-9])${NAME[agent]}${profile ? ` ${profile}` : others.length ? `(?! (?:${others.join("|")})(?:[^a-z0-9_-]|$))` : ""}([^a-z0-9_-]|$)`, "i").test(who);
/** What an AI app keeps for itself, such as its plans in ~/.claude, and temporary files are no change of the project. */
const own = (path: string, root: string) => path.startsWith(root) ? path.startsWith(root + ".xray/") : /\/(\.[^/]+|temp|tmp)\//.test(path);
const plain = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** What one of them does at this moment. `waits`: the lead asks the person something, or shows a plan; `limit`: the build waits for a limit. */
export function doingNow(r: Pick<Working, "lead" | "doing" | "tool">, build: { on: boolean; paused: boolean; waits: boolean; limit: boolean }): { state: "stopped" | "paused" | "asks" | "waiting" | "working"; busy: boolean } {
  const busy = build.on && !build.paused && !build.limit && (r.lead ? !build.waits : r.doing.length > 0 || !!r.tool);
  return { busy, state: !build.on ? "stopped" : build.paused ? "paused" : busy ? "working" : r.lead && !build.limit ? "asks" : "waiting" };
}

/** Who works on a build, on what, and what they changed last. The tasks come from the lead's own list, the changes from what X-RAY saw live.
 *  An AI can work in several projects at once, so only sessions that touched a file of this folder since the build began count for it. */
export function whoWorks(plan: BuildPlan, tasks: Item[], state: Pick<GraphState, "nodes" | "edges"> | null, folder: string, since: number): Working[] {
  const root = plain(folder) + "/", touched = new Set<string>(), wrote = new Map<string, { edge: GEdge; file: GNode }[]>();
  const agents = new Map([...(state?.nodes.values() ?? [])].filter((n) => n.type === "agent" && n.provider && !n.sessionId?.startsWith("bot:")).map((n) => [n.id, n]));
  if (agents.size) for (const edge of state!.edges.values()) {
    if (edge.lastAt < since || !edge.to.startsWith("file:") || !agents.has(edge.from)) continue;
    const file = state!.nodes.get(edge.to);
    if (!file) continue;
    const path = plain(edge.to.slice(5));
    if (path.startsWith(root)) touched.add(edge.from);
    if ((edge.verb === "WRITES" || edge.verb === "MODIFIES") && !own(path, root)) { const list = wrote.get(edge.from); if (list) list.push({ edge, file }); else wrote.set(edge.from, [{ edge, file }]); }
  }
  const team = new Map<string, { agent: Builder; profile?: string; lead: boolean; models: string[] }>();
  for (const [i, w] of [plan.lead, ...plan.workers].entries()) {
    const row = team.get(seatOf(w)) ?? { agent: w.agent, ...(w.profile ? { profile: w.profile } : {}), lead: i === 0, models: [] };
    if (w.model && !row.models.includes(w.model)) row.models.push(w.model);
    team.set(seatOf(w), row);
  }
  const rows = [...team.values()], tasksOf = (r: (typeof rows)[number]) => tasks.filter((t) => names(t.who, r.agent, r.profile, rows.flatMap((x) => x.agent === r.agent && x.profile ? [x.profile] : [])));
  /** A session says which app it is, not which profile: with several of them it counts for the only one that has work. */
  const sure = (r: (typeof rows)[number]) => { const same = rows.filter((x) => x.agent === r.agent), busy = same.filter((x) => x.lead || tasksOf(x).some((t) => t.state === "doing")); return same.length === 1 || busy.length === 1 && busy[0] === r; };
  return rows.map((row) => {
    const { agent } = row, mine = tasksOf(row), sessions = sure(row) ? [...agents.values()].filter((n) => n.provider === agent && touched.has(n.id)) : [];
    const files = new Map<string, Change>();
    for (const { edge, file } of sessions.flatMap((n) => wrote.get(n.id) ?? [])) {
      const old = files.get(file.id), counted = edge.firstAt >= since, sum = (a?: number, b?: number) => a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);
      files.set(file.id, { path: file.id.slice(5), name: file.label, at: Math.max(old?.at ?? 0, edge.lastAt), added: sum(old?.added, counted ? edge.linesAdded : undefined), removed: sum(old?.removed, counted ? edge.linesRemoved : undefined) });
    }
    // Only the newest session: an older one that broke off never said that its tool ended.
    const newest = sessions.filter((n) => n.status !== "ended").sort((a, b) => b.lastAt - a.lastAt)[0];
    return { ...row, doing: mine.filter((t) => t.state === "doing"), done: mine.filter((t) => t.state === "done").length, total: mine.length,
      tool: String(newest?.meta.current_tool ?? ""), changes: [...files.values()].sort((a, b) => b.at - a.at).slice(0, 3), files: files.size, at: Math.max(0, ...sessions.map((n) => n.lastAt)) };
  });
}
