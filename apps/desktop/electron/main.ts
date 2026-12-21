import { app, BrowserWindow, Tray, Menu, nativeImage, dialog, session } from "electron";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { startCore } from "./core.ts";
import { Updates } from "./updates.ts";

function isLocalDevUrl(u: string | undefined): u is string {
  if (!u) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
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
let core: Awaited<ReturnType<typeof startCore>>;
let showOnReady = false;
let quitting = false;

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
  core.bind(win.webContents);
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, "../dist/index.html"));
  win.on("close", (e) => {
    if (!quitting && tray && (core.service.state !== "stopped" || core.running())) { e.preventDefault(); win?.hide(); }
  });
  win.on("closed", () => { win = null; });
}

function trayIcon() {
  // the X-RAY mark on its own dark tile, so it reads on light and dark taskbars; the centre fills in while capturing
  const size = 32, on = core?.service.state !== "stopped";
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
  const on = core.service.state !== "stopped";
  tray.setToolTip(`X-RAY — live view ${on ? "on" : "off"}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: on ? "● Live view is on" : "○ Live view is off", enabled: false },
    {
      label: on ? "Stop live" : "Show live",
      enabled: core.service.settings.firstRunDone,
      click: async () => {
        try {
          if (on) core.service.stop();
          else await core.service.start();
        } catch (err) {
          console.error("tray capture toggle failed", err);
        }
        refreshTray();
        core.pushStatus();
      },
    },
    { label: "Show window", click: () => { win && !win.isDestroyed() ? win.show() : createWindow(); } },
    { type: "separator" },
    { label: "Exit X-RAY", click: () => { quitting = true; app.quit(); } },
  ]));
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
  core = await startCore({
    parent: () => win,
    dataDir: join(app.getPath("userData"), "data"),
    resources: app.isPackaged ? process.resourcesPath : null,
    onNavigate: () => {},
  }, { refreshTray, updates: changed => new Updates(changed), quitting: () => quitting, installing: () => { quitting = true; } });
  if (showOnReady || !process.argv.includes("--hidden") || !core.service.settings.firstRunDone) createWindow();
  tray = new Tray(trayIcon());
  tray.on("double-click", () => (win && !win.isDestroyed() ? win.show() : createWindow()));
  refreshTray();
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

app.on("second-instance", () => {
  if (!core) showOnReady = true;
  else if (win && !win.isDestroyed()) { win.show(); win.focus(); }
  else createWindow();
});
app.on("window-all-closed", () => { if (!core || core.service.state === "stopped") { quitting = true; app.quit(); } });
let shuttingDown = false;
let shutdownComplete = false;
app.on("before-quit", event => {
  if (!core || shutdownComplete) return;
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  void core.canClose().then(async ok => {
    if (!ok) { shuttingDown = quitting = false; return; }
    quitting = true;
    await core.stop();
    shutdownComplete = true;
    app.quit();
  });
});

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
