import type { BrowserWindow, WebContents } from "electron";
import type { ContentAsk, ContentBot, ContentSpec } from "@xray/engine";
import type { Answer, Ask } from "@xray/remote";
import type { BotStep, Project } from "./manager.ts";

export type EmbedPage = "ai" | "home" | "opendive" | "build" | "usage" | "accounts" | "auto" | "profiles" | "hutch" | "settings" | "machines" | "publishing" | "build-schedule" | "bots" | "phone" | "setup-install" | "setup-build" | "setup-accounts" | "setup-opendive" | "setup-phone";

export interface XrayHost {
  parent(): BrowserWindow | null;
  dataDir: string;
  resources: string | null;
  social?(input: unknown): Promise<unknown>;
  /** OpenDive runs in the island at the top of the screen: what it shows, and a wish to open it with a request in it */
  onDive?(news: { state: import("./opendive.ts").DiveState } | { event: unknown }): void;
  openDive?(goal: string, listen?: boolean): void;
  /** The speech recognition of the app around it: whether its files are there, and getting them. */
  speech?(action: "state" | "get" | "languages", input?: unknown): Promise<SpeechView>;
  /** Writes down what a phone recorded, with the same models. */
  hear?(wav: Uint8Array): Promise<{ text: string; also?: string; stop?: boolean }>;
  /** Other sign-ins of Claude Code and Codex on this computer, for the usage rings and the bots. */
  aiProfiles?(list: { provider: "claude" | "codex"; folder: string; name: string }[]): Promise<void>;
  /** What the bots used, all of them or one. */
  botUsage?(days: 1 | 7 | 30, bot: string | null): Promise<BotUsage>;
  /** The three agents of a project that make films, post them and look how it goes. */
  contentTeam?(project: string, specs: ContentSpec[], ask: ContentAsk): Promise<ContentBot[]>;
  /** Shows the first start again. */
  firstStart?(): Promise<void>;
  onNavigate(page: string): void;
  /** The person wants a map in a window of its own. */
  onMapWindow?(kind: "build" | "bots"): void;
  /** What goes on in Build, for the rest of the app: builds that run, plans for later, and news about one build. */
  onStatus?(status: XrayStatus): void;
}

export interface SpeechView {
  phase: "missing" | "downloading" | "ready" | "error"; progress: number; note: string;
  /** codes of the languages it listens for, the first one first; empty when it hears only one or another model listens */
  languages?: string[]; /** every language that can be chosen */ all?: string[]; /** what would be taken here by itself */ usual?: string[];
  /** the files for those languages: the large model comes after the first one */ more?: "none" | "missing" | "downloading" | "ready" | "error"; morePercent?: number;
}
export interface BotUsage {
  total: number; requests: number; cost: number | null;
  providers: { provider: string; input: number; cachedInput: number; output: number; tokens: number; requests: number; cost: number | null }[];
  models: { provider: string; model: string; tokens: number }[];
  bots: { id: string; name: string; tokens: number; provider: string; /** it was deleted */ gone: boolean }[];
  days: { day: string; tokens: number }[];
}

export interface XrayStatus {
  builds: { id: string; title: string; project: string; state: "running" | "asking" | "waiting"; done: number; total: number }[];
  planned: { id: string; name: string; at: string }[];
  /** AI apps are brought to their newest version by themselves */
  keepNew: boolean;
  /** names of the bots that work right now */
  bots: string[];
  /** set once, when something happened that the person wants to know on any page */
  news?: { title: string; what: "done" | "blocked" | "stuck" | "switched"; to?: string | null };
}

/** What the bots of the app around X-RAY may do here. */
export interface BotApi {
  projects(): Promise<Project[]>;
  /** Asks the person in a window first. Null when they say no. */
  startBuild(request: string, folders: string[]): Promise<{ started: { id: string; folder: string }[]; failed: { folder: string; why: string }[] } | null>;
  builds(): { id: string; project: string; folder: string; lead: string; goal: string; state: string; now: string; goals: string; tasks: string; stuck: string[] }[];
  step(step: BotStep): void;
}

export interface PhoneScreen {
  handle: import("@xray/remote").ScreenHandler;
  control(action?: boolean | "stop"): Promise<{ ready: boolean; ask: boolean; phone: string | null }>;
}
export interface PhoneBots { ask(ask: Ask): Promise<Answer> }

export interface EmbeddedXray {
  phoneScreen(screen: PhoneScreen): void;
  /** Connects the bots to paired phones. Call what it returns whenever something happened at a bot. */
  phoneBots(bots: PhoneBots): (bot?: string) => void;
  bots: BotApi;
  dive(action: unknown, input: unknown): Promise<import("./opendive.ts").DiveState>;
  preload: string;
  url: string;
  bind(contents: WebContents): void;
  /** lets another window show X-RAY's pages too */
  bindMap(contents: WebContents): void;
  openPage(page: EmbedPage): void;
  canClose(): Promise<boolean>;
  stop(): Promise<void>;
}

export async function startXray(host: XrayHost): Promise<EmbeddedXray> {
  const { startCore } = await import("./core.ts");
  const { preload, url, bind, bindMap, openPage, canClose, stop, bots, phoneBots, phoneScreen, dive } = await startCore(host);
  return { preload, url, bind, bindMap, openPage, canClose, stop, bots, phoneBots, phoneScreen, dive };
}
