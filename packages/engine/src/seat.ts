import type { Builder } from "./build.ts";

/**
 * One sign-in of an AI app that can do work: the app alone means its usual sign-in, and a profile a second one, such as
 * "claude2" for Claude Code. Without anything from Node, because the pages and the phone use it too.
 */
export interface Seat { agent: Builder; profile?: string }
/** The variable that gives an app another folder for its sign-in, its settings and its records. Antigravity has none: Windows and macOS keep one sign-in for it. */
export const PROFILE_VARIABLE = { "claude-code": "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME", opencode: "XDG_DATA_HOME" } as const;
export type ProfileApp = keyof typeof PROFILE_VARIABLE;
export const hasProfiles = (agent: string): agent is ProfileApp => Object.hasOwn(PROFILE_VARIABLE, agent);
/** Also stands in commands and in the progress file. */
export const isProfile = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9][\w-]{0,23}$/.test(x);

/** One word for an app or one of its profiles: "codex", "claude-code:claude2". */
export const seatOf = (s: { agent: string; profile?: string }) => s.profile ? `${s.agent}:${s.profile}` : s.agent;
export const seatFrom = (key: string): Seat => { const at = key.indexOf(":"); return at < 0 ? { agent: key as Builder } : { agent: key.slice(0, at) as Builder, profile: key.slice(at + 1) }; };
type Chosen = Seat & { model: string };
export const sameModel = (a: Chosen, b: Chosen) => a.agent === b.agent && a.model === b.model && (a.profile ?? "") === (b.profile ?? "");
/** Only the parts that say who it is, and no empty profile. */
export const chosen = (w: Chosen): Chosen => ({ agent: w.agent, model: w.model, ...(w.profile ? { profile: w.profile } : {}) });
