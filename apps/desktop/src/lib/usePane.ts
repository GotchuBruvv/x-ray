import { useEffect, useMemo, useRef, useState } from "react";
import type { XEvent } from "@xray/schema";
import { Timeline, compareEvents, buildLanes, type GraphState, type Lane } from "@xray/graph";
import type { Pulse } from "../components/GraphCanvas";
import { createCursor, advanceCursor, stepEventTime, clampPlayhead, nextPlaybackTime, type PlaybackCursor } from "./playback";

export type SourceKind = "live" | "demo" | "capture";

/** A recording: an ordered, deduplicated event log with checkpoints. Mutated in place; `version` bumps on change. */
export class Recording {
  tl = new Timeline(300);
  byId = new Map<string, XEvent>();
  private seenSourceIds = new Set<string>();
  version = 0;
  orderVersion = 0;
  constructor(public kind: SourceKind, public label: string, public id: string) {}
  add(events: XEvent[]) {
    let prevTail = this.tl.events.length ? this.tl.events[this.tl.events.length - 1] : null;
    let outOfOrder = false;
    for (const e of events) {
      if (this.seenSourceIds.has(e.source_event_id)) continue;
      this.seenSourceIds.add(e.source_event_id);
      if (prevTail && compareEvents(e, prevTail) < 0) outOfOrder = true;
      else prevTail = e;
    }
    const n = this.tl.add(events);
    for (const e of events) this.byId.set(e.event_id, e);
    if (n) {
      this.version++;
      if (outOfOrder) this.orderVersion++;
    }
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
  const cur = useRef<PlaybackCursor>(createCursor(null));
  const pulses = useRef<Pulse[]>([]);
  const ph = useRef(0);

  const advanceTo = (t: number, animate: boolean) => {
    if (!rec) return;
    const born = performance.now();
    let emitted = 0;
    const pendingPulses: Pulse[] = [];
    const res = advanceCursor(cur.current, rec, t, animate ? (e, edgeId) => {
      if (edgeId && emitted < 60 && e.kind !== "resource.sample") {
        pendingPulses.push({ edgeId, born: born + emitted * 25, kind: pulseKind(e) });
        emitted++;
      }
    } : undefined);
    cur.current = res.cursor;
    if (res.rebuilt) {
      pulses.current = [];
      return;
    }
    if (pendingPulses.length) pulses.current.push(...pendingPulses);
    const now = performance.now();
    pulses.current = pulses.current.filter((p) => now - p.born < 1200);
    if (pulses.current.length > 300) pulses.current = pulses.current.slice(-300);
  };

  // reset when the recording changes
  useEffect(() => {
    cur.current = createCursor(rec?.id ?? null, rec?.orderVersion ?? 0);
    pulses.current = [];
    const t0 = rec ? (opts.startLive ? rec.tl.end : rec.tl.start) : 0;
    ph.current = t0;
    if (rec && rec.tl.events.length > 0) advanceTo(t0, false);
    setPlayheadState(t0);
    setLive(opts.startLive);
    setPlaying(!!opts.autoplay);
    force((x) => x + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec?.id]);

  // live follow: when new events arrive, move playhead to the end
  useEffect(() => {
    if (!rec || !live) return;
    const t = rec.tl.end;
    const delta = t - ph.current;
    ph.current = t;
    advanceTo(t, delta >= 0 && delta < 2000);
    setPlayheadState(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec?.version, live]);

  // playback clock
  useEffect(() => {
    if (!playing || live || !rec) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      const { time: t, done } = nextPlaybackTime(ph.current, rec.tl.start, rec.tl.end, dt, speed);
      if (done) setPlaying(false);
      ph.current = t;
      advanceTo(t, true);
      setPlayheadState(t);
      if (!done) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, live, speed, rec?.id]);

  const setPlayhead = (t: number) => {
    if (!rec) return;
    setLive(false);
    const clamped = clampPlayhead(t, rec.tl.start, rec.tl.end);
    const delta = clamped - ph.current;
    ph.current = clamped;
    advanceTo(clamped, delta >= 0 && delta < 2000);
    setPlayheadState(clamped);
  };

  const step = (dir: -1 | 1) => {
    if (!rec) return;
    const nextT = stepEventTime(rec.tl.events, ph.current, dir);
    if (nextT !== null) {
      setPlaying(false);
      setLive(false);
      ph.current = nextT;
      advanceTo(nextT, dir > 0);
      setPlayheadState(nextT);
    }
  };

  const lanes = useMemo(() => (rec ? buildLanes(rec.tl.events, live ? Infinity : rec.tl.end) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rec?.id, rec?.version, live]);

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
    setPlaying: (b) => {
      if (b && rec && ph.current >= rec.tl.end) {
        cur.current = createCursor(rec.id, rec.orderVersion);
        pulses.current = [];
        ph.current = rec.tl.start;
        if (rec.tl.events.length > 0) advanceTo(rec.tl.start, false);
        setPlayheadState(rec.tl.start);
      }
      setLive(false);
      setPlaying(b);
    },
    setSpeed,
    step,
  };
}
