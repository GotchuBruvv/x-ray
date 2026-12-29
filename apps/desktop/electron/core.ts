import { planWhen, phoneWhen } from "./phone-plan";
import { projectGit } from "./projectGit.ts";
import { commitFiles, createPullRequest, diffBase, diffCheckpoint, diffFile, gitStatus, initRepo, listCheckpoints, makeCheckpoint, pullRequestState, pushBranch, pushInfo, restoreCheckpoint, safeRelPath, type DiffMode, type GitOpts } from "./gitWork.ts";
import { askModel, setupGuide, type SetupHost } from "./setupGuide.ts";
import { createHub } from "./hub.ts";
import { aiApps, aiUpdateEnds, connectCommand, installAiApps, installs, updateAiApps } from "./aiApps.ts";
import { botEvents, findProjects, isProject, pickAnswer, pickPrompt, plansFor, settle, type BotStep, type Project } from "./manager.ts";
import { RECIPES } from "./setupSteps.ts";
import type { Safe } from "./connectors.ts";
import { desktopCapturer, screen, powerMonitor } from "electron";
import { openDive, speaking } from "./opendive.ts";
import { phoneDive } from "./phoneDive.ts";
import { phoneTerms } from "./phoneTerms.ts";
import { app, nativeImage, Notification, safeStorage, ipcMain, dialog, shell, type WebContents } from "electron";
import { join, relative, resolve, isAbsolute, extname, sep, dirname, basename } from "node:path";
import { existsSync, rmSync, rmdirSync, writeFileSync, statSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { open, lstat } from "node:fs/promises";
import { importArtifacts, IMPORT_EXTENSIONS, MAX_IMPORT_BYTES, MAX_IMPORT_FILES, type ArtifactFile } from "@xray/engine";
import QRCode from "qrcode";
import { createHash } from "node:crypto";
import { XRayService, ALLOWED_PROVIDERS } from "./service.ts";
import { checkFile, eligiblePath, readDiff } from "./fileDiff.ts";
import { revealTarget } from "./fileReveal.ts";
import { hideFields, SECRET_FILE, skipped } from "./hidden.ts";
import { phoneBuilds, phoneTeams, throttleBuilds } from "./phoneBuilds.ts";
import { BuildWatch } from "./buildWatch.ts";
import { Machines } from "./machines.ts";
import { Beside, BESIDE } from "./beside.ts";
import { macPath, accounts, plainText, findProgram, listModels, openCodeModels, openCodeStats, openCodeUsual, PROFILE_CLEAR, Terminals } from "./terminals.ts";
import { contentSettings, filmPicture, jpegSize, listFilms, withFilms, contentSpecs, isContentRole, writePlaybooks, type ContentAsk, BEFORE, isMachineId, earlierTasks, earlierText, leaveNote, type EarlierText, agentsIn, BUILDERS, brief, checkPlan, switchLead, teamNote, modelName, seatName, sameModel, seatFrom, isProfile, hasProfiles, PROFILE_VARIABLE, chosen as chosenModel, type ProfileApp, savePlan, editItem, moveItem, removeItem, isModel, type ItemState, lastPlan, leadCommand, sideCommand, readProgress, readPublishing, startProgress, type BuildPlan, type Builder, type Worker as Helper, openCodeUsage, readUsage, type BuildParts } from "@xray/engine";
import { homedir } from "node:os";
import { Worker } from "node:worker_threads";
import type { Updates } from "./updates.ts";
import type { Service } from "@xray/engine";
import { BuildChoices } from "./buildChoices.ts";
import { Connectors, restartForAccounts } from "./connectors.ts";
import { signInAccount } from "./signIn.ts";
import { freeAgain, FULL, LimitWatch, nextModel, usedUp, worst, type Who } from "./limits.ts";
import { AiProfiles } from "./aiProfiles.ts";
import { programIcon } from "./programIcon.ts";
import { generateFixture, exportJson, exportHtml, previewClaudeHook, installClaudeHook, removeClaudeHook, isClaudeHookInstalled } from "@xray/engine";
import { isDiveAsk, isTermAsk, isEdit, type Edit } from "@xray/remote";
import { parseEvent, phoneText, redactString, shareOut, type XEvent } from "@xray/schema";
import type { BotApi, EmbedPage, PhoneBots, XrayHost, XrayStatus } from "./embed.ts";
import { pathToFileURL } from "node:url";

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

declare const MONITOR_FILES: Record<string, string>; // filled in by the build

interface Shell {
  refreshTray(): void;
  updates(changed: () => void): Updates;
  quitting(): boolean;
  installing(): void;
}

export async function startCore(host: XrayHost, shellApp?: Shell) {
  const { resources } = host;
  const refreshTray = () => shellApp?.refreshTray();
  const parent = () => {
    const window = host.parent();
    return window && !window.isDestroyed() ? window : null;
  };
  function owner() {
    const window = parent();
    if (!window) throw new Error("Open X-RAY first.");
    return window;
  }
  let sharing: AbortController | undefined;
  let contents: WebContents | null = null;
  let page: EmbedPage = "home";
  const channels: string[] = [];
  let resetCheck: NodeJS.Timeout | undefined;
  let stopping: Promise<void> | undefined;
  const active = () => contents && !contents.isDestroyed() ? contents : null;
  /** windows of their own that show one page, or only a map */
  const extras = new Set<WebContents>();
  const send = (channel: string, ...args: unknown[]) => { active()?.send(channel, ...args); for (const w of extras) if (!w.isDestroyed()) w.send(channel, ...args); };
  function bindMap(target: WebContents) {
    if (stopping || target.isDestroyed()) return;
    extras.add(target); guard(target);
    target.once("destroyed", () => extras.delete(target));
  }
  const sendPage = () => { if (!shellApp) active()?.send("xray:page", page); };
  function openPage(next: EmbedPage) {
    page = next;
    sendPage();
  }
  const guarded = new WeakSet<WebContents>();
  function bind(target: WebContents) {
    if (stopping || target.isDestroyed()) return;
    active()?.removeListener("did-finish-load", sendPage);
    contents = target;
    target.on("did-finish-load", sendPage);
    guard(target);
    sendPage();
  }
  function guard(target: WebContents) {
    if (!guarded.has(target)) {
      guarded.add(target);
      // No navigation, redirects, or webviews; external links only via explicit shell.openExternal for https
      target.on("will-navigate", (e) => e.preventDefault());
      target.on("will-redirect", (e) => e.preventDefault());
      target.on("will-attach-webview", (e) => e.preventDefault());
      target.setWindowOpenHandler(({ url }) => {
        if ((active() === target || extras.has(target)) && isSafeHttpsUrl(url)) void shell.openExternal(new URL(url).toString());
        return { action: "deny" };
      });
    }
  }

  let pendingBatch: XEvent[] = [];
  /** the last steps of this live view, in memory only, for a window that opens while something is going on already */
  let recent: XEvent[] = [];
  let batchTimer: ReturnType<typeof setInterval> | null = null;
  const approvedRoots = new Set<string>();
  const recentExports = new Map<string, string>(); // sha256(format + "\0" + content) -> format

  const appRoot = resources ?? resolve(__dirname, "..");
  const monitorExe = resources ? join(resources, "monitor", "xray-monitor.exe") : resolve(appRoot, "../../native/windows-monitor/bin/Release/net48/xray-monitor.exe");
  let terminals: Terminals | null = null, sides: Beside | null = null;
  let away: Machines | null = null;
  let unawake = () => {};
  let updates: Updates | null = null;
  let limits: LimitWatch | null = null;
  let profiles: AiProfiles | null = null;
  let searcher: Worker | null = null, searches = 0;
  /** Reads the AI apps' own records in another thread, so that a long history never holds up the window. */
  function searchSessions(folder: string): Promise<EarlierText[]> {
    searcher ??= new Worker(join(__dirname, "sessions.cjs"));
    searcher.unref();
    const w = searcher, id = ++searches;
    return new Promise((done, fail) => {
      const end = () => { clearTimeout(t); w.off("exit", bad); w.off("message", got); w.off("error", bad); };
      const got = (m: { id: number; list: EarlierText[] }) => { if (m.id === id) { end(); done(m.list); } };
      const bad = () => { end(); if (searcher === w) searcher = null; void w.terminate(); fail(new Error("X-RAY could not read the earlier sessions.")); };
      const t = setTimeout(bad, 45_000);
      w.on("message", got); w.on("error", bad); w.on("exit", bad); w.postMessage({ id, folder, home: homedir(), more: [...(["claude-code", "codex"] as const).flatMap((agent) => { const folder = process.env[PROFILE_VARIABLE[agent]]; return folder ? [{ agent, folder }] : []; }), ...(profiles?.list() ?? [])] });
    });
  }
  const codexWrapper = resources ? join(resources, "adapters", "codex", "xray-codex.mjs") : resolve(appRoot, "../../adapters/codex/xray-codex.mjs");
  const profileStarter = resources ? join(resources, "adapters", "profile", "xray-profile.mjs") : resolve(appRoot, "../../adapters/profile/xray-profile.mjs");
  const extensionDir = resources ? join(resources, "browser-extension") : resolve(appRoot, "../extension/dist");
  const hookScript = resolve(appRoot, resources ? "adapters/claude-code/xray-hook.mjs" : "../../adapters/claude-code/xray-hook.mjs");

  let aiTimers: NodeJS.Timeout[] = [];
  let stopHub: () => Promise<unknown> = async () => {};
  let stopDive: () => unknown = () => {};
  let diveAct: import("./embed.ts").EmbeddedXray["dive"] = async () => { throw new Error("X-RAY is still starting."); };
  /** a sentence for OpenDive about the languages that are spoken here */
  let speaks = "";
  let stopSetup: () => Promise<unknown> = async () => {};

  // ---------------------------------------------------------------- the bots of the app around X-RAY
  let phoneBots: PhoneBots | null = null;
  let forBots: Pick<BotApi, "projects" | "startBuild" | "builds"> | null = null;
  /** the person switched the live view off: then the bots do not switch it on again */
  let liveOff = false;
  /** the live view runs only because bots are at work, so it ends some time after them */
  let liveForBots = false, botsQuiet: NodeJS.Timeout | undefined, botsStart: Promise<void> | null = null;
  const BOTS_QUIET_MS = 2 * 60_000;
  /** names of the bots that work right now */
  const atWork = new Map<string, string>();
  let tellBots = () => {};

  /** Shows one step of a bot on the live map. Like everything live it is never saved. */
  async function botStep(step: BotStep): Promise<void> {
    if (step.what === "begin") { atWork.set(step.bot.id, step.bot.name); tellBots(); }
    else if (step.what === "end" && atWork.delete(step.bot.id)) tellBots();
    if (stopping || !service.settings.firstRunDone || (liveOff && service.state === "stopped")) return;
    if (service.state === "stopped") {
      if (step.what === "end") return;
      recent = [];
      liveForBots = true;
      await (botsStart ??= service.start().then(() => { refreshTray(); pushStatus(); }).finally(() => { botsStart = null; }));
    }
    const ingest = service.ingest;
    if (!ingest) return;
    // a bot works in a folder of its own, which belongs to this app
    const own = step.bot.folder && isAbsolute(step.bot.folder) ? [step.bot.folder] : [];
    for (const e of botEvents(step)) ingest.push(e, own);
    clearTimeout(botsQuiet);
    if (liveForBots) botsQuiet = setTimeout(() => { if (liveForBots && !stopping) { liveForBots = false; service.stop(); refreshTray(); pushStatus(); } }, BOTS_QUIET_MS);
    botsQuiet?.unref?.();
  }

  function pushStatus() {
    send("xray:status", snapshotState());
  }

  function snapshotState() {
    const login = shellApp ? app.getLoginItemSettings() : { openAtLogin: false };
    return {
      settings: service.settings,
      capture: { state: service.state },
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

  const handle = (channel: string, fn: (...args: any[]) => unknown) => handleFrom(channel, (_page, ...args) => fn(...args));
  /** also gets the page that asks */
  function handleFrom(channel: string, fn: (page: WebContents, ...args: any[]) => unknown) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (event.sender !== active() && !extras.has(event.sender)) throw new Error("unauthorized sender");
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error("unauthorized frame");
      return fn(event.sender, ...args);
    });
    channels.push(channel);
  }

  function isRealDirectory(p: string): boolean {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  }

  /** A watched folder, or a project that lies directly in one. The path has its links resolved already. */
  function mayUse(folder: string): boolean {
    const mine = normPath(folder), above = normPath(dirname(folder)), roots = service.settings.roots.map((x) => normPath(canonicalizePath(x)));
    return roots.includes(mine) || (mine !== above && roots.includes(above));
  }

  function authorizedRoot(p: unknown): string {
    if (!isStr(p) || !isAbsolute(p)) throw new Error("invalid path");
    const r = canonicalizePath(p);
    if (!isRealDirectory(r)) throw new Error("authorized root does not exist");
    if (!mayUse(r)) throw new Error("path is not an authorized root");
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
    if (!shellApp) handleFrom("xray:hostPage", (from, name: unknown) => {
      if (!isStr(name, 120) || !["ai", "home", "build", "usage", "accounts", "auto", "profiles", "hutch", "settings", "machines", "publishing", "build-schedule", "schedule", "connectors", "phone", "ai-providers", "bots", "opendive", "chat"].includes(name) && !/^chat:[\w-]{1,100}$/.test(name)) throw new Error("Invalid page");
      // a page in a window of its own goes on there; only what the app around it shows needs the main window
      if (extras.has(from) && !["schedule", "connectors", "ai-providers", "chat"].includes(name.split(":")[0])) return from.send("xray:page", name);
      host.onNavigate(name);
    });
    handle("xray:mapWindow", (kind: unknown) => { if ((kind !== "build" && kind !== "bots") || !host.onMapWindow) throw new Error("Maps cannot open in their own window here."); host.onMapWindow(kind); });
    handle("xray:importArtifacts", async (req: unknown) => {
      const provider = (req as { provider?: unknown } | null)?.provider;
      if (provider !== "antigravity" && provider !== "claude-code" && provider !== "codex" && provider !== "unknown")
        throw new Error("Invalid import provider");
      const result = await dialog.showOpenDialog(owner(), {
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
      if (!isBool(enabled) || stopping || shellApp?.quitting()) throw new Error("Invalid remote setting");
      await service.remoteEnable(enabled);
      pushStatus();
    });
    handle("xray:remoteAway", async (on: unknown) => { if (!isBool(on) || stopping || shellApp?.quitting()) throw new Error("Invalid remote setting"); await service.remoteAwayEnable(on); pushStatus(); });
    /** Calls `over` once when this page ends, reloads or crashes. The answer takes the listeners away again. */
    const untilGone = (page: WebContents, over: () => void) => {
      const off = () => { page.off("destroyed", end); page.off("render-process-gone", end); page.off("did-start-navigation", went); };
      const end = () => { off(); over(); };
      const went = (e: { isMainFrame: boolean; isSameDocument: boolean }) => { if (e.isMainFrame && !e.isSameDocument) end(); }; // a frame inside it or a new #part leaves the code on screen
      page.on("destroyed", end); page.on("render-process-gone", end); page.on("did-start-navigation", went);
      return off;
    };
    const offers: { last?: object; page?: WebContents; off?: () => void } = {};
    handleFrom("xray:remoteOffer", async (page) => {
      const offer = service.remoteOffer();
      // The code ends with the page that shows it, however that page ends.
      const own = offers.last = {}; offers.page = page;
      const over = () => { if (offers.last === own) service.remoteOfferCancel(); }; // a newer code may stand in another window
      offers.off?.(); offers.off = untilGone(page, over);
      try {
        const qrSvg = await QRCode.toString(offer.qrPayload, { type: "svg", margin: 2, errorCorrectionLevel: "M", width: 244 });
        return { ...offer, qrSvg };
      } catch { over(); throw new Error("Could not create the pairing QR code. Restart Remote and try again."); }
    });
    handle("xray:phoneScreen", (action?: unknown) => {
      if (action !== undefined && action !== "stop" && typeof action !== "boolean") throw Error("Invalid screen setting");
      return service.phoneScreen?.control(action) ?? { ready: false, ask: false, phone: null };
    });
    handle("xray:remoteDevices", () => service.remoteDevices());
    handle("xray:shareScreen", async (id: unknown) => {
      const owner = parent();
      if (sharing || !owner || !owner.isVisible() || !isStr(id, 43)) throw new Error("Screen sharing unavailable.");
      const device = service.remoteDevices().find(d => d.id === id);
      const send = service.screenSink(id);
      if (!device || !send) throw new Error("Open the Desktop tab on the paired phone and try again.");
      const controller = sharing = new AbortController();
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
        sharing = undefined;
      }
    });
    handle("xray:remoteControl", (id: unknown, allowed: unknown, what: unknown = "control") => {
      if (!isStr(id, 43) || !/^[\w-]{43}$/.test(id) || !isBool(allowed) || (what !== "control" && what !== "start" && what !== "bots" && what !== "screen" && what !== "dive" && what !== "terminal")) throw new Error("Invalid phone permission");
      service.remoteControl(id, allowed, what);
    });
    handle("xray:remoteRevoke", (id: unknown) => {
      if (!isStr(id, 43) || !/^[\w-]{43}$/.test(id)) throw new Error("Invalid device ID");
      service.remoteRevoke(id);
    });
    handleFrom("xray:remoteOfferCancel", (page) => { if (!offers.page || offers.page === page) service.remoteOfferCancel(); });
    handle("xray:browserEnable", async (enabled: unknown) => {
      if (!isBool(enabled) || stopping || shellApp?.quitting()) throw new Error("Invalid browser setting");
      await service.browserEnable(enabled);
      pushStatus();
    });
    let pairing: WebContents | undefined, pairingOff: (() => void) | undefined; // only the window that shows the code ends it
    handleFrom("xray:browserPair", (page) => { pairing = page; pairingOff?.(); pairingOff = untilGone(page, () => service.browser.cancelCode()); return service.browser.createCode(); });
    handleFrom("xray:browserCancelPair", (page) => { if (!pairing || pairing === page) service.browser.cancelCode(); });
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
      const r = await dialog.showOpenDialog(owner(), { properties: ["openDirectory"], title: "Authorize a project folder for X-RAY" });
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
    handle("xray:startCapture", async () => {
      if (!service.settings.firstRunDone) throw new Error("complete setup first");
      liveOff = false; liveForBots = false;
      await service.start();
      refreshTray();
      return snapshotState();
    });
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
        if (!part || part === "." || part === ".." || /[:\r\n]/.test(part) || /[. ]$/.test(part) || skipped(part)) {
          throw new Error("Path is not allowed in IDE view.");
        }
      }
      if (parts.some((part) => SECRET_FILE.test(part))) throw new Error("Sensitive files are hidden in IDE view.");
      let cur = realRoot;
      for (const part of parts) {
        cur = join(cur, part);
        const st = lstatSync(cur);
        if (st.isSymbolicLink()) throw new Error("Symbolic links are not followed in IDE view.");
      }
      const realTarget = realpathSync.native(cur);
      if (normPath(realTarget) !== normPath(realRoot) && !isSubPath(realTarget, realRoot)) throw new Error("Path escapes watched root.");
      if (relative(realRoot, realTarget).split(/[\\/]/).some((part) => skipped(part) || SECRET_FILE.test(part))) throw new Error("Sensitive files are hidden in IDE view."); // short names such as GIT~1 end here
      return { root: realRoot, rel: parts.join("/"), target: realTarget };
    };
    const gitStates = async (folder: unknown) => {
      const { root } = safeProjectTarget(folder, "", true);
      const git = findProgram("git");
      if (!git || git.before.length) return [];
      const states = await projectGit(git.file, root).catch(() => []);
      return states.filter(([rel]) => !rel.split("/").some(part => skipped(part) || SECRET_FILE.test(part)));
    };
    handle("xray:projectGit", (folder: unknown) => gitStates(folder));
    const projectTree = (folder: unknown, sub: unknown) => {
      const { rel, target } = safeProjectTarget(folder, sub, true);
      if (!isRealDirectory(target)) throw new Error("Folder is not a directory.");
      const entries: { name: string; rel: string; dir: boolean }[] = [];
      for (const dirent of readdirSync(target, { withFileTypes: true })) {
        if (entries.length >= 200) break;
        if (skipped(dirent.name) || dirent.isSymbolicLink() || /[. ]$/.test(dirent.name)) continue;
        if (SECRET_FILE.test(dirent.name)) continue;
        const childRel = rel ? `${rel}/${dirent.name}` : dirent.name;
        entries.push({ name: dirent.name, rel: childRel, dir: dirent.isDirectory() });
      }
      return entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    };
    handle("xray:projectTree", (o: unknown) => { const { folder, sub = "" } = (o ?? {}) as { folder?: unknown; sub?: unknown }; return projectTree(folder, sub); });
    const projectFile = async (folder: unknown, rel: unknown) => {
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
    };
    handle("xray:projectFile", (o: unknown) => { const { folder, rel } = (o ?? {}) as { folder?: unknown; rel?: unknown }; return projectFile(folder, rel); });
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
    handle("xray:stopCapture", () => { liveOff = true; service.stop(); refreshTray(); return snapshotState(); });
    handle("xray:captures", () => service.store.captures());
    handle("xray:loadCapture", (id: unknown) => { if (!isCaptureId(id)) throw new Error("bad id"); return service.store.eventsForCapture(id); });
    handle("xray:deleteCapture", async (id: unknown) => {
      if (!isCaptureId(id)) throw new Error("bad id");
      const r = await dialog.showMessageBox(owner(), { type: "warning", buttons: ["Delete", "Cancel"], defaultId: 1, cancelId: 1, message: "Delete this saved recording?", detail: "Its events are removed from the local database. This cannot be undone." });
      if (r.response !== 0) return false;
      service.store.deleteCapture(id); return true;
    });
    handle("xray:purge", async () => {
      const r = await dialog.showMessageBox(owner(), { type: "warning", buttons: ["Delete everything", "Cancel"], defaultId: 1, cancelId: 1, message: "Delete everything X-RAY saved?", detail: "All imports, and recordings from older versions, will be deleted from this computer." });
      if (r.response !== 0) return false;
      service.store.purgeAll(); return true;
    });
    handle("xray:demo", () => generateFixture({ start: new Date(Date.now() - 60_000).toISOString() }));
    handle("xray:programIcon", (name: unknown) => programIcon(name));
    const toWin = (channel: string, ...args: unknown[]) => { send(channel, ...args); tellHost(channel, args[0]); };
    let hostTimer: NodeJS.Timeout | undefined;
    const hostStatus = async (news?: XrayStatus["news"]) => {
      if (!host.onStatus || !terminals) return;
      const planned = (await hub.schedules().catch(() => [])).filter((s) => s.on && s.next).map((s) => ({ id: s.id, name: s.name, at: s.next! })).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 20);
      const builds = terminals.list().filter((t) => t.plan && (t.exit === null || t.waitUntil !== null)).map((t) => {
        const all = [...(t.progress?.goals ?? []), ...(t.progress?.tasks ?? [])];
        return { id: t.id, title: t.title, project: t.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "", state: t.waitUntil !== null ? "waiting" as const : t.asking ? "asking" as const : "running" as const, done: all.filter((x) => x.state === "done").length, total: all.length };
      });
      host.onStatus({ builds, planned, keepNew: service.settings.aiKeepNew, bots: [...atWork.values()], ...(news ? { news } : {}) });
    };
    tellBots = () => { hostTimer ??= setTimeout(() => { hostTimer = undefined; void hostStatus(); }, 300); };
    /** Changes come in bursts while terminals write, so the app around hears of them at most once a second. */
    function tellHost(channel: string, detail: unknown) {
      if (!host.onStatus || !["xray:terms", "xray:hubChanged", "xray:goal", "xray:switched"].includes(channel)) return;
      const d = detail as { title?: string; what?: "done" | "blocked" | "stuck"; from?: string; to?: string | null } | undefined;
      if (channel === "xray:goal" && d?.what) return void hostStatus({ title: d.title ?? "", what: d.what });
      if (channel === "xray:switched" && d?.from && d.from !== d.to) return void hostStatus({ title: d.from, what: "switched", to: d.to ?? null });
      hostTimer ??= setTimeout(() => { hostTimer = undefined; void hostStatus(); }, 1000);
    }
    const buildWatch = new BuildWatch(), teamsChanged = throttleBuilds(() => service.teamsChanged(() => phoneTeams(terminals?.list() ?? [], paused, buildWatch.state)), 2000);
    service.onBatch((batch) => { if (buildWatch.ingest(batch, !!terminals?.list().some((t) => t.plan && t.exit === null)) && service.phoneWatching()) teamsChanged(); });
    service.phoneBuilds = () => phoneBuilds(terminals?.list() ?? [], limits?.now.list ?? [], paused, phoneProjects().map(({ id, name, building }) => ({ id, name, building })), buildWatch.state);
    const buildsChanged = throttleBuilds(() => service.buildsChanged());
    terminals = new Terminals((id, data, end) => { toWin("xray:term", { id, data, end }); termPhone.data(id, data, end); }, () => { toWin("xray:terms", terminals!.list()); termPhone.listed(); pointOut(); buildsChanged(); });
    const terms = terminals, beside = sides = new Beside(terms, redactString, (folder) => { for (const t of terms.list()) if (normPath(t.folder) === normPath(folder)) ended.delete(t.id); });
    const termPhone: ReturnType<typeof phoneTerms> = phoneTerms({ terms, changed: (id) => service.termChanged(id), hear: host.hear && ((sound) => host.hear!(sound)) });
    service.phoneTerm = (id) => termPhone.view(id);
    service.termLeft = (id, viewer) => termPhone.left(id, viewer);
    profiles = new AiProfiles(service.dataDir, (list) => {
      toWin("xray:aiChanged");
      void host.aiProfiles?.(list.flatMap(({ agent, name, folder }) => agent === "opencode" ? [] : [{ provider: agent === "codex" ? "codex" as const : "claude" as const, folder, name }])).catch(() => {});
    });
    /** Tells the person outside the window, only when they are not looking at it. */
    const notify = (body: string) => {
      if (!parent() || parent()?.isFocused() || !Notification.isSupported()) return;
      const n = new Notification({ title: "X-RAY", body });
      n.on("click", () => { parent()?.show(); parent()?.focus(); });
      n.show();
    };
    const told = new Set<string>();
    const pointOut = () => { for (const t of terms.list()) { if (!t.asking) told.delete(t.id); else if (!told.has(t.id)) { told.add(t.id); notify(`${t.title} is asking you something in ${basename(t.folder)}.`); } } };
    const termId = (id: unknown) => { if (!isStr(id, 12) || !/^t\d+$/.test(id)) throw new Error("Invalid terminal"); return id; };
    /** Gives the lead and its workers X-RAY's own watcher for this run only. No file in the project or in the user's settings is changed. */
    const safe: Safe = { on: () => safeStorage.isEncryptionAvailable(), lock: (t) => safeStorage.encryptString(t).toString("base64"), open: (t) => safeStorage.decryptString(Buffer.from(t, "base64")) };
    const connectors = new Connectors(service.dataDir, safe);
    // Refresh existing authorizations without opening sign-in prompts or delaying startup.
    if (service.settings.firstRunDone) void connectors.check().catch(() => {});
    const roots = () => service.settings.roots;
    /** Every project in the watched folders, the newest first. */
    let seen: { at: number; of: string; list: Pick<Project, "folder" | "name" | "changed">[] } = { at: 0, of: "", list: [] }, looking: Promise<void> | null = null;
    const look = () => looking ??= (async () => { const of = roots().join("|"); seen = { list: await findProjects(roots()), of, at: Date.now() }; })().finally(() => { looking = null; });
    /** What was found last, with what goes on in it now. Looks again in the background when that is old. */
    const known = (): Project[] => {
      if (seen.of !== roots().join("|") || Date.now() - seen.at > 20_000) void look();
      const busy = new Set(terms.list().filter((t) => t.plan && (t.exit === null || t.waitUntil !== null)).map((t) => normPath(t.folder)));
      return (seen.of === roots().join("|") ? seen.list : []).map((p) => ({ ...p, building: busy.has(normPath(p.folder)), browser: connectors.browserOf(p.folder) }));
    };
    const projects = async (): Promise<Project[]> => { if (seen.of !== roots().join("|") || Date.now() - seen.at > 3000) await look(); return known(); };
    const folders = () => [...new Set([...roots(), ...known().slice(0, 30).map((p) => p.folder)])];
    /** What the projects have put online, from the file each of them keeps. */
    handle("xray:publishing", async () => {
      const names = hub.linkedNames();
      return (await projects()).flatMap(({ folder, name, browser }) => {
        try {
          const root = authorizedRoot(folder), set = contentSettings(root);
          return [{ folder, name, board: withFilms(readPublishing(root), listFilms(root, set)), goal: set.goal, browser: (browser && names[browser]) || "" }];
        } catch { return []; }
      }).sort((a, b) => Number(b.board.items.length > 0) - Number(a.board.items.length > 0)); // those with something to show come first
    });
    /** The picture of one film, small. "" when there is none. */
    const pictures = new Map<string, string>();
    handle("xray:filmPicture", async (where: unknown, file: unknown) => {
      if (!isStr(where, 1024) || !isStr(file, 500)) throw new Error("Invalid request");
      const path = filmPicture(authorizedRoot(where), file);
      if (!path) return "";
      const id = `${path}|${statSync(path).mtimeMs}`, had = pictures.get(id);
      if (had !== undefined) return had;
      const size = jpegSize(path);
      if (!size || size.width * size.height > 24e6) return ""; // decoding a huge one would hold up the window
      const image = nativeImage.createFromPath(path), made = image.isEmpty() ? "" : `data:image/jpeg;base64,${image.resize({ ...(size.height > size.width ? { height: 224 } : { width: 224 }), quality: "good" }).toJPEG(78).toString("base64")}`;
      if (pictures.size >= 300) pictures.delete(pictures.keys().next().value!);
      pictures.set(id, made);
      return made;
    });
    /** The accounts that one project works with, whichever project it is. */
    handle("xray:projectAccounts", async (where: unknown) => {
      if (!isStr(where, 1024)) throw new Error("Invalid request");
      const root = authorizedRoot(where), view = () => connectors.view([root]);
      if (!view().at) await connectors.check();
      const { projects: [one], profiles } = view();
      return (one?.uses ?? []).flatMap((u) => { const p = profiles.find((x) => x.id === u.profile); return p ? [{ service: u.service, who: p.who || p.name, signedIn: p.signedIn }] : []; });
    });
    /** The three agents that make films, post them and look every day. */
    handle("xray:contentTeam", async (where: unknown, ask: unknown) => {
      if (!host.contentTeam) throw new Error("The agents are part of the X-RAY app.");
      const { what, role, text } = (ask ?? {}) as { what?: unknown; role?: unknown; text?: unknown };
      if (!isStr(where, 1024)) throw new Error("Invalid request");
      const folder = authorizedRoot(where), tell = (a: ContentAsk) => host.contentTeam!(folder, contentSpecs(folder), a);
      if (what === "make") writePlaybooks(folder);
      if (what === "state" || what === "make" || what === "on" || what === "off") return tell({ what });
      if (!isContentRole(role)) throw new Error("Invalid request");
      if (what === "run") return tell({ what, role });
      if (what !== "say" || !isStr(text, 8000) || !text.trim()) throw new Error("Write what the agent should do.");
      return tell({ what, role, text: text.trim() });
    });
    handle("xray:connectors", async (again: unknown) => { await projects(); const v = connectors.view(folders()); if (again === true || !v.at) await connectors.check(); return { ...connectors.view(folders()), browser: !!hub.command() }; });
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
    handle("xray:projectBrowser", (o: unknown) => {
      const { folder, browser } = (o ?? {}) as { folder?: unknown; browser?: unknown };
      if (!isStr(folder) || (browser !== null && !(isStr(browser, 60) && Object.hasOwn(hub.linkedNames(), browser as string)))) throw new Error("Choose a browser profile from the list.");
      connectors.useBrowser(authorizedRoot(folder), browser as string | null); toWin("xray:hubChanged");
    });
    handle("xray:connectorRemove", async (id: unknown) => {
      const p = isStr(id, 40) ? connectors.get(id) : null;
      if (!p || !parent()) return false;
      const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: ["Remove", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Remove ${p.name} from X-RAY?`, detail: "X-RAY forgets this sign-in. The account itself stays as it is. A token stays valid until you delete it on the service's website." });
      if (response !== 0) return false;
      const dir = connectors.remove(p.id);
      if (dir && existsSync(dir)) await shell.trashItem(dir).catch(() => {});
      return true;
    });
    handle("xray:browserInstall", async () => { await hub.install(); return null; });
    // ---------------------------------------------------------------- Changes panel (Git, checkpoints, PRs)
    const visibleGitPath = (p: string) => !p.split("/").some((part) => skipped(part) || SECRET_FILE.test(part));
    const GITHUB_ENV_KEYS = /^(GH_TOKEN|GITHUB_TOKEN|GH_CONFIG_DIR|GIT_TERMINAL_PROMPT|GCM_INTERACTIVE|GIT_CONFIG_COUNT|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+)$/;
    const gitEnv = async (folder: string): Promise<GitOpts> => {
      let mine: Awaited<ReturnType<typeof connectors.envFor>>;
      try {
        mine = await connectors.envFor(folder);
      } catch {
        throw new Error("Could not read the GitHub account for this project.");
      }
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(mine.env)) {
        if (GITHUB_ENV_KEYS.test(k)) env[k] = v;
      }
      return { env: { env, clear: [...new Set([...mine.clear, ...Connectors.KEYS])], secrets: mine.secrets } };
    };
    handle("xray:gitStatus", async (folder: unknown) => {
      const root = authorizedRoot(folder);
      return gitStatus(root, { filterPath: visibleGitPath });
    });
    handle("xray:gitInit", async (folder: unknown) => {
      const root = authorizedRoot(folder);
      owner();
      await initRepo(root);
    });
    handle("xray:gitDiff", async (o: unknown) => {
      const { folder, path, mode, ref } = (o ?? {}) as { folder?: unknown; path?: unknown; mode?: unknown; ref?: unknown };
      const root = authorizedRoot(folder);
      const rel = safeRelPath(root, path);
      if (!visibleGitPath(rel)) throw new Error("Sensitive files are hidden in Changes.");
      const target = join(realpathSync.native(root), ...rel.split("/"));
      if (existsSync(target) && lstatSync(target).isDirectory()) throw new Error("Choose a file, not a folder.");
      const m: DiffMode = mode === "base" || mode === "checkpoint" ? mode : "head";
      const d = await diffFile(root, rel, m, m === "checkpoint" && isStr(ref, 120) ? { ref } : undefined);
      const name = basename(rel);
      return {
        ...d,
        hunks: d.hunks.map((h) => ({
          ...h,
          lines: h.lines.map((l) => ({ ...l, text: hideFields(l.text, name) })),
        })),
      };
    });
    handle("xray:gitCheckpoints", (folder: unknown) => listCheckpoints(authorizedRoot(folder)));
    handle("xray:gitCheckpoint", (o: unknown) => {
      const { folder, label } = (o ?? {}) as { folder?: unknown; label?: unknown };
      return makeCheckpoint(authorizedRoot(folder), { label: isStr(label, 120) ? label : "Saved by you" });
    });
    handle("xray:gitBaseDiff", async (folder: unknown) => {
      const root = authorizedRoot(folder);
      const d = await diffBase(root);
      const files = d.files.filter((f) => visibleGitPath(f.path));
      return { ...d, files, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) };
    });
    handle("xray:gitCheckpointDiff", async (o: unknown) => {
      const { folder, ref } = (o ?? {}) as { folder?: unknown; ref?: unknown };
      if (!isStr(ref, 120)) throw new Error("Invalid checkpoint.");
      const root = authorizedRoot(folder);
      const d = await diffCheckpoint(root, ref);
      const files = d.files.filter((f) => visibleGitPath(f.path));
      return { ...d, files, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) };
    });
    handle("xray:gitRestore", async (o: unknown) => {
      const { folder, ref } = (o ?? {}) as { folder?: unknown; ref?: unknown };
      if (!isStr(ref, 120)) throw new Error("Invalid checkpoint.");
      const root = authorizedRoot(folder);
      const buildRunning = () => starting.has(normPath(root)) || terms.list().some((t) => t.plan && t.exit === null && normPath(canonicalizePath(t.folder)) === normPath(root));
      if (buildRunning()) throw new Error("Stop the build first.");
      const { response } = await dialog.showMessageBox(owner(), {
        type: "warning",
        title: "X-RAY",
        buttons: ["Go back", "Cancel"],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        message: "Go back to this checkpoint?",
        detail: "X-RAY saves your current files as a new checkpoint first. Only files that differ will change. Your branch and staged index stay as they are.",
      });
      if (response !== 0) return null;
      if (buildRunning()) throw new Error("Stop the build first.");
      return restoreCheckpoint(root, ref);
    });
    handle("xray:gitCommit", (o: unknown) => {
      const { folder, files, message } = (o ?? {}) as { folder?: unknown; files?: unknown; message?: unknown };
      const root = authorizedRoot(folder);
      owner();
      if (!Array.isArray(files) || !files.every((f) => isStr(f, 500))) throw new Error("Choose the files to commit.");
      const safeList = (files as string[]).map((f) => safeRelPath(root, f));
      if (!safeList.every(visibleGitPath)) throw new Error("Sensitive files cannot be committed from Changes.");
      if (!isStr(message, 4000)) throw new Error("Write a short commit message first.");
      return commitFiles(root, safeList, message, { filterPath: visibleGitPath });
    });
    handle("xray:gitPush", async (o: unknown) => {
      const { folder } = (o ?? {}) as { folder?: unknown };
      const root = authorizedRoot(folder);
      const win = owner();
      const info = await pushInfo(root);
      if (info.mainBranch) {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          title: "X-RAY",
          buttons: ["Push", "Cancel"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          message: `Push ${info.branch} to ${info.remote}?`,
          detail: "This is the main branch of the project. X-RAY never forces a push.",
        });
        if (response !== 0) return null;
      }
      const env = await gitEnv(root);
      return pushBranch(root, { ...env, expectedBranch: info.branch, expectedCommit: info.commit, expectedRemote: info.remote });
    });
    handle("xray:gitPrCreate", async (o: unknown) => {
      const { folder, title, body, draft } = (o ?? {}) as { folder?: unknown; title?: unknown; body?: unknown; draft?: unknown };
      const root = authorizedRoot(folder);
      owner();
      if (!isStr(title, 256)) throw new Error("Write a title for the pull request.");
      if (body !== undefined && (typeof body !== "string" || body.length > 16_000)) throw new Error("Pull request description is too long.");
      return createPullRequest(root, { title, body: body as string | undefined, draft: draft === true }, await gitEnv(root));
    });
    handle("xray:gitPrState", async (o: unknown) => {
      const { folder } = (o ?? {}) as { folder?: unknown };
      const root = authorizedRoot(folder);
      return pullRequestState(root, await gitEnv(root));
    });
    handle("xray:gitComment", (o: unknown) => {
      const { id, message } = (o ?? {}) as { id?: unknown; message?: unknown };
      const t = terms.get(termId(id));
      if (!t || !t.agent || t.exit !== null) throw new Error("No build is running in this project.");
      if (!isStr(message, 8000)) throw new Error("Write a comment first.");
      terms.tell(t.id, message);
    });
    const parts = (): BuildParts => {
      const file = join(service.dataDir, "build-hooks.json"), node = findProgram("node"), programs: BuildParts["programs"] = {};
      for (const n of ["claude", "codex", "agy", "opencode", "node"] as const) { const p = findProgram(n); if (p) programs[n] = [p.file, ...p.before]; }
      if (node) writeFileSync(file, previewClaudeHook(join(service.dataDir, "none.json"), hookScript, `"${node.file.replace(/\\/g, "/")}"`).after);
      return { claudeSettings: node ? file : null, codexWrapper: node && existsSync(codexWrapper) ? codexWrapper : null, aiProfiles: profiles?.list() ?? [], starter: existsSync(profileStarter) ? profileStarter : null, usualFolders: { "claude-code": process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME, opencode: process.env.XDG_DATA_HOME }, programs, browser: hub.command(), ...hub.parts() };
    };
    const planIn = (raw: unknown) => {
      const p = checkPlan(raw), folder = canonicalizePath(p.folder);
      if (!mayUse(folder) || !isRealDirectory(folder)) throw new Error("Choose a folder that X-RAY may watch.");
      return { ...p, folder };
    };
    handle("xray:buildAgents", () => accounts());
    // ---------------------------------------------------------------- AI apps and services: add, sign in, keep up to date
    handle("xray:aiApps", async (quick: unknown) => ({ ...await aiApps(quick === true), keepNew: service.settings.aiKeepNew }));
    handle("xray:aiInstall", (ids: unknown) => ids === null ? installs() : installAiApps(ids, () => toWin("xray:aiChanged")));
    handle("xray:speech", (what: unknown, input: unknown) => { if ((what !== "state" && what !== "get" && what !== "languages") || !host.speech) throw new Error("Speech is not part of this version."); return host.speech(what, input); });
    handle("xray:botUsage", (days: unknown, bot: unknown) => {
      if (!host.botUsage || (days !== 1 && days !== 7 && days !== 30) || (bot !== null && !isStr(bot, 256))) throw new Error("Invalid request");
      return host.botUsage(days, bot as string | null);
    });
    handle("xray:firstStart", () => { if (!host.firstStart) throw new Error("This version has no first start of its own."); return host.firstStart(); });
    handle("xray:aiConnect", async (o: unknown) => {
      const { what, id } = (o ?? {}) as { what?: unknown; id?: unknown }, { title, file, args } = connectCommand(what, id);
      const t = terms.open({ title, agent: null, folder: homedir(), file, args });
      void (async () => { // a new service brings new models, and with them a choice of its own in Build
        const ids = async (fresh: boolean) => (await openCodeModels(fresh)).map((m) => m.id).join("\n"), before = await ids(false); while (terms.get(t)?.exit === null) await new Promise((r) => setTimeout(r, 1500));
        const now = await ids(true); toWin("xray:aiChanged");
        if (what === "service" && now === before) { await new Promise((r) => setTimeout(r, 5000)); if (await ids(true) !== now) toWin("xray:aiChanged"); } // OpenCode may need a moment for a new key
      })().catch(() => {});
      return t;
    });
    // ---------------------------------------------------------------- second sign-ins of the AI apps
    handle("xray:aiProfiles", async (fresh: unknown) => ({ list: await profiles!.rows(fresh === true), hidden: profiles!.hidden }));
    const openSignIn = (agent: unknown, name: unknown) => {
      const { env, ...o } = profiles!.signIn(agent, name), variable = PROFILE_VARIABLE[agent as ProfileApp];
      const t = terms.open({ ...o, agent: null, folder: homedir(), env: { [variable]: env[variable] }, clear: PROFILE_CLEAR[agent as ProfileApp] });
      void (async () => { while (terms.get(t)?.exit === null) await new Promise((r) => setTimeout(r, 1500)); await profiles?.rows(true); toWin("xray:aiChanged"); })().catch(() => {});
      return t;
    };
    handle("xray:aiProfile", async (o: unknown) => {
      const { what, agent, name } = (o ?? {}) as { what?: unknown; agent?: unknown; name?: unknown };
      if (what === "add") { const p = await profiles!.add(agent, name); return openSignIn(p.agent, p.name); }
      if (what === "signin") return openSignIn(agent, name);
      if (what === "all") { await profiles!.all(); return null; }
      if (what !== "forget") throw new Error("Invalid request");
      if (terms.list().some((t) => t.plan && t.exit === null && [t.plan.lead, ...t.plan.workers].some((w) => w.agent === agent && w.profile === name))) throw new Error("A build uses that profile. Stop it or take the profile out first.");
      await profiles!.forget(agent, name); return null;
    });
    handle("xray:aiUpdate", async (id: unknown) => {
      if (id !== null && !BUILDERS.includes(id as never)) throw new Error("Invalid agent");
      if (starting.size || terms.list().some((t) => t.plan && t.exit === null)) throw new Error("Something is being built. Update the apps when it is finished.");
      const changed = await updateAiApps((id as Builder | null) ?? undefined); await openCodeModels(true); toWin("xray:aiChanged"); return changed;
    });
    handle("xray:aiKeepNew", (on: unknown) => { if (!isBool(on)) throw new Error("Invalid setting"); service.saveSettings({ aiKeepNew: on }); pushStatus(); if (on) void keepNew(); });
    /** Never while something builds: an app that changes under a running lead can end it. */
    const keepNew = async () => { if (stopping || !service.settings.aiKeepNew || !service.settings.firstRunDone || atWork.size || terms.list().some((t) => t.exit === null)) return; const changed = await updateAiApps(undefined, () => !stopping && service.settings.aiKeepNew && !atWork.size && !starting.size && !terms.list().some((t) => t.exit === null)).catch(() => []); if (changed.length) { await openCodeModels(true); toWin("xray:aiChanged"); } };
    aiTimers = [setTimeout(() => void keepNew(), 90_000), setInterval(() => void keepNew(), 6 * 3600_000)];
    handle("xray:buildModels", (a: unknown) => { if (!BUILDERS.includes(a as never)) throw new Error("Invalid agent"); return listModels(a as string, homedir()).then(list => list.filter(m => isModel(m.id) && m.id)); });
    handle("xray:buildPreview", (raw: unknown) => {
      const plan = planIn(raw);
      return brief(plan, { ...parts(), missing: plan.outside ? connectors.selection(plan.folder).missing : [] });
    });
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
    const NAMES: Record<Builder, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
    /** Throws, before anything is changed, when one of the apps in a plan is not there. */
    const ready = (plan: BuildPlan, accounts: string[] = [], missing: Service[] = []) => {
      const own = parts(), { program, args, env = {} } = leadCommand(plan, { ...own, accounts, missing, session: connectors.browserOf(plan.folder) ?? undefined }), found = findProgram(program);
      if (!found) throw new Error(`X-RAY could not find ${NAMES[plan.lead.agent]} on this computer. Install it, sign in once, then try again.`);
      for (const agent of new Set(plan.workers.map(w => w.agent))) if (!findProgram({ "claude-code": "claude", codex: "codex", antigravity: "agy", opencode: "opencode" }[agent])) throw new Error(`${NAMES[agent]} is not installed. Take it off the list.`);
      return { found, args, env };
    };
    const earlierOf = async (plan: BuildPlan) => {
      if (!plan.sessions.length) return [];
      const want = new Set(plan.sessions), found = (await searchSessions(plan.folder)).filter((s) => want.has(s.id));
      if (found.length !== want.size) throw new Error("One of the earlier sessions is not there any more. Choose them again.");
      return found;
    };
    const choices = new BuildChoices(service.dataDir);
    /** The answers of the last time, for the form. "again" forgets what was agreed to, so that it asks once more. */
    handle("xray:buildChoices", (folder: unknown, again: unknown) => {
      if (!isStr(folder)) return null;
      const root = authorizedRoot(folder);
      if (again === true) choices.askAgain(root);
      return choices.get(root);
    });
    /** folders in which a build begins right now */
    const beginning = new Set<string>();
    /** ended builds whose list could not be put back after another start failed */
    const lost = new Set<string>();
    const putBack = (folder: string, undo: () => boolean) => { if (!undo()) for (const t of terms.list()) if (normPath(t.folder) === normPath(folder)) { lost.add(t.id); replaced.add(t.id); terms.set(t.id, { waitUntil: null }); } }; // nor may one that waited go on with the wrong list
    /** This folder belongs to a new build now, so nothing that waited here may start again. Its last words are in the project. */
    const retire = (folder: string, except: string) => { for (const t of terms.list()) if (t.agent && t.id !== except && normPath(t.folder) === normPath(folder)) { replaced.add(t.id); terms.set(t.id, { waitUntil: null }); terms.close(t.id); } };
    const launch = async (wanted: BuildPlan, agreed = false, first = true, /** may it still start? asked at the last moment */ still = () => true): Promise<string | null> => {
      await aiUpdateEnds(); // an app that is just being replaced cannot start
      const open = (x: { agent: Builder; model: string }) => x.agent === "opencode" && !x.model;
      const usual = open(wanted.lead) || wanted.workers.some(open) || wanted.owners?.some(open) ? openCodeUsual(await openCodeModels()) : "";
      const plan: BuildPlan = usual ? { ...wanted, lead: open(wanted.lead) ? { ...wanted.lead, model: usual } : wanted.lead, workers: wanted.workers.map((w) => open(w) ? { ...w, model: usual } : w), ...(wanted.owners ? { owners: wanted.owners.map((w) => open(w) ? { ...w, model: usual } : w) } : {}) } : wanted;
      // another computer has its own accounts: a build with a chosen profile goes there only when the person says so
      const stays = (!plan.machine || plan.machine === "auto") && [plan.lead, ...plan.workers, ...(plan.owners ?? [])].some((w) => w.profile);
      const there = first && !stays ? await machines.choose(plan.machine, plan) : null; // a build that is handed over stays where it is
      const asked = !!plan.machine && plan.machine !== "auto"; // a phone or a schedule sends nothing where the person never agreed to it: then it is built here
      if (there && (!agreed || asked || machines.agreed(there, plan.folder))) return launchAway(plan, there, agreed, still);
      if (first) await free(plan.folder); else { const b = machines.busy(plan.folder); if (b) throw new Error(`This build runs on ${machines.name(b.machine)} now.`); }
      const mine = plan.outside ? await connectors.envFor(plan.folder) : { env: {}, words: [], secrets: [], clear: Connectors.KEYS, missing: [] }, { found, args, env: own } = ready(plan, mine.words, mine.missing);
      terms.room();
      if (terms.busy(plan.folder)) throw new Error("Something is already being built in that folder. Add a task there, or stop it first.");
      const earlier = first ? await earlierOf(plan) : []; // on a hand-over they are in the folder already
      const inside = [...new Set(plan.workers.map(seatName))].join(" and "), leads = seatName(plan.lead);
      if (plan.fullPermissions && !agreed && !parent()) throw new Error("Open X-RAY to confirm full permissions.");
      const asks = plan.fullPermissions || plan.freedom === "edits" || earlier.length > 0;
      if (asks && parent() && !agreed && !choices.allows(plan, earlier.length > 0)) {
        const free = plan.freedom === "edits";
        const { response, checkboxChecked } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", checkboxLabel: "Do not ask again for this project", checkboxChecked: !plan.fullPermissions, buttons: [plan.planFirst ? "Make the plan" : "Start building", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: plan.fullPermissions ? "Start this build with all approvals and sandbox protections off?" : plan.auto ? `Let ${leads} work on its own until the goal is reached?` : free ? `Let ${leads} change files here without asking?` : `Let ${leads} read ${earlier.length} earlier ${earlier.length === 1 ? "session" : "sessions"}?`,
          detail: [plan.folder, plan.fullPermissions ? "Full permissions apply for this build, including handovers. Commands can change files outside this project." : "", plan.auto ? `Nobody is asked anything on the way. It decides, changes files, runs commands and uses the internet, and is started again when it stops early.${plan.workers.length ? ` ${inside} may work for it or take over.` : ""} ${plan.fullPermissions ? "Full permissions stay on" : "The safety checks of each AI app stay on"}${plan.outside ? ". It may also push and deploy this project with the accounts chosen for it" : ", and it does not push or deploy"}. You can stop it at any time.` : free ? `${plan.workers.length ? `It may also start ${inside}.` : "It works alone."}${plan.autoSwitch && plan.workers.length ? " When its limit is used up, one of them takes over by itself with the same permission." : ""}` : "", earlier.length ? `${plan.workers.length ? `It and ${inside}` : "It"} can read what you asked in ${earlier.length === 1 ? "that session" : "those sessions"} and what the AI answered. Passwords and keys that X-RAY recognises are blanked out first.` : ""].filter(Boolean).join("\n\n") });
        if (response !== 0) return null;
        choices.keep(plan, checkboxChecked, earlier.length > 0);
      } else if (first && !agreed && parent()) choices.keep(plan, false);
      liveForBots = false; // a build needs it from now on
      if (service.state === "stopped") { await service.start(); refreshTray(); pushStatus(); }
      if (!still()) throw new Error("This phone may not start builds any more.");
      if (!plan.resume) beside.leave(plan.folder); // terminals from the build before are no part of a new one
      const undo = keepNotes(plan.folder), here = normPath(plan.folder); beginning.add(here); try {
      startProgress(plan.folder, plan.goals.length ? plan.goals : [plan.goal.split(/\n/)[0].slice(0, 200)], plan.tasks, plan, plan.resume, earlierTasks(earlier));
      if (earlier.length) leaveNote(plan.folder, "earlier.md", earlierText(earlier).slice(0, 400_000));
      if (plan.autoSwitch) { limits!.want(); leaveLimits(plan.folder); }
      // Save a checkpoint before the lead starts or takes over, capped at 8 seconds so launch never stalls.
      let cpTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          makeCheckpoint(plan.folder, { label: first ? "Before build" : "Before hand-over" }).catch(() => {}),
          new Promise<void>((done) => { cpTimer = setTimeout(done, 8000); }),
        ]);
      } finally {
        if (cpTimer) clearTimeout(cpTimer);
      }
      const extra = hub.environment(plan);
      const id = terms.open({ title: leads, agent: plan.lead.agent, folder: plan.folder, plan, file: found.file, args: [...found.before, ...args], env: { XRAY_DATA_DIR: service.dataDir, XRAY_CODEX: JSON.stringify(parts().programs.codex ?? ["codex"]), ...own, ...mine.env, ...extra.env }, clear: [...mine.clear, ...(plan.lead.profile && hasProfiles(plan.lead.agent) ? PROFILE_CLEAR[plan.lead.agent] : [])], secrets: [...mine.secrets, ...extra.secrets] });
      if (plan.outside) {
        initialNeeds.set(id, new Set(mine.missing));
        terms.set(id, { needs: mine.missing });
        connectors.changed();
      }
      retire(plan.folder, id);
      return id;
      } catch (e) { putBack(plan.folder, undo); throw e; } finally { beginning.delete(here); } // the build before keeps its own list
    };
    // ---------------------------------------------------------------- other machines
    const machines = away = new Machines({
      dir: service.dataDir, changed: (v) => toWin("xray:machinesNow", v),
      terminal: (o) => terms.open({ agent: null, ...o }),
      works: (id) => { const t = terms.get(id); return !!t && t.exit === null && !stopped.has(id); },
      taken: (b) => {
        const t = b.stands ? terms.get(b.stands) : null, name = machines.name(b.machine);
        notify(`${name} went on with ${basename(b.folder)} while this computer was away.`); toWin("xray:machineTook", { build: b.id, name });
        if (t?.exit === null) { stopped.add(t.id); void endLead(t).catch((e) => notify(`${(e as Error).message} The build runs on ${name} now, so stop it here yourself.`)); }
      },
      ended: (b) => { const name = machines.name(b.machine); notify({ done: `The build of ${basename(b.folder)} on ${name} says that it is finished. Bring the work back under Machines.`, blocked: `The build of ${basename(b.folder)} on ${name} did what it could. The rest needs you.` }[b.phase as string] ?? `The build of ${basename(b.folder)} on ${name} has ended.`); },
    });
    /** What the person agrees to before their project goes to another machine. */
    const sendsThere = (name: string) => `The project goes to ${name} over ssh, with its whole Git history, the changes that are not committed yet and the notes of the build. A key that was ever committed goes along as well. Branches of helpers that are not merged yet stay here. Files that Git ignores, such as .env, stay here. The AI apps there work with the accounts they are signed in to on that machine. X-RAY sends no password and no key, and that build may not push or publish.`;
    /** Asked once for each project and machine, and never by a phone or a schedule. */
    const maySend = async (id: string, folder: string, ask: { message: string; detail: string; yes: string; always?: boolean }): Promise<boolean> => {
      const known = machines.agreed(id, folder); if (known && !ask.always) return true;
      if (!parent()) throw new Error(`Open X-RAY once and allow that this project goes to ${machines.name(id)}.`);
      const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: [ask.yes, "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: ask.message, detail: ask.detail });
      if (response === 0) machines.agree(id, folder); return response === 0;
    };
    /** A build that runs on another machine from its beginning. `agreed`: nobody is at the window to ask. */
    const launchAway = async (plan: BuildPlan, id: string, agreed: boolean, still: () => boolean): Promise<string | null> => {
      const name = machines.name(id), there = { ...plan, machine: id, outside: false, sessions: [] as string[] };
      if (agreed && !machines.agreed(id, plan.folder)) throw new Error(`Start a build of this project on ${name} once in X-RAY. After that it can go there by itself.`);
      if (!agreed && !await maySend(id, plan.folder, { yes: "Start building", always: plan.fullPermissions, message: plan.fullPermissions ? `Start this build on ${name} with all approvals and sandbox protections off?` : `Start this build on ${name}?`, detail: [plan.folder, sendsThere(name), `${plan.auto ? "Nobody is asked anything on the way: it decides, changes files in its copy, runs commands and uses the internet until the goal is reached." : "It asks in its terminal, as here."} It goes on when this computer is closed. You can stop it at any time.`].join("\n\n") })) return null;
      if (!still()) throw new Error("This phone may not start builds any more.");
      await free(plan.folder); await machines.able(id, there);
      const undo = keepNotes(plan.folder), here = normPath(plan.folder); beginning.add(here); try {
      startProgress(plan.folder, plan.goals.length ? plan.goals : [plan.goal.split(/\n/)[0].slice(0, 200)], plan.tasks, there, plan.resume);
      const far = machines.attach((await machines.start(id, there, NAMES[plan.lead.agent])).id);
      retire(plan.folder, far);
      return far;
      } catch (e) { putBack(plan.folder, undo); throw e; } finally { beginning.delete(here); }
    };
    /** One build for one folder, wherever it runs. */
    /** The list and the notes of a folder as they are now, to put them back when a start does not work. */
    const keepNotes = (folder: string) => {
      const dir = join(folder, ".xray"), kept = new Map<string, Buffer | "none" | "unknown">();
      for (const f of ["progress.json", "build.json", "team.md", "earlier.md", "last-terminal.txt", BEFORE]) { const p = join(dir, f); try { kept.set(p, lstatSync(p).isFile() ? readFileSync(p) : "unknown"); } catch (e) { kept.set(p, (e as NodeJS.ErrnoException).code === "ENOENT" ? "none" : "unknown"); } }
      if (kept.get(join(dir, "progress.json")) === "unknown") throw new Error("The list of goals in this folder (.xray/progress.json) cannot be read. Close what is using it, or remove it, and try again."); // it would be lost
      /** false: something could not be put back */
      return () => { let all = true; for (const [p, text] of kept) try { if (text === "none") rmSync(p, { force: true }); else if (text === "unknown") all = false; else writeFileSync(p, text); } catch { all = false; } return all; };
    };
    const free = async (folder: string) => {
      if (terms.busy(folder)) throw new Error("Something is already being built in that folder. Stop it first.");
      const b = machines.busy(folder); if (b) throw new Error(`This project is being built on ${machines.name(b.machine)}. Stop that first, or bring it back under Machines.`);
      for (const w of machines.waits(folder)) { // a copy that still waits could begin beside the new build
        const name = machines.name(w.machine), gone = await machines.cancel(w.id).catch(() => { throw new Error(`${name} stands by for this project and does not answer. Take that build off the list under Machines to build here anyway.`); });
        if (!gone) throw new Error(`${name} has taken over the last build of this project. See Machines.`);
      }
    };
    const running = (id: unknown) => { const t = terms.get(termId(id)); if (!t?.plan || t.exit !== null) throw new Error("That build has ended."); return { ...t, plan: t.plan }; };
    handle("xray:machines", async (action: unknown, input: unknown) => {
      const o = (input ?? {}) as { id?: unknown; machine?: unknown };
      if (action === "standby") { // a copy that takes over when this computer is gone
        const t = running(o.id); if (!isMachineId(o.machine)) throw new Error("Choose a machine.");
        const target = o.machine, name = machines.name(target);
        if (!await maySend(target, t.folder, { yes: "Let it stand by", always: true, message: `Let ${name} take over when this computer is closed?`, detail: `${sendsThere(name)}\n\nThe copy is kept up to date every two minutes. When this computer sleeps, loses its network or X-RAY is closed, ${name} goes on after about four minutes. It then works on its own: it decides, changes files in its copy and runs commands without asking anybody${t.plan.fullPermissions ? ", with full permissions" : ""}, and uses the limits of the accounts there.\n\nWhen you are back, the build here ends and you see the one on ${name}. If only the connection breaks, both may work for a while, each on its own copy.` })) return machines.view();
        return alone(t.folder, async () => {
          const now = running(t.id), old = machines.standing(now.id);
          if (old && !await machines.cancel(old.id)) throw new Error("A machine has taken over already.");
          await machines.start(target, now.plan, NAMES[now.plan.lead.agent], now.id); return machines.view();
        });
      }
      if (action === "move") { // it ends here and goes on over there
        const t = running(o.id); if (!isMachineId(o.machine)) throw new Error("Choose a machine.");
        const target = o.machine, name = machines.name(target);
        if (!await maySend(target, t.folder, { yes: "Move it", always: true, message: `Go on with this build on ${name}?`, detail: `${NAMES[t.plan.lead.agent]} stops here, with every worker it started, and goes on there from the same list.${t.plan.fullPermissions ? " Full permissions stay on." : ""}\n\n${sendsThere(name)}` })) return null;
        return alone(t.folder, async () => {
          const now = running(t.id), old = machines.standing(now.id);
          if (old && !await machines.cancel(old.id)) throw new Error("A machine has taken over already.");
          // everything is there before anything stops here
          const b = await machines.start(target, { ...now.plan, resume: true }, NAMES[now.plan.lead.agent], now.id, true);
          stopped.add(now.id); try { await endLead(now); } catch (e) { stopped.delete(now.id); await machines.cancel(b.id).catch(() => {}); throw e; } // it runs on here, and the copy there never begins by itself
          leaveNote(now.folder, "last-terminal.txt", redactString(plainText(terms.text(now.id).text)).slice(-20_000));
          try { await machines.hand(b.id); return machines.attach(b.id); } catch (e) { await machines.cancel(b.id).catch(() => {}); throw new Error(`${(e as Error).message} The build was stopped here. Continue it from the list of builds, or look under Machines.`); }
        });
      }
      if (action === "back") { // its work comes here, and the build goes on in this folder
        const b = machines.found(o.id), name = machines.name(b.machine); if (!parent()) throw new Error("Open X-RAY first.");
        const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: ["Go on here", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: "Go on with this build on this computer?", detail: `It stops on ${name}. Its work comes back as a branch of its own, and the lead here first joins that with what is in ${b.folder}, then goes on with the list and the notes from ${name}.` });
        if (response !== 0) return null;
        const plan = planIn({ ...b.first, folder: b.folder, resume: true, machine: "here", sessions: [] });
        let undo: (() => boolean) | null = null, went: string | null = null;
        try { await alone(plan.folder, async () => {
          ready(plan); if (terms.busy(plan.folder)) throw new Error("Something is already being built in that folder. Stop it first.");
          const other = machines.busy(plan.folder, b.id); if (other) throw new Error(`A newer build of this project runs on ${machines.name(other.machine)}. Stop that first.`);
          if (b.phase === "running") await machines.stop(b.id);
          await machines.refresh(b); const branch = await machines.bring(b.id); undo = keepNotes(plan.folder);
          const old = b.progress ?? startProgress(plan.folder, plan.goals.length ? plan.goals : [plan.goal.split(/\n/)[0].slice(0, 200)], plan.tasks, plan, true), { at: _at, ...p } = old;
          leaveNote(plan.folder, "progress.json", JSON.stringify({ ...p, notes: `${branch ? `This build ran on another machine. Its work is on the branch ${branch}${branch.endsWith("/branches") ? "/..." : ""}: merge that first, and keep what was changed here meanwhile. ` : ""}${p.notes}` }, null, 2)); went = await launch(plan);
        }); } finally { if (!went && undo) putBack(plan.folder, undo); }
        return went; // asked as for every build here: what is agreed there says nothing about this computer
      }
      if (action === "lid") { if (process.platform === "win32") await shell.openExternal("ms-settings:powersleep"); else if (process.platform === "darwin") await shell.openExternal("x-apple.systempreferences:com.apple.Battery-Settings.extension"); return null; }
      if (action === "forget") { // it cannot be reached, so nobody can say whether it still runs
        const b = machines.found(o.id), name = machines.name(b.machine);
        if (b.phase === "running" || b.phase === "standby") {
          if (!parent()) throw new Error("Open X-RAY first.");
          const { response } = await dialog.showMessageBox(owner(), { type: "warning", title: "X-RAY", buttons: ["Take it off the list", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Take this build off the list although ${name} does not answer?`, detail: `It may still run there, or begin when it stands by, and X-RAY can then no longer stop it or bring its work back. Its files stay on ${name} in ~/.xray/builds/${b.id}, and its terminal is the tmux session xray-${b.id}.` });
          if (response !== 0) return machines.view();
        }
      }
      return machines.handle(action, input);
    });
    // a machine may have taken over while this computer slept: the build here must not go on beside it
    const checks: NodeJS.Timeout[] = [], awake = () => { for (const ms of [500, 4000, 15_000]) checks.push(setTimeout(() => void machines.back(), ms)); };
    powerMonitor?.on("resume", awake); unawake = () => { powerMonitor?.removeListener("resume", awake); checks.forEach(clearTimeout); };
    // ---------------------------------------------------------------- Build Manager
    /** A phone gets names, and an id that says nothing about the folder. */
    const phoneProjects = () => {
      return known().map((p) => ({ ...p, id: createHash("sha256").update("project\0" + normPath(p.folder)).digest("hex").slice(0, 16) }));
    };
    /** From one request to builds that run: chooses the projects, asks the person once, and starts a build in each. `phone` says whether the phone that asked may still do that. */
    const manage = async (request: string, chosen: string[], phone?: () => boolean, lead?: Who, helpers: Helper[] = []): Promise<{ started: { id: string; folder: string }[]; failed: { folder: string; why: string }[] } | null> => {
      const all = await projects();
      let room: string | null = null;
      for (const r of roots()) if (!room && existsSync(r) && !await isProject(r)) room = r;
      const planFolder = (folder: string) => { const f = canonicalizePath(folder); if (!all.some((p) => normPath(canonicalizePath(p.folder)) === normPath(f)) || !mayUse(f) || !isRealDirectory(f)) throw new Error("Choose a project from the list."); return f; };
      const here = await accounts(), own = await profiles!.rows(), out = (w: Who) => !!w.profile && (!here.some((x) => x.id === w.agent && x.found) || own.find((p) => p.agent === w.agent && p.name === w.profile)?.signedIn !== true);
      if (lead && out(lead)) throw new Error(`${seatName(lead)} is not signed in. Choose another one.`);
      helpers = helpers.filter((w) => !out(w));
      const used = (a: Builder) => worst(limits!.now, a) ?? 0;
      const ready: Builder[] = BUILDERS.filter((a) => here.some((x) => x.id === a && x.found && (x.signedIn !== false && used(a) < FULL || a === lead?.agent && !!lead.profile))).sort((a, b) => Math.round((used(a) - used(b)) / 25)); // small differences keep the usual order
      if (lead) { if (!ready.includes(lead.agent)) throw new Error(`${NAMES[lead.agent]} is not ready, or its limit is used up. Choose another one.`); if (lead.profile && (worst(limits!.now, lead) ?? 0) >= FULL) throw new Error(`The limit of ${seatName(lead)} is used up. Choose another one.`); }
      let jobs = chosen.map((folder) => ({ folder: planFolder(folder), goal: request, goals: [] as string[] }));
      const fresh = new Set<string>();
      const undo = () => { for (const f of fresh) try { rmdirSync(f); } catch { /* something is in it by now */ } }; // only ever removes a folder that is still empty
      try {
      if (!jobs.length) {
        const free = all.filter((p) => !p.building);
        if (!free.length && !room) throw new Error(all.length ? "Something is already being built in every project." : "Open a folder with your projects first.");
        if (free.length === 1 && !room) jobs = [{ folder: planFolder(free[0].folder), goal: request, goals: [] }];
        else {
          const chooser = ready.find((a): a is "claude-code" | "codex" => a === "claude-code" || a === "codex");
          if (!chooser) throw new Error("Choose the project below. Naming it in the request needs Claude Code or Codex.");
          const reply = await askModel(chooser, chooser === "claude-code" ? "haiku" : "", service.dataDir)(pickPrompt(request, all, !!room), AbortSignal.timeout(120_000));
          jobs = settle(pickAnswer(reply, request, all, !!room), room, (f) => fresh.add(f));
        }
      }
        const plans = plansFor(jobs, [...ready], (f) => choices.get(f).plan?.outside ?? !!connectors.browserOf(f), lead, helpers).map(planIn), leader = (p: BuildPlan) => seatName(p.lead);
        const push = plans.filter((p) => p.outside);
        if (!phone && !plans.every((p) => choices.allows(p))) { const { response, checkboxChecked } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", checkboxLabel: plans.length === 1 ? "Do not ask again for this project" : "Do not ask again for these projects", checkboxChecked: true, buttons: [plans.length === 1 ? "Start building" : `Start ${plans.length} builds`, "Cancel"], defaultId: 0, cancelId: 1, noLink: true,
          message: plans.length === 1 ? `Let ${leader(plans[0])} build this in ${basename(plans[0].folder)} on its own?` : `Let the Build Manager start ${plans.length} builds?`,
          detail: [...plans.map((p) => `${basename(p.folder)}${fresh.has(p.folder) ? " (new)" : ""}, led by ${leader(p)}\n${p.folder}\n${p.goal.length > 200 ? p.goal.slice(0, 200) + "..." : p.goal}`), `Nobody is asked anything on the way: they decide, change files, run commands and use the internet until the goal is reached. Ordinary questions, such as whether a folder is trusted, are answered with yes; passwords, codes and deleting never are. The safety checks of each AI app stay on. ${push.length ? `${push.map((p) => basename(p.folder)).join(", ")} may also be pushed and deployed with the accounts chosen for it.` : "Nothing is pushed or deployed."} You can stop each one at any time.`].join("\n\n") });
        if (response !== 0) return null;
        for (const p of plans) choices.keep(p, checkboxChecked); }
        const started: { id: string; folder: string }[] = [], failed: { folder: string; why: string }[] = [];
        for (const plan of plans) try { const id = await alone(plan.folder, () => launch(plan, true, true, phone)); if (id) started.push({ id, folder: plan.folder }); } catch (e) { failed.push({ folder: plan.folder, why: (e as Error).message }); }
        if (!started.length) throw new Error(failed[0]?.why ?? "The build could not be started.");
        return { started, failed };
      } finally { undo(); }
    };
    const manageIn = (raw: unknown, phone?: () => boolean) => {
      const { request, folders: list, lead, helpers = [] } = (raw ?? {}) as { helpers?: unknown; request?: unknown; folders?: unknown; lead?: { agent?: unknown; model?: unknown; profile?: unknown } };
      const known = (w: any) => w?.profile === undefined || isProfile(w.profile) && hasProfiles(w.agent);
      if (!known(lead) || Array.isArray(helpers) && !helpers.every(known)) throw new Error("Choose the profile again.");
      if (lead !== undefined && (!BUILDERS.includes(lead?.agent as never) || !isModel(lead.model))) throw new Error("Choose who leads.");
      if (!Array.isArray(helpers) || helpers.length > 12 || !helpers.every((w) => BUILDERS.includes(w?.agent) && isModel(w.model))) throw new Error("Choose up to 12 helpers.");
      const team: Helper[] = helpers.map((w): Helper => ({ ...chosenModel(w), job: w.job === "build" || w.job === "check" ? w.job : "any" })).filter((w, i, l) => l.findIndex((x) => sameModel(x, w)) === i);
      if (!isStr(request, 12_000) || !request.trim()) throw new Error("Say what to build.");
      if (list !== undefined && (!Array.isArray(list) || list.length > 6 || !list.every((f) => isStr(f)))) throw new Error("Choose up to six projects.");
      if (managing) throw new Error("The Build Manager is just starting something. Try again in a moment.");
      managing = true;
      return manage(request.trim(), [...new Set((list ?? []) as string[])], phone, lead ? chosenModel(lead as Who) : undefined, team).finally(() => { managing = false; });
    };
    let managing = false;
    handle("xray:recent", () => service.state === "stopped" ? [] : recent);
    handle("xray:projects", () => projects());
    // only a phone that the person allowed to start builds gets here
    service.phoneStart = async (device, { request, projects: ids, agent, model, helpers }) => {
      const offered = phoneProjects(), chosen = ids.map((id) => offered.find((p) => p.id === id)?.folder);
      if (chosen.some((f) => !f)) return { ok: false, message: "That project is not there any more." };
      try {
        const r = await manageIn({ request, folders: chosen, ...(agent ? { lead: { agent, model: model ?? "" } } : {}), ...(helpers ? { helpers } : {}) }, () => service.remoteDevices().some((d) => d.id === device.pk && d.start));
        const names = r?.started.map((s) => basename(s.folder)).join(", ") ?? "";
        const body = `${device.deviceName} started building in ${names}.`;
        toWin("xray:phoneAction", body); notify(body);
        return { ok: true, message: `Building in ${names}.${r?.failed.length ? ` ${r.failed.length} could not be started.` : ""}` };
      } catch (e) { return { ok: false, message: e instanceof Error && !/[\\/]/.test(e.message) ? e.message : "The build could not be started." }; } // no paths to the phone
    };
    /** Several folders opened quickly ask Git once. */
    const gitSeen = new Map<string, { at: number; states: ReturnType<typeof gitStates> }>();
    const phoneGit = (folder: string) => { const old = gitSeen.get(folder); if (old && Date.now() - old.at < 4000) return old.states; const states = gitStates(folder); if (gitSeen.size > 20) gitSeen.clear(); gitSeen.set(folder, { at: Date.now(), states }); return states; };
    // only a phone that the person allowed to use the bots gets here
    // A phone asks to see the terminals. Only a press here gives the right; after a no, it is quiet for a minute.
    const wanting = new Map<string, number>();
    service.wantTerm = (id, name) => {
      const win = parent();
      if (!win || (wanting.get(id) ?? 0) > Date.now()) return false;
      wanting.set(id, Infinity);
      notify(`${name} asks to see the terminals. Allow it in X-RAY.`);
      if (!win.isVisible()) win.showInactive();
      void dialog.showMessageBox(win, { signal: AbortSignal.timeout(120_000), type: "question", title: "X-RAY", buttons: ["Allow", "Not now"], defaultId: 1, cancelId: 1, noLink: true,
        message: `Let ${name} (${id.slice(0, 6)}) see the terminals and write to them?`, detail: "It can then watch Claude and the others work, answer them, and type into every terminal of X-RAY. Only allow your own phone. You can turn it off again under Phone." })
        .then(({ response }) => {
          const phone = service.remoteDevices().find((d) => d.id === id);
          if (phone && !phone.terminal) service.remoteControl(id, response === 0, "terminal"); // a no is sent as well, so that the phone stops waiting
        })
        .catch((e) => console.warn("Phone right:", (e as Error).message))
        .finally(() => wanting.set(id, Date.now() + 60_000));
      return true;
    };
    service.phoneAsk = async (ask, from, still, viewer) => {
      if (isTermAsk(ask.what)) return termPhone.ask(ask as Parameters<typeof termPhone.ask>[0], from, still, viewer);
      if (isDiveAsk(ask.what)) return divePhone.ask(ask as Parameters<typeof divePhone.ask>[0], from, still);
      if (ask.what === "accounts") {
        const apps = (await accounts()).map(a => ({ name: a.id, state: !a.found ? "Not installed" : a.signedIn === true ? "Connected" : a.signedIn === false ? "Signed out" : "Unknown" }));
        const services = connectors.view([]).profiles.map(p => ({ name: p.service, state: p.signedIn === true ? "Connected" : p.signedIn === false ? "Signed out" : "Unknown" }));
        const more = (await profiles!.rows()).map((p) => ({ name: seatName({ agent: p.agent, profile: p.name }), state: p.signedIn === true ? "Connected" : p.signedIn === false ? "Signed out" : "Unknown" }));
        return { accounts: [...apps, ...more, ...services] };
      }
      if (ask.what === "usage") {
        const date = new Date();
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() - ask.days + 1);
        const [u, oc] = await Promise.all([readUsage({ since: date.getTime(), profiles: profiles!.list() }), ocStats(ask.days - 1)]);
        const totals = new Map<string, number>();
        for (const { day, tokens } of u.days) totals.set(day, (totals.get(day) ?? 0) + tokens);
        return { daily: Array.from(totals, ([day, tokens]) => ({ day, tokens })), usage: [...u.models, ...oc].map(({ provider, model, profile, input, cachedInput, cacheWrite, output, requests, cost }) =>
          ({ provider, model: `${phoneText(model).slice(0, 130)}${profile ? ` (${profile})` : ""}`, input, cachedInput, cacheWrite, output, requests, cost })) };
      }
      if (ask.what === "plans" || ask.what === "savePlan" || ask.what === "removePlan") {
        const offered = phoneProjects();
        let list = await hub.schedules();
        if (ask.what !== "plans") {
          const old = list.find(p => p.id === ask.plan);
          if (ask.plan && (!old || !offered.some(p => p.folder === old.folder))) throw new Error("Plan unavailable.");
          if (ask.what === "removePlan") list = await hub.scheduleRemove(ask.plan);
          else {
            const folder = offered.find(p => p.id === ask.project)?.folder;
            if (!folder || (old && old.folder !== folder) || !mayUse(folder) || !isRealDirectory(folder)) throw new Error("Choose a listed project.");
            list = await hub.scheduleSave({ id: ask.plan, folder, goal: ask.goal ?? old?.goal ?? "", name: ask.name, lead: ask.lead,
              when: planWhen(old?.when, ask.time), on: old?.on ?? true,
              leadModel: old?.lead === ask.lead ? old.leadModel : "", leadProfile: old?.lead === ask.lead ? old.leadProfile : undefined });
          }
        }
        return { plans: list.flatMap(p => {
          const project = offered.find(x => x.folder === p.folder);
          return project ? [{ id: p.id, name: p.name, project: project.id, lead: p.lead, on: p.on,
            ...phoneWhen(p.when) }] : [];
        }) };
      }
      if (ask.what === "builders") {
        const here = (await accounts()).filter((a) => a.found && a.signedIn !== false && BUILDERS.includes(a.id as Builder));
        return { builders: await Promise.all(here.map(async (a) => ({ agent: a.id as Builder, models: shareOut((await listModels(a.id, homedir()).catch(() => [])).filter((m) => m.id && isModel(m.id)), 150).map(({ id, name }) => ({ id, name: phoneText(name).slice(0, 80) })) }))) };
      }
      if (ask.what !== "files" && ask.what !== "file") {
        if (!phoneBots) throw new Error("The bots are not ready yet.");
        const data = await phoneBots.ask(ask);
        data.models?.forEach(m => { m.name = phoneText(m.name); });
        return data;
      }
      const folder = phoneProjects().find((p) => p.id === ask.project)?.folder;
      if (!folder) throw new Error("That project is not there any more.");
      if (ask.what === "file") {
        const { rel, content, truncated, size } = await projectFile(folder, ask.path);
        if (content.includes("\0")) throw new Error("This file has no text to show.");
        return { file: { path: rel, text: hideFields(redactString(content), basename(rel)), cut: truncated, size } };
      }
      const states = new Map(await phoneGit(folder));
      return { entries: projectTree(folder, ask.path).map(({ name, rel, dir }) => { const state = states.get(rel); return { name, path: rel, dir, ...(state === "M" || state === "U" ? { state } : {}) }; }) };
    };
    forBots = {
      projects: () => projects(),
      startBuild: (request, folders) => manageIn({ request, folders }),
      builds: () => terms.list().filter((t) => t.plan).map((t) => {
        const goals = t.progress?.goals ?? [], tasks = t.progress?.tasks ?? [], done = (l: { state: string }[]) => l.filter((x) => x.state === "done").length;
        return { id: t.id, project: basename(t.folder), folder: t.folder, lead: t.title, goal: t.plan!.goal.slice(0, 400), state: t.waitUntil !== null ? "waits for a usage limit" : t.exit !== null ? "ended" : t.asking ? "asks the person something in Build" : "running", now: t.progress?.now ?? "", goals: `${done(goals)} of ${goals.length} done`, tasks: `${done(tasks)} of ${tasks.length} done`, stuck: [...goals, ...tasks].filter((x) => x.state === "blocked").map((x) => `${x.text}${x.note ? ` (${x.note})` : ""}`).slice(0, 5) };
      }),
    };

    setTimeout(() => void hostStatus(), 1500); // what is planned already, before anything changes
    const hub = createHub(service.dataDir, safe, connectors, () => toWin("xray:hubChanged"), handle, planIn,
      plan => alone(plan.folder, () => launch(plan, !plan.fullPermissions)), service.settings.firstRunDone, parent);
    stopHub = hub.stop;
    const guide = setupGuide({ dir: service.dataDir, command: hub.command, sessions: hub.linkedNames, openIn: hub.openIn, mailOf: hub.mailOf, copied: hub.copied,
      signIn: (s, profile, signal, open) => signInAccount(s, { name: hub.linkedNames()[profile] ?? "Browser profile", profile, keep: connectors, run: connectors.tool, signal, open }),
      byHand: hub.byHand, extension: hub.extension, roots: () => [...new Set([...roots(), ...approvedRoots])], vault: connectors,
      install: async (signal) => {
        let s = await hub.hutch();
        if (s.on) s = await hub.install();
        for (const until = Date.now() + 6 * 60_000; s.on && s.state === "installing" && Date.now() < until && !signal.aborted; s = await hub.hutch()) await new Promise((r) => setTimeout(r, 1000));
      }, change: () => toWin("xray:hubChanged"),
      // Development only: a file with other addresses, so that the whole way can be tried without a real account.
      ...(!app.isPackaged && process.env.XRAY_SETUP_FIXTURE ? setupFixture(process.env.XRAY_SETUP_FIXTURE) : {}) });
    const divePhone = phoneDive({
      act: (action, input) => diveAct(action, input), hear: host.hear && ((sound) => host.hear!(sound)), changed: () => service.diveChanged(),
      small: (jpeg) => { const image = nativeImage.createFromBuffer(Buffer.from(jpeg, "base64")); if (image.isEmpty()) return ""; const { width, height } = image.getSize(), most = width > height * 2.2 ? Math.min(1800, Math.round(width / height * 520)) : 900; /* several monitors in one picture */ for (const quality of [62, 45, 30, 18]) { const out = (width > most ? image.resize({ width: most, quality: "good" }) : image).toJPEG(quality).toString("base64"); if (out.length <= 150_000) return out; } return ""; },
    });
    const dive = openDive({ dir: service.dataDir, speaks: () => speaks, seen: (jpeg) => { if (service.divers) divePhone.picture(jpeg); else divePhone.forget(); }, exe: resources ? join(resources, "opendive", "deskdive.exe") : process.env.XRAY_DIVE_EXE ?? resolve(appRoot, "../../opendive/target/release/deskdive.exe"), lock: safe.lock, unlock: safe.open,
      tell: (event) => { divePhone.event(event); host.onDive?.({ event }); },
      change: (state) => { divePhone.state(state); toWin("xray:opendiveEvent", null); host.onDive?.({ state }); },
      // the island opens by itself; the message is for who looks elsewhere
      needsPerson: (text) => { if (Notification.isSupported()) { const n = new Notification({ title: "OpenDive needs you", body: text.slice(0, 200) }); n.on("click", () => host.openDive?.("")); n.show(); } } });
    service.diveLeft = () => divePhone.forget();
    void dive.handle("state", null).then((state) => divePhone.state(state), () => {});
    // who speaks which languages here is asked for in advance, so that the first wish does not wait for it
    const learn = () => host.speech?.("state").then((s) => { speaks = speaking(s.languages ?? [], app.getLocaleCountryCode()); }, () => {}); void learn(); setInterval(learn, 60_000).unref();
    diveAct = async (action, input) => { const state = await dive.handle(action, input); if (action !== "state" && action !== "ahead") { divePhone.state(state); host.onDive?.({ state }); toWin("xray:opendiveEvent", null); } return state; };
    handle("xray:opendive", (action: unknown, input: unknown) => {
      if (action !== "open" && action !== "talk") return diveAct(action, input);
      if (action === "open" && (typeof input !== "string" || input.length > 4000)) throw new Error("Invalid request");
      host.openDive?.(action === "open" ? input as string : "", action === "talk");
      void diveAct("wake", null).catch(() => {});
      return diveAct("state", null);
    });
    stopDive = dive.stop;
    handle("xray:social", (input: unknown) => host.social?.(input));
    handle("xray:setupGuide", (action: unknown, input: unknown) => guide(action, input));
    handle("xray:buildAccounts", async (raw: unknown) => {
      const { folder, service, token, browser, own } = (raw ?? {}) as { folder: string; service?: Service; token?: string; browser?: string; own?: boolean };
      const root = authorizedRoot(folder);
      if (service !== undefined) {
        if (!SERVICES.includes(service)) throw new Error("Unknown service.");
        const before = connectors.picked(root, service), projectBrowser = connectors.browserOf(root);
        const choose = (id: string) => {
          if (connectors.picked(root, service) === before && connectors.browserOf(root) === projectBrowser) connectors.pick(root, service, id);
        };
        if (isStr(token, 4096) && token) {
          const a = await connectors.adopt(service, "Project token", token, false, undefined, true);
          if (!a.checked || !a.profile) throw new Error("Could not verify this token.");
          choose(a.profile);
        } else if (isStr(browser, 50) && browser) {
          await guide("start", { agent: "claude-code", model: "", services: [service], profiles: [browser], way: own === true ? "hand" : "hutch", find: false, mail: true }, () => {
            const p = connectors.view([]).profiles.find(x => x.service === service && x.browser === browser && x.signedIn);
            if (!p) throw new Error("Could not verify this account.");
            choose(p.id);
          });
        } else throw new Error("Choose a profile or paste a token.");
      }
      if (!connectors.view([]).at) await connectors.check();
      return { missing: connectors.selection(root).missing, profiles: connectors.view([]).profiles };
    });
    stopSetup = () => guide("cancel", null);
    const leaveLimits = (folder: string) => { try { leaveNote(folder, "limits.json", JSON.stringify({ checked: new Date(limits!.now.at).toISOString(), limits: limits!.now.list.map((x) => ({ ai: seatName(x), window: x.name, usedPercent: Math.round(x.used), startsAgain: x.resetsAt ? new Date(x.resetsAt).toISOString() : null })) }, null, 2)); } catch { /* the build works without it */ } };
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
      if (!approvedRoots.has(normPath(root)) && !mayUse(root)) return [];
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
      const { id, agent, model, profile } = (o ?? {}) as { id?: unknown; agent?: unknown; model?: unknown; profile?: unknown }, t = terms.get(termId(id));
      if (!t?.plan || (!phone && !parent()) || !BUILDERS.includes(agent as Builder)) throw new Error("That build cannot be continued.");
      if (model !== undefined && (phone || !isModel(model))) throw new Error("Choose a valid model.");
      if (profile !== undefined && (phone || !isProfile(profile) || !hasProfiles(agent as string))) throw new Error("Choose the profile again.");
      const next = agent as Builder, old = t.plan.lead.agent, whom = seatName({ agent: next, profile: phone ? t.plan.workers.find((w) => w.agent === next)?.profile : profile as string | undefined });
      // a phone may only choose among the helpers that the person approved for this build
      if (phone && (t.exit !== null || next === old || !t.plan.workers.some((w) => w.agent === next))) throw new Error("Cannot hand over this build.");
      if (!phone && parent() && t.exit === null) {
        const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: ["Hand over", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: `Let ${whom} carry on?`, detail: `${seatName(t.plan.lead)} stops now, with every worker it started. ${whom} gets the goals, the tasks, the notes and the end of this terminal, and continues with what is left${t.plan.fullPermissions ? ", with all approvals and sandbox protections off" : t.plan.freedom === "edits" ? ", with the same permission to change files" : ""}.` });
        if (response !== 0) return null;
      }
      return handOver(t.id, next, t.exit === null, {}, false, model as string | undefined, false, profile as string | undefined);
    };
    handle("xray:buildHandOver", (o: unknown) => buildHandOver(o, false));
    /** Ends a lead with everything it started. False: it was not wanted any more, and nothing was stopped. */
    const endLead = async (t: ReturnType<typeof terms.list>[number], still = () => {}, unwanted = () => false): Promise<boolean> => {
      const all = await service.pc.list(), me = all.find((p) => p[0] === t.pid);
      if (!me) throw new Error("X-RAY could not see what the old lead started, so nothing was changed. Try again.");
      const tree = [me];
      for (let i = 0; i < tree.length; i++) for (const p of all) if (p[1] === tree[i][0] && p[3] >= tree[i][3] && !tree.includes(p)) tree.push(p);
      still();
      if (unwanted()) return false;
      const r = await service.pc.act("stop", t.pid, me[3]);
      if (r !== "ok" && r !== "partly" && r !== "gone") throw new Error("The old lead could not be stopped, so nobody else was started.");
      terms.kill(t.id);
      for (let i = 0; i < 50 && terms.get(t.id)?.exit === null; i++) await new Promise((r) => setTimeout(r, 100));
      const left = async () => { const now = await service.pc.list(); return !now.length || now.some((p) => tree.some((q) => q[0] === p[0] && q[3] === p[3])); }; // no list means not sure
      for (let i = 0; i < 8 && await left(); i++) await new Promise((r) => setTimeout(r, 500));
      if (terms.get(t.id)?.exit === null || await left()) throw new Error("Something the old lead started is still running, so nobody else was started. Stop it, then continue.");
      return true;
    };
    /** Ends a build's lead with everything it started, leaves its last words for the next one, and starts that one. */
    const handOver = (id: string, next: Builder, agreed = false, change: Partial<BuildPlan> = {}, byItself = false, model?: string, accounts = false, profile?: string) => {
      const t = terms.get(id);
      if (!t?.plan) throw new Error("That build cannot be continued.");
      if (lost.has(id)) throw new Error("The goals of this build could not be put back after another start failed. Start a new build in this folder.");
      const old = t.plan.lead;
      // without a model it was only said which app: then its sign-in is the one that was chosen for this build
      const usual = next === old.agent ? old : t.plan.workers.find(w => w.agent === next), chosen = model ?? usual?.model ?? "", by = model === undefined ? usual?.profile : profile;
      const begun = t.progress?.tasks.some((x) => x.state !== "todo" && !/^E\d/.test(x.id) && !BESIDE.test(x.who)); // work on the agreed plan has started
      const plan = checkPlan({ ...t.plan, resume: true, planFirst: t.plan.planFirst && !begun, ...change, ...switchLead(t.plan, next, chosen, by) });
      return alone(t.folder, async () => {
        const still = () => { if (byItself && (stopped.has(t.id) || paused.has(t.id))) throw new Error("It was stopped."); };
        still(); ready(plan); // nothing is stopped before the next one is known to be there
        if (t.exit === null) {
          if (!await endLead(t, still, () => accounts && !canRefresh(id))) return null;
        }
        try { leaveNote(t.folder, "last-terminal.txt", redactString(plainText(terms.text(t.id).text)).slice(-20_000)); } catch { /* the progress file is enough */ }
        still();
        const now = await launch(plan, agreed, false); if (now) { machines.follow(t.id, now); if (t.name) terms.rename(now, t.name); }
        return now;
      });
    };
    const initialNeeds = new Map<string, Set<Service>>();
    const canRefresh = (id: string) => {
      const t = terms.get(id);
      return !!t && restartForAccounts([...(initialNeeds.get(id) ?? [])], connectors.selection(t.folder),
        t.exit === null && !stopped.has(id) && !paused.has(id) && !stopping, terms.privatePrompt(id));
    };
    const refreshAccounts = () => {
      for (const [id, initial] of initialNeeds) {
        const t = terms.get(id);
        if (!t?.plan) { initialNeeds.delete(id); continue; }
        if (starting.has(normPath(t.folder))) continue;
        const { missing } = connectors.selection(t.folder);
        for (const s of missing) initial.add(s);
        if (missing.join() !== t.needs?.join()) terms.set(id, { needs: missing });
        if (t.exit !== null || !initial.size || missing.length || !canRefresh(id)) continue;
        void handOver(id, t.plan.lead.agent, true, {}, true, t.plan.lead.model, true, t.plan.lead.profile)
          .then(next => { if (next) toWin("xray:switched", { from: t.title, to: t.title, id: next, at: 0 }); })
          .catch(e => notify("Could not continue with the new account. " + (e as Error).message));
      }
    };
    let refreshTimer: ReturnType<typeof setTimeout>;
    connectors.changed = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refreshAccounts, 250);
      toWin("xray:hubChanged");
    };
    /** Switches a running build between working on its own and asking. The lead starts again from the same list. */
    handle("xray:buildAuto", async (o: unknown) => {
      const { id, on } = (o ?? {}) as { id?: unknown; on?: unknown }, t = terms.get(termId(id));
      if (!t?.plan || !isBool(on) || !parent()) throw new Error("That build cannot be continued.");
      // asked before anything is stopped, so that "Cancel" leaves the build as it is
      const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: [on ? "Let it work" : "Ask me again", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: on ? `Let ${seatName(t.plan.lead)} work on its own until the goal is reached?` : `Should ${seatName(t.plan.lead)} ask you again?`, detail: `${t.plan.fullPermissions ? "All approvals and sandbox protections remain off for this build." : on ? "Nobody is asked anything on the way. It decides, changes files, runs commands and uses the internet, and is started again when it stops early. The safety checks of each AI app stay on, and you can stop it at any time." : "It asks before commands that need your permission."}\n\nThe lead starts again now and continues with what is left.` });
      if (response !== 0) return null;
      return handOver(t.id, t.plan.lead.agent, true, { auto: on, planFirst: false, ...(on ? { autoSwitch: true } : {}) });
    });
    /** Builds that work on their own and stopped early: how often they were started again without getting any further. */
    const again = new Map<string, { done: number; times: number; starts: number[] }>(), ended = new Set<string>();
    /** Starts a lead again that ended its turn, or quit, before the goal was reached. */
    const keepGoing = async (t: ReturnType<typeof terms.list>[number]): Promise<void> => {
      if (!t.plan?.auto || !t.progress || ended.has(t.id) || stopped.has(t.id) || paused.has(t.id) || t.waitUntil !== null || t.asking) return;
      const items = [...t.progress.goals, ...t.progress.tasks.filter((x) => !beside.has(t.folder, x.id))], key = normPath(t.folder);
      const tell = (what: "done" | "blocked" | "stuck") => { ended.add(t.id); again.delete(key); toWin("xray:goal", { id: t.id, title: t.title, what }); notify({ done: `${t.title} says the goal is reached in ${basename(t.folder)}.`, blocked: `${t.title} did what it could in ${basename(t.folder)}. The rest needs you.`, stuck: `${t.title} is not getting any further in ${basename(t.folder)}.` }[what]); };
      if (items.length && items.every((x) => x.state === "done")) return tell("done");
      if (items.length && items.every((x) => x.state === "done" || x.state === "blocked")) return tell("blocked");
      if (t.exit === null) {
        // While an app works, its terminal shows a running clock. Silence means that it has ended its turn.
        const quiet = Math.min(terms.silent(t.id), Date.now() - beside.leadWrote(t.folder, t.progress.at));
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
          if (stopped.has(t.id) || paused.has(t.id) || lost.has(t.id)) continue;
          if (t.waitUntil === null && !usedUp(now, plan.lead, t.startedAt)) { await keepGoing(t).catch(() => { failed.set(t.id, Date.now() + 5 * 60_000); }); continue; }
          const items = t.progress ? [...t.progress.goals, ...t.progress.tasks.filter((x) => !beside.has(t.folder, x.id))] : [];
          if (items.length && items.every((x) => x.state === "done")) continue; // nothing is left to do
          const next = nextModel(now, plan.workers.filter(w => !sameModel(w, plan.lead))) ?? (t.waitUntil !== null && (worst(now, plan.lead) ?? (t.waitUntil > 0 && Date.now() > t.waitUntil ? 0 : 100)) < FULL - 3 ? plan.lead : null);
          if (!next) { const at = freeAgain(now, all) || Math.max(0, t.waitUntil ?? 0); if (t.waitUntil === null) toWin("xray:switched", { from: t.title, to: null, id: null, at }); terms.set(t.id, { waitUntil: at }); continue; }
          try { const id = await handOver(t.id, next.agent, true, {}, true, next.model, false, next.profile); toWin("xray:switched", { from: t.title, to: terms.get(id ?? "")?.title ?? null, id, at: 0 }); }
          catch (e) { failed.set(t.id, Date.now() + 5 * 60_000); terms.set(t.id, { waitUntil: lost.has(t.id) ? null : -1 }); toWin("xray:switched", { from: t.title, to: null, id: null, at: 0, problem: (e as Error).message }); }
        }
      } finally { watching = false; }
    };
    const builds = () => terms.list().filter((t) => t.plan?.autoSwitch && (t.exit === null || t.waitUntil !== null));
    limits = new LimitWatch((l) => { toWin("xray:limitsNow", l); buildsChanged(); if (l.checking) return; for (const t of builds()) leaveLimits(t.folder); void watchLeads(); }, () => builds().length > 0 || (service.phoneWatching() && Date.now() - limits!.now.at > 60_000),
      // for trying out hand-overs in a development copy: "codex 99 60" means 99% used, and a new limit in 60 seconds
      !app.isPackaged && process.env.XRAY_FAKE_LIMITS ? () => readFileSync(process.env.XRAY_FAKE_LIMITS!, "utf8").trim().split("\n").map((l) => l.split(" ")).map(([agent, used, reset]) => ({ agent: agent as Builder, name: "5 hours", used: Number(used), resetsAt: Number(reset) * 1000, seenAt: Date.now() })).map((x) => ({ ...x, ...seatFrom(x.agent) })) : undefined, () => profiles?.list() ?? []);
    resetCheck = setInterval(() => { refreshAccounts(); void watchLeads(); }, 15_000);
    resetCheck.unref();
    let shellAllowed = false;
    /** A plain terminal is asked about once each time X-RAY is opened. */
    const mayShell = async () => {
      if (!shellAllowed) {
        const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: ["Open it", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: "Open a terminal inside X-RAY?", detail: "Commands you type there run with your own rights, as in any other terminal. X-RAY asks this once each time it is opened." });
        if (response !== 0) return false;
        shellAllowed = true;
      }
      return true;
    };
    const plainShell = () => ({ title: "Terminal", agent: null, ...(process.platform === "win32" ? { file: join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe"), args: ["-NoLogo"] } : { file: "/bin/zsh", args: ["-l"] }), env: { XRAY_DATA_DIR: service.dataDir } });
    handle("xray:termShell", async (folder: unknown) => {
      if (!isStr(folder) || !parent()) throw new Error("Choose a folder.");
      return await mayShell() ? terms.open({ ...plainShell(), folder: authorizedRoot(folder) }) : null;
    });
    /** Another terminal beside a build that runs, plain or with an AI in it. It gets a task of its own in the list of that build. */
    handle("xray:termBeside", async (o: unknown) => {
      const { id, text, who } = (o ?? {}) as { id?: unknown; text?: unknown; who?: { agent?: unknown; model?: unknown; profile?: unknown } | null };
      const build = () => { const t = terms.get(termId(id)); if (!t?.plan || t.exit !== null) throw new Error("That build has ended."); return { t, plan: t.plan }; };
      if (!parent() || typeof text !== "string" || text.length > 400) throw new Error("Invalid request");
      if (who && (!BUILDERS.includes(who.agent as never) || !isModel(who.model) || who.profile !== undefined && !(isProfile(who.profile) && hasProfiles(who.agent as string)))) throw new Error("Choose who works there.");
      build(); terms.room();
      const job = text.replace(/[\0-\x1f\x7f]+/g, " ").trim(), usual = who?.agent === "opencode" && !who.model ? openCodeUsual(await openCodeModels()) : "";
      if (!who && !await mayShell()) return null;
      const { t, plan } = build(), seat = who ? chosenModel({ agent: who.agent as Builder, model: (who.model as string) || usual, profile: who.profile as string | undefined }) : null; // it may have ended while the question was open
      const item = beside.task(t.folder, seat ? seatName(seat) : "Terminal", job);
      let made: string;
      if (!seat) made = terms.open({ ...plainShell(), folder: t.folder, beside: { task: item.id, agent: null }, clear: Connectors.KEYS });
      else {
        const own = parts(), { program, args, env = {} } = sideCommand(plan, seat, item.id, job, { ...own, session: connectors.browserOf(t.folder) ?? undefined }), found = findProgram(program), extra = hub.environment({ ...plan, lead: { ...seat, effort: "" } });
        if (!found) throw new Error(`X-RAY could not find ${NAMES[seat.agent]} on this computer. Install it, sign in once, then try again.`);
        made = terms.open({ title: seatName(seat), agent: null, beside: { task: item.id, agent: seat.agent }, folder: t.folder, file: found.file, args: [...found.before, ...args], env: { XRAY_DATA_DIR: service.dataDir, XRAY_CODEX: JSON.stringify(own.programs.codex ?? ["codex"]), ...env, ...extra.env }, clear: [...Connectors.KEYS, ...(seat.profile && hasProfiles(seat.agent) ? PROFILE_CLEAR[seat.agent] : [])], secrets: extra.secrets });
      }
      beside.follow(made, t.folder, item, !!seat, !!job);
      return made;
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
    const changeItem = (o: unknown, what: "edit" | "move" | "remove") => {
      const { id, kind, from, itemId, text, state } = (o ?? {}) as Record<string, unknown>, t = terms.get(termId(id)), list = what === "move" ? from : kind;
      if (!t?.plan || (list !== "goal" && list !== "task") || !isStr(itemId, 12)) throw new Error("Choose a build item.");
      // When another build begins or works in this folder, the list there is its own already, with the same ids.
      if (lost.has(t.id) || beginning.has(normPath(t.folder)) || (t.exit !== null && (terms.busy(t.folder) || machines.busy(t.folder)))) throw new Error("Another build has begun in this folder.");
      const now = readProgress(t.folder); if (now) terms.accept(t.id, now);
      const gone = [...(now?.goals ?? []), ...(now?.tasks ?? [])].find((x) => x.id === itemId);
      if (what === "remove" && !gone && terms.unask(t.id, itemId)) return; // the lead had not taken it into the list yet
      const progress = what === "move" ? moveItem(t.folder, list, itemId) : what === "remove" ? removeItem(t.folder, list, itemId) : editItem(t.folder, list, itemId, { text: text as string | undefined, state: state as ItemState | undefined });
      if (!progress) throw new Error("Could not update the item. Check the item and the progress file.");
      if (what !== "edit" && list === "task") beside.forget(t.folder, itemId); // the person took it: it does not come back
      terms.set(t.id, { progress });
      if (t.exit !== null) return;
      if (what === "remove" && gone && gone.state !== "done") terms.drop(t.id, gone);
      else terms.tell(t.id, "I updated the goals or tasks. Read .xray/progress.json again before continuing.");
    };
    /** Other helpers for a build that runs, and tasks that the person gives to one model. The lead reads both from the project. */
    handle("xray:buildTeam", async (o: unknown) => {
      const { id, workers, give } = (o ?? {}) as { id?: unknown; workers?: unknown; give?: { tasks?: unknown; agent?: unknown; model?: unknown; profile?: unknown } }, t = terms.get(termId(id));
      if (!t?.plan || t.exit !== null) throw new Error("Choose a running build.");
      const usual = openCodeUsual(await openCodeModels()), named = <T extends { agent: unknown; model: unknown }>(w: T) => w.agent === "opencode" && !w.model ? { ...w, model: usual } : w;
      let team = (Array.isArray(workers) ? workers : t.plan.workers).map(named) as Helper[], tasks: string[] = [], to: Who | null = null;
      if (give) {
        if (!Array.isArray(give.tasks) || !give.tasks.length || give.tasks.length > 60 || !give.tasks.every((x) => isStr(x, 12)) || !BUILDERS.includes(give.agent as never) || !isModel(give.model) || give.profile !== undefined && !(isProfile(give.profile) && hasProfiles(give.agent as string))) throw new Error("Choose tasks and a model.");
        tasks = give.tasks; to = named(chosenModel({ agent: give.agent as Builder, model: give.model, profile: give.profile as string | undefined }));
        if (![t.plan.lead, ...team].some((w) => sameModel(w, to!))) team = [...team, { ...to, job: "any" }];
      }
      team = team.filter((w, i) => team.findIndex((x) => sameModel(x, w)) === i);
      // What the person chose here also counts when the build is continued. A helper that only has a task of its own is not part of that choice.
      const { pool, workers: before } = t.plan, only = (w: Helper) => before.some((x) => sameModel(x, w)) && (pool?.length ? !pool.some((x) => sameModel(named(x), w)) : !!(w.profile || w.model && !(w.agent === "opencode" && w.model === usual)));
      const chosenPool = Array.isArray(workers) && pool ? (workers as Helper[]).filter((w) => !only(named(w))) : pool;
      const plan = checkPlan({ ...t.plan, workers: team, ...(Array.isArray(workers) && !chosenPool?.length ? { pool: undefined, autoTeam: false } : { pool: chosenPool }) });
      ready(plan); // every app is there
      if (terms.get(t.id)?.exit !== null) throw new Error("That build has ended.");
      const now = readProgress(t.folder);
      if (!tasks.every((x) => now?.tasks.some((y) => y.id === x))) throw new Error("One of those tasks is not in the list any more. Choose again."); // before anything is written
      let progress: ReturnType<typeof editItem> = null;
      for (const item of tasks) { progress = editItem(t.folder, "task", item, { who: modelName(to!) }); if (!progress) throw new Error("The progress file could not be changed. Try again."); }
      savePlan(t.folder, plan);
      leaveNote(t.folder, "team.md", teamNote(plan, parts()));
      terms.set(t.id, { plan, ...(progress ? { progress } : {}) });
      if (terms.get(t.id)?.asking) return "later"; // an Enter would answer that question; the lead looks into the file before it gives out work
      terms.tell(t.id, `${to ? `I gave ${tasks.join(", ")} to ${modelName(to)}. ` : "I changed who may help. "}Read .xray/team.md${to ? " and .xray/progress.json" : ""} and go on.`);
      return "typed";
    });
    handle("xray:buildEditItem", (o: unknown) => changeItem(o, "edit"));
    handle("xray:buildMoveItem", (o: unknown) => changeItem(o, "move"));
    handle("xray:buildAdd", (o: unknown) => { const { id, kind, text } = (o ?? {}) as { id?: unknown; kind?: unknown; text?: unknown }; if (kind !== "goal" && kind !== "task") throw new Error("Invalid request"); terms.add(termId(id), kind, words(text)); });
    handle("xray:buildRemoveItem", (o: unknown) => changeItem(o, "remove"));
    if (shellApp) {
      updates = shellApp.updates(pushStatus);
      updates.automatic(service.settings.autoUpdate);
      handle("xray:updateCheck", () => updates!.check());
      handle("xray:updateGet", () => updates!.download());
      handle("xray:updateInstall", async () => { if (await confirmClose("Updating")) { await endTerminals(); shellApp.installing(); updates!.install(); } });
      handle("xray:updateAuto", (on: unknown) => { if (!isBool(on)) throw new Error("Invalid setting"); service.saveSettings({ autoUpdate: on }); updates!.automatic(on); pushStatus(); });
    }
    const termAct = async (o: unknown, phone: boolean) => {
      const { id, what } = (o ?? {}) as { id?: unknown; what?: unknown }, t = terms.get(termId(id));
      if (!t || t.exit !== null || (!phone && !parent()) || (what !== "stop" && what !== "pause" && what !== "resume")) return "gone";
      if (!phone && parent() && what === "stop") {
        const { response } = await dialog.showMessageBox(owner(), { type: "warning", title: "X-RAY", buttons: ["Stop it", "Cancel"], defaultId: 1, cancelId: 1, noLink: true, message: `Stop ${t.name ?? t.title}?`, detail: `It closes at once, with every worker it started. Files it already changed stay as they are.\n\n${t.folder}` });
        if (response !== 0) return "cancelled";
      }
      if (what === "stop") { stopped.add(t.id); machines.release(t.id); }
      const me = (await service.pc.list()).find((p) => p[0] === t.pid);
      const r = me ? await service.pc.act(what, t.pid, me[3]) : "gone";
      if (r === "ok" || r === "partly") { if (what === "pause") paused.add(t.id); if (what === "resume") paused.delete(t.id); }
      if (what === "stop") { replaced.add(t.id); terms.kill(t.id); terms.set(t.id, { waitUntil: null }); }
      buildsChanged();
      return what === "stop" ? "ok" : r;
    };
    handle("xray:termAct", (o: unknown) => termAct(o, false));
    /** The cross on a tab. What still runs is asked about and stopped first. */
    handle("xray:termClose", async (id: unknown) => {
      const t = terms.get(termId(id)); if (!t) return true;
      if (t.exit === null) {
        if (await termAct({ id: t.id, what: "stop" }, false) !== "ok") return false;
        for (let i = 0; i < 50 && terms.get(t.id)?.exit === null; i++) await new Promise((r) => setTimeout(r, 100));
        if (terms.get(t.id)?.exit === null) throw new Error("It has not ended yet. Try again in a moment.");
      } else if (t.waitUntil !== null && parent()) {
        const { response } = await dialog.showMessageBox(owner(), { type: "question", title: "X-RAY", buttons: ["Close it", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, message: `Close ${t.name ?? t.title}?`, detail: "It waits for a limit to end and would then go on by itself. When you close it, it does not. Its list and its files stay, so you can continue it later." });
        if (response !== 0) return false;
      }
      stopped.add(t.id); machines.release(t.id); terms.close(t.id); buildsChanged(); return true;
    });
    handle("xray:termRename", (o: unknown) => { const { id, name } = (o ?? {}) as { id?: unknown; name?: unknown }; if (typeof name !== "string" || name.length > 200) throw new Error("Invalid name"); terms.rename(termId(id), name); });
    /** What a phone changes in the list of a build. The lead is told at once where nothing can be answered by accident. */
    const phoneEdit = async (id: string, edit: Edit, pk: string): Promise<{ ok: boolean; message: string }> => {
      // Asked now and not when it came in: it may have waited behind others, and the right may be gone.
      const phone = service.remoteDevices().find((d) => d.id === pk), name = edit.what === "rename" || edit.what === "close";
      if (!phone?.control || (!name && !phone.start)) return { ok: false, message: "This phone may not do that any more." };
      const t = terms.get(id);
      if (!t?.plan || !service.phoneBuilds().builds.some((b) => b.id === id)) return { ok: false, message: "That build is not on the list any more." };
      // Such a build may do anything on this computer. Only a phone that may as well, with the remote desktop, gives it work.
      if (!name && t.plan.fullPermissions && !phone.screen) return { ok: false, message: "This build has full permissions. Turn on the remote desktop for this phone, or change it on your computer." };
      const runs = t.exit === null, told = `${phone.deviceName} changed the list of ${basename(t.folder)}.`;
      if (edit.what === "rename") { terms.rename(id, edit.text); return { ok: true, message: "Renamed." }; }
      if (edit.what === "close") {
        if (runs) return { ok: false, message: "It still runs. Stop it first." };
        stopped.add(id); machines.release(id); terms.close(id); buildsChanged();
        return { ok: true, message: "Taken off the list." };
      }
      // Words typed into a question would be taken for its answer, and words typed into a message would be sent with it.
      const taken = terms.occupied(id);
      if (taken) return { ok: false, message: taken === "asks" ? "It asks something on your computer. Answer that first." : "Something is being written in its terminal on your computer. Send that first." };
      if (edit.what === "add") { if (!runs) return { ok: false, message: "That build has ended. Start a new one for this." }; terms.add(id, edit.kind, edit.text.trim()); }
      else try {
        changeItem({ id, kind: edit.kind, from: edit.kind, itemId: edit.item, ...(edit.what === "edit" ? { text: edit.text, state: edit.state } : {}) }, edit.what);
      } catch { return { ok: false, message: "The list has just changed. Look again and retry." }; } // never the local error: it can name a path
      toWin("xray:phoneAction", told);
      if (!runs) return { ok: true, message: "Saved." };
      const sent = await terms.press(id), list = edit.what === "remove" ? readProgress(t.folder) : null;
      if (edit.what === "remove" && !list) return { ok: true, message: "Removed, but the list could not be read again. Look whether it is gone." };
      if (list && edit.what === "remove" && (edit.kind === "goal" ? list.goals : list.tasks).some((x) => x.id === edit.item)) return { ok: false, message: "The lead wrote its list at the same moment, so it is still there. Remove it again." };
      return { ok: true, message: sent ? "Saved, and the lead knows." : "Saved. To tell the lead at once, press Enter in its terminal on your computer." };
    };
    /** One change after the other for each build, so that no Enter is pressed for two of them. */
    const lines = new Map<string, Promise<unknown>>();
    service.phoneAct = async (device, action) => {
      if (isEdit(action)) {
        const mine = (lines.get(action.build) ?? Promise.resolve()).then(() => phoneEdit(action.build, action, device.pk));
        const over = mine.catch(() => {}).then(() => { if (lines.get(action.build) === over) lines.delete(action.build); });
        lines.set(action.build, over);
        return mine;
      }
      const id = action.build, t = terms.get(id);
      if (!t?.plan || t.exit !== null || replaced.has(id) || stopped.has(id) ||
          !service.phoneBuilds().builds.some(b => b.id === id)) return { ok: false, message: "Build unavailable." };
      const name = seatName(t.plan.lead), project = basename(t.folder);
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
    handle("xray:usage", async (since: unknown) => { if (typeof since !== "number" || !(since > Date.now() - 40 * 864e5)) throw new Error("Invalid period");
      const days = Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - since) / 864e5)), [u, oc] = await Promise.all([readUsage({ since, profiles: profiles!.list() }), ocStats(days)]);
      const sum = (m: typeof u.models[number]) => m.input + m.cachedInput + m.cacheWrite + m.output;
      return { ...u, models: [...u.models, ...oc].sort((a, b) => sum(b) - sum(a)) };
    });
    let ocLast: { at: number; days: number; list: ReturnType<typeof openCodeUsage> } | null = null;
    const ocStats = async (days: number) => { if (!ocLast || ocLast.days !== days || Date.now() - ocLast.at > 30_000) ocLast = { at: Date.now(), days, list: [...openCodeUsage(await openCodeStats(days)), ...(await Promise.all((profiles?.list() ?? []).filter((p) => p.agent === "opencode").map(async (p) => openCodeUsage(await openCodeStats(days, p.folder)).map((m) => ({ ...m, profile: p.name }))))).flat()] }; return ocLast.list; };
    handle("xray:limits", () => limits!.want());
    handle("xray:runningAgents", async () => agentsIn(await service.pc.list()).filter((a) => a.pid !== process.pid));
    handle("xray:processAct", async (input: unknown) => {
      const o = (input ?? {}) as { what?: unknown; pid?: unknown; start?: unknown };
      const what = (["stop", "pause", "resume", "slow", "normal"] as const).find((w) => w === o.what);
      if (!what || !Number.isSafeInteger(o.pid) || !Number.isSafeInteger(o.start) || !parent()) throw new Error("Invalid request");
      if (what === "stop" || what === "pause") {
        const target = await service.pc.who(o.pid as number, o.start as number);
        if (!target) return "gone";
        const name = target.name.replace(/[\0-\x1f]/g, " ").slice(0, 80);
        const { response } = await dialog.showMessageBox(owner(), {
          type: "warning", title: "X-RAY", buttons: [what === "stop" ? "Stop it" : "Pause it", "Cancel"], defaultId: 1, cancelId: 1, noLink: true,
          message: `${what === "stop" ? "Stop" : "Pause"} ${name}?`, detail: `${what === "stop" ? "It closes at once, with everything it started. Unsaved work in it is lost." : "It freezes, with everything it started, until you press Resume."}\n\n${target.path || `Process ${o.pid}`}`,
        });
        if (response !== 0) return "cancelled";
      }
      if (what !== "slow" && what !== "normal") for (const t of terms.list()) { // a lead stopped or paused from here must stay that way
        const lead = t.pid === o.pid || (await service.pc.list()).some((p) => p[0] === o.pid && p[1] === t.pid && /^(claude|codex|agy|opencode)(\.exe)?$/i.test(p[2]));
        if (lead) { if (what === "stop") { stopped.add(t.id); machines.release(t.id); } else if (what === "pause") paused.add(t.id); else paused.delete(t.id); }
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
      const r = await dialog.showSaveDialog(owner(), { title: "Save X-RAY export", defaultPath: `xray-export-${Date.now()}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
      if (r.canceled || !r.filePath) return null;
      if (extname(r.filePath).toLowerCase() !== `.${ext}`) throw new Error(`export file must end with .${ext}`);
      if (existsSync(r.filePath) && lstatSync(r.filePath).isSymbolicLink()) throw new Error("refusing to overwrite a symlink");
      writeFileSync(r.filePath, o.content, "utf8");
      return r.filePath;
    });
    if (shellApp) handle("xray:setStartup", (on: unknown) => {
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

  await macPath(homedir());
  const service = new XRayService(host.dataDir, hookScript, monitorExe, MONITOR_FILES);
  try {
    const phone = resources ? join(resources, "phone") : resolve(appRoot, "dist-phone");
    if (existsSync(join(phone, "index.html"))) service.phoneDir = phone;
    let pcState = "off";
    service.onPc = (v) => {
      if (v.state !== pcState) { pcState = v.state; pushStatus(); }
    };
    for (const r of service.settings.roots) approvedRoots.add(normPath(canonicalizePath(r)));
    // Told on the computer too, so that a phone nobody meant to connect does not go unnoticed.
    service.onPaired = name => { if (Notification.isSupported()) new Notification({ title: "Phone connected", body: `${name} can use X-RAY and this computer. Change that under Phone.` }).show(); };
    if (service.settings.remoteEnabled) {
      try { await service.remoteEnable(true); }
      catch { console.warn("Remote companion unavailable"); }
    }
    await service.startBridge();
    if (service.settings.browserEnabled) await service.browserEnable(true).catch(() => {}); // the card shows why it failed
    service.onBatch((b) => {
      recent.push(...b.filter((e) => e.kind !== "resource.sample"));
      if (recent.length > 4500) recent = recent.slice(-3000);
      if (!active() && !extras.size) return;
      pendingBatch.push(...b);
      if (pendingBatch.length > 10_000) pendingBatch = pendingBatch.slice(-10_000);
    });
    // batch renderer updates at a controlled cadence (not one IPC message per disk event)
    batchTimer = setInterval(() => {
      if (!pendingBatch.length) return;
      const b = pendingBatch; pendingBatch = [];
      send("xray:events", b);
    }, 200);
    service.startSystemSampling(() => pushStatus());
    registerIpc();
    if (service.settings.firstRunDone && service.settings.captureOnLaunch) await service.start();
    void service.refreshIntegrations();
  } catch (error) {
    await shutdown();
    throw error;
  }

  async function confirmClose(doing: string) {
    if (!terminals?.running) return true;
    const later = terminals.list().filter((t) => t.exit === null && away?.standing(t.id)).length;
    const options: Electron.MessageBoxOptions = { type: "warning", title: "X-RAY", buttons: ["Stop them", "Keep X-RAY open"], defaultId: 1, cancelId: 1, noLink: true, message: "Something is still running in a terminal", detail: `${doing} stops it, with every worker it started.${later ? ` ${later === 1 ? "One build goes" : `${later} builds go`} on by itself on the machine that stands by.` : ""}` };
    const owner = parent();
    const result = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
    return result.response === 0;
  }

  async function endTerminals() {
    const t = terminals;
    if (!t) return;
    t.closing = true; sides?.look(true); // their tasks go back to the list
    if (!t.running) return;
    const all = await service.pc.list().catch(() => []);
    await Promise.all(t.list().filter(x => x.exit === null).map(async x => {
      const p = all.find(q => q[0] === x.pid);
      if (p) await service.pc.act("stop", x.pid, p[3]).catch(() => {});
      t.kill(x.id);
    }));
    for (let i = 0; i < 50 && t.running; i++) await new Promise((r) => setTimeout(r, 100));
  }

  async function shutdown() {
    active()?.removeListener("did-finish-load", sendPage);
    contents = null;
    for (const channel of channels) ipcMain.removeHandler(channel);
    if (batchTimer) clearInterval(batchTimer);
    clearInterval(resetCheck);
    aiTimers.forEach(clearTimeout);
    clearTimeout(botsQuiet);
    sharing?.abort();
    limits?.stop();
    profiles?.stop();
    unawake();
    const later = away?.leaving() ?? [];
    await Promise.allSettled([stopHub(), searcher?.terminate()]);
    await endTerminals();
    await away?.close(later).catch(() => {}); // only now: two builds of one project must not run at once
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, 60_000); });
    const dive = Promise.race([stopDive(), new Promise((r) => setTimeout(r, 2000))]);
    await Promise.allSettled([dive, service.shutdown(), Promise.race([stopSetup(), timeout])]);
    clearTimeout(timer);
  }
  const stop = () => stopping ??= shutdown();
  return {
    service, pushStatus, running: () => !!terminals?.running,
    preload: join(__dirname, "preload.cjs"),
    url: pathToFileURL(join(__dirname, "../dist/index.html")).href + "?embed=1",
    bind, bindMap, openPage, canClose: () => confirmClose("Closing X-RAY"), stop,
    phoneScreen: (next: import("./embed.ts").PhoneScreen) => { service.phoneScreen = next; },
    phoneBots: (next: PhoneBots) => { phoneBots = next; return (bot?: string) => service.botChanged(bot); },
    dive: (action: unknown, input: unknown) => diveAct(action, input),
    bots: { ...forBots!, step: (step: BotStep) => void botStep(step).catch(() => {}) } satisfies BotApi,
  };
}

function setupFixture(file: string): Pick<SetupHost, "recipes" | "mailUrl"> {
  const o = JSON.parse(readFileSync(file, "utf8"));
  return { recipes: { ...RECIPES, ...o.recipes }, mailUrl: () => o.mailUrl };
}
