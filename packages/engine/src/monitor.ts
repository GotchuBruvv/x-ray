import { createServer, type Server, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describeDestination } from "@xray/graph";
import { providerForImage } from "@xray/schema";
import { macAct, macApp, macProcesses, MacSnapshots } from "./mac.ts";

/** One line from native/windows-monitor (Snapshots.cs). Lists are positional to keep a second of a busy computer small. */
export interface Snapshot {
  /** seconds since the last line */
  span?: number;
  t: number; cores: number; cpu: number; memUsed: number; memTotal: number; netIn: number; netOut: number;
  /** pid, parent, program, started (ms), cpu %, memory, bytes read/s, bytes written/s, paused */
  procs: [number, number, string, number, number, number, number, number, 0 | 1][];
  /** pid, full path, title */
  info: [number, string, string][];
  /** pid, protocol, address, port, state, bytes in, bytes out (since the last line, administrator only) */
  conns: [number, "tcp" | "udp", string, number, "open" | "closing" | "moved", number, number][];
  /** address, the name it was looked up for, and the program that asked (0: not known) */
  names: [string, string, number][];
  /** pid, path, bytes read, bytes written (administrator only) */
  files?: [number, string, number, number][];
  /** 1 started / 0 closed, time, pid, parent, program, exit code (administrator only) */
  events?: [0 | 1, number, number, number, string, number][];
  lost?: number;
  /** name, title, state, pid, start type, 1 when it did not come with Windows */
  services?: [string, string, string, number, string, (0 | 1)?][];
}

export interface PcProcess { pid: number; parent: number; start: number; cpu: number; mem: number; paused: boolean }
export interface PcApp {
  key: string; program: string; title: string; path: string; provider: string | null; processes: PcProcess[];
  cpu: number; mem: number; disk: number; netIn: number; netOut: number; totalIn: number; totalOut: number; services: string[];
}
export interface PcSite { app: string; address: string; port: number; udp: boolean; name: string | null; owner: string | null; about: string | null; local: boolean; open: boolean; in: number; out: number; lastAt: number }
export interface PcService { name: string; title: string; state: string; pid: number; mode: string; /** may be changed: it did not come with the system */ added: boolean }
export interface PcFile { app: string; path: string; read: number; written: number; lastAt: number }
export interface PcEvent { at: number; started: boolean; pid: number; program: string; by: string | null; exit: number }
export interface PcView {
  state: "off" | "asking" | "starting" | "on"; admin: boolean; problem: string; since: number; at: number;
  cpu: number; memUsed: number; memTotal: number; netIn: number; netOut: number; lost: number;
  history: { cpu: number; mem: number; netIn: number; netOut: number }[];
  apps: PcApp[]; sites: PcSite[]; services: PcService[]; files: PcFile[]; events: PcEvent[];
}

/** Windows does not tell an ordinary user what its own protected programs are called. */
const WINDOWS: Record<string, string> = {
  "svchost.exe": "Windows services", "system": "Windows itself", "memory compression": "Compressed memory", "registry": "Windows settings store", "secure system": "Windows secure area",
  "msmpeng.exe": "Windows Defender", "nissrv.exe": "Windows Defender network check", "securityhealthservice.exe": "Windows Security", "dwm.exe": "Windows desktop drawing", "csrss.exe": "Windows core", "smss.exe": "Windows session start",
  "wininit.exe": "Windows start-up", "winlogon.exe": "Windows sign-in", "services.exe": "Windows service manager", "lsass.exe": "Windows sign-in security", "fontdrvhost.exe": "Windows fonts",
  "wmiprvse.exe": "Windows system information", "unsecapp.exe": "Windows system information replies", "searchindexer.exe": "Windows search", "spoolsv.exe": "Printing", "audiodg.exe": "Windows sound", "dllhost.exe": "Windows helper", "wudfhost.exe": "Device drivers", "lsaiso.exe": "Windows sign-in protection",
};

const POWERSHELL = join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe");
const MAX_SITES = 4000, MAX_FILES = 4000, MAX_EVENTS = 400, HISTORY = 180;
const plainPath = (p: string) => p.replace(/^\\\\\?\\/, "");

/** Turns the lines of the helper into what the Whole PC page shows. Kept in memory only, and gone when it is switched off. */
export class PcModel {
  view: PcView = blank("starting");
  private info = new Map<number, { path: string; title: string }>();
  private programs = new Map<number, string>();
  private names = new Map<string, Set<string>>(); // address -> every name it was looked up for
  private asked = new Map<string, string>(); // program|address -> the name that program looked up last
  private sites = new Map<string, PcSite>();
  private files = new Map<string, PcFile>();
  private totals = new Map<string, { in: number; out: number }>();

  /** Many sites share an address. A name counts when this program asked for it, or when nobody asked for another one. */
  siteName(address: string, app = "") {
    const own = this.asked.get(`${app}|${address}`), all = this.names.get(address);
    return own ?? (all?.size === 1 ? [...all][0] : null);
  }

  add(s: Snapshot): PcView {
    const v = this.view, span = Math.max(0.05, s.span ?? 1);
    if (!v.since) v.since = s.t;
    const live = new Set(s.procs.map((p) => p[0]));
    for (const pid of this.info.keys()) if (!live.has(pid)) this.info.delete(pid);
    for (const [pid, path, title] of s.info) this.info.set(pid, { path: plainPath(path), title });
    if (s.services) v.services = s.services.map(([name, title, state, pid, mode, added]) => ({ name, title: title || name, state, pid, mode, added: added === 1 })).sort((a, b) => a.title.localeCompare(b.title));
    const hosted = new Map<number, string[]>();
    for (const x of v.services) if (x.pid) hosted.set(x.pid, [...(hosted.get(x.pid) ?? []), x.title]);

    const apps = new Map<string, PcApp>(), appOf = new Map<number, string>();
    for (const [pid, parent, program, start, cpu, mem, read, written, paused] of s.procs) {
      const i = this.info.get(pid), key = (i?.path || program).toLowerCase();
      appOf.set(pid, key);
      this.programs.set(pid, program);
      let a = apps.get(key);
      if (!a) apps.set(key, a = { key, program, title: WINDOWS[program.toLowerCase()] ?? (i?.title || program.replace(/\.exe$/i, "")), path: i?.path ?? "", provider: providerForImage(program), processes: [], cpu: 0, mem: 0, disk: 0, netIn: 0, netOut: 0, totalIn: 0, totalOut: 0, services: [] });
      a.processes.push({ pid, parent, start, cpu, mem, paused: !!paused });
      a.cpu += cpu; a.mem += mem; a.disk += read + written;
      a.services.push(...(hosted.get(pid) ?? []));
    }
    for (const [ip, name, pid] of s.names) {
      const all = this.names.get(ip) ?? new Set<string>();
      this.names.delete(ip); this.names.set(ip, all.add(name));
      const app = appOf.get(pid);
      if (app) { this.asked.delete(`${app}|${ip}`); this.asked.set(`${app}|${ip}`, name); }
    }
    trim(this.names, 20_000); trim(this.asked, 20_000);
    if (this.programs.size > 5000) for (const pid of this.programs.keys()) if (!live.has(pid)) this.programs.delete(pid);

    for (const x of this.sites.values()) x.open = false;
    for (const [pid, proto, address, port, state, bytesIn, bytesOut] of s.conns) {
      const app = appOf.get(pid) ?? (this.programs.get(pid) ?? "a program that has closed").toLowerCase();
      const name = this.siteName(address, app), nameless = `${app}|${proto}|${address}|${port}|`, key = nameless + (name ?? "");
      let x = this.sites.get(key);
      if (!x) {
        // learning the name of a known address renames its row; another site on the same address gets its own
        x = name ? this.sites.get(nameless) : undefined;
        this.sites.delete(nameless);
        const known = name ? describeDestination(name) : null, network = describeDestination(address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`);
        const about = known ?? (name && network && network.basis !== "local" ? { ...network, about: `a site that runs on ${network.owner}` } : network);
        x = { app, address, port, udp: proto === "udp", in: x?.in ?? 0, out: x?.out ?? 0, open: false, lastAt: s.t, name, owner: about?.owner ?? null, about: about?.about ?? null, local: about?.basis === "local" || address === "0.0.0.0" || address === "::" || /^(22[4-9]|23\d|255)\.|^ff/i.test(address) };
      } else this.sites.delete(key);
      this.sites.set(key, x); // most recent last
      x.in += bytesIn; x.out += bytesOut; x.lastAt = s.t; x.open ||= state === "open";
      const a = apps.get(app);
      if (a) { a.netIn += bytesIn / span; a.netOut += bytesOut / span; }
      const t = this.totals.get(app) ?? { in: 0, out: 0 };
      t.in += bytesIn; t.out += bytesOut; this.totals.delete(app); this.totals.set(app, t);
    }
    trim(this.totals, 5000);
    trim(this.sites, MAX_SITES);

    for (const [pid, path, read, written] of s.files ?? []) {
      const app = appOf.get(pid) ?? (this.programs.get(pid) ?? "unknown").toLowerCase(), key = `${app}|${path}`;
      const f = this.files.get(key) ?? { app, path, read: 0, written: 0, lastAt: 0 };
      f.read += read; f.written += written; f.lastAt = s.t;
      this.files.delete(key); this.files.set(key, f);
    }
    trim(this.files, MAX_FILES);
    for (const [started, at, pid, parent, program, exit] of s.events ?? []) {
      v.events.push({ at, started: !!started, pid, program: program || this.programs.get(pid) || "?", by: this.programs.get(parent) ?? null, exit });
      if (started) this.programs.set(pid, program);
    }
    if (v.events.length > MAX_EVENTS) v.events = v.events.slice(-MAX_EVENTS);

    for (const a of apps.values()) { const t = this.totals.get(a.key); if (t) { a.totalIn = t.in; a.totalOut = t.out; } }
    v.apps = [...apps.values()];
    v.sites = [...this.sites.values()].reverse();
    v.files = [...this.files.values()].reverse().slice(0, 300);
    Object.assign(v, { state: "on", at: s.t, cpu: s.cpu, memUsed: s.memUsed, memTotal: s.memTotal, netIn: s.netIn, netOut: s.netOut, lost: s.lost ?? 0 });
    v.history.push({ cpu: s.cpu, mem: s.memTotal ? (s.memUsed / s.memTotal) * 100 : 0, netIn: s.netIn, netOut: s.netOut });
    if (v.history.length > HISTORY) v.history.shift();
    return v;
  }
}

function trim<T>(map: Map<string, T>, max: number) {
  for (const key of map.keys()) { if (map.size <= max) break; map.delete(key); }
}

function blank(state: PcView["state"], problem = ""): PcView {
  return { state, admin: false, problem, since: 0, at: 0, cpu: 0, memUsed: 0, memTotal: 0, netIn: 0, netOut: 0, lost: 0, history: [], apps: [], sites: [], services: [], files: [], events: [] };
}

export interface RunningAgent { provider: string; program: string; pid: number; start: number; mem: number; parts: number; paused: boolean }

/** AI agents among all programs: one entry per agent that was started by something else, with everything it started counted in. */
export function agentsIn(list: [number, number, string, number, number, 0 | 1][]): RunningAgent[] {
  const by = new Map(list.map((p) => [p[0], p])), kids = new Map<number, typeof list>();
  for (const p of list) { const up = by.get(p[1]); if (up && up[3] <= p[3] && up !== p) kids.set(p[1], [...(kids.get(p[1]) ?? []), p]); }
  const out: RunningAgent[] = [];
  for (const p of list) {
    const provider = providerForImage(p[2]);
    if (!provider) continue;
    let up = by.get(p[1]), child = p, inside = false;
    for (let n = 0; up && up[3] <= child[3] && n < 64; n++) { if (providerForImage(up[2]) === provider) { inside = true; break; } child = up; up = by.get(up[1]); }
    if (inside) continue;
    const all = [p];
    for (let i = 0; i < all.length && all.length < 2000; i++) for (const k of kids.get(all[i][0]) ?? []) if (!all.includes(k)) all.push(k);
    out.push({ provider, program: p[2], pid: p[0], start: p[3], mem: all.reduce((n, x) => n + x[4], 0), parts: all.length, paused: p[5] === 1 });
  }
  return out.sort((a, b) => b.start - a.start);
}

/** `id` stands for one exact registration and command. */
export interface Installed { id: string; name: string; publisher: string; version: string; date: string; bytes: number }
export type ProcessAction = "stop" | "pause" | "resume" | "slow" | "normal";

/** Runs the helper and listens to it. With administrator rights, Windows asks the user first, every time. */
export class PcMonitor {
  private server: Server | null = null;
  private socket: Socket | null = null;
  private model: PcModel | null = null;
  private view = blank("off");
  private run = 0;
  /** programs that wrote files in the last second: [pid, path]; administrator only */
  onWrites?: (w: [number, string][]) => void;

  /** `files`: SHA-256 of every file of the helper, built into the app. Checked before asking Windows for more rights. */
  constructor(private exe: string, private onView: (v: PcView) => void, private files?: Record<string, string>) {}

  private untouched() {
    if (!this.files) return true;
    const dir = dirname(this.exe), names = Object.keys(this.files);
    const found = (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((f) => !f.isDirectory()).map((f) => join(f.parentPath, f.name).slice(dir.length + 1).replace(/\\/g, "/"));
    return names.length > 0 && found.length === names.length && names.every((n) => { try { return createHash("sha256").update(readFileSync(join(dir, n))).digest("hex") === this.files![n]; } catch { return false; } });
  }

  current() { return this.view; }
  siteName(address: string) { return this.model?.siteName(address) ?? null; }
  private set(v: PcView) { this.view = v; this.onView(v); }

  async start(admin: boolean): Promise<void> {
    this.stop();
    if (process.platform === "darwin") return this.startMac();
    if (process.platform !== "win32" || !existsSync(this.exe)) return this.set(blank("off", "This part of X-RAY is missing. Install X-RAY again."));
    if (admin && !this.untouched()) return this.set(blank("off", "The helper is not the one this version of X-RAY came with, so it was not given administrator rights. Install X-RAY again."));
    const run = ++this.run, token = randomBytes(24).toString("hex"), name = `xray-${randomBytes(16).toString("hex")}`;
    this.set(blank(admin ? "asking" : "starting"));
    const fail = (why: string) => { if (run === this.run) { this.stop(); this.set(blank("off", why)); } };
    const server = this.server = createServer((s) => this.listen(s, token, run, fail));
    const ready = await new Promise<boolean>((ok) => { server.on("error", () => ok(false)); server.listen(`\\\\.\\pipe\\${name}`, () => ok(true)); });
    if (run !== this.run) return;
    if (!ready) return fail("Could not start the helper.");
    setTimeout(() => { if (run === this.run && !this.socket) fail(admin ? "Windows did not get an answer in time." : "Could not start the helper."); }, admin ? 120_000 : 15_000).unref();
    const args = ["watch", "--pipe", name, "--token", token, "--parent", String(process.pid)];
    if (admin) {
      // The path and arguments travel as data, never as part of the command.
      const p = spawn(POWERSHELL,
        ["-NoProfile", "-NonInteractive", "-Command", "try { Start-Process -FilePath $env:XRAY_EXE -ArgumentList $env:XRAY_ARGS -Verb RunAs -WindowStyle Hidden -ErrorAction Stop } catch { exit 5 }"],
        { windowsHide: true, stdio: "ignore", env: { ...process.env, XRAY_EXE: this.exe, XRAY_ARGS: args.join(" ") } });
      p.on("error", () => fail("Could not ask for administrator rights."));
      p.on("exit", (code) => { if (code) fail("Windows did not get your permission, so nothing was started."); });
    } else {
      const p = spawn(this.exe, args, { windowsHide: true, stdio: "ignore" });
      p.on("error", () => fail("Could not start the helper."));
      p.on("exit", (code) => { if (code) fail("The helper stopped by itself."); });
    }
  }

  private startMac() {
    const run = ++this.run, model = this.model = new PcModel(), from = new MacSnapshots();
    this.set(blank("starting"));
    const look = async () => {
      if (run !== this.run) return;
      const began = Date.now();
      try { const s = await from.take(); if (run === this.run && s.procs.length) this.set(model.add(s)); } catch { /* the next look may work */ }
      if (run === this.run) setTimeout(() => void look(), Math.max(500, 2000 - (Date.now() - began))).unref();
    };
    void look();
  }

  private listen(s: Socket, token: string, run: number, fail: (why: string) => void) {
    const model = new PcModel();
    let rest = "", known = false;
    setTimeout(() => { if (!known) s.destroy(); }, 10_000).unref();
    s.setEncoding("utf8");
    s.on("data", (chunk: string) => {
      rest += chunk;
      if (rest.length > 32 * 1024 * 1024) return void s.destroy();
      for (let i; (i = rest.indexOf("\n")) >= 0; ) {
        const line = rest.slice(0, i);
        rest = rest.slice(i + 1);
        let m: any;
        try { m = JSON.parse(line); } catch { continue; }
        if (!known) {
          const a = Buffer.from(String(m?.token)), b = Buffer.from(token);
          if (run !== this.run || this.socket || a.length !== b.length || !timingSafeEqual(a, b)) return void s.destroy();
          known = true;
          this.socket = s;
          this.model = model;
          model.view.admin = m.admin === true && m.trace === true;
          model.view.problem = m.admin && !m.trace ? "Windows would not open its activity feed, so some details are missing." : "";
        } else if (run === this.run && Array.isArray(m?.procs)) {
          if (this.onWrites && m.files) this.onWrites((m as Snapshot).files!.filter((f) => f[3] > 0).map((f) => [f[0], f[1]]));
          this.set(model.add(m as Snapshot));
        }
      }
    });
    s.on("error", () => {});
    s.on("close", () => { if (s === this.socket) fail("The helper stopped by itself."); });
  }

  /** Closing the pipe is what makes the helper exit, so it also ends if X-RAY crashes. */
  stop() {
    this.run++;
    const s = this.socket;
    this.socket = null;
    s?.destroy();
    this.server?.close();
    this.server = null;
    this.model = null;
    if (this.view.state !== "off") this.set(blank("off"));
  }

  /** Every program, without the cost of a whole snapshot: pid, parent, program, started, memory, paused. */
  async list(): Promise<[number, number, string, number, number, 0 | 1][]> {
    if (process.platform === "darwin") return (await macProcesses()).map((p) => [p.pid, p.parent, p.name, p.start, p.mem, p.paused ? 1 : 0]);
    return new Promise((done) => execFile(this.exe, ["list"], { windowsHide: true, timeout: 15_000, maxBuffer: 16 << 20 }, (err, out) => { try { done(err ? [] : JSON.parse(out)); } catch { done([]); } }));
  }

  /** Name and place of a program, from Windows. Null when it is gone. */
  async who(pid: number, started: number): Promise<{ name: string; path: string } | null> {
    if (process.platform === "darwin") { const p = (await macProcesses()).find((x) => x.pid === pid && x.start === started); return p ? { name: macApp(p.path).title || p.name, path: p.path } : null; }
    return new Promise((done) => execFile(this.exe, ["who", String(pid), String(started)], { windowsHide: true, timeout: 15_000 }, (err, out) => { try { done(err ? null : JSON.parse(out)); } catch { done(null); } }));
  }

  /** Everything that Windows lists as installed and removable. */
  apps(): Promise<Installed[]> {
    return new Promise((done) => execFile(this.exe, ["apps"], { windowsHide: true, timeout: 20_000, maxBuffer: 8 << 20 }, (err, out) => { try { done(err ? [] : JSON.parse(out)); } catch { done([]); } }));
  }
  /** The installed program a file belongs to. Null when X-RAY is not certain. */
  installed(path: string): Promise<Installed | null> {
    return new Promise((done) => execFile(this.exe, ["installed", path], { windowsHide: true, timeout: 15_000 }, (err, out) => { try { done(err ? null : JSON.parse(out)); } catch { done(null); } }));
  }
  /** Starts the program's own uninstaller, which asks its own questions. */
  uninstall(id: string): Promise<"ok" | "unknown" | "cancelled" | "failed"> {
    return new Promise((done) => execFile(this.exe, ["uninstall", id], { windowsHide: true, timeout: 120_000 }, (err, out) => { const r = String(out).trim(); done(!err && /^(ok|unknown|cancelled)$/.test(r) ? r as "ok" : "failed"); }));
  }
  /** Changes one Windows service. Windows asks for administrator rights first. */
  service(what: "stop" | "disable" | "enable" | "delete", name: string): Promise<"ok" | "refused" | "gone" | "denied" | "needed" | "cancelled" | "failed"> {
    if (process.platform !== "win32" || !/^[\w .$@()+{}-]{1,256}$/.test(name) || !this.untouched()) return Promise.resolve("failed");
    return new Promise((done) => {
      const p = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", "try { $p = Start-Process -FilePath $env:XRAY_EXE -ArgumentList $env:XRAY_ARGS -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode } catch { exit 5 }"],
        { windowsHide: true, stdio: "ignore", env: { ...process.env, XRAY_EXE: this.exe, XRAY_ARGS: `service ${what} "${name}"` } });
      p.on("error", () => done("failed"));
      p.on("exit", (code) => done(({ 0: "ok", 5: "cancelled", 10: "refused", 11: "gone", 12: "denied", 14: "needed" } as const)[code as 0] ?? "failed"));
    });
  }

  act(what: ProcessAction, pid: number, started: number): Promise<"ok" | "partly" | "denied" | "refused" | "gone" | "failed"> {
    if (process.platform === "darwin") return macAct(what, pid, started).catch(() => "failed" as const);
    return new Promise((done) => execFile(this.exe, [what, String(pid), String(started), "--keep", String(process.pid)], { windowsHide: true, timeout: 15_000 }, (err, out) => {
      const r = out.trim();
      done(err || !/^(ok|partly|denied|refused|gone)$/.test(r) ? "failed" : r as "ok");
    }));
  }
}
