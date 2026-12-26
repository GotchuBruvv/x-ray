import { redactString } from "@xray/schema";

/** The same rule as isModel in the engine: only words that are safe in a command. */
export const MODEL = /^(?![-/])(?!.*\.\.)[\w.:/#@+-]{0,120}$/;
export const PROJECT_ID = /^[a-f0-9]{16}$/;
const states = ["todo", "doing", "done", "blocked"] as const;
export type StepState = typeof states[number];
export type Step = { /** without it this cannot be changed from here */ id?: string; text: string; state: StepState; who: string;
  /** something in the text was hidden or left out, so it must not be written back */ cut?: boolean; /** the lead has not taken it into its list yet */ waits?: boolean };
/** The id of a goal or task. One that looks different, such as a path, stays on the computer, and its item cannot be changed from the phone. */
export const ITEM_ID = /^[\w.#-]{1,12}$/;
export const agents = ["claude-code", "codex", "antigravity", "opencode"] as const;
export type BuildAgent = typeof agents[number];
export type Build = {
  agent?: BuildAgent; paused?: boolean; /** who may take over: only the helpers chosen for this build */ helpers?: BuildAgent[];
  id: string; title: string; /** what the person calls it */ name?: string; /** something in that name was hidden */ nameCut?: boolean; project: string; running: boolean; /** this computer lets a phone change goals and tasks */ edit?: boolean; /** when it began: ids are used again after X-RAY was closed */ began?: number;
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
    .replace(/(?:\b[a-z]:[\\/]|\\\\|~[\\/]|\/(?:users|home|root|private|var|tmp|mnt|volumes|opt|srv|etc|usr|media|workspaces?|applications|library)\/).*?(?=["'),;]|$)/gi, "[path]")
    // any other path of two parts and more, unless it looks like one of a website
    .replace(/(^|[\s"'(=:,])\/(?!(?:api|v\d+|auth|admin|docs|blog|app|pages|static|assets|public|images|img)\/)[\w.@~+-]+\/[^\s"'),;]+/gi, "$1[path]")
    .replace(/(^|\s)[^\s@]+@\S+/g, "$1[account]").trim().slice(0, max);
}
const percent = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
const time = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000 ? n : null;

function steps(value: unknown): Step[] {
  return rows(value, 60).flatMap(x => {
    const text = line(x.text, 400), state = states.find(s => s === x.state);
    const id = typeof x.id === "string" && ITEM_ID.test(x.id) ? x.id : "";
    return text && state ? [{ ...(id ? { id } : {}), text, state, who: line(x.who, 40), ...(x.cut === true || text !== x.text ? { cut: true } : {}), ...(x.waits === true ? { waits: true } : {}) }] : [];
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
      id, title, ...(line(x.name, 60) ? { name: line(x.name, 60) } : {}), ...(x.nameCut === true || (typeof x.name === "string" && line(x.name, 60) !== x.name) ? { nameCut: true } : {}), project: line(folder, 120), running: x.running === true, ...(x.edit === true ? { edit: true } : {}), ...(time(x.began) ? { began: x.began as number } : {}),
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
