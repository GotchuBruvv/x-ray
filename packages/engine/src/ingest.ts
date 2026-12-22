import { parseEvent, isSensitivePath, type XEvent } from "@xray/schema";
import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

export interface IngestStats {
  accepted: number;
  rejectedInvalid: number;
  rejectedScope: number;
  dropped: number; // queue overflow
  duplicates: number;
  lastError: string | null;
  lastEventAt: string | null;
}

export interface ScopeConfig {
  roots: string[]; // authorized workspace roots (absolute)
  excludeProviders?: string[];
  /** Only set true in tests/demos; untrusted events cannot opt out of scope by setting source: "fixture". */
  allowFixture?: boolean;
}

/** Resolve symlinks/junctions using the deepest existing ancestor so deleted or new paths are also checked. */
function canonicalPath(p: string): string {
  const abs = resolve(p);
  const missing: string[] = [];
  let cur = abs;
  while (true) {
    try {
      const real = realpathSync.native ? realpathSync.native(cur) : realpathSync(cur);
      return missing.length ? join(real, ...missing.reverse()) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return abs;
      missing.push(basename(cur));
      cur = parent;
    }
  }
}

/** Canonicalize and check a path is inside one of the authorized roots. Rejects relative paths, traversal, and symlink escapes. */
export function inScope(path: string, roots: string[]): boolean {
  if (!path || !roots.length) return false;
  if (!isAbsolute(path)) return false;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(path)) return false;
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const a = norm(canonicalPath(path));
  return roots.some((r) => {
    if (!isAbsolute(r)) return false;
    const root = norm(canonicalPath(r));
    return a === root || a.startsWith(root.endsWith(sep) ? root : root + sep);
  });
}

/**
 * Validates untrusted events, enforces collection scope BEFORE persistence (excluded data is never stored),
 * deduplicates, and batches to subscribers at a controlled cadence with a bounded queue.
 */
export class Ingestor {
  stats: IngestStats = { accepted: 0, rejectedInvalid: 0, rejectedScope: 0, dropped: 0, duplicates: 0, lastError: null, lastEventAt: null };
  private queue: XEvent[] = [];
  private seen = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners: ((batch: XEvent[]) => void)[] = [];

  constructor(public scope: ScopeConfig, private opts: { maxQueue?: number; flushMs?: number } = {}) {}

  onBatch(fn: (batch: XEvent[]) => void) { this.listeners.push(fn); }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), this.opts.flushMs ?? 150);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.flush();
  }

  /** Accept one untrusted record (object or NDJSON line). Returns true if queued. */
  push(raw: unknown, /** folders that only this event may also name */ also: string[] = []): boolean {
    const r = parseEvent(raw);
    if (!r.ok) { this.stats.rejectedInvalid++; this.stats.lastError = r.error; return false; }
    const e = r.event;
    if (!this.allowed(e, also.length ? [...this.scope.roots, ...also] : this.scope.roots)) { this.stats.rejectedScope++; return false; }
    if (this.seen.has(e.source_event_id)) { this.stats.duplicates++; return false; }
    this.seen.add(e.source_event_id);
    if (this.seen.size > 200_000) this.seen = new Set([...this.seen].slice(-100_000));
    const max = this.opts.maxQueue ?? 20_000;
    if (this.queue.length >= max) {
      this.stats.dropped++;
      return false;
    }
    this.queue.push(e);
    this.stats.accepted++;
    this.stats.lastEventAt = e.captured_at;
    return true;
  }

  private allowed(e: XEvent, roots: string[]): boolean {
    if (e.actor.provider && this.scope.excludeProviders?.includes(e.actor.provider)) return false;
    if (e.resource.type === "file" || e.resource.type === "directory") {
      if (e.resource.id.startsWith("import:")) {
        const path = e.resource.id.slice(7);
        return e.source === "import" && e.kind === "file.write" && e.resource.type === "file" &&
          !e.links?.path_from && !!path && !isSensitivePath(path) &&
          !/^(?:[a-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(path);
      }
      if (this.scope.allowFixture && e.source === "fixture" && e.evidence.classification === "fixture") return true;
      if (e.resource.id.startsWith("sensitive:")) return false;
      const p = e.resource.id.replace(/^[a-z-]+:(?=[A-Za-z]:|\/)/, "");
      if (isSensitivePath(p)) return false;
      if (!inScope(p, roots)) return false;
    }
    // Only inferred file links use an event ID in place of a rename path.
    if (e.kind === "link.inferred") {
      return e.resource.type === "file" && e.evidence.classification === "inferred" &&
        /^[a-zA-Z0-9_-]+$/.test(e.links?.path_from ?? "");
    }
    if (e.links?.path_from) {
      if (this.scope.allowFixture && e.source === "fixture" && e.evidence.classification === "fixture") return true;
      if (e.links.path_from.startsWith("sensitive:")) return false;
      const from = e.links.path_from.replace(/^[a-z-]+:(?=[A-Za-z]:|\/)/, "");
      if (isSensitivePath(from)) return false;
      if (!inScope(from, roots)) return false;
    }
    return true;
  }

  flush() {
    if (!this.queue.length && !this.pendingGap()) return;
    const batch = this.queue;
    this.queue = [];
    const gap = this.pendingGap();
    if (gap) batch.push(gap);
    for (const l of this.listeners) l(batch);
  }

  private reportedDrops = 0;
  /** If events were dropped since last flush, emit a visible capture.gap rather than silently concealing loss. */
  private pendingGap(): XEvent | null {
    if (this.stats.dropped <= this.reportedDrops) return null;
    const n = this.stats.dropped - this.reportedDrops;
    this.reportedDrops = this.stats.dropped;
    const now = new Date().toISOString();
    const id = `gap_${Date.now().toString(36)}_${this.reportedDrops}`;
    return {
      schema_version: 1, event_id: id, source_event_id: `xray:${id}`, captured_at: now, occurred_at: now, source: "xray", source_version: "1", device_id: "local",
      kind: "capture.gap", actor: { provider: null, session_id: null, agent_id: null, process_key: null, model: null }, project_id: null,
      resource: { type: "none", id: "queue", display: "ingest queue" },
      operation: { status: "error", detail: `${n} events dropped: ingest queue full (backpressure)` },
      evidence: { classification: "os-observed", confidence: "exact", reason: "X-RAY ingest queue overflow counter" },
      privacy: { redacted: true, content_retained: false },
    };
  }
}
