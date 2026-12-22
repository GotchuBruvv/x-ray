/** X-RAY's own pages inside this app, shared by the main process, the preload and the renderer. */
export const XRAY_PAGES = [
  "home",
  "build",
  "usage",
  "accounts",
  "auto",
  "profiles",
  "hutch",
  "settings",
  "build-schedule",
  "bots",
  "manager",
  "phone",
  "setup-build",
  "setup-tools",
  "setup-accounts",
] as const;
export type XrayPage = (typeof XRAY_PAGES)[number];

export const XRAY_CHANNELS = {
  info: "xray-host:info",
  open: "xray-host:open",
  theme: "xray-host:theme",
  navigate: "xray-host:navigate",
  status: "xray-host:status",
} as const;

export interface XrayHostInfo {
  url: string | null;
  problem: string | null;
}

/** What goes on in Build. The same shape as XrayStatus in ../apps/desktop/electron/embed.ts. */
export interface XrayStatus {
  builds: { id: string; title: string; project: string; state: "running" | "asking" | "waiting"; done: number; total: number }[];
  planned: { id: string; name: string; at: string }[];
  bots: string[];
  /** AI apps are brought to their newest version by themselves. Unknown until X-RAY has started. */
  keepNew?: boolean;
  news?: { title: string; what: "done" | "blocked" | "stuck" | "switched"; to?: string | null };
}

export interface XrayHostApi {
  info(): Promise<XrayHostInfo>;
  open(page: XrayPage): Promise<void>;
  setTheme(theme: "dark" | "light"): Promise<void>;
  onNavigate(listener: (page: string) => void): () => void;
  status(): Promise<XrayStatus | null>;
  onStatus(listener: (status: XrayStatus) => void): () => void;
}

export function isXrayPage(value: unknown): value is XrayPage {
  return XRAY_PAGES.some((page) => page === value);
}

/** Marks X-RAY's own Build Manager among the bots, so that the list can show its star. */
export const BUILD_MANAGER_SEED = "xray-build-manager";

/** Apps whose sign-in or messages go through OpenBot's own service. X-RAY does not use it, so they are not offered. */
export const NEEDS_OPENBOT_SERVICE: ReadonlySet<string> = new Set([
  "slack",
  "discord",
  "telegram",
  "gmail",
  "google-calendar",
  "google-drive",
  "google-docs",
  "google-sheets",
  "google-slides",
  "meta-ads",
]);
