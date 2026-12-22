import type { BrowserWindow, WebContents } from "electron";

export type EmbedPage = "home" | "build" | "usage" | "pc" | "accounts" | "auto" | "profiles" | "hutch" | "settings" | "build-schedule" | "setup-build" | "setup-tools" | "setup-accounts";

export interface XrayHost {
  parent(): BrowserWindow | null;
  dataDir: string;
  resources: string | null;
  onNavigate(page: string): void;
  /** What goes on in Build, for the rest of the app: builds that run, plans for later, and news about one build. */
  onStatus?(status: XrayStatus): void;
}

export interface XrayStatus {
  builds: { id: string; title: string; project: string; state: "running" | "asking" | "waiting"; done: number; total: number }[];
  planned: { id: string; name: string; at: string }[];
  /** set once, when something happened that the person wants to know on any page */
  news?: { title: string; what: "done" | "blocked" | "stuck" | "switched"; to?: string | null };
}

export interface EmbeddedXray {
  preload: string;
  url: string;
  bind(contents: WebContents): void;
  openPage(page: EmbedPage): void;
  canClose(): Promise<boolean>;
  stop(): Promise<void>;
}

export async function startXray(host: XrayHost): Promise<EmbeddedXray> {
  const { startCore } = await import("./core.ts");
  const { preload, url, bind, openPage, canClose, stop } = await startCore(host);
  return { preload, url, bind, openPage, canClose, stop };
}
