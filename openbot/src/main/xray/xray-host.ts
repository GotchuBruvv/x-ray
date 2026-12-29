import type { ProviderProfile } from "../../backend/agent/provider-account-store";
import { accounts } from "../../backend/xray-accounts";
import { existsSync, realpathSync } from "node:fs";
import { readFile, realpath, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { app, BrowserWindow, globalShortcut, screen, session, type WebContents } from "electron";
import { type DiveAction, type DiveNews, type DiveState, isXrayPage, XRAY_CHANNELS, type XrayHostInfo, type XrayPage, type XrayStatus } from "../../xray-pages";
import { connectXray, type XrayBots } from "../../backend/xray-link";
import type { ContentAsk, ContentBot, ContentSpec } from "./content-team";
import { applicationContentType } from "../application-content-type";
import type { PhoneScreen } from "./phone-screen";
import type { PhoneBots } from "./phone-bots";
import { handleTrusted } from "../trusted-ipc";
import { followScreens, scaleWithWindow } from "../window-fit";
import { DiveCanvas } from "./dive-canvas";

const logger = createOpenBotLogger("x-ray");

/** X-RAY's pages have their own origin and storage, apart from the rest of the app and from local files. */
export const XRAY_SCHEME = {
  scheme: "xray-app",
  privileges: { standard: true, secure: true, supportFetchAPI: true },
};
const PARTITION = "persist:xray";
const PERMISSIONS = new Set(["clipboard-sanitized-write"]);

/** What X-RAY's own bundle (apps/desktop/dist-electron/embed.cjs) gives to the app around it. */
interface XrayRuntime {
  preload: string;
  url: string;
  bind(contents: WebContents): void;
  bindMap(contents: WebContents): void;
  openPage(page: XrayPage): void;
  canClose(): Promise<boolean>;
  stop(): Promise<void>;
  bots: XrayBots;
  dive(action: unknown, input: unknown): Promise<DiveState>;
  phoneScreen(screen: PhoneScreen): void;
  phoneBots(bots: PhoneBots): (bot?: string) => void;
}

interface XrayBundle {
  startXray(host: {
    parent(): BrowserWindow | null;
    dataDir: string;
    resources: string | null;
    social(input: unknown): Promise<unknown>;
    onDive(news: DiveNews): void;
    openDive(goal: string, listen?: boolean): void;
    speech(action: SpeechAction, input?: unknown): Promise<SpeechFiles>;
    hear(wav: Uint8Array): Promise<Heard>;
    aiProfiles(list: ProviderProfile[]): Promise<void>;
    botUsage(days: 1 | 7 | 30, bot: string | null): Promise<object>;
    contentTeam(project: string, specs: readonly ContentSpec[], ask: ContentAsk): Promise<ContentBot[]>;
    firstStart(): Promise<void>;
    onNavigate(page: string): void;
    onMapWindow(kind: "build" | "bots"): void;
    onStatus(status: XrayStatus): void;
  }): Promise<XrayRuntime>;
}

function isXrayBundle(value: unknown): value is XrayBundle {
  return typeof value === "object" && value !== null && "startXray" in value && typeof value.startXray === "function";
}

/** The island at the top of the screen, as far as OpenDive needs it. */
export interface Island {
  readonly windows: BrowserWindow[];
  windowAt(displayId: number): BrowserWindow | null;
  /** switched on, in case the person had hidden it */
  show(): Promise<void>;
}
export interface SpeechFiles {
  phase: "missing" | "downloading" | "ready" | "error";
  progress: number;
  note: string;
  languages: string[];
  all: string[];
  usual: string[];
  more: "none" | "missing" | "downloading" | "ready" | "error";
  morePercent: number;
}
export type SpeechAction = "state" | "get" | "languages";
interface Heard {
  text: string;
  also?: string;
  stop?: boolean;
}
/** What X-RAY's pages and phones need of the app's speech recognition and of its bots. */
export interface XrayServices {
  aiProfiles(list: ProviderProfile[]): Promise<void>;
  speech(action: SpeechAction, input?: unknown): Promise<SpeechFiles>;
  hear(wav: Uint8Array): Promise<Heard>;
  botUsage(days: 1 | 7 | 30, bot: string | null): Promise<object>;
  contentTeam(project: string, specs: readonly ContentSpec[], ask: ContentAsk): Promise<ContentBot[]>;
}
const DIVE_ACTIONS: readonly DiveAction[] = ["state", "run", "stop", "resume", "mic", "listen", "setup", "free", "ahead"];
/** The small island at the top. OpenDive's answers stand under it. */
const ISLAND_HEIGHT = 44;
const DIVE_KEYS = "Control+Alt+Space";

/** Runs X-RAY's Home, Build, Usage, Whole PC, Accounts and Browser setup inside this app. */
export class XrayHost {
  readonly #parent: () => BrowserWindow | null;
  #starting: Promise<XrayRuntime> | null = null;
  #runtime: XrayRuntime | null = null;
  #contents: WebContents | null = null;
  #theme: "dark" | "light" = "dark";
  #stopped = false;
  readonly #windows = new Map<XrayPage | "map", BrowserWindow>();
  #status: XrayStatus | null = null;
  #island: Island | null = null;
  readonly #canvas = new DiveCanvas();
  #pendingProfiles: ProviderProfile[] | null = null;
  #services: XrayServices | null = null;

  constructor(parent: () => BrowserWindow | null) {
    this.#parent = parent;
    handleTrusted(XRAY_CHANNELS.info, () => this.#info());
    handleTrusted(XRAY_CHANNELS.status, () => this.#status);
    handleTrusted(XRAY_CHANNELS.dive, decodeDive, async ({ action, input }) => {
      if (action === "setup") this.#showPage("opendive");
      return (await this.start()).dive(action === "setup" ? "state" : action, input);
    });
    handleTrusted(XRAY_CHANNELS.open, decodePage, (page) => this.#runtime?.openPage(page));
    handleTrusted(XRAY_CHANNELS.window, decodePage, async (page) => {
      await this.start();
      this.#openWindow(page);
    });
    handleTrusted(XRAY_CHANNELS.theme, decodeTheme, (theme) => {
      this.#theme = theme;
      const own = [...this.#windows.values()].filter((window) => !window.isDestroyed());
      for (const window of own) window.setBackgroundColor(background(theme));
      for (const contents of [this.#contents, ...own.map((window) => window.webContents)])
        if (contents && !contents.isDestroyed()) contents.send("xray:theme", theme);
    });
  }

  start(): Promise<XrayRuntime> {
    if (this.#stopped) return Promise.reject(new Error("X-RAY is closing."));
    this.#starting ??= this.#load().catch((error: unknown) => {
      this.#starting = null;
      throw error;
    });
    return this.#starting;
  }

  /** Only X-RAY's own page may become a webview, with X-RAY's own preload and without any other right. */
  attach(window: BrowserWindow): void {
    window.webContents.on("will-attach-webview", (event, webPreferences, params) => {
      const runtime = this.#runtime;
      if (!runtime || params.partition !== PARTITION || !isXrayUrl(params.src)) {
        event.preventDefault();
        return;
      }
      webPreferences.preload = runtime.preload;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      webPreferences.nodeIntegration = false;
      webPreferences.nodeIntegrationInSubFrames = false;
      webPreferences.webSecurity = true;
      webPreferences.webviewTag = false;
      webPreferences.navigateOnDragDrop = false;
      webPreferences.allowRunningInsecureContent = false;
      webPreferences.plugins = false;
      delete webPreferences.enableBlinkFeatures;
      delete params.allowpopups;
    });
    window.webContents.on("did-attach-webview", (_event, contents) => {
      contents.on("will-navigate", (event) => event.preventDefault());
      contents.on("will-redirect", (event) => event.preventDefault());
      this.#contents = contents;
      this.#runtime?.bind(contents);
    });
  }

  /** Lets paired phones use the bots, for phones that the person allowed. Returns what to call when a bot changed. */
  connectPhones(bots: PhoneBots, screen: PhoneScreen): (bot?: string) => void {
    let changed: ((bot?: string) => void) | undefined;
    void this.start()
      .then((runtime) => {
        runtime.phoneScreen(screen);
        changed = runtime.phoneBots(bots);
      })
      .catch(() => undefined); // start() has told about it already
    return (bot) => {
      if (!this.#stopped) changed?.(bot);
    };
  }

  setServices(services: XrayServices): void {
    this.#services = services;
    if (this.#pendingProfiles) {
      void services.aiProfiles(this.#pendingProfiles).catch(() => logger.warn("Could not link local AI accounts."));
      this.#pendingProfiles = null;
    }
  }

  #ready(): XrayServices {
    if (!this.#services) throw new Error("X-RAY is not ready yet. Try again in a moment.");
    return this.#services;
  }

  /** Shows the first start again. Bots, chats and accounts stay: only the note that it is finished is put aside. */
  async #firstStart(): Promise<void> {
    const window = this.#parent();
    if (!window || window.isDestroyed()) throw new Error("There is no window of X-RAY.");
    if (!(await this.canClose())) return;
    const file = join(app.getPath("userData"), "openbot-setup-v2.json");
    await rename(file, `${file}.before`).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    setTimeout(() => {
      if (!window.isDestroyed()) window.webContents.reload();
    }, 150); // after the answer has reached the page that asked
  }

  setIsland(island: Island): void {
    this.#island = island;
  }

  #tellIsland(news: DiveNews): void {
    if ("state" in news) {
      const on = news.state.accepted && news.state.available && !this.#stopped;
      if (on && !globalShortcut.isRegistered(DIVE_KEYS)) globalShortcut.register(DIVE_KEYS, () => void this.#openDive("", false, true));
      if (!on && globalShortcut.isRegistered(DIVE_KEYS)) globalShortcut.unregister(DIVE_KEYS);
    }
    if ("state" in news) this.#canvas.color(news.state.color);
    if ("event" in news && !this.#stopped) this.#canvas.tell(news.event, (id) => {
        const island = this.#island?.windowAt(id)?.getBounds().height ?? 0;
        return island > 100 ? null : ISLAND_HEIGHT; // unfolded, it shows the answer itself
      });
    for (const window of this.#island?.windows ?? []) window.webContents.send(XRAY_CHANNELS.diveNews, news);
  }

  /** From the island, where the person needs a page of the app: its window comes forward with it. */
  #showPage(page: XrayPage): void {
    const window = this.#parent();
    if (!window || window.isDestroyed()) throw new Error("Open X-RAY first, and then OpenDive in its menu.");
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    window.webContents.send(XRAY_CHANNELS.navigate, page);
  }

  async #openDive(goal: string, listen = false, keys = false): Promise<void> {
    const island = this.#island;
    if (!island) return;
    void this.#runtime?.dive("wake", null).catch(() => undefined); // while the person types, a model can get ready
    await island.show().catch((error) => logger.warn("The island did not open.", toLogValue(error)));
    const window = island.windowAt(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id);
    window?.webContents.send(XRAY_CHANNELS.diveNews, { open: goal, listen, keys } satisfies DiveNews);
  }

  canClose(): Promise<boolean> {
    return this.#runtime && !this.#stopped ? this.#runtime.canClose() : Promise.resolve(true);
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    if (globalShortcut.isRegistered(DIVE_KEYS)) globalShortcut.unregister(DIVE_KEYS);
    connectXray(null);
    this.#canvas.stop();
    for (const window of this.#windows.values()) if (!window.isDestroyed()) window.destroy();
    const runtime = this.#runtime ?? (await this.#starting?.catch(() => null));
    await runtime?.stop();
  }

  async #info(): Promise<XrayHostInfo> {
    try {
      await this.start();
      return { url: this.#url(), problem: null };
    } catch (error) {
      logger.error("X-RAY's pages did not start.", toLogValue(error));
      return { url: null, problem: error instanceof Error ? error.message : String(error) };
    }
  }

  /** The window in front, when it is one that shows a page of X-RAY alone. */
  #ownFocused(): BrowserWindow | null {
    return [...this.#windows.values()].find((window) => !window.isDestroyed() && window.isFocused()) ?? null;
  }

  /** A page in a window of its own, for a second screen, or only the map of Build. One of each. */
  #openWindow(kind: XrayPage | "map"): void {
    const runtime = this.#runtime;
    if (!runtime || this.#stopped) return;
    const open = this.#windows.get(kind);
    if (open && !open.isDestroyed()) {
      if (kind !== "map") open.webContents.send("xray:page", kind); // it may have gone to another page since
      if (open.isMinimized()) open.restore();
      open.focus();
      return;
    }
    const window = new BrowserWindow({
      width: 1100,
      height: 760,
      minWidth: 480,
      minHeight: 360,
      title: kind === "map" ? "X-RAY: Map" : "X-RAY",
      backgroundColor: background(this.#theme),
      autoHideMenuBar: true,
      webPreferences: {
        partition: PARTITION,
        preload: runtime.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    });
    followScreens(window);
    scaleWithWindow(window);
    if (kind === "map") window.on("page-title-updated", (event) => event.preventDefault());
    this.#windows.set(kind, window);
    window.on("closed", () => {
      if (this.#windows.get(kind) === window) this.#windows.delete(kind);
    });
    runtime.bindMap(window.webContents);
    void window.loadURL(`${this.#url()}&only=${kind}`).catch((error) => logger.warn("The window did not open.", toLogValue(error)));
  }

  #url(): string {
    return `xray-app://app/index.html?embed=1&theme=${this.#theme}`;
  }

  #serve(folder: string): void {
    const own = session.fromPartition(PARTITION);
    own.setPermissionRequestHandler((_contents, permission, decide) => decide(PERMISSIONS.has(permission)));
    own.setPermissionCheckHandler(
      (_contents, permission, origin) => PERMISSIONS.has(permission) && isXrayUrl(origin),
    );
    if (own.protocol.isProtocolHandled(XRAY_SCHEME.scheme)) return;
    const root = realpathSync.native(folder);
    own.protocol.handle(XRAY_SCHEME.scheme, async (request) => {
      try {
        const url = new URL(request.url);
        const file = await realpath(resolve(folder, `.${decodeURIComponent(url.pathname)}`));
        if (url.host !== "app" || !file.startsWith(root + sep)) return new Response(null, { status: 403 });
        return new Response(new Uint8Array(await readFile(file)), {
          headers: { "Content-Type": applicationContentType(file) },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
  }

  async #load(): Promise<XrayRuntime> {
    const root = app.isPackaged
      ? join(process.resourcesPath, "xray")
      : resolve(process.env.XRAY_DESKTOP_DIR ?? join(app.getAppPath(), "..", "apps", "desktop"));
    const file = join(root, "dist-electron", "embed.cjs");
    if (!existsSync(file)) throw new Error("X-RAY's pages are not built. Run `pnpm build` in the X-RAY project.");
    const bundle: unknown = createRequire(import.meta.url)(file);
    if (!isXrayBundle(bundle)) throw new Error("X-RAY's pages do not fit this version.");
    const runtime = await bundle.startXray({
      parent: () => this.#ownFocused() ?? this.#parent(),
      dataDir: join(app.getPath("userData"), "data"),
      resources: app.isPackaged ? root : null,
      social: async (input) => accounts?.request(input),
      onDive: (news) => this.#tellIsland(news),
      openDive: (goal, listen) => void this.#openDive(goal, listen),
      speech: async (action, input) => this.#ready().speech(action, input),
      hear: async (wav) => this.#ready().hear(wav),
      aiProfiles: async (list) => {
        if (this.#services) return this.#services.aiProfiles(list);
        this.#pendingProfiles = list;
      },
      botUsage: async (days, bot) => this.#ready().botUsage(days, bot),
      contentTeam: async (project, specs, ask) => this.#ready().contentTeam(project, specs, ask),
      firstStart: () => this.#firstStart(),
      onNavigate: (page) => {
        const window = this.#parent();
        if (!window || window.isDestroyed()) return;
        window.webContents.send(XRAY_CHANNELS.navigate, page);
        if (!this.#ownFocused()) return;
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
      },
      onMapWindow: (kind) => this.#openWindow(kind === "build" ? "map" : kind),
      onStatus: (status) => {
        const { builds, planned, bots, keepNew } = status;
        this.#status = { builds, planned, bots, keepNew }; // for a window that opens later; news is told once
        const window = this.#parent();
        if (window && !window.isDestroyed()) window.webContents.send(XRAY_CHANNELS.status, status);
      },
    });
    this.#serve(dirname(fileURLToPath(runtime.url)));
    this.#runtime = runtime;
    if (!this.#stopped) {
      connectXray(runtime.bots);
      void runtime.dive("state", null).then((state) => this.#tellIsland({ state }));
    }
    return runtime;
  }
}

const background = (theme: "dark" | "light") => (theme === "dark" ? "#050505" : "#f2f2ee");

function isXrayUrl(value: unknown): boolean {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === `${XRAY_SCHEME.scheme}:` && url.host === "app" && /^\/(?:index\.html)?$/u.test(url.pathname);
}

function decodePage(value: unknown): XrayPage {
  if (!isXrayPage(value)) throw new Error("Unknown X-RAY page.");
  return value;
}

function decodeDive(value: unknown): { action: DiveAction; input: unknown } {
  const { action, input } = (value ?? {}) as { action?: unknown; input?: unknown };
  const known = DIVE_ACTIONS.find((one) => one === action);
  if (!known) throw new Error("Unknown action.");
  return { action: known, input };
}

function decodeTheme(value: unknown): "dark" | "light" {
  if (value !== "dark" && value !== "light") throw new Error("Unknown theme.");
  return value;
}
