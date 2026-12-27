/** What the Connectors, Marketplace, Schedule and onboarding pages and the main process say to each other. No type here ever carries a saved secret back to a page. */

/** A server the person added. `secrets` are names only: the values stay encrypted in the main process. */
export interface McpServer { id: string; name: string; kind: "http" | "stdio"; url: string; command: string; args: string[]; secrets: string[]; on: boolean; from: "hutch" | "own" | "marketplace"; problem: string }
/** `secrets`: for stdio environment variables, for http request headers. Values go in once and never come back. */
export interface McpServerInput { name: string; kind: "http" | "stdio"; url?: string; command?: string; args?: string[]; secrets?: Record<string, string>; from?: "own" | "marketplace" }

/** One AI provider from OpenBot's list, with what X-RAY has saved for it. */
export interface ProviderRow { id: string; name: string; summary: string; mark: string | null; first: boolean; needsKey: boolean; ownAddress: boolean; baseUrl: string; model: string; keyUrl: string; saved: boolean; checked: "ok" | "refused" | "unknown"; builds: boolean }
export interface ProviderInput { id: string; key?: string; baseUrl?: string; model?: string }

/** An app of the directory. `source` openbot: from OpenBot's own list. registry: from the public MCP registry. */
export interface MarketApp { id: string; name: string; description: string; category: string; source: "openbot" | "registry"; publisher: string; website: string; install: McpServerInput | null; asks: { name: string; about: string; secret: boolean }[]; added: boolean }
export interface MarketPage { apps: MarketApp[]; categories: { id: string; name: string }[]; next: string | null; problem: string }

/** One Chrome, Edge, Brave or Safari profile on this computer. `linked`: X-RAY made its own token and Hutch profile for it. */
export interface BrowserProfile { id: string; browser: "chrome" | "edge" | "brave" | "safari"; name: string; account: string; linked: boolean; linkedAt: string | null; hutchProfile: string; tokens: { service: string; name: string }[]; canOpen: boolean }
/** The services whose access tokens a person can make from a profile. */
export interface TokenService { id: string; name: string; url: string }
/** A running "make a token" step: the page is open and X-RAY waits for a copied token of the right shape. */
export interface TokenWait { profile: string; service: string; state: "waiting" | "saved" | "refused" | "ended"; until: number; note: string }

export type When = { every: "once"; at: string } | { every: "hour"; minute: number } | { every: "day"; time: string } | { every: "weekdays"; time: string } | { every: "week"; days: number[]; time: string } | { every: "month"; day: number; time: string };
export interface ScheduleTeam {
  leadModel?: string;
  /** a second sign-in of the app that leads */
  leadProfile?: string;
  workers?: import("./build.ts").Worker[];
  atOnce?: number;
  shareEqually?: boolean;
}
export interface Schedule extends ScheduleTeam { id: string; name: string; folder: string; goal: string; lead: string; when: When; on: boolean; next: string | null; runs: { at: string; state: "started" | "missed" | "failed"; note: string }[] }
export type ScheduleInput = ScheduleTeam & Pick<Schedule, "name" | "folder" | "goal" | "lead" | "when" | "on"> & { id?: string };

export type HutchState = { state: "ready" | "installing" | "missing" | "failed"; note: string; /** used for builds unless the goal names another tool */ on: boolean };

/** Exposed by the preload as `window.xray.hub`. Every call rejects with a plain sentence that can be shown. */
export interface HubApi {
  hutch(): Promise<HutchState>; hutchInstall(): Promise<HutchState>; hutchUse(on: boolean): Promise<HutchState>;
  mcpList(): Promise<McpServer[]>; mcpAdd(input: McpServerInput): Promise<McpServer[]>; mcpSet(id: string, on: boolean): Promise<McpServer[]>; mcpRemove(id: string): Promise<McpServer[]>;
  providers(): Promise<ProviderRow[]>; providerSave(input: ProviderInput): Promise<ProviderRow[]>; providerBuilds(id: string, on: boolean): Promise<ProviderRow[]>; providerRemove(id: string): Promise<ProviderRow[]>;
  market(q: { search?: string; category?: string; cursor?: string | null }): Promise<MarketPage>;
  profiles(): Promise<{ profiles: BrowserProfile[]; services: TokenService[]; waiting: TokenWait | null }>;
  /** Makes X-RAY's own token and Hutch profile for each of these. */
  profilesLink(ids: string[]): Promise<BrowserProfile[]>; profileUnlink(id: string): Promise<BrowserProfile[]>;
  /** Opens the service's token page in that profile and saves the token once the person copies it. */
  tokenMake(profile: string, service: string): Promise<TokenWait>; tokenStop(): Promise<void>;
  schedules(): Promise<Schedule[]>; scheduleSave(input: ScheduleInput): Promise<Schedule[]>; scheduleRemove(id: string): Promise<Schedule[]>; scheduleRun(id: string): Promise<Schedule[]>;
  /** Something above changed in the main process. Returns the way to stop listening. */
  onChange(cb: () => void): () => void;
}
