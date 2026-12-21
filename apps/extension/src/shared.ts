export const AGENTS = [["claude-code", "Claude"], ["codex", "Codex / ChatGPT"], ["antigravity", "Antigravity"], ["gemini-cli", "Gemini"], ["cursor", "Cursor"], ["opencode", "OpenCode"], ["", "Not sure"]] as const;
export type Agent = (typeof AGENTS)[number][0];

/** Kept in session storage: the browser forgets it when it closes. */
export interface Watching { tabs: Record<string, Agent>; groups: Record<string, Agent>; members: Record<string, number>; parents: Record<string, number> }
export type LinkState = "unpaired" | "offline" | "idle" | "capturing";
export type Request =
  | { type: "state"; tabId: number }
  | { type: "watch"; tabId: number; scope: "tab" | "group"; agent: Agent }
  | { type: "unwatch"; tabId: number }
  | { type: "searchWords"; on: boolean }
  | { type: "pair"; code: string }
  | { type: "unpair" };
export interface State { link: LinkState; scope: "tab" | "group" | null; agent: Agent; grouped: boolean; reportable: boolean; searchWords: boolean; sent: number }
