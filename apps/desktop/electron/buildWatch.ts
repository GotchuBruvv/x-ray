import { applyEvent, emptyState } from "@xray/graph";
import type { XEvent } from "@xray/schema";

/** Only what "who is working" needs: files, tools and sessions. Everything else belongs to the map in the window. */
const COUNTS = /^(file|tool|session)\.|^link\.inferred$/;
const MOST = 20_000;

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
    s.seen.clear(); s.mutations.clear(); s.watchers.clear(); s.pendingLinks.clear(); s.writers.clear();
    s.conflicts = []; s.gaps = [];
    for (const e of s.edges.values()) e.evidence = [];
    this.taken = 1;
  }
}
