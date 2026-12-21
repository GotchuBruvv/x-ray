import { setupGuide, type SetupHost } from "./setupGuide.ts";
import { createHub } from "./hub.ts";
import { RECIPES } from "./setupSteps.ts";
import type { Safe } from "./connectors.ts";
import { desktopCapturer, screen, powerMonitor } from "electron";
import { app, Notification, safeStorage, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog, shell, session } from "electron";
import { join, resolve, isAbsolute, extname, sep, dirname, basename } from "node:path";
import { existsSync, writeFileSync, statSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { open, lstat } from "node:fs/promises";
import { importArtifacts, IMPORT_EXTENSIONS, MAX_IMPORT_BYTES, MAX_IMPORT_FILES, type ArtifactFile } from "@xray/engine";
import QRCode from "qrcode";
import { createHash } from "node:crypto";
import { XRayService, ALLOWED_PROVIDERS } from "./service.ts";
import { checkFile, eligiblePath, readDiff } from "./fileDiff.ts";
import { revealTarget } from "./fileReveal.ts";
import { phoneBuilds, throttleBuilds } from "./phoneBuilds.ts";
import { macPath, accounts, plainText, findProgram, listModels, Terminals } from "./terminals.ts";
import { earlierTasks, earlierText, leaveNote, type EarlierText, type Installed, agentsIn, BUILDERS, brief, checkPlan, editItem, moveItem, isModel, type ItemState, lastPlan, leadCommand, readProgress, startProgress, type BuildPlan, type Builder, readUsage, type BuildParts } from "@xray/engine";
import { homedir } from "node:os";
import { Worker } from "node:worker_threads";
import { Updates } from "./updates.ts";
import { Connectors } from "./connectors.ts";
import { freeAgain, FULL, LimitWatch, nextLead, usedUp, worst } from "./limits.ts";
import { programIcon } from "./programIcon.ts";
import { generateFixture, exportJson, exportHtml, previewClaudeHook, installClaudeHook, removeClaudeHook, isClaudeHookInstalled } from "@xray/engine";
import { parseEvent, redactString, type XEvent } from "@xray/schema";

function isLocalDevUrl(u: string | undefined): u is string {
  if (!u) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isSafeHttpsUrl(u: unknown): u is string {
  if (typeof u !== "string" || u.length === 0 || u.length > 4096) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "https:" && parsed.hostname.length > 0 && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const normPath = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);

function canonicalizePath(p: string): string {
  try {
    return realpathSync.native ? realpathSync.native(p) : realpathSync(p);
  } catch {
    return resolve(p);
  }
}

function isSubPath(child: string, root: string): boolean {
  const c = normPath(child);
  const r = normPath(root);
  if (c === r) return true;
  return c.startsWith(r.endsWith(sep) ? r : r + sep);
}

app.setName("X-RAY");
if (!app.isPackaged && process.env.XRAY_AUTO) app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion"); // screenshots stay live when covered
if (!app.isPackaged && process.env.XRAY_USER_DATA) app.setPath("userData", process.env.XRAY_USER_DATA);
const isDev = !app.isPackaged && isLocalDevUrl(process.env.XRAY_DEV_URL);
const devUrl = isDev ? process.env.XRAY_DEV_URL! : null;
const SMOKE = !app.isPackaged && process.argv.includes("--smoke");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win: BrowserWindow | null = null;
// only in a development copy: scripted tests cannot click the system's own dialogs
if (!app.isPackaged && process.env.XRAY_YES) dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox;
let tray: Tray | null = null;
let service: XRayService;
let quitting = false;
let pendingBatch: XEvent[] = [];
let batchTimer: ReturnType<typeof setInterval> | null = null;
const approvedRoots = new Set<string>();
const recentExports = new Map<string, string>(); // sha256(format + "\0" + content) -> format

const appRoot = app.isPackaged ? process.resourcesPath : resolve(__dirname, "..");
declare const MONITOR_FILES: Record<string, string>; // filled in by the build
const monitorExe = app.isPackaged ? join(process.resourcesPath, "monitor", "xray-monitor.exe") : resolve(appRoot, "../../native/windows-monitor/bin/Release/net48/xray-monitor.exe");
let terminals: Terminals | null = null;
let updates: Updates | null = null;
let limits: LimitWatch | null = null;
let searcher: Worker | null = null, searches = 0;
/** Reads the AI apps' own records in another thread, so that a long history never holds up the window. */
function searchSessions(folder: string): Promise<EarlierText[]> {
  searcher ??= new Worker(join(__dirname, "sessions.cjs"));
  searcher.unref();
  const w = searcher, id = ++searches;
  return new Promise((done, fail) => {
    const end = () => { clearTimeout(t); w.off("message", got); w.off("error", bad); };
    const got = (m: { id: number; list: EarlierText[] }) => { if (m.id === id) { end(); done(m.list); } };
    const bad = () => { end(); if (searcher === w) searcher = null; void w.terminate(); fail(new Error("X-RAY could not read the earlier sessions.")); };
    const t = setTimeout(bad, 45_000);
    w.on("message", got); w.on("error", bad); w.postMessage({ id, folder, home: homedir() });
  });
}
const codexWrapper = app.isPackaged ? join(process.resourcesPath, "adapters", "codex", "xray-codex.mjs") : resolve(appRoot, "../../adapters/codex/xray-codex.mjs");
const extensionDir = app.isPackaged ? join(process.resourcesPath, "browser-extension") : resolve(appRoot, "../extension/dist");
const hookScript = resolve(appRoot, app.isPackaged ? "adapters/claude-code/xray-hook.mjs" : "../../adapters/claude-code/xray-hook.mjs");

function createWindow() {
  win = new BrowserWindow({
    width: 1560, height: 960, minWidth: 1100, minHeight: 680,
    backgroundColor: "#050505",
    title: "X-RAY",
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 14, y: 12 } } : { titleBarStyle: "hidden" as const, titleBarOverlay: { color: "#050505", symbolColor: "#F2F2EE", height: 40 } }),
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  win.once("ready-to-show", () => win?.show());
  // No navigation, redirects, or webviews; external links only via explicit shell.openExternal for https
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-redirect", (e) => e.preventDefault());
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpsUrl(url)) void shell.openExternal(new URL(url).toString());
    return { action: "deny" };
  });
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, "../dist/index.html"));
  win.on("close", (e) => {
    if (!quitting && tray && (service.state !== "stopped" || terminals?.running)) { e.preventDefault(); win?.hide(); }
  });
  win.on("closed", () => { win = null; });
}

function trayIcon() {
  // the X-RAY mark on its own dark tile, so it reads on light and dark taskbars; the centre fills in while capturing
  const size = 32, on = service?.state !== "stopped";
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = Math.abs(x - 15.5), cy = Math.abs(y - 15.5), box = Math.max(cx, cy);
    const lit = box > 13.5 || (box > 6 && box < 12 && Math.abs(cx - cy) < 2.4) || (box < 6 && (on || box > 4));
    const [r, g, b] = lit ? [242, 242, 238] : [5, 5, 5];
    buf.set([b, g, r, 255], (y * size + x) * 4);
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size }).resize({ width: 16, height: 16 });
}

function refreshTray() {
  if (!tray) return;
  tray.setImage(trayIcon());
  const on = service.state !== "stopped";
  tray.setToolTip(`X-RAY — capture ${on ? "ON (" + service.state + ")" : "off"}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: on ? "● Capture is ON" : "○ Capture is off", enabled: false },
    {
      label: on ? "Stop capture" : "Start capture",
      enabled: service.settings.firstRunDone,
      click: async () => {
        try {
          if (on) service.stop();
          else await service.start();
        } catch (err) {
          console.error("tray capture toggle failed", err);
        }
        refreshTray();
        pushStatus();
      },
    },
    { label: "Show window", click: () => { win && !win.isDestroyed() ? win.show() : createWindow(); } },
    { type: "separator" },
    { label: "Exit X-RAY", click: () => { quitting = true; app.quit(); } },
  ]));
}

function pushStatus() {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.send("xray:status", snapshotState());
}

function snapshotState() {
  const login = app.getLoginItemSettings();
  return {
    settings: service.settings,
    capture: { state: service.state, captureId: service.captureId, liveOnly: service.liveOnly },
    collectors: service.collectors(),
    stats: service.stats(),
    sys: service.sys,
    gpu: service.gpu,
    startup: { requested: service.settings.launchAtLogin, verified: login.openAtLogin },
    platform: process.platform,
    version: app.getVersion(),
    update: updates?.info ?? null,
  };
}

// ------------------------------------------------------------------ IPC (every input validated)

const isStr = (x: unknown, max = 4096): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
const isBool = (x: unknown): x is boolean => typeof x === "boolean";
const isCaptureId = (x: unknown): x is string => isStr(x, 64) && /^[a-zA-Z0-9_-]+$/.test(x);
const isValidRetentionDays = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 90;
const ALLOWED_PROVIDER_SET = new Set<string>(ALLOWED_PROVIDERS);
const MAX_EXPORT_CONTENT = 64 * 1024 * 1024;
const MAX_RECENT_EXPORTS = 10;

function exportDigest(format: string, content: string): string {
  return createHash("sha256").update(format).update("\0").update(content).digest("hex");
}

function rememberExport(format: string, content: string) {
  const key = exportDigest(format, content);
  recentExports.delete(key);
  recentExports.set(key, format);
  while (recentExports.size > MAX_RECENT_EXPORTS) {
    const oldest = recentExports.keys().next().value;
    if (oldest !== undefined) recentExports.delete(oldest);
    else break;
  }
}

function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!win || win.isDestroyed() || event.sender.id !== win.webContents.id) throw new Error("unauthorized sender");
    if (event.senderFrame && event.senderFrame !== win.webContents.mainFrame) throw new Error("unauthorized frame");
    return fn(...args);
  });
}

function isRealDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function authorizedRoot(p: unknown): string {
  if (!isStr(p) || !isAbsolute(p)) throw new Error("invalid path");
  const r = canonicalizePath(p);
  if (!isRealDirectory(r)) throw new Error("authorized root does not exist");
  const authorized = service.settings.roots.map((x) => normPath(canonicalizePath(x)));
  if (!authorized.includes(normPath(r))) throw new Error("path is not an authorized root");
  return r;
}

function diffTarget(input: unknown) {
  if (!isStr(input) || !isAbsolute(input) || !eligiblePath(input)) return;
  const candidate = resolve(input);
  for (const configured of service.settings.roots) {
    try {
      const root = authorizedRoot(configured);
      if (!isSubPath(candidate, configured) && !isSubPath(candidate, root)) continue;
      const path = realpathSync.native(candidate);
      if (!isSubPath(path, root)) continue;
      checkFile(path);
      return { root, path };
    } catch {
      continue;
    }
  }
}

function safeHookTarget(root: unknown): { root: string; settingsFile: string } {
  if (/["$`\r\n\0]/.test(hookScript)) throw new Error("hook script path contains unsupported shell characters");
  const r = authorizedRoot(root);
  const claudeDir = join(r, ".claude");
  const settingsFile = join(claudeDir, "settings.local.json");
  if (existsSync(claudeDir)) {
    const st = lstatSync(claudeDir);
    if (st.isSymbolicLink()) throw new Error("refusing to follow symlinked .claude directory");
    if (!st.isDirectory()) throw new Error(".claude is not a directory");
    if (!isSubPath(canonicalizePath(claudeDir), r)) throw new Error(".claude directory escapes authorized root");
  }
  if (existsSync(settingsFile)) {
    const st = lstatSync(settingsFile);
    if (st.isSymbolicLink()) throw new Error("refusing to follow symlinked settings.local.json");
    if (!st.isFile()) throw new Error("settings.local.json is not a regular file");
    if (!isSubPath(canonicalizePath(settingsFile), r)) throw new Error("settings.local.json escapes authorized root");
  } else {
    const parent = canonicalizePath(dirname(settingsFile));
    if (!isSubPath(parent, r)) throw new Error("hook target directory escapes authorized root");
  }
  return { root: r, settingsFile };
}

async function readArtifact(path: string): Promise<ArtifactFile | null> {
  if (!IMPORT_EXTENSIONS.includes(extname(path).slice(1).toLowerCase()) || !(await lstat(path)).isFile()) return null;
  const handle = await open(path, "r");
  try {
    const { size, mtimeMs } = await handle.stat();
    if (size > MAX_IMPORT_BYTES) return null;
    // Bound the read even if the selected file grows after stat.
    const buffer = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== size) return null;
    return { path, size, mtimeMs, text: buffer.toString("utf8", 0, size) };
  } finally {
    await handle.close();
  }
}

function registerIpc() {
  handle("xray:importArtifacts", async (req: unknown) => {
    const provider = (req as { provider?: unknown } | null)?.provider;
    if (provider !== "antigravity" && provider !== "claude-code" && provider !== "codex" && provider !== "unknown")
      throw new Error("Invalid import provider");
    const result = await dialog.showOpenDialog(win!, {
      title: "Import artifacts (up to 50 files, 2 MB each)",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Artifacts", extensions: IMPORT_EXTENSIONS }],
    });
    if (result.canceled) return { count: 0, captureId: null };
    const events: XEvent[] = [];
    for (const path of result.filePaths.slice(0, MAX_IMPORT_FILES)) {
      const file = await readArtifact(path).catch(() => null);
      if (file) for (const event of importArtifacts([file], { provider })) events.push(event);
    }
    return service.saveImport(provider, events);
  });
  handle("xray:remoteEnable", async (enabled: unknown) => {
    if (!isBool(enabled) || quitting) throw new Error("Invalid remote setting");
    await service.remoteEnable(enabled);
    pushStatus();
  });
  handle("xray:remoteAway", async (on: unknown) => { if (!isBool(on) || quitting) throw new Error("Invalid remote setting"); await service.remoteAwayEnable(on); pushStatus(); });
  handle("xray:remoteOffer", async () => {
    const offer = service.remoteOffer();
    try {
      const qrSvg = await QRCode.toString(offer.qrPayload, { type: "svg", margin: 2, errorCorrectionLevel: "M", width: 244 });
      return { ...offer, qrSvg };
    } catch { throw new Error("Could not create the pairing QR code. Restart Remote and try again."); }
  });
  handle("xray:remoteDevices", () => service.remoteDevices());
  let sharing = false;
  handle("xray:shareScreen", async (id: unknown) => {
    const owner = win;
    if (sharing || !owner || !owner.isVisible() || !isStr(id, 43)) throw new Error("Screen sharing unavailable.");
    const device = service.remoteDevices().find(d => d.id === id);
    const send = service.screenSink(id);
    if (!device || !send) throw new Error("Open the Desktop tab on the paired phone and try again.");
    sharing = true;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const { signal } = controller;
    owner.once("hide", stop);
    owner.once("closed", stop);
    powerMonitor.once("lock-screen", stop);
    powerMonitor.once("suspend", stop);
    let deadline: NodeJS.Timeout | undefined;
    try {
      const choice = await dialog.showMessageBox(owner, {
        signal, type: "warning", buttons: ["Share screen", "Cancel"], defaultId: 1, cancelId: 1,
        message: "Share your entire primary display with " + device.deviceName + "?",
        detail: "Phone " + id.slice(0, 8) + " can see all apps and notifications for up to five minutes. Hide sensitive information first. View only.",
      });
      if (choice.response !== 0 || signal.aborted) return;
      deadline = setTimeout(stop, 300000);
      const display = String(screen.getPrimaryDisplay().id);
      const indicator = dialog.showMessageBox(owner, {
        message: "Sharing your primary display with " + device.deviceName,
        detail: "Open Desktop on your phone. Sharing ends automatically within five minutes.",
        buttons: ["Stop sharing"], cancelId: 0, signal,
      }).then(stop, stop);
      try {
        while (!signal.aborted) {
          const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1280, height: 800 } });
          if (signal.aborted) break;
          const frame = sources.find(s => s.display_id === display)?.thumbnail;
          if (!frame || frame.isEmpty()) throw new Error("Screen unavailable. Check screen recording permission.");
          let jpeg = frame.toJPEG(58);
          if (jpeg.length > 110000) {
            const {width, height} = frame.getSize();
            jpeg = frame.resize(width >= height ? {width: Math.min(width, 640)} : {height: Math.min(height, 640)}).toJPEG(35);
          }
          if (jpeg.length > 110000) throw new Error("Display frame too large. Lower the resolution and retry.");
          if (!send(jpeg.toString("base64"))) break;
          await new Promise(resolve => setTimeout(resolve, 650));
        }
      } finally { stop(); send(""); await indicator; }
    } finally {
      clearTimeout(deadline);
      owner.removeListener("hide", stop);
      owner.removeListener("closed", stop);
      powerMonitor.removeListener("lock-screen", stop);
      powerMonitor.removeListener("suspend", stop);
      sharing = false;
    }
  });
  handle("xray:remoteControl", async (id: unknown, allowed: unknown) => {
    if (!isStr(id, 43) || !/^[\w-]{43}$/.test(id) || !isBool(allowed)) throw new Error("Invalid phone permission");
    const device = service.remoteDevices().find(d => d.id === id);
    if (!device) throw new Error("Unknown phone");
    if (allowed) {
      if (!win) throw new Error("Open X-RAY first.");
      const { response } = await dialog.showMessageBox(win, {
        type: "warning", title: "X-RAY", buttons: ["Allow", "Cancel"], defaultId: 1, cancelId: 1, noLink: true,
        message: `Allow ${device.deviceName} (${id.slice(0, 8)}) to control builds?`,
        detail: "This phone can pause, resume, stop and hand over builds. It cannot start builds, type, answer questions, or allow anything.",
      });
      if (response !== 0) return;
    }
    service.remoteControl(id, allowed);
  });
  handle("xray:remoteRevoke", (id: unknown) => {
    if (!isStr(id, 43) || !/^[\w-]{43}$/.test(id)) throw new Error("Invalid device ID");
    service.remoteRevoke(id);
  });
  handle("xray:remoteDecide", (id: unknown, approve: unknown) => {
    if (!isStr(id, 22) || !/^[\w-]{22}$/.test(id) || !isBool(approve)) throw new Error("Invalid pairing decision");
    service.remoteDecide(id, approve);
  });
  handle("xray:browserEnable", async (enabled: unknown) => {
    if (!isBool(enabled) || quitting) throw new Error("Invalid browser setting");
    await service.browserEnable(enabled);
    pushStatus();
  });
  handle("xray:browserPair", () => service.browser.createCode());
  handle("xray:browserCancelPair", () => service.browser.cancelCode());
  handle("xray:browserList", () => service.browser.list());
  handle("xray:browserRevoke", (id: unknown) => {
    if (!isStr(id, 16) || !/^[0-9a-f]{16}$/.test(id)) throw new Error("Invalid browser ID");
    service.browser.revoke(id);
  });
  handle("xray:browserFolder", async () => {
    if (!existsSync(join(extensionDir, "manifest.json"))) throw new Error("Extension files are missing");
    const failed = await shell.openPath(extensionDir);
    if (failed) throw new Error("Could not open the folder");
  });
  handle("xray:getState", () => snapshotState());
  handle("xray:pickRoot", async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ["openDirectory"], title: "Authorize a project folder for X-RAY" });
    if (r.canceled || !r.filePaths[0]) return null;
    const picked = canonicalizePath(r.filePaths[0]);
    if (!isRealDirectory(picked)) return null;
    approvedRoots.add(normPath(picked));
    return picked;
  });
  handle("xray:saveSetup", async (s: unknown) => {
    if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error("invalid setup");
    const o = s as { roots?: unknown; providers?: unknown; retentionDays?: unknown; captureOnLaunch?: unknown };
    const seen = new Set<string>();
    const roots: string[] = [];
    if (Array.isArray(o.roots)) {
      for (const raw of o.roots) {
        if (roots.length >= 20) break;
        if (!isStr(raw) || !isAbsolute(raw)) continue;
        const canon = canonicalizePath(raw);
        const key = normPath(canon);
        if (!approvedRoots.has(key) || seen.has(key) || !isRealDirectory(canon)) continue;
        seen.add(key);
        roots.push(canon);
      }
    }
    const providers = Array.isArray(o.providers)
      ? Array.from(new Set(o.providers.filter((p): p is string => isStr(p, 40) && ALLOWED_PROVIDER_SET.has(p)))).slice(0, 20)
      : service.settings.providers;
    const retentionDays = isValidRetentionDays(o.retentionDays) ? o.retentionDays : 7;
    service.saveSettings({ roots, providers, retentionDays, firstRunDone: true, captureOnLaunch: isBool(o.captureOnLaunch) ? o.captureOnLaunch : false });
    refreshTray();
    return snapshotState();
  });
  handle("xray:startCapture", async (opts: unknown) => {
    if (!service.settings.firstRunDone) throw new Error("complete setup first");
    const liveOnly = (opts as { liveOnly?: unknown } | null)?.liveOnly;
    await service.start(typeof liveOnly === "boolean" ? { liveOnly } : undefined);
    refreshTray();
    return snapshotState();
  });
  handle("xray:setRecordMode", (record: unknown) => {
    if (!isBool(record)) throw new Error("Invalid recording mode");
    service.setRecordMode(record);
    refreshTray();
    return snapshotState();
  });
  const SKIP_NAMES = new Set([".git", "node_modules", ".xray", "dist", "dist-electron", ".DS_Store"]);
  const SECRET_FILE = /(^\.env($|\.)|^\.npmrc$|^\.netrc$|\.(pem|key|p12|pfx|sqlite\d*|db)$|^id_(rsa|ed25519|ecdsa)|credentials)/i;
  const safeProjectTarget = (folder: unknown, rawRel: unknown, allowEmpty: boolean) => {
    const root = authorizedRoot(folder);
    const realRoot = realpathSync.native(root);
    if (rawRel === undefined && allowEmpty) return { root: realRoot, rel: "", target: realRoot };
    if (typeof rawRel !== "string" || rawRel.length > 500 || rawRel.includes("\0") || isAbsolute(rawRel)) throw new Error("Invalid path");
    if (rawRel === "") {
      if (allowEmpty) return { root: realRoot, rel: "", target: realRoot };
      throw new Error("Invalid path");
    }
    const parts = rawRel.replace(/\\/g, "/").split("/");
    for (const part of parts) {
      if (!part || part === "." || part === ".." || /[:\r\n]/.test(part) || /[. ]$/.test(part) || SKIP_NAMES.has(part)) {
        throw new Error("Path is not allowed in IDE view.");
      }
    }
    if (SECRET_FILE.test(parts[parts.length - 1])) throw new Error("Sensitive files are hidden in IDE view.");
    let cur = realRoot;
    for (const part of parts) {
      cur = join(cur, part);
      const st = lstatSync(cur);
      if (st.isSymbolicLink()) throw new Error("Symbolic links are not followed in IDE view.");
    }
    const realTarget = realpathSync.native(cur);
    if (normPath(realTarget) !== normPath(realRoot) && !isSubPath(realTarget, realRoot)) throw new Error("Path escapes watched root.");
    return { root: realRoot, rel: parts.join("/"), target: realTarget };
  };
  handle("xray:projectTree", (o: unknown) => {
    const { folder, sub = "" } = (o ?? {}) as { folder?: unknown; sub?: unknown };
    const { rel, target } = safeProjectTarget(folder, sub, true);
    if (!isRealDirectory(target)) throw new Error("Folder is not a directory.");
    const entries: { name: string; rel: string; dir: boolean }[] = [];
    for (const dirent of readdirSync(target, { withFileTypes: true })) {
      if (entries.length >= 200) break;
      if (SKIP_NAMES.has(dirent.name) || dirent.isSymbolicLink() || /[. ]$/.test(dirent.name)) continue;
      if (!dirent.isDirectory() && SECRET_FILE.test(dirent.name)) continue;
      const childRel = rel ? `${rel}/${dirent.name}` : dirent.name;
      entries.push({ name: dirent.name, rel: childRel, dir: dirent.isDirectory() });
    }
    return entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  });
  handle("xray:projectFile", async (o: unknown) => {
    const { folder, rel } = (o ?? {}) as { folder?: unknown; rel?: unknown };
    const { rel: safeRel, target } = safeProjectTarget(folder, rel, false);
    const MAX_PREVIEW = 100_000;
    const fh = await open(target, "r");
    try {
      const st = await fh.stat();
      if (!st.isFile()) throw new Error("Only regular files can be opened.");
      const toRead = Math.min(st.size, MAX_PREVIEW + 1);
      const buf = Buffer.alloc(toRead);
      const { bytesRead } = await fh.read(buf, 0, toRead, 0);
      const truncated = bytesRead > MAX_PREVIEW || st.size > MAX_PREVIEW;
      return { rel: safeRel, content: buf.subarray(0, Math.min(bytesRead, MAX_PREVIEW)).toString("utf8"), truncated, size: st.size };
    } finally {
      await fh.close();
    }
  });
  handle("xray:openInVsCode", async (folder: unknown) => {
    const root = realpathSync.native(authorizedRoot(folder));
    const winCandidates = process.platform === "win32"
      ? [
          join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code", "Code.exe"),
          join(process.env.ProgramFiles ?? "", "Microsoft VS Code", "Code.exe"),
        ].filter((p) => p && existsSync(p))
      : [];
    const direct = winCandidates[0];
    const code = direct ? { file: direct, before: [] as string[] } : findProgram("code");
    if (!code) throw new Error("VS Code was not found on this computer.");
    const { spawn } = await import("node:child_process");
    await new Promise<void>((res, rej) => {
      const child = spawn(code.file, [...code.before, root], { shell: false, detached: true, stdio: "ignore", windowsHide: true });
      child.once("error", () => rej(new Error("Could not launch VS Code.")));
      child.once("spawn", () => { child.unref(); res(); });
    });
    return true;
  });
  handle("xray:stopCapture", () => { service.stop(); refreshTray(); return snapshotState(); });
  handle("xray:captures", () => service.store.captures());
  handle("xray:loadCapture", (id: unknown) => { if (!isCaptureId(id)) throw new Error("bad id"); return service.store.eventsForCapture(id); });
  handle("xray:deleteCapture", async (id: unknown) => {
    if (!isCaptureId(id)) throw new Error("bad id");
    if (service.captureId && id === service.captureId) throw new Error("stop capture before deleting the active recording");
    const r = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Delete", "Cancel"], defaultId: 1, cancelId: 1, message: "Delete this recorded capture?", detail: "Its events are removed from the local database. This cannot be undone." });
    if (r.response !== 0) return false;
    service.store.deleteCapture(id); return true;
  });
  handle("xray:purge", async () => {
    const r = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Purge everything", "Cancel"], defaultId: 1, cancelId: 1, message: "Purge all recorded X-RAY data?", detail: "All captures and events stored on this computer will be deleted." });
    if (r.response !== 0) return false;
    if (service.state !== "stopped") { service.stop(); refreshTray(); pushStatus(); }
    service.store.purgeAll(); return true;
  });
  handle("xray:demo", () => generateFixture({ start: new Date(Date.now() - 60_000).toISOString() }));
  handle("xray:programIcon", (name: unknown) => programIcon(name));
  const toWin = (channel: string, ...args: unknown[]) => { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, ...args); };
  service.phoneBuilds = () => phoneBuilds(terminals?.list() ?? [], limits?.now.list ?? [], paused);
  const buildsChanged = throttleBuilds(() => service.buildsChanged());
  terminals = new Terminals((id, data, end) => toWin("xray:term", { id, data, end }), () => { toWin("xray:terms", terminals!.list()); pointOut(); buildsChanged(); });
  const terms = terminals;
  /** Tells the person outside the window, only when they are not looking at it. */
  const notify = (body: string) => {
    if (!win || win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return;
    const n = new Notification({ title: "X-RAY", body });
    n.on("click", () => { win?.show(); win?.focus(); });
    n.show();
  };
  const told = new Set<string>();
  const pointOut = () => { for (const t of terms.list()) { if (!t.asking) told.delete(t.id); else if (!told.has(t.id)) { told.add(t.id); notify(`${t.title} is asking you something in ${basename(t.folder)}.`); } } };
  const termId = (id: unknown) => { if (!isStr(id, 12) || !/^t\d+$/.test(id)) throw new Error("Invalid terminal"); return id; };
  /** Gives the lead and its workers X-RAY's own recorder for this run only. No file in the project or in the user's settings is changed. */
  const safe: Safe = { on: () => safeStorage.isEncryptionAvailable(), lock: (t) => safeStorage.encryptString(t).toString("base64"), open: (t) => safeStorage.decryptString(Buffer.from(t, "base64")) };
  const connectors = new Connectors(service.dataDir, safe);
  // Refresh existing authorizations without opening sign-in prompts or delaying startup.
  if (service.settings.firstRunDone) void connectors.check().catch(() => {});
  const roots = () => service.settings.roots;
  handle("xray:connectors", async (again: unknown) => { const v = connectors.view(roots()); if (again === true || !v.at) await connectors.check(); return { ...connectors.view(roots()), browser: !!hub.command() }; });
  const SERVICES = ["github", "vercel", "cloudflare", "supabase", "hostinger"];
  handle("xray:connectorAdd", async (o: unknown) => {
    const { service: s, name, token } = (o ?? {}) as { service?: unknown; name?: unknown; token?: unknown };
    if (!SERVICES.includes(s as string) || (name !== undefined && !isStr(name, 40)) || (token !== undefined && !isStr(token, 4096))) throw new Error("Invalid request");
    if (token) { connectors.addToken(s as "github", name as string, token); await connectors.check(); return null; }
    const signIn = (title: string, p: { file: string; args: string[] }) => terms.open({ title, agent: null, folder: homedir(), file: p.file, args: p.args });
    if (s === "vercel") return signIn("Sign in to Vercel", connectors.addVercel(name as string));
    const gh = s === "github" ? findProgram("gh") : null;
    if (!gh) throw new Error(s === "github" ? "Install the GitHub CLI first, or add a token." : "This service needs a token.");
    return signIn("Sign in to GitHub", { file: gh.file, args: [...gh.before, "auth", "login", "--hostname", "github.com", "--web"] });
  });
  handle("xray:connectorPick", (o: unknown) => {
    const { folder, service: s, id } = (o ?? {}) as { folder?: unknown; service?: unknown; id?: unknown };
    if (!isStr(folder) || !SERVICES.includes(s as string) || (id !== null && !isStr(id, 40))) throw new Error("Invalid request");
    connectors.pick(authorizedRoot(folder), s as "github", id);
  });
  handle("xray:connectorRemove", async (id: unknown) => {
    const p = isStr(id, 40) ? connectors.get(id) : null;
    if (!p || !win) return false;
    const { response } = await dialog.showMessageBox(win, { type: "question", title: "X-RAY", buttons: ["Remove", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Remove ${p.name} from X-RAY?`, detail: "X-RAY forgets this sign-in. The account itself stays as it is. A token stays valid until you delete it on the service's website." });
    if (response !== 0) return false;
    const dir = connectors.remove(p.id);
    if (dir && existsSync(dir)) await shell.trashItem(dir).catch(() => {});
    return true;
  });
  handle("xray:browserInstall", async () => { await hub.install(); return null; });
  const parts = (): BuildParts => {
    const file = join(service.dataDir, "build-hooks.json"), node = findProgram("node"), programs: BuildParts["programs"] = {};
    for (const n of ["claude", "codex", "agy", "node"] as const) { const p = findProgram(n); if (p) programs[n] = [p.file, ...p.before]; }
    if (node) writeFileSync(file, previewClaudeHook(join(service.dataDir, "none.json"), hookScript, `"${node.file.replace(/\\/g, "/")}"`).after);
    return { claudeSettings: node ? file : null, codexWrapper: node && existsSync(codexWrapper) ? codexWrapper : null, programs, browser: hub.command(), ...hub.parts() };
  };
  const planIn = (raw: unknown) => {
    const p = checkPlan(raw), folder = canonicalizePath(p.folder);
    if (!service.settings.roots.some((r) => normPath(canonicalizePath(r)) === normPath(folder)) || !isRealDirectory(folder)) throw new Error("Choose a folder that X-RAY may watch.");
    return { ...p, folder };
  };
  handle("xray:buildAgents", () => accounts());
  handle("xray:buildModels", (a: unknown) => { if (!BUILDERS.includes(a as never)) throw new Error("Invalid agent"); return listModels(a as string, homedir()); });
  handle("xray:buildPreview", (raw: unknown) => brief(planIn(raw), parts()));
  /** Leads that the person stopped or paused: X-RAY leaves them alone. */
  const stopped = new Set<string>(), paused = new Set<string>();
  /** Leads that the person stopped or that another one has replaced: nothing starts them again. */
  const replaced = new Set<string>();
  /** Folders where a build is just being started or handed over, so that two can never begin side by side. */
  const starting = new Set<string>();
  const alone = async <T>(folder: string, work: () => Promise<T>): Promise<T> => {
    const key = normPath(folder);
    if (starting.has(key)) throw new Error("A build is already starting in that folder.");
    starting.add(key);
    try { return await work(); } finally { starting.delete(key); }
  };
  const NAMES: Record<Builder, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity" };
  /** Throws, before anything is changed, when one of the apps in a plan is not there. */
  const ready = (plan: BuildPlan, accounts: string[] = []) => {
    const { program, args } = leadCommand(plan, { ...parts(), accounts }), found = findProgram(program);
    if (!found) throw new Error(`X-RAY could not find ${NAMES[plan.lead.agent]} on this computer. Install it, sign in once, then try again.`);
    for (const w of plan.workers) if (!findProgram({ "claude-code": "claude", codex: "codex", antigravity: "agy" }[w.agent])) throw new Error(`${NAMES[w.agent]} is not installed. Take it off the list.`);
    return { found, args };
  };
  const earlierOf = async (plan: BuildPlan) => {
    if (!plan.sessions.length) return [];
    const want = new Set(plan.sessions), found = (await searchSessions(plan.folder)).filter((s) => want.has(s.id));
    if (found.length !== want.size) throw new Error("One of the earlier sessions is not there any more. Choose them again.");
    return found;
  };
  const launch = async (plan: BuildPlan, agreed = false, first = true): Promise<string | null> => {
    const mine = plan.outside ? await connectors.envFor(plan.folder) : { env: {}, words: [], secrets: [], clear: [] }, { found, args } = ready(plan, mine.words);
    terms.room();
    if (terms.busy(plan.folder)) throw new Error("Something is already being built in that folder. Add a task there, or stop it first.");
    const earlier = first ? await earlierOf(plan) : []; // on a hand-over they are in the folder already
    const inside = plan.workers.map((w) => NAMES[w.agent]).join(" and ");
    if (plan.fullPermissions && !agreed && !win) throw new Error("Open X-RAY to confirm full permissions.");
    if ((plan.fullPermissions || plan.freedom === "edits" || earlier.length) && win && !agreed) {
      const free = plan.freedom === "edits";
      const { response } = await dialog.showMessageBox(win, { type: "question", title: "X-RAY", buttons: [plan.planFirst ? "Make the plan" : "Start building", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: plan.fullPermissions ? "Start this build with all approvals and sandbox protections off?" : plan.auto ? `Let ${NAMES[plan.lead.agent]} work on its own until the goal is reached?` : free ? `Let ${NAMES[plan.lead.agent]} change files here without asking?` : `Let ${NAMES[plan.lead.agent]} read ${earlier.length} earlier ${earlier.length === 1 ? "session" : "sessions"}?`,
        detail: [plan.folder, plan.fullPermissions ? "Full permissions apply for this build, including handovers. Commands can change files outside this project." : "", plan.auto ? `Nobody is asked anything on the way. It decides, changes files, runs commands and uses the internet, and is started again when it stops early.${plan.workers.length ? ` ${inside} may work for it or take over.` : ""} ${plan.fullPermissions ? "Full permissions stay on" : "The safety checks of each AI app stay on"}${plan.outside ? ". It may also push and deploy this project with the accounts chosen for it" : ", and it does not push or deploy"}. You can stop it at any time.` : free ? `${plan.workers.length ? `It may also start ${inside}.` : "It works alone."}${plan.autoSwitch && plan.workers.length ? " When its limit is used up, one of them takes over by itself with the same permission." : ""}` : "", earlier.length ? `${plan.workers.length ? `It and ${inside}` : "It"} can read what you asked in ${earlier.length === 1 ? "that session" : "those sessions"} and what the AI answered. Passwords and keys that X-RAY recognises are blanked out first.` : ""].filter(Boolean).join("\n\n") });
      if (response !== 0) return null;
    }
    if (service.state === "stopped") { await service.start(); refreshTray(); pushStatus(); }
    startProgress(plan.folder, plan.goals.length ? plan.goals : [plan.goal.split(/\n/)[0].slice(0, 200)], plan.tasks, plan, plan.resume, earlierTasks(earlier));
    if (earlier.length) leaveNote(plan.folder, "earlier.md", earlierText(earlier).slice(0, 400_000));
    if (plan.autoSwitch) { limits!.want(); leaveLimits(plan.folder); }
    const extra = hub.environment(plan);
    const id = terms.open({ title: NAMES[plan.lead.agent], agent: plan.lead.agent, folder: plan.folder, plan, file: found.file, args: [...found.before, ...args], env: { XRAY_DATA_DIR: service.dataDir, XRAY_CODEX: JSON.stringify(parts().programs.codex ?? ["codex"]), ...mine.env, ...extra.env }, clear: mine.clear, secrets: [...mine.secrets, ...extra.secrets] });
    // this folder belongs to the new build now, so nothing that waited here may start again
    for (const t of terms.list()) if (t.id !== id && normPath(t.folder) === normPath(plan.folder)) { replaced.add(t.id); terms.set(t.id, { waitUntil: null }); terms.close(t.id); } // its last words are in the project now
    return id;
  };
  const hub = createHub(service.dataDir, safe, connectors, () => toWin("xray:hubChanged"), handle, planIn,
    plan => alone(plan.folder, () => launch(plan, !plan.fullPermissions)), service.settings.firstRunDone);
  const guide = setupGuide({ dir: service.dataDir, command: hub.command, sessions: () => hub.parts().profiles, roots: () => [...new Set([...roots(), ...approvedRoots])], vault: connectors,
    install: async (signal) => {
      let s = await hub.hutch();
      if (s.on) s = await hub.install();
      for (const until = Date.now() + 6 * 60_000; s.on && s.state === "installing" && Date.now() < until && !signal.aborted; s = await hub.hutch()) await new Promise((r) => setTimeout(r, 1000));
    }, change: () => toWin("xray:hubChanged"),
    // Development only: a file with other addresses, so that the whole way can be tried without a real account.
    ...(!app.isPackaged && process.env.XRAY_SETUP_FIXTURE ? setupFixture(process.env.XRAY_SETUP_FIXTURE) : {}) });
  handle("xray:setupGuide", guide);
  stopSetup = () => guide("cancel", null);
  const leaveLimits = (folder: string) => { try { leaveNote(folder, "limits.json", JSON.stringify({ checked: new Date(limits!.now.at).toISOString(), limits: limits!.now.list.map((x) => ({ ai: NAMES[x.agent], window: x.name, usedPercent: Math.round(x.used), startsAgain: x.resetsAt ? new Date(x.resetsAt).toISOString() : null })) }, null, 2)); } catch { /* the build works without it */ } };
  handle("xray:buildStart", (raw: unknown) => { const plan = planIn(raw); return alone(plan.folder, () => launch(plan)); });
  handle("xray:buildLast", (folder: unknown) => {
    if (!isStr(folder)) return null;
    const root = authorizedRoot(folder), progress = readProgress(root);
    // The plan lies in the project, so it is checked like any other, and it never decides how freely the next one may work.
    try { return progress ? { progress, plan: { ...checkPlan({ ...(lastPlan(root) as object), folder: root }), resume: true, planFirst: true, sessions: [], freedom: "ask", auto: false, yesMode: false, fullPermissions: false, outside: false } } : null; } catch { return null; }
  });
  /** Earlier work of any AI app in a folder the user chose. Only titles and counts go to the window. */
  handle("xray:sessions", async (folder: unknown) => {
    if (!isStr(folder) || !isAbsolute(folder)) return [];
    const root = canonicalizePath(folder);
    if (!approvedRoots.has(normPath(root)) && !service.settings.roots.some((r) => normPath(canonicalizePath(r)) === normPath(root))) return [];
    return (await searchSessions(root)).slice(0, 60).map(({ id, agent, title, at, asked, done, total, files, open }) => ({ id, agent, title, at, asked, done, total, files, open }));
  });
  /** The person's answer to a finished plan: go, or what should be different. It is typed for them; they press Enter themselves. */
  handle("xray:buildAnswer", (o: unknown) => {
    const { id, text } = (o ?? {}) as { id?: unknown; text?: unknown }, t = terms.get(termId(id));
    if (!t?.plan || t.progress?.ask !== "plan" || (text !== null && !isStr(text, 4000))) throw new Error("That plan is no longer waiting for an answer.");
    terms.tell(t.id, text === null ? "Go. The plan is fine, start with it." : `Change the plan before you start: ${text} Then show it to me again and wait.`);
  });
  /** Another AI, or the same one again, carries on from the progress file. */
  const buildHandOver = async (o: unknown, phone: boolean) => {
    const { id, agent, model } = (o ?? {}) as { id?: unknown; agent?: unknown; model?: unknown }, t = terms.get(termId(id));
    if (!t?.plan || (!phone && !win) || !BUILDERS.includes(agent as Builder)) throw new Error("That build cannot be continued.");
    if (model !== undefined && (phone || !isModel(model))) throw new Error("Choose a valid model.");
    const next = agent as Builder, old = t.plan.lead.agent;
    // a phone may only choose among the helpers that the person approved for this build
    if (phone && (t.exit !== null || next === old || !t.plan.workers.some((w) => w.agent === next))) throw new Error("Cannot hand over this build.");
    if (!phone && win && t.exit === null) {
      const { response } = await dialog.showMessageBox(win, { type: "question", title: "X-RAY", buttons: ["Hand over", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: `Let ${NAMES[next]} carry on?`, detail: `${NAMES[old]} stops now, with every worker it started. ${NAMES[next]} gets the goals, the tasks, the notes and the end of this terminal, and continues with what is left${t.plan.fullPermissions ? ", with all approvals and sandbox protections off" : t.plan.freedom === "edits" ? ", with the same permission to change files" : ""}.` });
      if (response !== 0) return null;
    }
    return handOver(t.id, next, t.exit === null, {}, false, model);
  };
  handle("xray:buildHandOver", (o: unknown) => buildHandOver(o, false));
  /** Ends a build's lead with everything it started, leaves its last words for the next one, and starts that one. */
  const handOver = (id: string, next: Builder, agreed = false, change: Partial<BuildPlan> = {}, byItself = false, model?: string) => {
    const t = terms.get(id);
    if (!t?.plan) throw new Error("That build cannot be continued.");
    const old = t.plan.lead.agent, same = next === old, helpers = t.plan.workers.filter((w) => w.agent !== next);
    // the old lead can still help later, once its limit starts again
    if (!same && helpers.length < 6 && !helpers.some((w) => w.agent === old)) helpers.push({ agent: old, model: t.plan.lead.model, job: "any" });
    const begun = t.progress?.tasks.some((x) => x.state !== "todo" && !/^E\d/.test(x.id)); // work on the agreed plan has started
    const plan = checkPlan({ ...t.plan, resume: true, planFirst: t.plan.planFirst && !begun, ...change, lead: { agent: next, model: model ?? (same ? t.plan.lead.model : t.plan.workers.find((w) => w.agent === next)?.model ?? ""), effort: t.plan.lead.effort }, workers: helpers });
    return alone(t.folder, async () => {
      const still = () => { if (byItself && (stopped.has(t.id) || paused.has(t.id))) throw new Error("It was stopped."); };
      still(); ready(plan); // nothing is stopped before the next one is known to be there
      if (t.exit === null) {
        const all = await service.pc.list(), me = all.find((p) => p[0] === t.pid);
        if (!me) throw new Error("X-RAY could not see what the old lead started, so nothing was changed. Try again.");
        const tree = [me];
        for (let i = 0; i < tree.length; i++) for (const p of all) if (p[1] === tree[i][0] && p[3] >= tree[i][3] && !tree.includes(p)) tree.push(p);
        const r = await service.pc.act("stop", t.pid, me[3]);
        if (r !== "ok" && r !== "partly" && r !== "gone") throw new Error("The old lead could not be stopped, so nobody else was started.");
        terms.kill(t.id);
        for (let i = 0; i < 50 && terms.get(t.id)?.exit === null; i++) await new Promise((r) => setTimeout(r, 100));
        const left = async () => { const now = await service.pc.list(); return !now.length || now.some((p) => tree.some((q) => q[0] === p[0] && q[3] === p[3])); }; // no list means not sure
        for (let i = 0; i < 8 && await left(); i++) await new Promise((r) => setTimeout(r, 500));
        if (terms.get(t.id)?.exit === null || await left()) throw new Error("Something the old lead started is still running, so nobody else was started. Stop it, then continue.");
      }
      try { leaveNote(t.folder, "last-terminal.txt", redactString(plainText(terms.text(t.id).text)).slice(-20_000)); } catch { /* the progress file is enough */ }
      still();
      return launch(plan, agreed, false);
    });
  };
  /** Switches a running build between working on its own and asking. The lead starts again from the same list. */
  handle("xray:buildAuto", async (o: unknown) => {
    const { id, on } = (o ?? {}) as { id?: unknown; on?: unknown }, t = terms.get(termId(id));
    if (!t?.plan || !isBool(on) || !win) throw new Error("That build cannot be continued.");
    // asked before anything is stopped, so that "Cancel" leaves the build as it is
    const { response } = await dialog.showMessageBox(win, { type: "question", title: "X-RAY", buttons: [on ? "Let it work" : "Ask me again", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: on ? `Let ${NAMES[t.plan.lead.agent]} work on its own until the goal is reached?` : `Should ${NAMES[t.plan.lead.agent]} ask you again?`, detail: `${t.plan.fullPermissions ? "All approvals and sandbox protections remain off for this build." : on ? "Nobody is asked anything on the way. It decides, changes files, runs commands and uses the internet, and is started again when it stops early. The safety checks of each AI app stay on, and you can stop it at any time." : "It asks before commands that need your permission."}\n\nThe lead starts again now and continues with what is left.` });
    if (response !== 0) return null;
    return handOver(t.id, t.plan.lead.agent, true, { auto: on, planFirst: false, ...(on ? { autoSwitch: true } : {}) });
  });
  /** Builds that work on their own and stopped early: how often they were started again without getting any further. */
  const again = new Map<string, { done: number; times: number; starts: number[] }>(), ended = new Set<string>();
  /** Starts a lead again that ended its turn, or quit, before the goal was reached. */
  const keepGoing = async (t: ReturnType<typeof terms.list>[number]): Promise<void> => {
    if (!t.plan?.auto || !t.progress || ended.has(t.id) || stopped.has(t.id) || paused.has(t.id) || t.waitUntil !== null || t.asking) return;
    const items = [...t.progress.goals, ...t.progress.tasks], key = normPath(t.folder);
    const tell = (what: "done" | "blocked" | "stuck") => { ended.add(t.id); again.delete(key); toWin("xray:goal", { id: t.id, title: t.title, what }); notify({ done: `${t.title} says the goal is reached in ${basename(t.folder)}.`, blocked: `${t.title} did what it could in ${basename(t.folder)}. The rest needs you.`, stuck: `${t.title} is not getting any further in ${basename(t.folder)}.` }[what]); };
    if (items.length && items.every((x) => x.state === "done")) return tell("done");
    if (items.length && items.every((x) => x.state === "done" || x.state === "blocked")) return tell("blocked");
    if (t.exit === null) {
      // While an app works, its terminal shows a running clock. Silence means that it has ended its turn.
      const quiet = Math.min(terms.silent(t.id), Date.now() - t.progress.at);
      if (quiet < 5 * 60_000) return;
      const all = await service.pc.list(), tree = new Set([t.pid]);
      for (let grew = true; grew;) { grew = false; for (const p of all) if (tree.has(p[1]) && !tree.has(p[0])) { tree.add(p[0]); grew = true; } }
      // Something it started later, such as a worker or a test, is still running: wait longer. Helpers that came up with it do not count.
      if (!all.length || quiet < 30 * 60_000 && all.some((p) => p[0] !== t.pid && tree.has(p[0]) && p[3] > t.startedAt + 90_000)) return;
    }
    // Only finished work counts as getting further, and there is a limit for every few hours.
    const done = items.filter((x) => x.state === "done").length, was = again.get(key), times = was && done <= was.done ? was.times + 1 : 1, starts = [...(was?.starts ?? []).filter((x) => x > Date.now() - 3 * 3600_000), Date.now()];
    if (times > 3 || starts.length > 15) return tell("stuck");
    again.set(key, { done, times, starts });
    const id = await handOver(t.id, t.plan.lead.agent, true, {}, true);
    toWin("xray:switched", { from: t.title, to: t.title, id, at: 0 });
  };
  const failed = new Map<string, number>();
  let watching = false;
  /** Goes on with a build whose lead has used up its limit: with a helper that has some left, or later with whoever is first to get a new limit. */
  const watchLeads = async () => {
    if (watching) return;
    watching = true;
    try {
      for (const t of terms.list()) {
        const plan = t.plan;
        if (!plan?.autoSwitch || (t.exit !== null && t.waitUntil === null && (!plan.auto || replaced.has(t.id))) || (failed.get(t.id) ?? 0) > Date.now()) continue;
        const now = limits!.now, all = [plan.lead, ...plan.workers];
        if (stopped.has(t.id) || paused.has(t.id)) continue;
        if (t.waitUntil === null && !usedUp(now, plan.lead, t.startedAt)) { await keepGoing(t).catch(() => { failed.set(t.id, Date.now() + 5 * 60_000); }); continue; }
        const items = t.progress ? [...t.progress.goals, ...t.progress.tasks] : [];
        if (items.length && items.every((x) => x.state === "done")) continue; // nothing is left to do
        const next = nextLead(now, plan.lead.agent, plan.workers) ?? (t.waitUntil !== null && (worst(now, plan.lead.agent, plan.lead.model) ?? (t.waitUntil > 0 && Date.now() > t.waitUntil ? 0 : 100)) < FULL - 3 ? plan.lead.agent : null);
        if (!next) { const at = freeAgain(now, all) || Math.max(0, t.waitUntil ?? 0); if (t.waitUntil === null) toWin("xray:switched", { from: t.title, to: null, id: null, at }); terms.set(t.id, { waitUntil: at }); continue; }
        try { const id = await handOver(t.id, next, true, {}, true); toWin("xray:switched", { from: t.title, to: terms.get(id ?? "")?.title ?? null, id, at: 0 }); }
        catch (e) { failed.set(t.id, Date.now() + 5 * 60_000); terms.set(t.id, { waitUntil: -1 }); toWin("xray:switched", { from: t.title, to: null, id: null, at: 0, problem: (e as Error).message }); }
      }
    } finally { watching = false; }
  };
  const builds = () => terms.list().filter((t) => t.plan?.autoSwitch && (t.exit === null || t.waitUntil !== null));
  limits = new LimitWatch((l) => { toWin("xray:limitsNow", l); buildsChanged(); if (l.checking) return; for (const t of builds()) leaveLimits(t.folder); void watchLeads(); }, () => builds().length > 0,
    // for trying out hand-overs in a development copy: "codex 99 60" means 99% used, and a new limit in 60 seconds
    !app.isPackaged && process.env.XRAY_FAKE_LIMITS ? () => readFileSync(process.env.XRAY_FAKE_LIMITS!, "utf8").trim().split("\n").map((l) => l.split(" ")).map(([agent, used, reset]) => ({ agent: agent as Builder, name: "5 hours", used: Number(used), resetsAt: Number(reset) * 1000, seenAt: Date.now() })) : undefined);
  const resetCheck = setInterval(() => void watchLeads(), 15_000);
  resetCheck.unref();
  /** Apps on a Mac are folders. Only a real one, directly in an Applications folder and not X-RAY itself, may go to the Trash. */
  const macApp = (path: string): Installed | null => {
    try {
      if (!/^(\/Applications|\/Users\/[^/]+\/Applications)\/[^/]+\.app$/.test(path) || realpathSync(path) !== path || !lstatSync(path).isDirectory() || !statSync(join(path, "Contents", "Info.plist")).isFile()) return null;
      if (`${realpathSync(app.getPath("exe"))}/`.toLowerCase().startsWith(`${path}/`.toLowerCase())) return null;
      return { id: path, name: basename(path, ".app"), publisher: "", version: "", date: "", bytes: 0 };
    } catch { return null; }
  };
  const mac = process.platform === "darwin";
  handle("xray:pcApps", async () => mac ? ["/Applications", join(homedir(), "Applications")].flatMap((d) => { try { return readdirSync(d).flatMap((f) => macApp(join(d, f)) ?? []); } catch { return []; } }) : service.pc.apps());
  handle("xray:pcInstalled", (path: unknown) => !isStr(path, 1024) || !isAbsolute(path) ? null : mac ? macApp(path) : service.pc.installed(path));
  handle("xray:pcUninstall", async (id: unknown) => {
    if (!isStr(id, 1024) || !win) throw new Error("Invalid request");
    // The id stands for one exact registration. If that changes after the question, the helper no longer accepts it.
    const found = mac ? macApp(id) : (await service.pc.apps()).find((x) => x.id === id);
    if (!found) return "unknown";
    const { response } = await dialog.showMessageBox(win, { type: "warning", title: "X-RAY", buttons: [mac ? "Move to Trash" : "Open its uninstaller", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Remove ${found.name}?`, detail: mac ? `It goes to the Trash, and you can put it back from there.\n\n${id}` : `X-RAY opens the program's own uninstaller. Most ask you again before they remove anything, but some start at once.${found.publisher ? `\n\nMade by ${found.publisher}` : ""}` });
    if (response !== 0) return "cancelled";
    if (mac) return macApp(id) ? shell.trashItem(id).then(() => "ok", () => "failed") : "unknown";
    return service.pc.uninstall(id);
  });
  handle("xray:pcService", async (o: unknown) => {
    const { what, name } = (o ?? {}) as { what?: unknown; name?: unknown }, s = service.pc.current().services.find((x) => x.name === name);
    if ((what !== "stop" && what !== "disable" && what !== "enable" && what !== "delete") || !s || !s.added || !win) return "refused";
    const ask = { stop: ["Stop it", `Stop ${s.title}?`, "Programs that need it may stop working until it starts again."], disable: ["Turn it off", `Keep ${s.title} from starting?`, "It no longer starts by itself or when a program asks for it. You can allow it again here."], enable: ["Allow it", `Let ${s.title} start again?`, "It starts when a program asks for it."],
      delete: ["Delete it", `Delete ${s.title} for good?`, "This cannot be undone. The program it belongs to may stop working and would have to be installed again. Turning it off is safer."] }[what];
    const { response } = await dialog.showMessageBox(win, { type: "warning", title: "X-RAY", buttons: [ask[0], "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: ask[1], detail: `${ask[2]}\n\nWindows then asks for administrator rights.\nName in Windows: ${s.name}` });
    return response === 0 ? service.pc.service(what, s.name) : "cancelled";
  });
  let shellAllowed = false;
  handle("xray:termShell", async (folder: unknown) => {
    if (!isStr(folder) || !win) throw new Error("Choose a folder.");
    if (!shellAllowed) {
      const { response } = await dialog.showMessageBox(win, { type: "question", title: "X-RAY", buttons: ["Open it", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: "Open a terminal inside X-RAY?", detail: "Commands you type there run with your own rights, as in any other terminal. X-RAY asks this once each time it is opened." });
      if (response !== 0) return null;
      shellAllowed = true;
    }
    return terms.open({ title: "Terminal", agent: null, folder: authorizedRoot(folder), ...(process.platform === "win32" ? { file: join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe"), args: ["-NoLogo"] } : { file: "/bin/zsh", args: ["-l"] }), env: { XRAY_DATA_DIR: service.dataDir } });
  });
  handle("xray:terms", () => terms.list());
  handle("xray:termText", (id: unknown) => terms.text(termId(id)));
  handle("xray:termWrite", (o: unknown) => { const { id, data } = (o ?? {}) as { id?: unknown; data?: unknown }; if (typeof data !== "string" || data.length > 1_000_000) throw new Error("Invalid input"); terms.write(termId(id), data); });
  handle("xray:termResize", (o: unknown) => { const { id, cols, rows } = (o ?? {}) as { id?: unknown; cols?: unknown; rows?: unknown }; if (!Number.isInteger(cols) || !Number.isInteger(rows) || (cols as number) < 2 || (rows as number) < 1 || (cols as number) > 1000 || (rows as number) > 500) return; terms.resize(termId(id), cols as number, rows as number); });
  const words = (x: unknown) => { if (!isStr(x, 4000) || !x.trim()) throw new Error("Write something first."); return x.trim(); };
  handle("xray:buildYesMode", (o: unknown) => {
    const { id, on } = (o ?? {}) as Record<string, unknown>, t = terms.get(termId(id));
    if (!t?.plan || t.exit !== null || !isBool(on)) throw new Error("Choose a running build.");
    terms.set(t.id, { plan: { ...t.plan, yesMode: on } });
  });
  const changeItem = (o: unknown, move: boolean) => {
    const { id, kind, from, itemId, text, state } = (o ?? {}) as Record<string, unknown>, t = terms.get(termId(id)), list = move ? from : kind;
    if (!t?.plan || (list !== "goal" && list !== "task") || !isStr(itemId, 12)) throw new Error("Choose a build item.");
    const progress = move ? moveItem(t.folder, list, itemId) : editItem(t.folder, list, itemId, { text: text as string | undefined, state: state as ItemState | undefined });
    if (!progress) throw new Error("Could not update the item. Check the item and the progress file.");
    terms.set(t.id, { progress });
    if (t.exit === null) terms.tell(t.id, "I updated the goals or tasks. Read .xray/progress.json again before continuing.");
  };
  handle("xray:buildEditItem", (o: unknown) => changeItem(o, false));
  handle("xray:buildMoveItem", (o: unknown) => changeItem(o, true));
  handle("xray:buildAdd", (o: unknown) => { const { id, kind, text } = (o ?? {}) as { id?: unknown; kind?: unknown; text?: unknown }; if (kind !== "goal" && kind !== "task") throw new Error("Invalid request"); terms.add(termId(id), kind, words(text)); });
  handle("xray:buildDrop", (o: unknown) => {
    const { id, item } = (o ?? {}) as { id?: unknown; item?: unknown }, p = terms.get(termId(id))?.progress, found = [...(p?.goals ?? []), ...(p?.tasks ?? [])].find((x) => x.id === item);
    if (found) terms.drop(termId(id), found);
  });
  updates = new Updates(pushStatus);
  updates.automatic(service.settings.autoUpdate);
  handle("xray:updateCheck", () => updates!.check());
  handle("xray:updateGet", () => updates!.download());
  handle("xray:updateInstall", async () => { if (await stopTerminals("Updating")) { quitting = true; updates!.install(); } });
  handle("xray:updateAuto", (on: unknown) => { if (!isBool(on)) throw new Error("Invalid setting"); service.saveSettings({ autoUpdate: on }); updates!.automatic(on); pushStatus(); });
  handle("xray:termClose", (id: unknown) => terms.close(termId(id)));
  const termAct = async (o: unknown, phone: boolean) => {
    const { id, what } = (o ?? {}) as { id?: unknown; what?: unknown }, t = terms.get(termId(id));
    if (!t || t.exit !== null || (!phone && !win) || (what !== "stop" && what !== "pause" && what !== "resume")) return "gone";
    if (!phone && win && what === "stop") {
      const { response } = await dialog.showMessageBox(win, { type: "warning", title: "X-RAY", buttons: ["Stop it", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Stop ${t.title}?`, detail: `It closes at once, with every worker it started. Files it already changed stay as they are.\n\n${t.folder}` });
      if (response !== 0) return "cancelled";
    }
    if (what === "stop") stopped.add(t.id);
    const me = (await service.pc.list()).find((p) => p[0] === t.pid);
    const r = me ? await service.pc.act(what, t.pid, me[3]) : "gone";
    if (r === "ok" || r === "partly") { if (what === "pause") paused.add(t.id); if (what === "resume") paused.delete(t.id); }
    if (what === "stop") { replaced.add(t.id); terms.kill(t.id); terms.set(t.id, { waitUntil: null }); }
    buildsChanged();
    return what === "stop" ? "ok" : r;
  };
  handle("xray:termAct", (o: unknown) => termAct(o, false));
  service.phoneAct = async (device, action) => {
    const id = action.build, t = terms.get(id);
    if (!t?.plan || t.exit !== null || replaced.has(id) || stopped.has(id) ||
        !service.phoneBuilds().builds.some(b => b.id === id)) return { ok: false, message: "Build unavailable." };
    const name = NAMES[t.plan.lead.agent], project = basename(t.folder);
    const verb = { pause: "paused", resume: "resumed", stop: "stopped", handover: "handed over" }[action.what];
    let ok = false, partial = false;
    try {
      if (action.what === "handover") {
        ok = !!(await buildHandOver({ id, agent: action.agent }, true));
      } else {
        const result = await termAct({ id, what: action.what }, true);
        ok = result === "ok";
        partial = result === "partly";
      }
    } catch { /* Keep local errors and paths on this computer. */ }
    const message = ok ? `Build ${verb}.` : partial ? "Some workers did not respond." : "Could not complete that action.";
    const body = ok ? `${device.deviceName} ${verb} ${name} in ${project}.`
      : `${device.deviceName} tried to control ${name} in ${project}. ${message}`;
    toWin("xray:phoneAction", body);
    notify(body);
    return { ok, message };
  };
  handle("xray:usage", (since: unknown) => { if (typeof since !== "number" || !(since > Date.now() - 40 * 864e5)) throw new Error("Invalid period"); return readUsage({ since }); });
  handle("xray:limits", () => limits!.want());
  handle("xray:runningAgents", async () => agentsIn(await service.pc.list()).filter((a) => a.pid !== process.pid));
  handle("xray:pcView", () => service.pc.current());
  handle("xray:pcStart", (admin: unknown) => { if (!isBool(admin) || quitting) throw new Error("Invalid request"); return service.pc.start(admin); });
  handle("xray:pcStop", () => service.pc.stop());
  handle("xray:processAct", async (input: unknown) => {
    const o = (input ?? {}) as { what?: unknown; pid?: unknown; start?: unknown };
    const what = (["stop", "pause", "resume", "slow", "normal"] as const).find((w) => w === o.what);
    if (!what || !Number.isSafeInteger(o.pid) || !Number.isSafeInteger(o.start) || !win) throw new Error("Invalid request");
    if (what === "stop" || what === "pause") {
      const target = await service.pc.who(o.pid as number, o.start as number);
      if (!target) return "gone";
      const name = target.name.replace(/[\0-\x1f]/g, " ").slice(0, 80);
      const { response } = await dialog.showMessageBox(win, {
        type: "warning", title: "X-RAY", buttons: [what === "stop" ? "Stop it" : "Pause it", "Cancel"], defaultId: 1, cancelId: 1, noLink: true,
        message: `${what === "stop" ? "Stop" : "Pause"} ${name}?`, detail: `${what === "stop" ? "It closes at once, with everything it started. Unsaved work in it is lost." : "It freezes, with everything it started, until you press Resume."}\n\n${target.path || `Process ${o.pid}`}`,
      });
      if (response !== 0) return "cancelled";
    }
    if (what !== "slow" && what !== "normal") for (const t of terms.list()) { // a lead stopped or paused from here must stay that way
      const lead = t.pid === o.pid || (await service.pc.list()).some((p) => p[0] === o.pid && p[1] === t.pid && /^(claude|codex|agy)(\.exe)?$/i.test(p[2]));
      if (lead) { if (what === "stop") stopped.add(t.id); else if (what === "pause") paused.add(t.id); else paused.delete(t.id); }
    }
    buildsChanged();
    return service.pc.act(what, o.pid as number, o.start as number);
  });
  handle("xray:revealPath", (input: unknown) => {
    const target = revealTarget(input, service.settings.roots);
    if (!target) return null;
    shell.showItemInFolder(target.path); // selects it in Explorer; never opens or runs the file
    return target.exact ? "shown" : "gone";
  });
  handle("xray:canFileDiff", (input: unknown) => {
    try { return !!diffTarget(input); } catch { return false; }
  });
  handle("xray:fileDiff", async (input: unknown) => {
    try {
      const target = diffTarget(input);
      if (target) return await readDiff(target.root, target.path);
    } catch {
      // Never forward Git stderr, command arguments or filesystem errors to Electron.
    }
    return null;
  });
  handle("xray:integrations", () => service.refreshIntegrations());
  handle("xray:hookPreview", (root: unknown) => {
    const { settingsFile } = safeHookTarget(root);
    return { path: settingsFile, ...previewClaudeHook(settingsFile, hookScript) };
  });
  handle("xray:hookInstall", (root: unknown) => {
    const { root: r, settingsFile } = safeHookTarget(root);
    const res = installClaudeHook(settingsFile, hookScript);
    const existing = service.settings.hookProjects.filter((p) => normPath(canonicalizePath(p)) !== normPath(r));
    service.saveSettings({ hookProjects: [...existing, r] });
    return { ...res, installed: isClaudeHookInstalled(settingsFile) };
  });
  handle("xray:hookRemove", (root: unknown) => {
    const { root: r, settingsFile } = safeHookTarget(root);
    const removed = removeClaudeHook(settingsFile);
    service.saveSettings({ hookProjects: service.settings.hookProjects.filter((p) => normPath(canonicalizePath(p)) !== normPath(r)) });
    return removed;
  });
  handle("xray:exportPreview", (req: unknown) => {
    if (!req || typeof req !== "object") throw new Error("bad request");
    const o = req as { events?: unknown; publicDemo?: unknown; format?: unknown };
    if (o.format !== "html" && o.format !== "json") throw new Error("bad format");
    if (!Array.isArray(o.events) || o.events.length > 200_000) throw new Error("bad events");
    const validated: XEvent[] = [];
    for (let i = 0; i < o.events.length; i++) {
      const parsed = parseEvent(o.events[i]);
      if (!parsed.ok) throw new Error(`invalid event at index ${i}: ${parsed.error}`);
      validated.push(parsed.event);
    }
    const fmt = o.format;
    const txt = fmt === "html" ? exportHtml(validated, { publicDemo: o.publicDemo === true }) : exportJson(validated, { publicDemo: o.publicDemo === true });
    rememberExport(fmt, txt);
    return { format: fmt, content: txt };
  });
  handle("xray:exportSave", async (req: unknown) => {
    if (!req || typeof req !== "object") throw new Error("bad request");
    const o = req as { content?: unknown; format?: unknown };
    if (o.format !== "html" && o.format !== "json") throw new Error("bad format");
    if (!isStr(o.content, MAX_EXPORT_CONTENT)) throw new Error("bad content");
    const key = exportDigest(o.format, o.content);
    if (recentExports.get(key) !== o.format) throw new Error("export content must come from a recent preview");
    const ext = o.format;
    const r = await dialog.showSaveDialog(win!, { title: "Save X-RAY export", defaultPath: `xray-export-${Date.now()}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    if (extname(r.filePath).toLowerCase() !== `.${ext}`) throw new Error(`export file must end with .${ext}`);
    if (existsSync(r.filePath) && lstatSync(r.filePath).isSymbolicLink()) throw new Error("refusing to overwrite a symlink");
    writeFileSync(r.filePath, o.content, "utf8");
    return r.filePath;
  });
  handle("xray:setStartup", (on: unknown) => {
    if (!isBool(on)) throw new Error("bad value");
    // Documented per-user startup mechanism (HKCU Run via Electron). No machine-wide entries.
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ["--hidden"] });
    service.saveSettings({ launchAtLogin: on });
    return { requested: on, verified: app.getLoginItemSettings().openAtLogin, note: app.isPackaged ? "" : "Development build: startup entry is only registered for packaged builds." };
  });
  handle("xray:setRetention", (days: unknown) => {
    if (!isValidRetentionDays(days)) throw new Error("bad days");
    service.saveSettings({ retentionDays: days });
    return service.store.applyRetention(days, service.settings.retentionMB * 1024 * 1024);
  });
  handle("xray:openExternal", (url: unknown) => {
    if (!isSafeHttpsUrl(url)) throw new Error("only https URLs are allowed");
    void shell.openExternal(new URL(url).toString());
  });
}

app.whenReady().then(async () => {
  // Strict CSP for the renderer
  const prodCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";
  const devCsp = "default-src 'self' http://localhost:* http://127.0.0.1:*; script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:* http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws://localhost:* ws://127.0.0.1:* http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'self'; form-action 'none'";
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => {
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(d.responseHeaders ?? {})) {
      if (k.toLowerCase() !== "content-security-policy") headers[k] = v;
    }
    headers["Content-Security-Policy"] = [isDev ? devCsp : prodCsp];
    cb({ responseHeaders: headers });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  await macPath(homedir());
  service = new XRayService(join(app.getPath("userData"), "data"), hookScript, monitorExe, MONITOR_FILES);
  const phone = app.isPackaged ? join(process.resourcesPath, "phone") : resolve(appRoot, "dist-phone");
  if (existsSync(join(phone, "index.html"))) service.phoneDir = phone;
  let pcState = "off";
  service.onPc = (v) => {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed() && (win.isVisible() || v.state !== "on")) win.webContents.send("xray:pc", v);
    if (v.state !== pcState) { pcState = v.state; pushStatus(); }
  };
  for (const r of service.settings.roots) approvedRoots.add(normPath(canonicalizePath(r)));
  service.onPairRequest = request => {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return service.remoteDecide(request.id, false);
    win.webContents.send("xray:pairRequest", request);
    win.show();
  };
  if (service.settings.remoteEnabled) {
    try { await service.remoteEnable(true); }
    catch { console.warn("Remote companion unavailable"); }
  }
  await service.startBridge();
  if (service.settings.browserEnabled) await service.browserEnable(true).catch(() => {}); // the card shows why it failed
  service.onBatch((b) => {
    if (!win || win.isDestroyed()) return; // already stored in SQLite; avoid unbounded queue when headless
    pendingBatch.push(...b);
    if (pendingBatch.length > 10_000) pendingBatch = pendingBatch.slice(-10_000);
  });
  // batch renderer updates at a controlled cadence (not one IPC message per disk event)
  batchTimer = setInterval(() => {
    if (!pendingBatch.length) return;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) { pendingBatch = []; return; }
    const b = pendingBatch; pendingBatch = [];
    win.webContents.send("xray:events", b);
  }, 200);
  service.startSystemSampling(() => pushStatus());
  registerIpc();
  if (!process.argv.includes("--hidden") || !service.settings.firstRunDone) createWindow();
  tray = new Tray(trayIcon());
  tray.on("double-click", () => (win && !win.isDestroyed() ? win.show() : createWindow()));
  refreshTray();
  if (service.settings.firstRunDone && service.settings.captureOnLaunch) { await service.start(); refreshTray(); }
  void service.refreshIntegrations();
  if (SMOKE) runSmoke();
  // Dev-only UI automation for docs screenshots: XRAY_AUTO="open:latest;wait:1500;seek:1;shot:C:/x.png;tab:files;shot:...;quit"
  if (!app.isPackaged && process.env.XRAY_AUTO) {
    const steps = process.env.XRAY_AUTO.split(";").map((s) => s.trim()).filter(Boolean);
    setTimeout(async () => {
      for (const s of steps) {
        try {
          if (s.startsWith("wait:")) await new Promise((r) => setTimeout(r, Number(s.slice(5)) || 500));
          else if (s.startsWith("shot:")) { win!.moveTop(); win!.webContents.invalidate(); await win!.webContents.capturePage(); await new Promise((r) => setTimeout(r, 120)); /* discard a possibly stale frame */ const img = await win!.webContents.capturePage(); writeFileSync(s.slice(5), img.toPNG()); console.log("SHOT_OK " + s.slice(5)); }
          else if (s.startsWith("key:")) { for (const type of ["keyDown", "keyUp"] as const) win!.webContents.sendInputEvent({ type, keyCode: s.slice(4) }); }
          else if (s.startsWith("perf:")) console.log("PERF " + s.slice(5) + " " + await win!.webContents.executeJavaScript('new Promise((done) => { const gaps = []; let last = performance.now(); const end = last + 3000; const f = (t) => { gaps.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { gaps.shift(); gaps.sort((a, b) => a - b); done("frames=" + gaps.length + " p50=" + gaps[gaps.length >> 1].toFixed(0) + "ms p95=" + gaps[Math.floor(gaps.length * 0.95)].toFixed(0) + "ms max=" + gaps[gaps.length - 1].toFixed(0) + "ms heapMB=" + Math.round(performance.memory.usedJSHeapSize / 1e6)); } }; requestAnimationFrame(f); })'));
          else if (s === "focus?") console.log("FOCUS " + await win!.webContents.executeJavaScript('(document.activeElement?.closest("[role=dialog]")?.getAttribute("aria-label") ?? "OUTSIDE") + " | " + (document.activeElement?.textContent || document.activeElement?.tagName)'));
          else if (s.startsWith("mouse:")) { const [x, y] = s.slice(6).split(",").map(Number); for (const type of ["mouseMove", "mouseDown", "mouseUp"] as const) win!.webContents.sendInputEvent({ type, x, y, button: "left", clickCount: 1 }); }
          else if (s.startsWith("size:")) { const [w, h] = s.slice(5).split("x").map(Number); win!.unmaximize(); win!.setSize(w, h); }
          else if (s === "quit") { quitting = true; app.quit(); return; }
          else await win!.webContents.executeJavaScript(`window.__xrayAuto && window.__xrayAuto(${JSON.stringify(s)})`);
        } catch (e) { console.error("AUTO_FAIL", s, e); }
      }
    }, 4000);
  }
  // Scripted live screenshots for docs/QA: XRAY_SHOTS="ms:path,ms:path" captures the real live view at those offsets.
  if (process.env.XRAY_SHOTS) {
    for (const spec of process.env.XRAY_SHOTS.split(",")) {
      const [ms, path] = [Number(spec.slice(0, spec.indexOf(":"))), spec.slice(spec.indexOf(":") + 1)];
      setTimeout(async () => { try { const img = await win!.webContents.capturePage(); writeFileSync(path, img.toPNG()); console.log("SHOT_OK " + path); } catch (e) { console.error("SHOT_FAIL", e); } }, ms);
    }
  }
});

app.on("second-instance", () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } else createWindow(); });
app.on("window-all-closed", () => { if (!service || service.state === "stopped") { quitting = true; app.quit(); } });
let stopBuilds = false;
/** Asks, then ends every terminal with all workers it started, and waits until they are gone. */
async function stopTerminals(doing: string): Promise<boolean> {
  const t = terminals;
  if (!t?.running) return true;
  const { response } = await dialog.showMessageBox({ type: "warning", title: "X-RAY", buttons: ["Stop them", "Keep X-RAY open"], defaultId: 1, cancelId: 1, noLink: true, message: "Something is still running in a terminal", detail: `${doing} stops it, with every worker it started.` });
  if (response !== 0) return false;
  stopBuilds = t.closing = true;
  const all = await service.pc.list();
  await Promise.all(t.list().filter((x) => x.exit === null).map(async (x) => { const p = all.find((q) => q[0] === x.pid); if (p) await service.pc.act("stop", x.pid, p[3]); t.kill(x.id); }));
  for (let i = 0; i < 50 && t.running; i++) await new Promise((r) => setTimeout(r, 100));
  return true;
}
let shuttingDown = false;
let shutdownComplete = false;
/** Ends account setup and closes its Chrome. */
let stopSetup: () => Promise<unknown> = async () => {};
app.on("before-quit", (event) => {
  if (terminals?.running) {
    event.preventDefault();
    if (!stopBuilds) void stopTerminals("Closing X-RAY").then((ok) => { if (ok) app.quit(); else quitting = false; });
    return;
  }
  if (!service || shutdownComplete) return;
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  quitting = true;
  if (batchTimer) { clearInterval(batchTimer); batchTimer = null; }
  const setupEnded = Promise.race([stopSetup().catch(() => {}), new Promise((r) => setTimeout(r, 60_000))]);
  void Promise.allSettled([service.shutdown(), setupEnded]).finally(() => {
    shutdownComplete = true;
    app.quit();
  });
});

function setupFixture(file: string): Pick<SetupHost, "recipes" | "mailUrl"> {
  const o = JSON.parse(readFileSync(file, "utf8"));
  return { recipes: { ...RECIPES, ...o.recipes }, mailUrl: () => o.mailUrl };
}

// --smoke: headless self-test used by scripts/smoke.mjs — loads UI, takes a screenshot, exits
function runSmoke() {
  const out = process.env.XRAY_SMOKE_OUT ?? join(process.cwd(), "smoke.png");
  setTimeout(async () => {
    try {
      await win?.webContents.executeJavaScript("window.__xraySmoke && window.__xraySmoke()");
      await new Promise((r) => setTimeout(r, 2500));
      const img = await win!.webContents.capturePage();
      writeFileSync(out, img.toPNG());
      console.log("SMOKE_OK " + out);
    } catch (e) {
      console.error("SMOKE_FAIL", e);
      process.exitCode = 1;
    }
    quitting = true;
    app.quit();
  }, 3500);
}
