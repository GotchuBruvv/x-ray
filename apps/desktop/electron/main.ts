import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog, shell, session } from "electron";
import { join, resolve, isAbsolute } from "node:path";
import { existsSync, writeFileSync, statSync } from "node:fs";
import { XRayService } from "./service.ts";
import { generateFixture, exportJson, exportHtml, previewClaudeHook, installClaudeHook, removeClaudeHook, isClaudeHookInstalled } from "@xray/engine";
import type { XEvent } from "@xray/schema";

app.setName("X-RAY");
if (process.env.XRAY_USER_DATA) app.setPath("userData", process.env.XRAY_USER_DATA);
const isDev = !!process.env.XRAY_DEV_URL;
const SMOKE = process.argv.includes("--smoke");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let service: XRayService;
let quitting = false;
let pendingBatch: XEvent[] = [];

const appRoot = app.isPackaged ? process.resourcesPath : resolve(__dirname, "..");
const hookScript = resolve(appRoot, app.isPackaged ? "adapters/claude-code/xray-hook.mjs" : "../../adapters/claude-code/xray-hook.mjs");

function createWindow() {
  win = new BrowserWindow({
    width: 1560, height: 960, minWidth: 1100, minHeight: 680,
    backgroundColor: "#07080B",
    title: "X-RAY",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#07080B", symbolColor: "#8A90A2", height: 40 },
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once("ready-to-show", () => win?.show());
  // No navigation away from the app; external links only via explicit shell.openExternal for https
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  if (isDev) void win.loadURL(process.env.XRAY_DEV_URL!);
  else void win.loadFile(join(__dirname, "../dist/index.html"));
  win.on("close", (e) => {
    if (!quitting && tray && service.state !== "stopped") { e.preventDefault(); win?.hide(); }
  });
}

function trayIcon() {
  // 16x16 drawn icon: ring + dot (no external asset needed)
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5);
    const ring = Math.abs(d - 12) < 1.6, dot = d < 4.5;
    const i = (y * size + x) * 4;
    const on = service?.state !== "stopped";
    const [r, g, b] = dot ? (on ? [61, 255, 168] : [138, 144, 162]) : [122, 162, 255];
    buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = ring || dot ? 255 : 0;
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
    { label: on ? "Stop capture" : "Start capture", enabled: service.settings.firstRunDone, click: async () => { on ? service.stop() : await service.start(); refreshTray(); pushStatus(); } },
    { label: "Show window", click: () => { win ? win.show() : createWindow(); } },
    { type: "separator" },
    { label: "Exit X-RAY", click: () => { quitting = true; app.quit(); } },
  ]));
}

function pushStatus() {
  win?.webContents.send("xray:status", snapshotState());
}

function snapshotState() {
  const login = app.getLoginItemSettings();
  return {
    settings: service.settings,
    capture: { state: service.state, captureId: service.captureId },
    collectors: service.collectors(),
    stats: service.stats(),
    sys: service.sys,
    gpu: service.gpu,
    startup: { requested: service.settings.launchAtLogin, verified: login.openAtLogin },
    platform: process.platform,
    version: app.getVersion(),
  };
}

// ------------------------------------------------------------------ IPC (every input validated)

const isStr = (x: unknown, max = 4096): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
const isBool = (x: unknown): x is boolean => typeof x === "boolean";

function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!win || event.sender.id !== win.webContents.id) throw new Error("unauthorized sender");
    return fn(...args);
  });
}

function authorizedRoot(p: unknown): string {
  if (!isStr(p) || !isAbsolute(p)) throw new Error("invalid path");
  const r = resolve(p);
  if (!service.settings.roots.map((x) => resolve(x).toLowerCase()).includes(r.toLowerCase())) throw new Error("path is not an authorized root");
  return r;
}

function registerIpc() {
  handle("xray:getState", () => snapshotState());
  handle("xray:pickRoot", async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ["openDirectory"], title: "Authorize a project folder for X-RAY" });
    return r.canceled ? null : r.filePaths[0];
  });
  handle("xray:saveSetup", async (s: unknown) => {
    const o = s as { roots?: unknown; providers?: unknown; retentionDays?: unknown; captureOnLaunch?: unknown };
    const roots = Array.isArray(o?.roots) ? o.roots.filter((r): r is string => isStr(r) && isAbsolute(r) && existsSync(r) && statSync(r).isDirectory()).slice(0, 20) : [];
    const providers = Array.isArray(o?.providers) ? o.providers.filter((p): p is string => isStr(p, 40)).slice(0, 20) : service.settings.providers;
    const retentionDays = typeof o?.retentionDays === "number" && o.retentionDays >= 1 && o.retentionDays <= 90 ? o.retentionDays : 7;
    service.saveSettings({ roots, providers, retentionDays, firstRunDone: true, captureOnLaunch: isBool(o?.captureOnLaunch) ? o.captureOnLaunch : false });
    refreshTray();
    return snapshotState();
  });
  handle("xray:startCapture", async () => {
    if (!service.settings.firstRunDone) throw new Error("complete setup first");
    await service.start(); refreshTray(); return snapshotState();
  });
  handle("xray:stopCapture", () => { service.stop(); refreshTray(); return snapshotState(); });
  handle("xray:captures", () => service.store.captures());
  handle("xray:loadCapture", (id: unknown) => { if (!isStr(id, 64)) throw new Error("bad id"); return service.store.eventsForCapture(id); });
  handle("xray:deleteCapture", async (id: unknown) => {
    if (!isStr(id, 64)) throw new Error("bad id");
    const r = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Delete", "Cancel"], defaultId: 1, cancelId: 1, message: "Delete this recorded capture?", detail: "Its events are removed from the local database. This cannot be undone." });
    if (r.response !== 0) return false;
    service.store.deleteCapture(id); return true;
  });
  handle("xray:purge", async () => {
    const r = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Purge everything", "Cancel"], defaultId: 1, cancelId: 1, message: "Purge all recorded X-RAY data?", detail: "All captures and events stored on this computer will be deleted." });
    if (r.response !== 0) return false;
    service.store.purgeAll(); return true;
  });
  handle("xray:demo", () => generateFixture({ start: new Date(Date.now() - 60_000).toISOString() }));
  handle("xray:integrations", () => service.refreshIntegrations());
  handle("xray:hookPreview", (root: unknown) => {
    const r = authorizedRoot(root);
    const f = join(r, ".claude", "settings.local.json");
    return { path: f, ...previewClaudeHook(f, hookScript) };
  });
  handle("xray:hookInstall", (root: unknown) => {
    const r = authorizedRoot(root);
    const f = join(r, ".claude", "settings.local.json");
    const res = installClaudeHook(f, hookScript);
    service.saveSettings({ hookProjects: Array.from(new Set([...service.settings.hookProjects, r])) });
    return { ...res, installed: isClaudeHookInstalled(f) };
  });
  handle("xray:hookRemove", (root: unknown) => {
    const r = authorizedRoot(root);
    const removed = removeClaudeHook(join(r, ".claude", "settings.local.json"));
    service.saveSettings({ hookProjects: service.settings.hookProjects.filter((p) => p !== r) });
    return removed;
  });
  handle("xray:exportPreview", (req: unknown) => {
    const o = req as { events?: unknown; publicDemo?: unknown; format?: unknown };
    if (!Array.isArray(o?.events) || o.events.length > 200_000) throw new Error("bad events");
    const fmt = o.format === "html" ? "html" : "json";
    const txt = fmt === "html" ? exportHtml(o.events as XEvent[], { publicDemo: o.publicDemo === true }) : exportJson(o.events as XEvent[], { publicDemo: o.publicDemo === true });
    return { format: fmt, content: txt };
  });
  handle("xray:exportSave", async (req: unknown) => {
    const o = req as { content?: unknown; format?: unknown };
    if (!isStr(o?.content, 200 * 1024 * 1024)) throw new Error("bad content");
    const ext = o.format === "html" ? "html" : "json";
    const r = await dialog.showSaveDialog(win!, { title: "Save X-RAY export", defaultPath: `xray-export-${Date.now()}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, o.content);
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
    if (typeof days !== "number" || days < 1 || days > 90) throw new Error("bad days");
    service.saveSettings({ retentionDays: days });
    return service.store.applyRetention(days, service.settings.retentionMB * 1024 * 1024);
  });
  handle("xray:openExternal", (url: unknown) => { if (isStr(url) && /^https:\/\//.test(url)) void shell.openExternal(url); });
}

app.whenReady().then(async () => {
  // Strict CSP for the renderer
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => {
    cb({ responseHeaders: { ...d.responseHeaders, "Content-Security-Policy": [isDev ? "default-src 'self' 'unsafe-inline' 'unsafe-eval' ws: http://localhost:*; img-src 'self' data:" : "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'"] } });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  service = new XRayService(join(app.getPath("userData"), "data"), hookScript);
  await service.startBridge();
  service.onBatch((b) => { pendingBatch.push(...b); });
  // batch renderer updates at a controlled cadence (not one IPC message per disk event)
  setInterval(() => {
    if (!pendingBatch.length || !win) return;
    const b = pendingBatch; pendingBatch = [];
    win.webContents.send("xray:events", b);
  }, 200);
  service.startSystemSampling(() => pushStatus());
  registerIpc();
  if (!process.argv.includes("--hidden") || !service.settings.firstRunDone) createWindow();
  tray = new Tray(trayIcon());
  tray.on("double-click", () => (win ? win.show() : createWindow()));
  refreshTray();
  if (service.settings.firstRunDone && service.settings.captureOnLaunch) { await service.start(); refreshTray(); }
  void service.refreshIntegrations();
  if (SMOKE) runSmoke();
  // Scripted live screenshots for docs/QA: XRAY_SHOTS="ms:path,ms:path" captures the real live view at those offsets.
  if (process.env.XRAY_SHOTS) {
    for (const spec of process.env.XRAY_SHOTS.split(",")) {
      const [ms, path] = [Number(spec.slice(0, spec.indexOf(":"))), spec.slice(spec.indexOf(":") + 1)];
      setTimeout(async () => { try { const img = await win!.webContents.capturePage(); writeFileSync(path, img.toPNG()); console.log("SHOT_OK " + path); } catch (e) { console.error("SHOT_FAIL", e); } }, ms);
    }
  }
});

app.on("second-instance", () => { if (win) { win.show(); win.focus(); } else createWindow(); });
app.on("window-all-closed", () => { if (service.state === "stopped") { quitting = true; app.quit(); } });
app.on("before-quit", () => { quitting = true; service?.shutdown(); });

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
