import type { BrowserWindow, WebContents } from "electron";

export type EmbedPage = "home" | "build" | "usage" | "pc" | "accounts" | "auto" | "profiles" | "hutch" | "settings" | "build-schedule" | "setup-build" | "setup-tools" | "setup-accounts";

export interface XrayHost {
  parent(): BrowserWindow | null;
  dataDir: string;
  resources: string | null;
  onNavigate(page: string): void;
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
