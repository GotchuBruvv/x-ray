import { existsSync, realpathSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { app, type BrowserWindow, session, type WebContents } from "electron";
import { isXrayPage, XRAY_CHANNELS, type XrayHostInfo, type XrayPage, type XrayStatus } from "../../xray-pages";
import { connectXray, type XrayBots } from "../../backend/xray-link";
import { applicationContentType } from "../application-content-type";
import { handleTrusted } from "../trusted-ipc";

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
  openPage(page: XrayPage): void;
  canClose(): Promise<boolean>;
  stop(): Promise<void>;
  bots: XrayBots;
}

interface XrayBundle {
  startXray(host: {
    parent(): BrowserWindow | null;
    dataDir: string;
    resources: string | null;
    onNavigate(page: string): void;
    onStatus(status: XrayStatus): void;
  }): Promise<XrayRuntime>;
}

function isXrayBundle(value: unknown): value is XrayBundle {
  return typeof value === "object" && value !== null && "startXray" in value && typeof value.startXray === "function";
}

/** Runs X-RAY's Home, Build, Usage, Whole PC, Accounts and Browser setup inside this app. */
export class XrayHost {
  readonly #parent: () => BrowserWindow | null;
  #starting: Promise<XrayRuntime> | null = null;
  #runtime: XrayRuntime | null = null;
  #contents: WebContents | null = null;
  #theme: "dark" | "light" = "dark";
  #stopped = false;
  #status: XrayStatus | null = null;

  constructor(parent: () => BrowserWindow | null) {
    this.#parent = parent;
    handleTrusted(XRAY_CHANNELS.info, () => this.#info());
    handleTrusted(XRAY_CHANNELS.status, () => this.#status);
    handleTrusted(XRAY_CHANNELS.open, decodePage, (page) => this.#runtime?.openPage(page));
    handleTrusted(XRAY_CHANNELS.theme, decodeTheme, (theme) => {
      this.#theme = theme;
      if (this.#contents && !this.#contents.isDestroyed()) this.#contents.send("xray:theme", theme);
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

  canClose(): Promise<boolean> {
    return this.#runtime && !this.#stopped ? this.#runtime.canClose() : Promise.resolve(true);
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    connectXray(null);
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
      parent: this.#parent,
      dataDir: join(app.getPath("userData"), "data"),
      resources: app.isPackaged ? root : null,
      onNavigate: (page) => {
        const window = this.#parent();
        if (window && !window.isDestroyed()) window.webContents.send(XRAY_CHANNELS.navigate, page);
      },
      onStatus: (status) => {
        const { builds, planned, bots } = status;
        this.#status = { builds, planned, bots }; // for a window that opens later; news is told once
        const window = this.#parent();
        if (window && !window.isDestroyed()) window.webContents.send(XRAY_CHANNELS.status, status);
      },
    });
    this.#serve(dirname(fileURLToPath(runtime.url)));
    this.#runtime = runtime;
    if (!this.#stopped) connectXray(runtime.bots);
    return runtime;
  }
}

function isXrayUrl(value: unknown): boolean {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === `${XRAY_SCHEME.scheme}:` && url.host === "app" && /^\/(?:index\.html)?$/u.test(url.pathname);
}

function decodePage(value: unknown): XrayPage {
  if (!isXrayPage(value)) throw new Error("Unknown X-RAY page.");
  return value;
}

function decodeTheme(value: unknown): "dark" | "light" {
  if (value !== "dark" && value !== "light") throw new Error("Unknown theme.");
  return value;
}
