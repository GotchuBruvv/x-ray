import type { BrowserWindow, WebContents } from "electron";
import type { Answer, Ask } from "@xray/remote";
import type { BotStep, Project } from "./manager.ts";

export type EmbedPage = "home" | "build" | "usage" | "accounts" | "auto" | "profiles" | "hutch" | "settings" | "build-schedule" | "bots" | "phone" | "setup-build" | "setup-tools" | "setup-accounts";

export interface XrayHost {
  parent(): BrowserWindow | null;
  dataDir: string;
  resources: string | null;
  social?(input: unknown): Promise<unknown>;
  onNavigate(page: string): void;
  /** The person wants a map in a window of its own. */
  onMapWindow?(kind: "build" | "bots"): void;
  /** What goes on in Build, for the rest of the app: builds that run, plans for later, and news about one build. */
  onStatus?(status: XrayStatus): void;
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
  preload: string;
  url: string;
  bind(contents: WebContents): void;
  /** lets another window show X-RAY's maps too */
  bindMap(contents: WebContents): void;
  openPage(page: EmbedPage): void;
  canClose(): Promise<boolean>;
  stop(): Promise<void>;
}

export async function startXray(host: XrayHost): Promise<EmbeddedXray> {
  const { startCore } = await import("./core.ts");
  const { preload, url, bind, bindMap, openPage, canClose, stop, bots, phoneBots, phoneScreen } = await startCore(host);
  return { preload, url, bind, bindMap, openPage, canClose, stop, bots, phoneBots, phoneScreen };
}
