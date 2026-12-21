/** X-RAY's own pages inside this app, shared by the main process, the preload and the renderer. */
export const XRAY_PAGES = [
  "home",
  "build",
  "usage",
  "pc",
  "accounts",
  "auto",
  "profiles",
  "hutch",
  "settings",
  "build-schedule",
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
} as const;

export interface XrayHostInfo {
  url: string | null;
  problem: string | null;
}

export interface XrayHostApi {
  info(): Promise<XrayHostInfo>;
  open(page: XrayPage): Promise<void>;
  setTheme(theme: "dark" | "light"): Promise<void>;
  onNavigate(listener: (page: string) => void): () => void;
}

export function isXrayPage(value: unknown): value is XrayPage {
  return XRAY_PAGES.some((page) => page === value);
}
