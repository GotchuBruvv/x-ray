import { redactString } from "@xray/schema";

/** The same rule as isModel in the engine: only words that are safe in a command. */
export const MODEL = /^(?![-/])(?!.*\.\.)[\w.:/#@+-]{0,120}$/;
export const PROJECT_ID = /^[a-f0-9]{16}$/;
const states = ["todo", "doing", "done", "blocked"] as const;
type Step = { text: string; state: typeof states[number]; who: string };
export const agents = ["claude-code", "codex", "antigravity", "opencode"] as const;
export type BuildAgent = typeof agents[number];
export type Build = {
  agent?: BuildAgent; paused?: boolean; /** who may take over: only the helpers chosen for this build */ helpers?: BuildAgent[];
  id: string; title: string; project: string; running: boolean;
  now: string; share: number; goals: Step[]; tasks: Step[];
  asking: boolean; waitUntil: number | null; auto: boolean;
};
export type Builds = {
  builds: Build[];
  limits: { agent: string; name: string; used: number; resetsAt: number }[];
  /** what the Build Manager can build in: a name and an id that means nothing outside this computer */
  projects?: { id: string; name: string; building: boolean }[];
};

function rows(value: unknown, max: number): Record<string, unknown>[] {
  return Array.isArray(value) ? value.slice(0, max).filter(x => x && typeof x === "object" && !Array.isArray(x)) : [];
}
function line(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return redactString(value).replace(/[\x00-\x1f\x7f]/g, " ")
    // full paths tell too much about a computer; "read/write" and "/health" do not
    .replace(/(?:\b[a-z]:[\\/]|\\\\|~[\\/]|\/(?:users|home|root|private|var|tmp|mnt|volumes)\/).*?(?=["'),;]|$)/gi, "[path]")
    .replace(/(^|\s)[^\s@]+@\S+/g, "$1[account]").trim().slice(0, max);
}
const percent = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
const time = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000 ? n : null;

function steps(value: unknown): Step[] {
  return rows(value, 60).flatMap(x => {
    const text = line(x.text, 200);
    const state = states.find(s => s === x.state);
    return text && state ? [{ text, state, who: line(x.who, 40) }] : [];
  });
}

// Rebuild every object on both sides. Never forward extra fields from progress or usage.
export function cleanBuilds(input: unknown): Builds {
  const data = rows([input], 1)[0];
  const builds = rows(data?.builds, 8).flatMap(x => {
    const id = line(x.id, 64), title = line(x.title, 120);
    if (!id || !title) return [];
    const folder = typeof x.project === "string" ? x.project.split(/[\\/]/).filter(Boolean).pop() : "";
    return [{
      id, title, project: line(folder, 120), running: x.running === true,
      agent: agents.find(a => a === x.agent), paused: x.paused === true, helpers: agents.filter(a => Array.isArray(x.helpers) && x.helpers.includes(a) && a !== x.agent),
      now: line(x.now, 300), share: percent(x.share), goals: steps(x.goals), tasks: steps(x.tasks),
      asking: x.asking === true, waitUntil: x.waitUntil === -1 ? -1 : time(x.waitUntil), auto: x.auto === true,
    }];
  });
  const limits = rows(data?.limits, 60).flatMap(x => {
    const agent = line(x.agent, 40), name = line(x.name, 80);
    return agent && name ? [{ agent, name, used: percent(x.used), resetsAt: time(x.resetsAt) ?? 0 }] : [];
  });
  const projects = rows(data?.projects, 60).flatMap(x => {
    const name = line(x.name, 60);
    return name && typeof x.id === "string" && PROJECT_ID.test(x.id) ? [{ id: x.id, name, building: x.building === true }] : [];
  });
  // Leave room for the envelope and base64 in a 262144-byte frame.
  // Three bytes per non-ASCII UTF-16 unit bounds UTF-8 even for surrogate pairs.
  const result: Builds = { builds, limits, ...(projects.length ? { projects } : {}) };
  for (let cap = 60; JSON.stringify(result).replace(/[^\x00-\x7f]/g, "xxx").length > 190000;) {
    cap = Math.floor(cap * 0.8);
    for (const b of builds) {
      b.goals.splice(cap);
      b.tasks.splice(cap);
    }
  }
  return result;
}
