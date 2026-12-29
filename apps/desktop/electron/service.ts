import { botForPhone } from "./manager.ts";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { makeEvent, newEventId, type XEvent } from "@xray/schema";
import {
  EventStore, Ingestor, FsWatchCollector, ProcessSampler, HookBridge, BrowserLink, FileCorrelator, gitDiffSummary, discoverIntegrations,
  PcMonitor, type PcView, type ImportProvider, isClaudeHookInstalled, type CollectorStatus, type IntegrationCard,
} from "@xray/engine";

import { ALL_RIGHTS, JsonTrustedDeviceStore, RemoteServer, type Answer, type Ask, type Builds, type Right, type Teams } from "@xray/remote";
import { desktopKeys, desktopRoom, lanAddress, RemoteActivity } from "./remote.ts";

export interface Settings {
  firstRunDone: boolean;
  roots: string[];
  providers: string[]; // providers enabled for capture
  retentionDays: number;
  retentionMB: number;
  launchAtLogin: boolean;
  captureOnLaunch: boolean;
  hookProjects: string[];
  remoteEnabled: boolean;
  browserEnabled: boolean;
  autoUpdate: boolean;
  /** keep the AI apps on their newest version */
  aiKeepNew: boolean;
  /** let paired phones connect over the internet too */
  remoteAway: boolean;
}

export const ALLOWED_PROVIDERS = ["claude-code", "codex", "antigravity", "gemini-cli", "opencode", "cursor", "ollama", "lmstudio"] as const;

const DEFAULTS: Settings = {
  firstRunDone: false, roots: [], providers: [...ALLOWED_PROVIDERS],
  retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: true, aiKeepNew: true, remoteAway: false,
};

function sanitizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return { ...DEFAULTS };
  const o = raw as Record<string, unknown>;
  const strArr = (v: unknown, fallback: string[]) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 4096) : fallback;
  const num = (v: unknown, fallback: number, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  const bool = (v: unknown, fallback: boolean) => typeof v === "boolean" ? v : fallback;
  const allowed = new Set<string>(ALLOWED_PROVIDERS);
  return {
    firstRunDone: bool(o.firstRunDone, DEFAULTS.firstRunDone),
    roots: strArr(o.roots, DEFAULTS.roots).slice(0, 20),
    providers: strArr(o.providers, DEFAULTS.providers).filter((p) => allowed.has(p)).slice(0, 20),
    retentionDays: Math.round(num(o.retentionDays, DEFAULTS.retentionDays, 1, 90)),
    retentionMB: Math.round(num(o.retentionMB, DEFAULTS.retentionMB, 10, 10_000)),
    launchAtLogin: bool(o.launchAtLogin, DEFAULTS.launchAtLogin),
    captureOnLaunch: bool(o.captureOnLaunch, DEFAULTS.captureOnLaunch),
    hookProjects: strArr(o.hookProjects, DEFAULTS.hookProjects).slice(0, 20),
    remoteEnabled: bool(o.remoteEnabled, DEFAULTS.remoteEnabled),
    browserEnabled: bool(o.browserEnabled, DEFAULTS.browserEnabled),
    autoUpdate: bool(o.autoUpdate, DEFAULTS.autoUpdate),
    aiKeepNew: bool(o.aiKeepNew, DEFAULTS.aiKeepNew),
    remoteAway: bool(o.remoteAway, DEFAULTS.remoteAway),
  };
}

function isWithinRoot(filePath: string, root: string): boolean {
  const f = process.platform === "win32" ? filePath.toLowerCase() : filePath;
  const r = process.platform === "win32" ? root.toLowerCase() : root;
  if (f === r) return true;
  const prefix = r.endsWith(sep) ? r : r + sep;
  return f.startsWith(prefix);
}

export type CaptureState = "stopped" | "running" | "limited" | "error";

/** Owns collection, storage and batching. Runs in the Electron main process (never in the renderer). */
export class XRayService {
  store: EventStore;
  settings: Settings;
  ingest: Ingestor | null = null;
  fs: FsWatchCollector | null = null;
  sampler: ProcessSampler | null = null;
  bridge: HookBridge;
  browser: BrowserLink;
  pc: PcMonitor;
  onPc?: (v: PcView) => void;
  /** the phone app that this computer hands to phones; unset when it was not built */
  phoneDir?: string;
  correlator = new FileCorrelator();
  state: CaptureState = "stopped";
  private listeners: ((b: XEvent[]) => void)[] = [];
  private gitTimer: ReturnType<typeof setInterval> | null = null;
  private sysTimer: ReturnType<typeof setInterval> | null = null;
  private gpuTimer: ReturnType<typeof setInterval> | null = null;
  private starting = false;
  private lastCpu = os.cpus();
  integrations: IntegrationCard[] = [];
  gpu: { name: string; util: number; memUsed: number; memTotal: number; temp: number | null } | null = null;
  sys = { cpuPct: 0, memUsed: 0, memTotal: os.totalmem(), at: 0 };
  recoveredGaps: string[] = [];

  constructor(public dataDir: string, public hookScript: string, monitorExe = "", monitorFiles?: Record<string, string>) {
    mkdirSync(dataDir, { recursive: true });
    this.settings = this.loadSettings();
    this.store = new EventStore(join(dataDir, "xray.sqlite"));
    // crash/shutdown recovery: close dangling captures and record the gap honestly
    this.recoveredGaps = this.store.recoverUnclosed();
    this.store.applyRetention(this.settings.retentionDays, this.settings.retentionMB * 1024 * 1024);
    this.bridge = new HookBridge(dataDir, (e) => this.ingest?.push(e), this.correlator, "local");
    this.pc = new PcMonitor(monitorExe, (v) => this.onPc?.(v), monitorFiles);
    this.pc.onWrites = (w) => {
      if (!this.sampler || !this.ingest) return;
      for (const [pid, path] of w) {
        if (!this.settings.roots.some((r) => isWithinRoot(path, r))) continue;
        const who = this.sampler.ownerOf(pid);
        if (who) this.correlator.sawWriter(path, who);
      }
    };
    this.browser = new BrowserLink(dataDir, (e) => this.ingest?.push(e), () => !!this.ingest);
  }

  /** Browser extension link. Off until the user turns it on. */
  async browserEnable(enabled: boolean) {
    if (enabled && !this.closing) await this.browser.start(); else this.browser.stop();
    this.saveSettings({ browserEnabled: enabled });
  }

  private link?: RemoteServer;
  phoneAct?: import("@xray/remote").RemoteServerOptions["act"];
  phoneStart?: import("@xray/remote").RemoteServerOptions["start"];
  phoneScreen?: import("./embed.ts").PhoneScreen;
  wantTerm?: (id: string, name: string) => boolean;
  phoneAsk?: (ask: Ask, from: string, still: () => boolean, viewer: string) => Promise<Answer>;
  /** a terminal as the phones see it, and what happens when the last one leaves */
  phoneTerm?: import("@xray/remote").RemoteServerOptions["term"];
  termLeft?: (id: string, viewer: string) => void;
  termChanged(id: string) { this.link?.termChanged(id); }
  /** no phone looks at OpenDive any more */
  diveLeft?: () => void;
  botChanged(bot?: string) { this.link?.botChanged(bot); }
  phoneBuilds: () => Builds = () => ({ builds: [], limits: [] });
  buildsChanged() { this.link?.publishBuilds(); }
  /** Who works on the running builds, sent only when it is not what the phones have already. */
  teamsChanged(teams: () => Teams) { this.link?.publishTeams(teams); }
  phoneWatching() { return this.link?.watched === true; }
  private trust?: JsonTrustedDeviceStore;
  private activity = new RemoteActivity();
  private transition = Promise.resolve();
  private closing = false;
  /** a new phone was connected, with its name */
  onPaired?: (deviceName: string) => void;

  private devices() {
    return this.trust ??= new JsonTrustedDeviceStore(join(this.dataDir, "remote-devices.json"));
  }

  /** OpenDive did something: phones that look at it see it. */
  diveChanged() { this.link?.diveChanged(); }
  get divers() { return this.link?.divers ?? false; }
  screenSink(id: string) { return this.link?.screenSink(id); }

  remoteDevices() {
    return this.devices().list().map(({ pk, deviceName, control, start, bots, screen, dive, terminal }) => ({ id: pk, deviceName, control: control === true, start: start === true, bots: bots === true, screen: screen === true, dive: dive === true, terminal: terminal === true, here: this.link?.here(pk) === true }));
  }

  remoteControl(id: string, allowed: boolean, what: Right = "control") {
    if (this.link) return this.link.setControl(id, allowed, what);
    const device = this.devices().list().find(d => d.pk === id);
    if (!device) throw new Error("Unknown phone");
    this.devices().save({ ...device, [what]: allowed });
  }

  remoteRevoke(id: string) {
    if (this.link) this.link.revoke(id);
    else this.devices().revoke(id);
  }

  private remoteFailed = false;
  remoteOffer() {
    if (!this.link && (this.settings.remoteEnabled || this.remoteFailed)) throw new Error("Remote could not start listening. Check your Wi-Fi connection and whether port 47616 is available, then restart Remote.");
    if (!this.link) throw new Error("Remote is disabled");
    const { qrPayload, webLink, offer } = this.link.createPairingOffer();
    return { qrPayload: webLink ?? qrPayload, expiresAt: offer.expires };
  }

  remoteOfferCancel() { this.link?.cancelOffer(); }

  remoteEnable(enabled: boolean) {
    const next = this.transition.then(async () => {
      if (this.closing) return;
      if (!enabled) {
        await this.stopRemote();
        this.remoteFailed = false;
        this.saveSettings({ remoteEnabled: false });
        return;
      }
      if (this.link) return;
      try {
        const host = lanAddress();
        const server = new RemoteServer({
          builds: () => this.phoneBuilds(),
          screen: (device, request, reply) => {
            if (this.phoneScreen) this.phoneScreen.handle(device, request, reply);
            else void reply({ t: "screen", is: "state", state: "failed", code: "no-runtime" });
          },
          act: async (device, action) => this.phoneAct?.(device, action) ?? { ok: false, message: "Build unavailable." },
          start: async (device, request) => this.phoneStart?.(device, request) ?? { ok: false, message: "Build unavailable." },
          ask: async (device, ask, still, viewer) => { if (!this.phoneAsk) throw new Error("X-RAY is still starting."); return this.phoneAsk(ask, device.pk, still, viewer); },
          wantTerm: (device) => this.wantTerm?.(device.pk, device.deviceName) ?? false,
          diveLeft: () => this.diveLeft?.(),
          term: (id) => this.phoneTerm?.(id) ?? null, termLeft: (id, viewer) => this.termLeft?.(id, viewer),
          host, port: Number(process.env.XRAY_REMOTE_PORT) || 47616, web: this.phoneDir, ...(this.settings.remoteAway ? { room: desktopRoom(this.dataDir), site: "https://x-ray-steel.vercel.app/phone/" } : {}), device: "X-RAY Desktop", keys: desktopKeys(this.dataDir), store: this.devices(),
        });
        // Only who sees this screen can know the code: it is random, works once, for two minutes, and ends with the pairing
        // window. So scanning it is the permission, and the owner chose that a new phone may do everything until a box is unticked.
        server.on("pairRequest", ({ id, deviceName }) => {
          if (this.link !== server) return server.reject(id);
          server.approve(id, ALL_RIGHTS);
          this.onPaired?.(deviceName);
        });
        this.link = server;
        await server.start();
        this.remoteFailed = false;
        if (!this.settings.remoteEnabled) this.saveSettings({ remoteEnabled: true });
      } catch (err) {
        await this.stopRemote();
        this.remoteFailed = true;
        this.settings.remoteEnabled = false;
        throw err;
      }
    });
    this.transition = next.catch(() => {});
    return next;
  }

  /** Turning this on or off starts the link again, so phones reconnect the way that is now allowed. */
  async remoteAwayEnable(on: boolean) {
    this.saveSettings({ remoteAway: on });
    if (!this.settings.remoteEnabled) return;
    await this.remoteEnable(false);
    await this.remoteEnable(true);
  }

  private async stopRemote() {
    const server = this.link;
    this.link = undefined;
    this.activity = new RemoteActivity();
    await server?.stop();
    await this.phoneScreen?.control("stop");
  }

  private settingsPath() { return join(this.dataDir, "settings.json"); }
  loadSettings(): Settings {
    try { return sanitizeSettings(JSON.parse(readFileSync(this.settingsPath(), "utf8").replace(/^\uFEFF/, ""))); } catch { return { ...DEFAULTS }; }
  }
  saveSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    writeFileSync(this.settingsPath(), JSON.stringify(this.settings, null, 2), { mode: 0o600 });
  }

  onBatch(fn: (b: XEvent[]) => void) { this.listeners.push(fn); }

  /** Imports are the only thing X-RAY saves: each one gets its own entry. What is seen live is only ever shown. */
  saveImport(provider: ImportProvider, events: XEvent[]) {
    const ingest = new Ingestor({ roots: [] });
    const saved: XEvent[] = [];
    ingest.onBatch(batch => { for (const event of batch) saved.push(event); });
    const captured_at = new Date().toISOString();
    let count = 0;
    for (const event of events) {
      const event_id = newEventId();
      const resource = event.resource.type === "file"
        ? { ...event.resource, id: "import:" + event.resource.id } : event.resource;
      if (ingest.push({ ...event, resource, captured_at, event_id, source_event_id: "import:" + event_id })) count++;
      if (count && count % 1000 === 0) ingest.flush();
    }
    ingest.flush();
    if (!count) return { count, captureId: null };
    const captureId = this.store.startCapture("Imported · " + provider, "import");
    try {
      return { count: this.store.append(saved, captureId), captureId };
    } finally {
      this.store.endCapture();
    }
  }

  async startBridge() {
    if (this.bridge.status.state !== "running") await this.bridge.start();
  }

  /** Starts the live view. Nothing it sees is written to disk. */
  async start(): Promise<void> {
    if (this.state !== "stopped" || this.starting) return;
    this.starting = true;
    try {
      const roots = this.settings.roots.filter((r) => existsSync(r)).map((r) => resolve(r));
      this.ingest = new Ingestor({ roots, excludeProviders: DEFAULTS.providers.filter((p) => !this.settings.providers.includes(p)) }, { flushMs: 150, maxQueue: 20_000 });
      this.ingest.onBatch((batch) => {
        if (this.link) {
          const shared = batch.map(botForPhone);
          this.link.broadcast(shared);
          for (const notice of this.activity.ingest(shared)) this.link.notify(notice);
        }
        for (const l of this.listeners) l(batch);
      });
      this.ingest.start();
      await this.startBridge();
      this.fs = new FsWatchCollector(roots, (e) => this.ingest?.push(e), this.correlator, (p) => roots.find((r) => isWithinRoot(p, r))?.split(/[\\/]/).pop() ?? null);
      this.fs.start();
      this.sampler = new ProcessSampler((e) => this.ingest?.push(e), "local", 2000, (ip) => this.pc.siteName(ip));
      this.sampler.start();
      const status = (src: string, state: string, detail: string) => this.ingest?.push(makeEvent({ kind: "adapter.status", source: src, resource: { type: "none", id: src, display: src }, operation: { status: state === "error" ? "error" : "observed", detail }, evidence: { classification: "os-observed", confidence: "exact", reason: "X-RAY collector status" } }));
      status("fallback.fs", this.fs.status.state, this.fs.status.detail);
      status("fallback.process", this.sampler.status.state, this.sampler.status.detail);
      status("bridge", this.bridge.status.state, this.bridge.status.detail);
      for (const g of this.recoveredGaps) {
        this.ingest.push(makeEvent({ kind: "capture.gap", source: "xray", resource: { type: "none", id: g, display: "previous capture" }, operation: { status: "error", detail: `previous capture ${g} ended without a clean stop (app closed or crashed); activity after its last event was not recorded` }, evidence: { classification: "os-observed", confidence: "exact", reason: "capture recovery on startup" } }));
      }
      this.recoveredGaps = [];
      // read-only git summaries for authorized roots
      const gitTick = async () => { for (const r of roots) { const e = await gitDiffSummary(r); if (e) this.ingest?.push(e); } };
      void gitTick();
      this.gitTimer = setInterval(gitTick, 15_000);
      this.state = this.fs.status.state === "error" && this.sampler.status.state === "error" ? "error" : "limited";
    } finally {
      this.starting = false;
    }
  }

  stop() {
    if (this.state === "stopped") return;
    this.fs?.stop();
    this.sampler?.stop();
    if (this.gitTimer) { clearInterval(this.gitTimer); this.gitTimer = null; }
    this.ingest?.push(makeEvent({ kind: "adapter.status", source: "xray", resource: { type: "none", id: "capture", display: "capture" }, operation: { status: "observed", detail: "live view stopped by user" }, evidence: { classification: "os-observed", confidence: "exact", reason: "user action" } }));
    this.ingest?.flush();
    this.ingest?.stop();
    this.activity = new RemoteActivity();
    this.ingest = null;
    this.state = "stopped";
  }

  collectors(): CollectorStatus[] {
    const base: CollectorStatus[] = [];
    if (this.fs) base.push(this.fs.status);
    else base.push({ id: "fallback.fs", label: "Workspace file watcher", state: "stopped", detail: "", events: 0, lastEventAt: null, capabilities: [], limitations: [] });
    if (this.sampler) base.push(this.sampler.status);
    else base.push({ id: "fallback.process", label: "AI process & connection sampler", state: "stopped", detail: "", events: 0, lastEventAt: null, capabilities: [], limitations: [] });
    base.push(this.bridge.status, this.browser.status);
    return base;
  }

  async refreshIntegrations() {
    const hook = this.settings.hookProjects.some((p) => isClaudeHookInstalled(join(p, ".claude", "settings.local.json")));
    this.integrations = await discoverIntegrations({ claudeHookInstalled: hook, bridgeRunning: this.bridge.status.state === "running" });
    return this.integrations;
  }

  /** Device-level metrics (not attributed to agents). */
  startSystemSampling(cb: (s: XRayService["sys"], gpu: XRayService["gpu"]) => void) {
    const tick = () => {
      const now = os.cpus();
      let idle = 0, total = 0;
      now.forEach((c, i) => {
        const p = this.lastCpu[i];
        if (!p) return;
        const t = (k: keyof typeof c.times) => c.times[k] - p.times[k];
        const tt = t("user") + t("nice") + t("sys") + t("idle") + t("irq");
        total += tt; idle += t("idle");
      });
      this.lastCpu = now;
      this.sys = { cpuPct: total ? Math.round((1 - idle / total) * 1000) / 10 : 0, memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem(), at: Date.now() };
      this.link?.setStatus({
        collectors: this.collectors().map(c => c.id + ": " + c.state),
        capture: this.state,
        samples: this.activity.samples(),
      });
      cb(this.sys, this.gpu);
    };
    this.sysTimer = setInterval(tick, 2000);
    // NVIDIA GPU via documented nvidia-smi CLI when present; otherwise unavailable (never guessed)
    const gpuTick = () => execFile("nvidia-smi", ["--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"], { timeout: 3000, windowsHide: true }, (err, out) => {
      if (err) { this.gpu = null; return; }
      const parts = String(out).split(/\r?\n/)[0]?.split(",").map((s) => s.trim()) ?? [];
      if (parts.length < 4) { this.gpu = null; return; }
      const [name, utilStr, usedStr, totalStr, tempStr] = parts;
      const util = Number(utilStr), memUsed = Number(usedStr), memTotal = Number(totalStr);
      if (!name || !Number.isFinite(util) || !Number.isFinite(memUsed) || !Number.isFinite(memTotal)) { this.gpu = null; return; }
      const tempNum = tempStr && tempStr !== "[N/A]" ? Number(tempStr) : NaN;
      this.gpu = { name, util, memUsed, memTotal, temp: Number.isFinite(tempNum) ? tempNum : null };
    });
    gpuTick();
    this.gpuTimer = setInterval(gpuTick, 4000);
  }

  stats() {
    return { stored: this.store.count(), ingest: this.ingest?.stats ?? null };
  }

  async shutdown() {
    this.closing = true;
    this.stop();
    this.bridge.stop();
    this.browser.stop();
    this.pc.stop();
    if (this.sysTimer) { clearInterval(this.sysTimer); this.sysTimer = null; }
    if (this.gpuTimer) { clearInterval(this.gpuTimer); this.gpuTimer = null; }
    this.store.close();
    await this.transition;
    await this.stopRemote();
  }
}
