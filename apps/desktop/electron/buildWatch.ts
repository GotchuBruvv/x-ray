import { applyEvent, CORRELATION_RETENTION_MS, emptyState, ts } from "@xray/graph";
import type { XEvent } from "@xray/schema";

/** Only what "who is working" needs: files, tools and sessions. Everything else belongs to the map in the window. */
const COUNTS = /^(file|tool|session)\.|^link\.inferred$/;
const MOST = 20_000, FILES = 4000, SESSIONS = 200;

/** What the AIs of the running builds do, for a phone that looks. It lives in memory, and only while something builds. */
export class BuildWatch {
  state = emptyState();
  private taken = 0;
  /** `building`: whether a build runs now. Says whether there was anything new for it. */
  ingest(batch: XEvent[], building: boolean): boolean {
    if (!building) { if (this.taken) { this.state = emptyState(); this.taken = 0; } return false; }
    let fresh = false;
    for (const e of batch) if (COUNTS.test(e.kind) && applyEvent(this.state, e)) { fresh = true; this.taken++; }
    if (this.taken > MOST) this.tidy();
    return fresh;
  }
  /** A build can run for days: the files and their numbers stay, how they came about does not. */
  private tidy() {
    const s = this.state;
    // A change that nobody has claimed yet may still get its name in the next moments, so what that needs stays.
    const open = new Set([...s.watchers.values()].map((e) => `file:${e.resource.id}`)), recent = s.lastAt - CORRELATION_RETENTION_MS;
    for (const [id, last] of s.mutations) {
      const kept = [];
      if (open.has(id)) for (let m: typeof last | undefined = last; m; m = m.previous) if (ts(m.event) >= recent) kept.push(m);
      if (kept.length) s.mutations.set(id, kept.reduceRight<typeof last | undefined>((previous, m) => ({ ...m, previous }), undefined)!); else s.mutations.delete(id);
    }
    s.seen.clear(); s.writers.clear();
    s.conflicts = []; s.gaps = [];
    for (const e of s.edges.values()) e.evidence = [];
    // Of very many files only the newest, and of the sessions those that still have one or were busy last.
    if (s.edges.size > FILES) for (const e of [...s.edges.values()].sort((a, b) => b.lastAt - a.lastAt).slice(FILES)) if (!open.has(e.to)) s.edges.delete(e.id);
    const from = new Set<string>(), to = new Set<string>();
    for (const e of s.edges.values()) { from.add(e.from); to.add(e.to); }
    const busy = new Set([...s.nodes.values()].filter((n) => n.type === "agent").sort((a, b) => b.lastAt - a.lastAt).slice(0, SESSIONS).map((n) => n.id));
    for (const n of s.nodes.values()) if (n.type === "agent" ? !from.has(n.id) && !busy.has(n.id) : n.type !== "unattributed" && !to.has(n.id)) { s.nodes.delete(n.id); s.sessions.delete(n.id); }
    this.taken = 1;
  }
}
