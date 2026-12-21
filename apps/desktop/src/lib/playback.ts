import type { XEvent } from "@xray/schema";
import { Timeline, emptyState, applyEvent, cloneState, ts, type GraphState } from "@xray/graph";

export interface PlaybackCursor {
  state: GraphState;
  idx: number;
  lastEventId: string | null;
  orderVersion: number;
  recId: string | null;
}

export interface TimelineLike {
  id: string;
  tl: Timeline;
  orderVersion: number;
}

export function createCursor(recId: string | null, orderVersion = 0): PlaybackCursor {
  return { state: emptyState(), idx: -1, lastEventId: null, orderVersion, recId };
}

export function clampPlayhead(t: number, start: number, end: number): number {
  if (!Number.isFinite(t)) return start;
  if (end < start) return start;
  return Math.min(end, Math.max(start, t));
}

export function nextPlaybackTime(
  currentTime: number,
  start: number,
  end: number,
  dtMs: number,
  speed: number,
): { time: number; done: boolean } {
  const clampedDt = Number.isFinite(dtMs) ? Math.min(250, Math.max(0, dtMs)) : 0;
  const base = Number.isFinite(currentTime) ? Math.max(currentTime, start) : start;
  const spd = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const next = base + clampedDt * spd;
  if (next >= end) return { time: end, done: true };
  return { time: next, done: false };
}

/**
 * Advance or rebuild a playback cursor deterministically to `targetTime`.
 *
 * Rebuilds from the nearest Timeline checkpoint when:
 * - switching recordings,
 * - seeking backward before the last applied event,
 * - an out-of-order insertion bumped `orderVersion`, or
 * - the event at `cursor.idx` no longer matches `cursor.lastEventId`
 *   (catches same-timestamp ties and external Timeline mutations without
 *   depending on `state.seen`, which checkpoints omit).
 */
export function advanceCursor(
  cursor: PlaybackCursor,
  rec: TimelineLike,
  targetTime: number,
  onApplied?: (event: XEvent, edgeId: string | null) => void,
): { cursor: PlaybackCursor; applied: XEvent[]; rebuilt: boolean } {
  const evs = rec.tl.events;
  const lastApplied = cursor.idx >= 0 && cursor.idx < evs.length ? evs[cursor.idx] : null;
  const mustRebuild =
    cursor.recId !== rec.id ||
    cursor.orderVersion !== rec.orderVersion ||
    (cursor.idx >= 0 && cursor.idx >= evs.length) ||
    (cursor.lastEventId !== null && lastApplied?.source_event_id !== cursor.lastEventId) ||
    (lastApplied !== null && targetTime < ts(lastApplied));

  if (mustRebuild) {
    const s = rec.tl.stateAt(targetTime);
    const st = s === rec.tl.current ? cloneState(s) : s;
    let idx = -1;
    for (let i = evs.length - 1; i >= 0; i--) {
      if (ts(evs[i]) <= targetTime) {
        idx = i;
        break;
      }
    }
    const lastId = idx >= 0 ? evs[idx].source_event_id : null;
    return {
      cursor: { state: st, idx, lastEventId: lastId, orderVersion: rec.orderVersion, recId: rec.id },
      applied: [],
      rebuilt: true,
    };
  }

  const applied: XEvent[] = [];
  let i = cursor.idx + 1;
  while (i < evs.length && ts(evs[i]) <= targetTime) {
    const e = evs[i];
    applyEvent(cursor.state, e);
    applied.push(e);
    onApplied?.(e, cursor.state.lastEdge ?? null);
    i++;
  }
  const newIdx = i - 1;
  const lastId = newIdx >= 0 ? evs[newIdx].source_event_id : null;
  return {
    cursor: { state: cursor.state, idx: newIdx, lastEventId: lastId, orderVersion: rec.orderVersion, recId: rec.id },
    applied,
    rebuilt: false,
  };
}

/** Find the timestamp of the previous or next non-sample event relative to `currentTime`. */
export function stepEventTime(events: XEvent[], currentTime: number, dir: -1 | 1): number | null {
  if (dir > 0) {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.kind === "resource.sample") continue;
      const t = ts(e);
      if (t > currentTime) return t;
    }
    return null;
  }
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind === "resource.sample") continue;
    const t = ts(e);
    if (t < currentTime) return t;
  }
  return null;
}

/** Map a pointer clientX coordinate on the Timeline canvas to a clamped timestamp. */
export function scrubTimeFromX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  labelW: number,
  padRight: number,
  start: number,
  end: number,
): number {
  const trackW = rectWidth - labelW - padRight;
  if (!Number.isFinite(trackW) || trackW <= 0 || !Number.isFinite(end - start) || end <= start) {
    return start;
  }
  const f = Math.min(1, Math.max(0, (clientX - rectLeft - labelW) / trackW));
  return start + f * (end - start);
}

/** Pixel tolerance (default 4px) converted to milliseconds for Timeline segment hit-testing. */
export function segmentTolerance(
  rectWidth: number,
  labelW: number,
  padRight: number,
  start: number,
  end: number,
  px = 4,
): number {
  const trackW = rectWidth - labelW - padRight;
  if (!Number.isFinite(trackW) || trackW <= 0 || end <= start) return 0;
  return ((end - start) / trackW) * px;
}

export interface Camera {
  x: number;
  y: number;
  k: number;
}

/** Compute a fit-to-view camera transform without spread stack overflow or zero-size NaN. */
export function fitCamera(
  nodes: readonly { x: number; y: number }[],
  width: number,
  height: number,
): Camera | null {
  if (!nodes.length || !Number.isFinite(width) || !Number.isFinite(height) || width < 10 || height < 10) {
    return null;
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  minX -= 230;
  maxX += 220;
  minY -= 60;
  maxY += 60;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const k = Math.min(1.6, Math.max(0.25, Math.min(width / spanX, Math.max(1, height - 40) / spanY)));
  return {
    k,
    x: width / 2 - ((minX + maxX) / 2) * k,
    y: height / 2 - ((minY + maxY) / 2) * k + 10,
  };
}
