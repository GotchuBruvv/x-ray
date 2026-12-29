import type { EmbedPage } from "../../electron/embed";
const only = typeof location !== "undefined" ? new URLSearchParams(location.search).get("only") : null;
/** A window of its own that shows the map of Build and nothing else. */
export const onlyMap = only === "map";
/** The page with which a window of its own began. From there it goes to X-RAY's other pages by itself. */
export const ownPage = only && !onlyMap ? only as EmbedPage : undefined;
export const embedded = typeof location !== "undefined" && new URLSearchParams(location.search).get("embed") === "1";
import type { XEvent } from "@xray/schema";

export interface CollectorStatus { id: string; label: string; state: string; detail: string; capabilities: string[]; limitations: string[]; events: number; lastEventAt: string | null }
export interface AppState {
  settings: { firstRunDone: boolean; roots: string[]; providers: string[]; retentionDays: number; retentionMB: number; launchAtLogin: boolean; captureOnLaunch: boolean; hookProjects: string[]; remoteEnabled: boolean; browserEnabled: boolean; autoUpdate: boolean; aiKeepNew: boolean; remoteAway: boolean };
  capture: { state: "stopped" | "running" | "limited" | "error" };
  collectors: CollectorStatus[];
  stats: { stored: number; ingest: { accepted: number; rejectedInvalid: number; rejectedScope: number; dropped: number; duplicates: number; lastError: string | null } | null };
  sys: { cpuPct: number; memUsed: number; memTotal: number; at: number };
  gpu: { name: string; util: number; memUsed: number; memTotal: number; temp: number | null } | null;
  startup: { requested: boolean; verified: boolean };
  platform: string;
  version: string;
  update: { state: "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "error"; version: string; percent: number; checkedAt: number; problem: string } | null;
}
export interface CaptureRow { id: string; started_at: string; ended_at: string | null; label: string; mode: string; event_count: number }

export interface RemoteDevice { id: string; deviceName: string; control?: boolean; start?: boolean; bots?: boolean; screen?: boolean; dive?: boolean; terminal?: boolean; /** connected at this moment */ here?: boolean }
export interface RemoteOffer { qrPayload: string; expiresAt: number; qrSvg: string }

export type { RunningAgent } from "@xray/engine";
export interface Limit { agent: import("@xray/engine").Builder; /** a second sign-in of that app */ profile?: string; name: string; used: number; resetsAt: number; seenAt: number }
export interface Limits { list: Limit[]; at: number; checking: boolean; silent: import("@xray/engine").Builder[]; profiles?: { agent: import("@xray/engine").Builder; name: string }[] }
/** A second sign-in of an AI app on this computer, such as claude2. */
export type AiProfileRow = import("../../electron/aiProfiles").ProfileRow;
export interface Account { id: string; name: string; found: boolean; signedIn: boolean | null; plan: string; mail?: string; canLead: boolean }
export interface TermInfo { /** a phone looks at it, so it has the size of the phone */ phone?: boolean; /** opened beside the build in this folder: its task there, and the AI in it */ beside?: { task: string; agent: string | null }; /** what the person calls it */ name?: string; needs?: import("@xray/engine").Service[]; plan: import("@xray/engine").BuildPlan | null; spent: boolean; asking: boolean; /** everybody's limit is used up: when it goes on (0: not known) */ waitUntil: number | null; id: string; title: string; agent: string | null; folder: string; pid: number; startedAt: number; exit: number | null; progress: import("@xray/engine").Progress | null; /** added by the user and not in the progress file yet; note says goal or task */ asked: import("@xray/engine").Item[] }

export type Connectors = import("../../electron/connectors").ConnectorView & { browser: boolean };

interface Bridge {
  /** finds, makes and stores tokens in the background; `state` says how far it is */
  /** null: only how far it is */
  aiInstall(ids: string[] | null): Promise<import("../../electron/aiApps").Installing[]>;
  speech(what: "state" | "get" | "languages", input?: string[]): Promise<import("../../electron/embed").SpeechView>;
  /** what the bots used: all of them, or one */
  botUsage(days: 1 | 7 | 30, bot: string | null): Promise<import("../../electron/embed").BotUsage>;
  firstStart(): Promise<void>;
  opendive(action: "open" | "talk" | "listen" | "wake" | "state" | "accept" | "off" | "run" | "stop" | "resume" | "mic" | "fresh" | "speak" | "click" | "free" | "model" | "removeOld" | "options", input?: unknown): Promise<import("../../electron/opendive").DiveState>;
  /** its settings or its model changed */
  onOpendive(fn: (e: unknown) => void): () => void;
  social(input: unknown): Promise<import("../components/Social").AccountsView>;
  setupGuide(action: "start" | "state" | "cancel", input?: unknown): Promise<import("@xray/engine").SetupState>;
  buildAgents(): Promise<Account[]>;
  /** the build last started in a folder, when it can be continued */
  /** what was chosen for the last build of a project, and whether its start is still asked about */
  buildChoices(folder: string, again?: boolean): Promise<{ plan: Partial<import("@xray/engine").BuildPlan> | null; agreed: boolean } | null>;
  buildLast(folder: string): Promise<{ plan: import("@xray/engine").BuildPlan; progress: import("@xray/engine").Progress } | null>;
  /** earlier work of any AI app in a folder */
  sessions(folder: string): Promise<import("@xray/engine").EarlierSession[]>;
  /** Types the answer to a finished plan into the terminal: null means go. The person presses Enter. */
  buildAnswer(id: string, text: string | null): Promise<void>;
  /** accounts for GitHub, Vercel, Cloudflare, Supabase and Hostinger, and which project uses which. `again`: ask the services now. */
  connectors(again?: boolean): Promise<Connectors>;
  /** With a token it is stored encrypted. Without one a terminal opens in which the person signs in; its id comes back. */
  connectorAdd(o: { service: import("@xray/engine").Service; name?: string; token?: string }): Promise<string | null>;
  /** opens a map in a window of its own */
  mapWindow(kind: "build" | "bots"): Promise<void>;
  /** the apps that can build, their versions, and the services OpenCode can add */
  aiApps(quick?: boolean): Promise<import("../../electron/aiApps").AiApps & { keepNew: boolean }>;
  /** Opens a terminal in which the person installs an app, signs in or enters a key. X-RAY never sees the key. */
  aiProfiles(fresh?: boolean): Promise<{ list: AiProfileRow[]; hidden: number }>;
  /** "add" and "signin" open a terminal in which the app signs in, and return its id */
  aiProfile(o: { what: "add" | "signin" | "forget" | "all"; agent?: string; name?: string }): Promise<string | null>;
  aiConnect(o: { what: "install" | "signin" | "service"; id: string }): Promise<string>;
  /** null: every app. Returns the names of those that changed. */
  aiUpdate(id: string | null): Promise<string[]>;
  aiKeepNew(on: boolean): Promise<void>;
  onAiChanged(fn: () => void): () => void;
  /** what happened in this live view before the window opened */
  recent(): Promise<XEvent[]>;
  /** every project in the watched folders, the newest first */
  projects(): Promise<import("../../electron/manager").Project[]>;
  /** The Build Manager: starts builds from one request. Without folders it chooses the projects itself. Null when the person says no. */
  /** null: let X-RAY choose */
  /** the browser profile whose accounts a project uses; null: each service on its own */
  projectBrowser(o: { folder: string; browser: string | null }): Promise<void>;
  buildAccounts(o: { folder: string; service?: import("@xray/engine").Service; token?: string; browser?: string; /** the person presses Allow in their own Chrome */ own?: boolean }): Promise<{ missing: import("@xray/engine").Service[]; profiles: Connectors["profiles"] }>;
  connectorPick(o: { folder: string; service: import("@xray/engine").Service; id: string | null }): Promise<void>;
  connectorRemove(id: string): Promise<boolean>;
  browserInstall(): Promise<string | null>;
  /** lets a running build work on its own, or makes it ask again */
  buildAuto(id: string, on: boolean): Promise<string | null>;
  /** a build that works on its own has ended: finished, only blocked things left, or no progress after several starts */
  onGoal(fn: (g: { id: string; title: string; what: "done" | "blocked" | "stuck" }) => void): () => void;
  buildHandOver(id: string, agent: import("@xray/engine").Builder, model?: string, profile?: string): Promise<string | null>;
  buildYesMode(id: string, on: boolean): Promise<void>;
  buildEditItem(id: string, kind: "goal" | "task", itemId: string, patch: { text?: string; state?: import("@xray/engine").ItemState }): Promise<void>;
  buildMoveItem(id: string, from: "goal" | "task", itemId: string): Promise<void>;
  buildModels(agent: string): Promise<{ id: string; name: string }[]>;
  buildPreview(plan: import("@xray/engine").BuildPlan): Promise<string>;
  /** Opens the lead's own app in a terminal and starts the live view. Returns the terminal's id. */
  buildStart(plan: import("@xray/engine").BuildPlan): Promise<string | null>;
  /** other helpers for a running build, and tasks for one model */
  buildTeam(o: { id: string; workers?: import("@xray/engine").Worker[]; give?: { tasks: string[]; agent: import("@xray/engine").Builder; model: string; profile?: string } }): Promise<"typed" | "later">;
  buildAdd(id: string, kind: "goal" | "task", text: string): Promise<void>;
  /** Takes a goal or task off the list, also one the lead has not picked up yet. */
  buildRemoveItem(id: string, kind: "goal" | "task", itemId: string): Promise<void>;
  updateCheck(): Promise<void>;
  updateGet(): Promise<void>;
  updateInstall(): Promise<void>;
  updateAuto(on: boolean): Promise<void>;
  terms(): Promise<TermInfo[]>;
  termShell(folder: string): Promise<string | null>;
  /** another terminal beside a running build, with a task of its own there. Without `who` it is a plain one. */
  termBeside(o: { id: string; text: string; who: { agent: import("@xray/engine").Builder; model: string; profile?: string } | null }): Promise<string | null>;
  termText(id: string): Promise<{ text: string; end: number }>;
  termWrite(id: string, data: string): Promise<void>;
  termResize(id: string, cols: number, rows: number): Promise<void>;
  termAct(id: string, what: "stop" | "pause" | "resume"): Promise<string>;
  /** False: the person chose not to. What still runs is stopped first. */
  termClose(id: string): Promise<boolean>;
  termRename(id: string, name: string): Promise<void>;
  onTerm(fn: (id: string, data: string, end: number) => void): () => void;
  onTerms(fn: (t: TermInfo[]) => void): () => void;
  /** what each project has put online and what is still to come */
  /** the three agents that make films, post them and look every day; makes, asks or switches them */
  contentTeam(folder: string, ask: import("@xray/engine").ContentAsk): Promise<import("@xray/engine").ContentBot[]>;
  /** the picture of a film as a data address; "" when it has none */
  filmPicture(folder: string, file: string): Promise<string>;
  projectAccounts(folder: string): Promise<{ service: import("@xray/engine").Service; who: string; signedIn: boolean | null }[]>;
  publishing(): Promise<import("../components/PublishingPage").PublishingProject[]>;
  usage(since: number): Promise<import("@xray/engine").UsageReport>;
  /** what is left of each AI's limit; keeps being checked once a minute while this is called now and then */
  limits(): Promise<Limits>;
  /** Other computers that build. list, add, change, remove, here, balance, check, stop, cancel, forget, add-wish, unforward, standby and lid give the view; setup, install, signin, attach, move and back give the id of a terminal (null: the person said no); bring gives a branch; forward gives a port here. */
  machines<T = import("../../electron/machines").MachinesView>(action: "list" | "add" | "change" | "remove" | "here" | "balance" | "check" | "setup" | "install" | "signin" | "attach" | "stop" | "bring" | "back" | "forget" | "add-wish" | "forward" | "unforward" | "standby" | "cancel" | "move" | "lid", input?: unknown): Promise<T>;
  onMachineTook(fn: (v: { build: string; name: string }) => void): () => void;
  onMachines(fn: (v: import("../../electron/machines").MachinesView) => void): () => void;
  onLimits(fn: (l: Limits) => void): () => void;
  /** a build changed its lead by itself; `to` is null when nobody was left to take over */
  onSwitched(fn: (s: { from: string; to: string | null; id: string | null; /** when it goes on by itself, 0 when not known */ at: number; problem?: string }) => void): () => void;
  runningAgents(): Promise<import("@xray/engine").RunningAgent[]>;
  programIcon(name: string): Promise<string | null>;
  /** Stop, pause or slow a program and what it started. Asks the user first when it would stop or freeze something. */
  processAct(what: import("@xray/engine").ProcessAction, pid: number, start: number): Promise<"ok" | "partly" | "denied" | "refused" | "gone" | "failed" | "cancelled">;
  /** "shown", or "gone" when only a folder above it is left; null when it is outside the watched folders */
  revealPath(path: string): Promise<"shown" | "gone" | null>;
  canFileDiff(path: string): Promise<boolean>;
  fileDiff(path: string): Promise<import("./diff").FileDiff | null>;
  remoteEnable(enabled: boolean): Promise<void>;
  remoteAway(on: boolean): Promise<void>;
  remoteOffer(): Promise<RemoteOffer>;
  phoneScreen(action?: boolean | "stop"): Promise<{ ready: boolean; ask: boolean; phone: string | null }>;
  remoteDevices(): Promise<RemoteDevice[]>;
  remoteRevoke(id: string): Promise<void>;
  shareScreen(id: string): Promise<void>;
  remoteControl(id: string, allowed: boolean, what?: "control" | "start" | "bots" | "screen" | "dive" | "terminal"): Promise<void>;
  onPhoneAction(fn: (body: string) => void): () => void;
  browserEnable(enabled: boolean): Promise<void>;
  browserPair(): Promise<{ code: string; expiresAt: number }>;
  browserCancelPair(): Promise<void>;
  browserList(): Promise<{ id: string; name: string; pairedAt: string }[]>;
  browserRevoke(id: string): Promise<void>;
  browserFolder(): Promise<void>;
  /** the code on the screen stops working */
  remoteOfferCancel(): Promise<void>;
  getState(): Promise<AppState>;
  pickRoot(): Promise<string | null>;
  saveSetup(s: unknown): Promise<AppState>;
  startCapture(): Promise<AppState>;
  projectGit(folder: string): Promise<[string, "M" | "U" | "ignored"][]>;
  projectTree(folder: string, sub?: string): Promise<{ name: string; rel: string; dir: boolean }[]>;
  projectFile(folder: string, rel: string): Promise<{ rel: string; content: string; truncated: boolean; size: number }>;
  openInVsCode(folder: string): Promise<boolean>;
  gitStatus(folder: string): Promise<import("../../electron/gitWork").GitStatusResult>;
  gitInit(folder: string): Promise<void>;
  gitDiff(o: { folder: string; path: string; mode: import("../../electron/gitWork").DiffMode; ref?: string }): Promise<import("./diff").FileDiff>;
  gitCheckpoints(folder: string): Promise<import("../../electron/gitWork").CheckpointInfo[]>;
  gitCheckpoint(o: { folder: string; label?: string }): Promise<import("../../electron/gitWork").CheckpointInfo>;
  gitBaseDiff(folder: string): Promise<import("../../electron/gitWork").BaseDiff>;
  gitCheckpointDiff(o: { folder: string; ref: string }): Promise<import("../../electron/gitWork").CheckpointDiff>;
  gitRestore(o: { folder: string; ref: string }): Promise<import("../../electron/gitWork").RestoreResult | null>;
  gitCommit(o: { folder: string; files: string[]; message: string }): Promise<{ commit: string; branch: string | null; files: string[] }>;
  gitPush(o: { folder: string }): Promise<{ branch: string; remote: string } | null>;
  gitPrCreate(o: { folder: string; title: string; body?: string; draft?: boolean }): Promise<{ url: string }>;
  gitPrState(o: { folder: string }): Promise<import("../../electron/gitWork").PrState | null>;
  gitComment(o: { id: string; message: string }): Promise<void>;
  stopCapture(): Promise<AppState>;
  captures(): Promise<CaptureRow[]>;
  loadCapture(id: string): Promise<XEvent[]>;
  deleteCapture(id: string): Promise<boolean>;
  purge(): Promise<boolean>;
  demo(): Promise<XEvent[]>;
  importArtifacts(req: { provider: import("@xray/engine").ImportProvider }): Promise<{ count: number; captureId: string | null }>;
  integrations(): Promise<any[]>;
  hookPreview(root: string): Promise<{ path: string; before: string; after: string; alreadyInstalled: boolean }>;
  hookInstall(root: string): Promise<{ backup: string | null; installed: boolean }>;
  hookRemove(root: string): Promise<boolean>;
  exportPreview(req: { events: XEvent[]; publicDemo: boolean; format: "json" | "html" }): Promise<{ format: string; content: string }>;
  exportSave(req: { format: string; content: string }): Promise<string | null>;
  setStartup(on: boolean): Promise<{ requested: boolean; verified: boolean; note: string }>;
  setRetention(d: number): Promise<number>;
  openExternal(u: string): Promise<void>;
  onEvents(fn: (b: XEvent[]) => void): () => void;
  hostPage(page: EmbedPage | "schedule" | "connectors" | "phone" | "ai-providers" | "chat" | `chat:${string}`): Promise<void>;
  onPage(fn: (page: EmbedPage) => void): () => void;
  onTheme(fn: (theme: "dark" | "light") => void): () => void;
  onStatus(fn: (s: AppState) => void): () => void;
}

declare global { interface Window { xray?: Bridge; __xraySmoke?: () => void } }

export const hasBridge = typeof window !== "undefined" && !!window.xray;
export const api: Bridge = (typeof window !== "undefined" && window.xray) || (new Proxy({}, { get: () => () => Promise.reject(new Error("desktop bridge unavailable")) }) as Bridge);
