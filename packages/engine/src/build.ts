import { PROGRESS_RULES } from "./progress.ts";

/**
 * Turns the choices in the Build pane into one command for the orchestrator's own command-line app. X-RAY adds no AI of its
 * own: every agent runs with the login and limits the user already has.
 */
export const BUILDERS = ["claude-code", "codex", "antigravity"] as const;
export type Builder = (typeof BUILDERS)[number];
export const EFFORTS = ["", "low", "medium", "high", "xhigh"] as const;
export interface Worker { agent: Builder; model: string; job: "any" | "build" | "check" }
export interface BuildPlan {
  folder: string; goal: string;
  /** what must be true when it is finished, one per line in the Goals list */
  goals: string[];
  lead: { agent: Builder; model: string; effort: (typeof EFFORTS)[number] };
  workers: Worker[];
  atOnce: number;
  /** another AI than the one that wrote a change has to check it */
  crossCheck: boolean;
  /** work on a new Git branch and leave the current one alone */
  branch: boolean;
  /** "ask": confirm every change in the terminal. "edits": may edit files and start its workers without asking. */
  freedom: "ask" | "edits";
}
/** Files X-RAY hands to the agents so that their steps show up on the map. Null when a part is not available. */
export interface BuildParts { claudeSettings: string | null; codexWrapper: string | null }

const NAME: Record<Builder, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity" };
const isBuilder = (x: unknown): x is Builder => BUILDERS.includes(x as Builder);
const isModel = (x: unknown): x is string => typeof x === "string" && /^[\w.:-]{0,80}$/.test(x) && !x.startsWith("-");

/** Checks a plan that came from the window. Throws a sentence that can be shown as it is. */
export function checkPlan(raw: unknown): BuildPlan {
  const o = (raw ?? {}) as Record<string, any>, lead = o.lead ?? {};
  if (typeof o.folder !== "string" || !o.folder) throw new Error("Choose a folder.");
  if (typeof o.goal !== "string" || !o.goal.trim()) throw new Error("Say what to build.");
  if (o.goal.length > 12_000 || /\0/.test(o.goal)) throw new Error("That description is too long. Put the details in a file in the folder and mention it.");
  if (o.goals !== undefined && (!Array.isArray(o.goals) || o.goals.length > 40 || !o.goals.every((g: unknown) => typeof g === "string" && g.length <= 400))) throw new Error("Shorten the goals.");
  if (!isBuilder(lead.agent) || !isModel(lead.model) || !EFFORTS.includes(lead.effort)) throw new Error("Choose who leads.");
  if (!Array.isArray(o.workers) || o.workers.length > 6 || !o.workers.every((w: any) => isBuilder(w?.agent) && isModel(w.model) && ["any", "build", "check"].includes(w.job))) throw new Error("Choose the workers again.");
  if (!Number.isInteger(o.atOnce) || o.atOnce < 1 || o.atOnce > 6) throw new Error("Choose how many may work at once.");
  if (o.freedom !== "ask" && o.freedom !== "edits") throw new Error("Choose how freely it may work.");
  return {
    folder: o.folder, goal: o.goal.trim(), goals: (o.goals ?? []).map((g: string) => g.replace(/[\0-\x1f\x7f]+/g, " ").trim()).filter(Boolean), lead: { agent: lead.agent, model: lead.model, effort: lead.effort },
    workers: o.workers.map((w: Worker) => ({ agent: w.agent, model: w.model, job: w.job })), atOnce: o.atOnce, crossCheck: o.crossCheck === true, branch: o.branch === true, freedom: o.freedom,
  };
}

const slash = (p: string) => p.replace(/\\/g, "/");

/** How the lead starts a worker from its own terminal. */
export function workerCommand(w: Worker, parts: BuildParts): string {
  const model = w.model ? ` --model ${w.model}` : "";
  switch (w.agent) {
    case "claude-code": return `claude -p "<task>"${model} --permission-mode acceptEdits${parts.claudeSettings ? ` --settings "${slash(parts.claudeSettings)}"` : ""}`;
    case "codex": return `${parts.codexWrapper ? `node "${slash(parts.codexWrapper)}"` : "codex"} exec --skip-git-repo-check --sandbox workspace-write -c approval_policy="never"${w.model ? ` -m ${w.model}` : ""} -C "<worktree>" "<task>"`;
    case "antigravity": return `agy -p "<task>"${model} --mode accept-edits`;
  }
}

export function brief(p: BuildPlan, parts: BuildParts): string {
  const others = p.workers.length > 0;
  const lines = [
    "You lead this build. X-RAY is recording it, so the person who asked can watch every step on a map, and can type to you here at any time.",
    "", "WHAT TO BUILD", p.goal, "",
    ...(p.goals.length ? ["GOALS", "It is finished when all of these are true:", ...p.goals.map((g, i) => `G${i + 1}. ${g}`), ""] : []),
    "HOW TO WORK",
    "1. Look at the folder first. Then write a short plan: the tasks, what depends on what, and how you will know each one is done.",
  ];
  if (others) lines.push(
    `2. Give tasks to your workers when that helps, and do the rest yourself. At most ${p.atOnce} at once. Give each worker a complete task: the files, the limits and how to check the result, because it cannot see this conversation.`,
    "3. Run a worker by starting its command from your terminal, in the background when several work at once, with nothing on its standard input. In a Git project give each one its own worktree next to the folder, never the same files at the same time.",
    p.crossCheck ? "4. Nobody checks their own work. Before you merge a change, have a different AI than the one that wrote it review it, then read the change yourself." : "4. Read every change yourself before you merge it.",
  );
  else lines.push("2. Do the work yourself, one task after another.");
  lines.push(
    `${others ? 5 : 3}. Test as you go, and run all tests at the end. Say plainly what you could not test.`,
    "",
    ...(others ? ["YOUR WORKERS", ...p.workers.map((w) => `- ${NAME[w.agent]}${w.model ? ` (${w.model})` : ""}, for ${w.job === "build" ? "building" : w.job === "check" ? "testing and reviewing" : "any task"}:\n  ${workerCommand(w, parts)}`), "Use only these. If one is out of its limit or not signed in, say so and give its work to another. Never try to get around a limit.", ""] : []),
    ...PROGRESS_RULES, "",
    "LIMITS",
    p.branch ? "- Work on a new Git branch if this is a Git project. Leave the current branch as it is." : "- Stay on the current Git branch unless you need worktrees for workers.",
    "- Stay inside this folder and the worktrees you make for it.",
    "- Do not push, publish, deploy, buy anything, or delete work that you did not make. Do not turn off safety settings.",
    "- Stop and ask here when a decision belongs to the person, or when you are stuck.",
    "",
    "When you finish, say in a few plain sentences what works now, where it is, how to run it, and what is left.",
  );
  return lines.join("\n");
}

/** Program name and arguments of the lead, as a list, so that nothing in the goal can be read as part of a command. */
export function leadCommand(p: BuildPlan, parts: BuildParts): { program: "claude" | "codex" | "agy"; args: string[] } {
  const text = brief(p, parts), { agent, model, effort } = p.lead, free = p.freedom === "edits";
  if (agent === "claude-code") {
    const allow = free ? p.workers.map((w) => w.agent === "codex" ? (parts.codexWrapper ? `Bash(node "${slash(parts.codexWrapper)}" exec *)` : "Bash(codex exec *)") : w.agent === "antigravity" ? "Bash(agy -p *)" : "Bash(claude -p *)") : [];
    if (allow.length) allow.push("Bash(git worktree *)");
    return { program: "claude", args: [...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : []), "--permission-mode", free ? "acceptEdits" : "default", ...(parts.claudeSettings ? ["--settings", parts.claudeSettings] : []), ...(allow.length ? ["--allowedTools", ...new Set(allow)] : []), "--", text] };
  }
  if (agent === "codex") return { program: "codex", args: [...(model ? ["-m", model] : []), ...(effort ? ["-c", `model_reasoning_effort="${effort}"`] : []), "-s", free ? "workspace-write" : "read-only", "-a", "on-request", "--", text] };
  return { program: "agy", args: [...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : []), ...(free ? ["--mode", "accept-edits"] : []), "--prompt-interactive", text] };
}
