import { watch, existsSync, statSync, type FSWatcher, mkdirSync, writeFileSync, readFileSync, chmodSync, unlinkSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { join, dirname } from "node:path";
import { makeEvent, parseEvent, providerForImage, type Provider, type XEvent } from "@xray/schema";
import { parseClaudeHook, shortPath } from "./adapters.ts";
import { macConnections, macProcesses } from "./mac.ts";

export type Emit = (e: XEvent) => void;

export interface CollectorStatus {
  id: string;
  label: string;
  state: "stopped" | "running" | "limited" | "permission_required" | "error";
  detail: string;
  capabilities: string[];
  limitations: string[];
  events: number;
  lastEventAt: string | null;
}

/**
 * Looks at a file without holding on to it. Electron treats *.asar files as folders and keeps every one it has looked
 * into open until the app closes, which would lock files in the folders X-RAY watches.
 */
export function withoutAsar<T>(look: () => T): T {
  const p = process as NodeJS.Process & { noAsar?: boolean };
  const before = p.noAsar;
  p.noAsar = true;
  try { return look(); } finally { p.noAsar = before; }
}

const IGNORE_DIRS = /(^|[\\/])(node_modules|\.git|\.xray|\.next|dist|build|out|\.turbo|\.cache|__pycache__|\.venv|target|bin|obj)([\\/]|$)/i;

// ============================================================ recent provider-reported file ops (for correlation)

const MUTATING_FILE_KINDS = new Set<XEvent["kind"]>(["file.create", "file.write", "file.rename", "file.delete"]);

/** Match provider mutations against observations on either side of receipt. */
export class FileCorrelator {
  private recent = new Map<string, { e: XEvent; t: number }>();
  private listeners = new Set<Emit>();
  constructor(public windowMs = 3000, readonly maxEntries = 5000) {}
  private commands = new Map<string, { actor: XEvent["actor"]; project: string | null; from: number; to: number }>();

  /** Notes when an agent's shell command runs, because a command can change files without the agent naming them. */
  private noteCommand(e: XEvent) {
    if (!/^(shell|bash|powershell)$/i.test(e.resource.id) || !e.actor.provider || !e.links?.tool_use_id) return;
    const id = `${e.actor.session_id}|${e.links.tool_use_id}`, now = Date.now();
    if (e.kind === "tool.start") this.commands.set(id, { actor: e.actor, project: e.project_id, from: now, to: Infinity });
    else { const c = this.commands.get(id); if (c) c.to = now; }
    for (const [k, c] of this.commands) if (c.to < now - 60_000 || c.from < now - 3600_000 || this.commands.size > 500) this.commands.delete(k);
  }

  /** The only agent whose command was running just now. Null when there was none, or more than one. */
  commandNow(project: string | null = null): XEvent["actor"] | null {
    const now = Date.now(), busy = [...this.commands.values()].filter((c) => c.to > now - 1500 && c.from > now - 1800_000 && (!project || !c.project || c.project === project));
    return busy.length && new Set(busy.map((c) => `${c.actor.provider}|${c.actor.session_id}`)).size === 1 ? busy[0].actor : null;
  }

  /** Windows itself named the program that wrote this file (whole-computer view, as administrator). */
  sawWriter(path: string, actor: XEvent["actor"]) {
    const e = makeEvent({ kind: "file.write", source: "etw", actor, resource: { type: "file", id: path, display: path }, operation: { status: "observed" }, evidence: { classification: "os-observed", confidence: "exact", reason: "Windows named this program as writing the file within the last seconds" } });
    this.put(e);
  }

  onMutation(listener: Emit) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  key(p: string) { return p.replace(/\\/g, "/").toLowerCase(); }
  remember(e: XEvent) {
    if (e.kind === "tool.start" || e.kind === "tool.end" || e.kind === "tool.error") return this.noteCommand(e);
    if (e.resource.type !== "file" || !MUTATING_FILE_KINDS.has(e.kind)) return;
    if (e.evidence.classification !== "provider-reported" || !e.actor.provider || e.actor.provider === "unknown" ||
        e.evidence.confidence === "ambiguous" || e.evidence.confidence === "unknown") return;
    this.put(e);
  }
  private put(e: XEvent) {
    const k = this.key(e.resource.id);
    this.recent.delete(k); // refresh insertion order for recency eviction
    this.recent.set(k, { e, t: Date.now() });
    if (this.recent.size > this.maxEntries) {
      const cutoff = Date.now() - this.windowMs * 4;
      for (const [ek, v] of this.recent) if (v.t < cutoff) this.recent.delete(ek);
      while (this.recent.size > this.maxEntries) {
        const oldest = this.recent.keys().next().value;
        if (oldest === undefined) break;
        this.recent.delete(oldest);
      }
    }
    for (const listener of this.listeners) listener(e);
  }
  match(path: string): XEvent | null {
    const r = this.recent.get(this.key(path));
    if (r && Date.now() - r.t <= this.windowMs) return r.e;
    return null;
  }
}

// ============================================================ filesystem watcher (portable fallback)

export class FsWatchCollector {
  status: CollectorStatus = {
    id: "fallback.fs", label: "Workspace file watcher", state: "stopped", detail: "", events: 0, lastEventAt: null,
    capabilities: ["link.inferred", "file.create", "file.write", "file.rename", "file.delete"],
    limitations: ["Reports changes, not reads", "No process identity — attribution only via provider-event correlation", "Bursts may coalesce into one change"],
  };
  private watchers: FSWatcher[] = [];
  private unmatched = new Map<string, { path: string; at: number; project: string | null }>();
  private unsubscribe?: () => void;
  private debounce = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private roots: string[], private emit: Emit, private correlator?: FileCorrelator, private projectOf?: (p: string) => string | null) {}

  start() {
    this.unsubscribe ??= this.correlator?.onMutation((e) => this.linkEarlierChanges(e));
    for (const root of this.roots) {
      if (!existsSync(root)) continue;
      try {
        const w = watch(root, { recursive: true }, (type, name) => { if (name) this.onChange(root, String(name), type); });
        w.on("error", (err) => { this.status.state = "error"; this.status.detail = String(err.message ?? err); });
        this.watchers.push(w);
      } catch (err) {
        this.status.state = "error";
        this.status.detail = `cannot watch ${shortPath(root)}: ${(err as Error).message}`;
      }
    }
    if (this.watchers.length) { this.status.state = "limited"; this.status.detail = `watching ${this.watchers.length} root(s)`; }
  }

  private linkEarlierChanges(provider: XEvent) {
    const fc = this.correlator!;
    const now = Date.now();
    const key = fc.key(provider.resource.id);
    for (const [id, change] of this.unmatched) {
      const age = now - change.at;
      if (age > fc.windowMs) { this.unmatched.delete(id); continue; }
      if (age < 0 || fc.key(change.path) !== key) continue;
      this.unmatched.delete(id);
      this.publish(makeEvent({
        kind: "link.inferred", source: "fallback.fs", source_version: "fs.watch",
        source_event_id: `watch-link:${id}`, actor: { ...provider.actor }, project_id: change.project,
        resource: { ...provider.resource, id: change.path }, links: { path_from: id },
        operation: { status: "observed", detail: `watcher event ${id} attributed to ${provider.actor.provider} ${provider.event_id}` },
        evidence: provider.source === "etw" ? { classification: "os-observed", confidence: "probable", reason: provider.evidence.reason } : { classification: "inferred", confidence: "probable", reason: `same path reported by provider within ${fc.windowMs} ms` },
      }));
    }
  }

  private publish(e: XEvent) {
    this.status.events++;
    this.status.lastEventAt = e.captured_at;
    this.emit(e);
  }

  private onChange(root: string, rel: string, type: string) {
    if (IGNORE_DIRS.test(rel)) return;
    const full = join(root, rel);
    const k = full.toLowerCase();
    clearTimeout(this.debounce.get(k));
    this.debounce.set(k, setTimeout(() => {
      this.debounce.delete(k);
      let kind: XEvent["kind"] = "file.write";
      let bytes: number | undefined;
      try {
        const st = withoutAsar(() => statSync(full));
        if (st.isDirectory()) return;
        bytes = st.size;
        if (type === "rename") kind = Date.now() - st.birthtimeMs < 1500 ? "file.create" : "file.rename";
      } catch {
        kind = "file.delete";
      }
      const matched = this.correlator?.match(full), busy = matched ? null : this.correlator?.commandNow(this.projectOf?.(full) ?? null);
      const e = makeEvent({
        kind, source: "fallback.fs", source_version: "fs.watch",
        actor: matched ? { ...matched.actor } : busy ? { ...busy } : {},
        project_id: this.projectOf?.(full) ?? null,
        resource: { type: "file", id: full, display: rel.replace(/\\/g, "/") },
        operation: { status: "observed", bytes },
        evidence: matched?.source === "etw" ? { classification: "os-observed", confidence: "probable", reason: matched.evidence.reason }
          : busy ? { classification: "inferred", confidence: "ambiguous", reason: "changed while this agent's command was the only one running; the system did not say who changed it" }
          : matched
          ? { classification: "inferred", confidence: "probable", reason: `watcher change matched ${matched.source} event ${matched.event_id} for same path within 3s` }
          : { classification: "os-observed", confidence: "unknown", reason: "filesystem watcher reports the change but not which process made it" },
      });
      if (!matched && this.correlator) {
        this.unmatched.set(e.event_id, { path: full, at: Date.now(), project: e.project_id });
        if (this.unmatched.size > this.correlator.maxEntries) this.unmatched.delete(this.unmatched.keys().next().value!);
      }
      this.publish(e);
    }, 120));
  }

  stop() {
    for (const w of this.watchers) w.close();
    this.watchers = [];
    for (const t of this.debounce.values()) clearTimeout(t);
    this.debounce.clear();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.unmatched.clear();
    this.status.state = "stopped";
  }
}

// ============================================================ process + TCP sampler (Windows, non-admin)

interface ProcRow { ProcessId: number; ParentProcessId: number; Name: string; t: number }
interface TcpRow { p: number; ra: string; rp: number; lp: number }
interface PerfRow { Id: number; CPU: number | null; WS: number }

const PS_LOOP = `
$ErrorActionPreference='SilentlyContinue'
# Stay on one source for the sampler lifetime so changing visibility cannot imply exits.
$rootsOnly = $false
$first = $true
while ($true) {
  if (!$rootsOnly) {
    $p = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate | ForEach-Object { [pscustomobject]@{ ProcessId=$_.ProcessId; ParentProcessId=$_.ParentProcessId; Name=$_.Name; t=[int64]([datetimeoffset]$_.CreationDate).ToUnixTimeMilliseconds() } }
    if ($first -and !$p) { $rootsOnly = $true }
    $first = $false
  }
  if ($rootsOnly) {
    # Restricted Windows accounts may lack CIM access. No ancestry is inferred.
    $p = Get-Process | ForEach-Object {
      $started = $_.StartTime
      $time = if ($started) { ([datetimeoffset]$started).ToUnixTimeMilliseconds() }
      [pscustomobject]@{ ProcessId=$_.Id; ParentProcessId=-1; Name=($_.ProcessName + '.exe'); t=$time }
    }
  }
  $n = Get-NetTCPConnection -State Established | ForEach-Object { [pscustomobject]@{ p=$_.OwningProcess; ra=$_.RemoteAddress; rp=$_.RemotePort; lp=$_.LocalPort } }
  $f = Get-Process -Name claude,codex,agy,Antigravity,Cursor,ollama,opencode,gemini,'LM Studio' | ForEach-Object { [pscustomobject]@{ Id=$_.Id; CPU=$_.CPU; WS=$_.WorkingSet64 } }
  $line = [pscustomobject]@{ rootsOnly=$rootsOnly; procs=@($p); tcp=@($n); perf=@($f) } | ConvertTo-Json -Compress -Depth 4
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
  $null = [Console]::In.ReadLine()
}`;

export class ProcessSampler {
  status: CollectorStatus = {
    id: "fallback.process", label: "AI process & connection sampler", state: "stopped", detail: "", events: 0, lastEventAt: null,
    capabilities: ["process.start", "process.exit", "network.connect", "network.close", "resource.sample"],
    limitations: ["Sampled every ~2s: short-lived processes/connections may be missed", "Only AI process trees are recorded", "No command lines, no packet contents", "Hostnames not resolved (IP only)"],
  };
  private ps: ChildProcess | null = null;
  private buf = "";
  private known = new Map<string, { pid: number; ppid: number; name: string; provider: Provider; root: boolean; rootKey: string }>();
  private conns = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastCpu = new Map<number, { cpu: number; at: number }>();
  private first = true;

  constructor(private emit: Emit, private device = "local", private intervalMs = 2000, private siteName: (ip: string) => string | null = () => null) {}

  start() {
    if (process.platform === "darwin") {
      let busy = false;
      const look = async () => {
        if (busy) return; // a slow answer must not pile up
        busy = true;
        try {
          const [procs, conns] = await Promise.all([macProcesses(), macConnections()]);
          if (!this.timer) return;
          this.onSnapshot(JSON.stringify({
            procs: procs.map((p) => ({ ProcessId: p.pid, ParentProcessId: p.parent, Name: p.name, t: p.start })), tcp: conns.map((c) => ({ p: c.pid, ra: c.address, rp: c.port, lp: c.local })),
            perf: procs.filter((p) => providerForImage(p.name)).map((p) => ({ Id: p.pid, CPU: p.cpu, WS: p.mem })),
          }));
        } finally { busy = false; }
      };
      this.timer = setInterval(() => void look(), this.intervalMs);
      void look();
      this.status.state = "limited";
      this.status.detail = `sampling every ${this.intervalMs / 1000}s`;
      return;
    }
    if (process.platform !== "win32") { this.status.state = "error"; this.status.detail = "programs can be watched on Windows and macOS only"; return; }
    this.ps = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", PS_LOOP], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    this.ps.stdout!.setEncoding("utf8");
    this.ps.stdout!.on("data", (d: string) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.onSnapshot(line);
      }
    });
    this.ps.on("exit", (code) => { if (this.status.state !== "stopped") { this.status.state = "error"; this.status.detail = `sampler exited (${code})`; } });
    this.timer = setInterval(() => this.ps?.stdin?.write("\n"), this.intervalMs);
    this.status.state = "limited";
    this.status.detail = `sampling every ${this.intervalMs / 1000}s`;
  }

  stop() {
    this.status.state = "stopped";
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.ps?.kill();
    this.ps = null;
  }

  /** Exposed for tests. */
  onSnapshot(line: string) {
    let snap: { rootsOnly?: boolean; procs?: ProcRow[]; tcp?: TcpRow[]; perf?: PerfRow[] } | null;
    try { snap = JSON.parse(line); } catch { return; }
    if (!snap || typeof snap !== "object") return;
    const sourceVersion = snap.rootsOnly ? "get-process" : "cim-poll";
    if (snap.rootsOnly) this.status.detail = "CIM unavailable. Sampling recognized AI executables only, without descendants.";
    const procs = (Array.isArray(snap.procs) ? snap.procs : []).filter(
      (p) => p && typeof p.ProcessId === "number" && typeof p.ParentProcessId === "number" && typeof p.Name === "string" && typeof p.t === "number" && Number.isFinite(p.t),
    );
    const byPid = new Map(procs.map((p) => [p.ProcessId, p]));
    const now = new Date().toISOString();
    // Determine AI trees: roots by image, descendants inherit (with start-time sanity: child must start after parent)
    const owner = new Map<number, { provider: Provider; rootKey: string; root: boolean; rootPid: number }>();
    const noOwner = new Set<number>();
    const resolveOwner = (p: ProcRow, depth = 0): { provider: Provider; rootKey: string; root: boolean; rootPid: number } | null => {
      if (owner.has(p.ProcessId)) return owner.get(p.ProcessId)!;
      if (noOwner.has(p.ProcessId)) return null;
      noOwner.add(p.ProcessId); // also breaks parent cycles; removed below if an owner is found
      const prov = providerForImage(p.Name);
      const parent = depth > 32 ? undefined : byPid.get(p.ParentProcessId);
      const validParent = parent && parent.t <= p.t && parent.ProcessId !== p.ProcessId ? parent : undefined;
      const po = validParent ? resolveOwner(validParent, depth + 1) : null;
      if (prov || po) noOwner.delete(p.ProcessId);
      if (prov) {
        // a same-provider helper spawned inside an existing tree is a descendant, not a new root
        if (po && po.provider === prov) { const o = { ...po, root: false }; owner.set(p.ProcessId, o); return o; }
        const o = { provider: prov, rootKey: `${this.device}:${p.ProcessId}:${p.t}`, root: true, rootPid: p.ProcessId };
        owner.set(p.ProcessId, o);
        return o;
      }
      if (!po) return null;
      const o = { ...po, root: false };
      owner.set(p.ProcessId, o);
      return o;
    };
    const current = new Map<string, { pid: number; ppid: number; name: string; provider: Provider; root: boolean; rootKey: string }>();
    for (const p of procs) {
      const o = resolveOwner(p);
      if (!o) continue;
      const key = `${this.device}:${p.ProcessId}:${p.t}`;
      current.set(key, { pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, provider: o.provider, root: o.root, rootKey: o.rootKey });
    }
    for (const [key, p] of current) {
      if (this.known.has(key)) continue;
      const parent = byPid.get(p.ppid);
      this.emitE(makeEvent({
        kind: "process.start", source: "fallback.process", source_version: sourceVersion, device_id: this.device,
        source_event_id: `proc:${key}:start`,
        occurred_at: this.first ? now : new Date(Number(key.split(":").pop())).toISOString(),
        actor: { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey },
        resource: { type: "process", id: key, display: p.name },
        operation: { status: "observed" },
        evidence: p.root
          ? { classification: "os-observed", confidence: "exact", reason: `executable ${p.name} identifies ${p.provider}${this.first ? " (already running when capture started; earlier history unknown)" : ""}` }
          : { classification: "os-observed", confidence: "probable", reason: `descendant of ${p.provider} process tree (parent ${parent?.Name ?? p.ppid})` },
        links: { pid: p.pid, ppid: snap.rootsOnly ? null : p.ppid, image: p.name, parent_process_key: parent ? `${this.device}:${parent.ProcessId}:${parent.t}` : null },
      }));
    }
    for (const [key, p] of this.known) {
      if (current.has(key)) continue;
      this.emitE(makeEvent({
        kind: "process.exit", source: "fallback.process", source_version: sourceVersion, device_id: this.device, source_event_id: `proc:${key}:exit`,
        actor: { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey },
        resource: { type: "process", id: key, display: p.name }, operation: { status: "observed" },
        evidence: { classification: "os-observed", confidence: "exact", reason: "process no longer present in snapshot (exit time accurate to sampling interval)" },
        links: { pid: p.pid, image: p.name },
      }));
    }
    const prevKnown = this.known;
    this.known = current;
    // TCP
    const pidKey = new Map<number, string>();
    for (const [key, p] of current) pidKey.set(p.pid, key);
    const conns = new Set<string>();
    for (const c of snap.tcp ?? []) {
      const key = pidKey.get(c.p);
      if (!key) continue;
      const id = `${key}|${c.ra}:${c.rp}|${c.lp}`;
      conns.add(id);
      if (this.conns.has(id)) continue;
      const p = current.get(key)!;
      const loop = c.ra === "127.0.0.1" || c.ra === "::1", site = loop ? null : this.siteName(c.ra);
      this.emitE(makeEvent({
        kind: "network.connect", source: "fallback.net", source_version: "tcp-table-poll", device_id: this.device, source_event_id: `net:${id}`,
        actor: { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey },
        resource: { type: "host", id: `${c.ra}:${c.rp}`, display: `${site ?? (c.ra.includes(":") ? `[${c.ra}]` : c.ra)}:${c.rp}${loop ? " (loopback)" : ""}` },
        operation: { status: "observed" },
        evidence: { classification: "os-observed", confidence: p.root ? "exact" : "probable", reason: `established TCP connection owned by pid ${p.pid} (${p.name}); sampled, ${site ? "site name from the lookup this computer made" : "site name not known"}` },
        links: { pid: p.pid, image: p.name, remote_addr: c.ra, remote_port: c.rp, local_port: c.lp },
      }));
    }
    for (const id of this.conns) if (!conns.has(id)) {
      const [key, remote] = id.split("|");
      const p = current.get(key) ?? prevKnown.get(key);
      if (p) this.emitE(makeEvent({ kind: "network.close", source: "fallback.net", source_version: "tcp-table-poll", device_id: this.device, source_event_id: `net:${id}:close:${Date.now()}`, actor: { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey }, resource: { type: "host", id: remote, display: remote }, operation: { status: "observed" }, evidence: { classification: "os-observed", confidence: "exact", reason: "connection absent from TCP table sample" } }));
    }
    this.conns = conns;
    // per-process resource samples for AI root processes (CPU% from CPU-seconds delta / wall delta / cores)
    const nowMs = Date.now();
    const cores = Math.max(1, (globalThis as any).navigator?.hardwareConcurrency ?? Number(process.env.NUMBER_OF_PROCESSORS ?? 1));
    for (const f of snap.perf ?? []) {
      const key = pidKey.get(f.Id);
      if (!key) continue;
      const p = current.get(key)!;
      if (!p.root) continue;
      const prev = this.lastCpu.get(f.Id);
      this.lastCpu.set(f.Id, { cpu: f.CPU ?? 0, at: nowMs });
      if (!prev || f.CPU == null) continue;
      const pct = Math.max(0, ((f.CPU - prev.cpu) / Math.max(0.001, (nowMs - prev.at) / 1000)) * 100 / cores);
      this.emitE(makeEvent({
        kind: "resource.sample", source: "resource", source_version: "get-process", device_id: this.device,
        actor: { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey },
        resource: { type: "metric", id: key, display: p.name },
        operation: { status: "observed", cpu_pct: Math.round(pct * 10) / 10, working_set: f.WS },
        evidence: { classification: "os-observed", confidence: "exact", reason: "Get-Process CPU time delta and working set for this process (children not included)" },
      }));
    }
    this.first = false;
  }

  private emitE(e: XEvent) { this.status.events++; this.status.lastEventAt = e.captured_at; this.emit(e); }

  /** The AI agent that a running program belongs to. */
  ownerOf(pid: number): XEvent["actor"] | null {
    for (const [key, p] of this.known) if (p.pid === pid) return { provider: p.provider, process_key: key, session_id: `os:${p.provider}`, agent_id: p.rootKey, model: null };
    return null;
  }

  /** Process keys currently tracked (for resource sampling). */
  tracked() { return [...this.known.entries()].filter(([, p]) => p.root).map(([k, p]) => ({ key: k, ...p })); }
}

// ============================================================ hook bridge (loopback, token-authenticated)

export interface BridgeInfo { port: number; token: string; pid: number }

export function bridgeConfigPath(appDataDir: string) { return join(appDataDir, "bridge.json"); }

export class HookBridge {
  status: CollectorStatus = {
    id: "bridge", label: "Provider bridge (Claude Code hooks · Codex wrapper)", state: "stopped", detail: "", events: 0, lastEventAt: null,
    capabilities: ["session.*", "tool.*", "file.* (reported)", "plan.reported", "search.reported", "usage.reported"],
    limitations: ["Only sessions with the opt-in hook or launched via xray-codex wrapper are reported", "Prompts, model output and reasoning are never stored"],
  };
  private server: Server | null = null;
  private token = randomBytes(24).toString("hex");
  private hits: number[] = [];
  info: BridgeInfo | null = null;

  constructor(private appDataDir: string, private emit: Emit, private correlator?: FileCorrelator, private device = "local") {}

  async start(): Promise<BridgeInfo> {
    this.server = createServer((req, res) => {
      const deny = (code: number, msg: string) => { res.writeHead(code, { "content-type": "text/plain" }); res.end(msg); };
      if (req.method !== "POST") return deny(405, "method");
      if (req.headers.origin) return deny(403, "browser origins rejected");
      const auth = String(req.headers["x-xray-token"] ?? "");
      const a = Buffer.from(auth), b = Buffer.from(this.token);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return deny(401, "token");
      const now = Date.now();
      this.hits = this.hits.filter((t) => now - t < 1000);
      if (this.hits.length > 500) return deny(429, "rate");
      this.hits.push(now);
      const chunks: Buffer[] = [];
      let bytes = 0;
      let tooBig = false;
      req.on("data", (c: Buffer) => {
        if (tooBig) return;
        bytes += c.length;
        if (bytes > 256 * 1024) {
          tooBig = true;
          deny(413, "payload too large");
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => {
        if (tooBig) return;
        let pathname = "";
        try { pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname; } catch { return deny(400, "bad url"); }
        if (pathname !== "/claude-hook" && pathname !== "/events") return deny(404, "not found");
        const body = Buffer.concat(chunks).toString("utf8");
        try {
          const payload = JSON.parse(body);
          let events: XEvent[] = [];
          if (pathname === "/claude-hook") {
            events = parseClaudeHook(payload, { device_id: this.device });
          } else {
            const rawList = Array.isArray(payload) ? payload : [payload];
            if (rawList.length > 1000) return deny(413, "too many events");
            const validated: XEvent[] = [];
            for (const item of rawList) {
              const r = parseEvent(item);
              if (!r.ok) return deny(400, `invalid event: ${r.error}`);
              validated.push(r.event);
            }
            events = validated;
          }
          for (const e of events) { this.correlator?.remember(e); this.status.events++; this.status.lastEventAt = new Date().toISOString(); this.emit(e); }
          res.writeHead(204); res.end();
        } catch { deny(400, "bad json"); }
      });
    });
    // Some port numbers are refused by every fetch(), which the hook uses. Those lie below 10081, so ask again when we get one.
    for (let i = 0; ; i++) {
      await new Promise<void>((resolve, reject) => { this.server!.once("error", reject); this.server!.listen(0, "127.0.0.1", () => resolve()); });
      const got = this.server!.address();
      if (i > 20 || typeof got !== "object" || !got || got.port > 10080) break;
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    }
    const addr = this.server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    this.info = { port, token: this.token, pid: process.pid };
    mkdirSync(this.appDataDir, { recursive: true });
    const p = bridgeConfigPath(this.appDataDir);
    writeFileSync(p, JSON.stringify(this.info), { mode: 0o600 });
    try { chmodSync(p, 0o600); } catch { /* windows: inherits user-profile ACL */ }
    this.status.state = "running";
    this.status.detail = `listening on 127.0.0.1:${port} (loopback only)`;
    return this.info;
  }

  stop() {
    this.server?.close();
    this.server = null;
    if (this.info) {
      try { unlinkSync(bridgeConfigPath(this.appDataDir)); } catch { /* already removed */ }
      this.info = null;
    }
    this.status.state = "stopped";
  }
}

export function readBridgeInfo(appDataDir: string): BridgeInfo | null {
  try { return JSON.parse(readFileSync(bridgeConfigPath(appDataDir), "utf8")); } catch { return null; }
}

export function ensureDir(p: string) { mkdirSync(dirname(p), { recursive: true }); }
