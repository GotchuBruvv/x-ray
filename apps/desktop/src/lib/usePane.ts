import { useEffect, useMemo, useRef, useState } from "react";
import type { XEvent } from "@xray/schema";
import { Timeline, emptyState, applyEvent, cloneState, ts, buildLanes, type GraphState, type Lane } from "@xray/graph";
import type { Pulse } from "../components/GraphCanvas";

export type SourceKind = "live" | "demo" | "capture";

/** A recording: an ordered, deduplicated event log with checkpoints. Mutated in place; `version` bumps on change. */
export class Recording {
  tl = new Timeline(300);
  byId = new Map<string, XEvent>();
  version = 0;
  constructor(public kind: SourceKind, public label: string, public id: string) {}
  add(events: XEvent[]) {
    const n = this.tl.add(events);
    for (const e of events) this.byId.set(e.event_id, e);
    if (n) this.version++;
    return n;
  }
  get isDemo() { return this.kind === "demo"; }
}

export interface PaneView {
  state: GraphState;
  lanes: Lane[];
  playhead: number;
  live: boolean;
  playing: boolean;
  speed: number;
  pulses: Pulse[];
  start: number;
  end: number;
  setPlayhead: (t: number) => void;
  setLive: (b: boolean) => void;
  setPlaying: (b: boolean) => void;
  setSpeed: (s: number) => void;
  step: (dir: -1 | 1) => void;
}

const pulseKind = (e: XEvent): Pulse["kind"] =>
  e.operation.status === "error" ? "error" : e.kind === "file.read" || e.kind === "file.open" ? "read" : e.kind.startsWith("file.") ? "write" : e.kind.startsWith("network") ? "net" : e.kind.startsWith("tool") || e.kind.startsWith("process") ? "exec" : "other";

/**
 * Per-pane playback. Graph state at the playhead is reconstructed deterministically from the recorded log:
 * forward motion applies events incrementally (emitting pulses only for real recorded events);
 * backward seeks rebuild from the nearest checkpoint.
 */
export function usePane(rec: Recording | null, opts: { startLive: boolean; autoplay?: boolean }): PaneView {
  const [playhead, setPlayheadState] = useState(0);
  const [live, setLive] = useState(opts.startLive);
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const [speed, setSpeed] = useState(1);
  const [, force] = useState(0);
  const cur = useRef<{ state: GraphState; idx: number; recId: string | null }>({ state: emptyState(), idx: -1, recId: null });
  const pulses = useRef<Pulse[]>([]);
  const ph = useRef(0);

  // reset when the recording changes
  useEffect(() => {
    cur.current = { state: emptyState(), idx: -1, recId: rec?.id ?? null };
    pulses.current = [];
    const t0 = rec ? (opts.startLive ? rec.tl.end : rec.tl.start) : 0;
    ph.current = t0;
    setPlayheadState(t0);
    setLive(opts.startLive);
    setPlaying(!!opts.autoplay);
    force((x) => x + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec?.id]);

  const advanceTo = (t: number, animate: boolean) => {
    if (!rec) return;
    const evs = rec.tl.events;
    const c = cur.current;
    // if the log was re-sorted (out-of-order arrival) or we moved backwards, rebuild from checkpoint
    const lastApplied = c.idx >= 0 ? evs[c.idx] : null;
    if (t < (lastApplied ? ts(lastApplied) : -Infinity) || (lastApplied && !c.state.seen.has(lastApplied.source_event_id))) {
      const s = rec.tl.stateAt(t);
      const st = s === rec.tl.current ? cloneState(s) : s;
      let idx = -1;
      for (let i = evs.length - 1; i >= 0; i--) if (ts(evs[i]) <= t) { idx = i; break; }
      cur.current = { state: st, idx, recId: rec.id };
      return;
    }
    const born = performance.now();
    let i = c.idx + 1;
    let emitted = 0;
    while (i < evs.length && ts(evs[i]) <= t) {
      const e = evs[i];
      applyEvent(c.state, e);
      if (animate && c.state.lastEdge && emitted < 60 && e.kind !== "resource.sample") {
        pulses.current.push({ edgeId: c.state.lastEdge, born: born + emitted * 25, kind: pulseKind(e) });
        emitted++;
      }
      i++;
    }
    c.idx = i - 1;
    const now = performance.now();
    if (pulses.current.length > 300) pulses.current = pulses.current.slice(-300);
    pulses.current = pulses.current.filter((p) => now - p.born < 1200);
  };

  // live follow: when new events arrive, move playhead to the end
  useEffect(() => {
    if (!rec || !live) return;
    const t = rec.tl.end;
    ph.current = t;
    advanceTo(t, true);
    setPlayheadState(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec?.version, live]);

  // playback clock
  useEffect(() => {
    if (!playing || live || !rec) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      let t = Math.max(ph.current, rec.tl.start) + dt * speed;
      if (t >= rec.tl.end) { t = rec.tl.end; setPlaying(false); }
      ph.current = t;
      advanceTo(t, true);
      setPlayheadState(t);
      if (t < rec.tl.end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, live, speed, rec?.id]);

  const setPlayhead = (t: number) => {
    if (!rec) return;
    setLive(false);
    const clamped = Math.min(rec.tl.end, Math.max(rec.tl.start, t));
    const delta = clamped - ph.current;
    ph.current = clamped;
    advanceTo(clamped, delta >= 0 && delta < 2000);
    setPlayheadState(clamped);
  };

  const step = (dir: -1 | 1) => {
    if (!rec) return;
    const evs = rec.tl.events.filter((e) => e.kind !== "resource.sample");
    const t = ph.current;
    const next = dir > 0 ? evs.find((e) => ts(e) > t) : [...evs].reverse().find((e) => ts(e) < t);
    if (next) { setPlaying(false); setLive(false); ph.current = ts(next); advanceTo(ts(next), dir > 0); setPlayheadState(ts(next)); }
  };

  const lanes = useMemo(() => (rec ? buildLanes(rec.tl.events, live ? Infinity : rec.tl.end) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rec?.id, rec?.version]);

  return {
    state: cur.current.state,
    lanes,
    playhead,
    live,
    playing,
    speed,
    pulses: pulses.current,
    start: rec?.tl.start ?? 0,
    end: rec?.tl.end ?? 0,
    setPlayhead,
    setLive: (b) => { setLive(b); if (b) setPlaying(false); },
    setPlaying: (b) => { if (b && rec && ph.current >= rec.tl.end) { ph.current = rec.tl.start; cur.current = { state: emptyState(), idx: -1, recId: rec.id }; } setLive(false); setPlaying(b); },
    setSpeed,
    step,
  };
}
