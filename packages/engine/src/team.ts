import type { BuildPlan, Builder, Worker } from "./build.ts";
import type { Item } from "./progress.ts";
import type { Seat } from "./seat.ts";

export const NAME: Record<Builder, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };

type Model = Pick<Worker, "agent" | "model" | "profile">;
/** "Codex", or "Claude Code claude2" for a second profile. */
export const seatName = (s: Seat) => s.profile ? `${NAME[s.agent]} ${s.profile}` : NAME[s.agent];
export const modelName = (w: Model) => `${seatName(w)} (${w.model || "usual model"})`;

export function taskCounts(plan: BuildPlan, tasks: Item[]) {
  const counts = new Map([plan.lead, ...plan.workers].map(w => {
    const name = modelName(w);
    return [name, { name, done: 0, total: 0 }];
  }));
  for (const task of tasks) {
    const row = counts.get(task.who);
    if (!row) continue;
    row.total++;
    if (task.state === "done") row.done++;
  }
  return [...counts.values()];
}
