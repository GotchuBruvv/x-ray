import { describe, it, expect } from "vitest";
import { makeEvent, type XEvent } from "@xray/schema";
import { Timeline, reduce, fingerprint, compareEvents } from "@xray/graph";
import {
  createCursor,
  advanceCursor,
  stepEventTime,
  clampPlayhead,
  nextPlaybackTime,
  scrubTimeFromX,
  segmentTolerance,
  fitCamera,
  type TimelineLike,
} from "../apps/desktop/src/lib/playback";

const BASE = Date.parse("2026-12-21T00:00:00.000Z");

function fileEv(id: string, offsetMs: number, file: string, kind: "file.read" | "file.write" = "file.write"): XEvent {
  return makeEvent({
    source_event_id: `test:${id}`,
    occurred_at: new Date(BASE + offsetMs).toISOString(),
    captured_at: new Date(BASE + offsetMs).toISOString(),
    source: "test",
    kind,
    actor: { provider: "claude-code", session_id: "sess-1" },
    resource: { type: "file", id: `C:/proj/${file}`, display: file },
    evidence: { classification: "provider-reported", confidence: "exact", reason: "unit-test" },
  });
}

function makeRec(id = "rec-1", checkpointEvery = 3): TimelineLike & { add: (evs: XEvent[]) => number } {
  const tl = new Timeline(checkpointEvery);
  const seenIds = new Set<string>();
  const rec: TimelineLike & { add: (evs: XEvent[]) => number } = {
    id,
    tl,
    orderVersion: 0,
    add(evs: XEvent[]) {
      let prevTail = tl.events.length ? tl.events[tl.events.length - 1] : null;
      let outOfOrder = false;
      for (const e of evs) {
        if (seenIds.has(e.source_event_id)) continue;
        seenIds.add(e.source_event_id);
        if (prevTail && compareEvents(e, prevTail) < 0) outOfOrder = true;
        else prevTail = e;
      }
      const n = tl.add(evs);
      if (n && outOfOrder) rec.orderVersion++;
      return n;
    },
  };
  return rec;
}

describe("desktop playback: advanceCursor", () => {
  it("applies events incrementally forward and matches full reduce() deterministically", () => {
    const rec = makeRec("r1", 3);
    const evs = [
      fileEv("e1", 100, "a.ts"),
      fileEv("e2", 200, "b.ts"),
      fileEv("e3", 300, "c.ts"),
      fileEv("e4", 400, "d.ts"),
      fileEv("e5", 500, "e.ts"),
    ];
    rec.add(evs);

    let cursor = createCursor(rec.id, rec.orderVersion);
    const appliedEdges: (string | null)[] = [];

    let r = advanceCursor(cursor, rec, BASE + 200, (_e, edgeId) => appliedEdges.push(edgeId));
    cursor = r.cursor;
    expect(r.rebuilt).toBe(false);
    expect(r.applied.map((e) => e.source_event_id)).toEqual(["test:e1", "test:e2"]);
    expect(appliedEdges.length).toBe(2);
    expect(appliedEdges[0]).toContain("a.ts");
    expect(appliedEdges[1]).toContain("b.ts");
    expect(fingerprint(cursor.state)).toBe(fingerprint(reduce(evs, BASE + 200)));

    r = advanceCursor(cursor, rec, BASE + 500);
    cursor = r.cursor;
    expect(r.rebuilt).toBe(false);
    expect(r.applied.length).toBe(3);
    expect(fingerprint(cursor.state)).toBe(fingerprint(reduce(evs, BASE + 500)));
  });

  it("rebuilds cleanly on backward seek and stays deterministic when stepping forward again", () => {
    const rec = makeRec("r2", 3);
    const evs = Array.from({ length: 8 }, (_, i) => fileEv(`e${i}`, (i + 1) * 100, `f${i}.ts`));
    rec.add(evs);

    let cursor = createCursor(rec.id, rec.orderVersion);
    cursor = advanceCursor(cursor, rec, BASE + 800).cursor;
    expect(cursor.state.eventCount).toBe(8);

    // Seek back to exact checkpoint boundary (index 2 -> 3rd event, t = +300ms)
    const back = advanceCursor(cursor, rec, BASE + 300);
    cursor = back.cursor;
    expect(back.rebuilt).toBe(true);
    expect(back.applied).toEqual([]);
    expect(fingerprint(cursor.state)).toBe(fingerprint(reduce(evs, BASE + 300)));

    // Step forward from the checkpoint boundary MUST NOT thrash/rebuild
    // (regression: checkpoints omit prior source_event_id entries from `state.seen`)
    const fwd = advanceCursor(cursor, rec, BASE + 400);
    cursor = fwd.cursor;
    expect(fwd.rebuilt).toBe(false);
    expect(fwd.applied.map((e) => e.source_event_id)).toEqual(["test:e3"]);
    expect(fingerprint(cursor.state)).toBe(fingerprint(reduce(evs, BASE + 400)));
  });

  it("rebuilds and applies late out-of-order arrivals that shift an already-seen event into cursor.idx", () => {
    // Regression test for the silent-drop bug:
    // Previously, if e0(50ms) arrived after [e1(100), e2(200), e3(300)] were applied (idx=2),
    // re-sorting moved e2(200ms) into idx=2; e2 was already in state.seen and 300 >= 200,
    // so e0 was permanently dropped until a manual backward seek.
    const rec = makeRec("r3", 10);
    const e1 = fileEv("e1", 100, "one.ts");
    const e2 = fileEv("e2", 200, "two.ts");
    const e3 = fileEv("e3", 300, "three.ts");
    rec.add([e1, e2, e3]);

    let cursor = createCursor(rec.id, rec.orderVersion);
    cursor = advanceCursor(cursor, rec, BASE + 300).cursor;
    expect(cursor.state.eventCount).toBe(3);

    const e0 = fileEv("e0", 50, "zero.ts");
    rec.add([e0]);
    expect(rec.orderVersion).toBe(1);

    const res = advanceCursor(cursor, rec, BASE + 300);
    expect(res.rebuilt).toBe(true);
    expect(res.cursor.state.eventCount).toBe(4);
    expect(res.cursor.state.nodes.has("file:C:/proj/zero.ts")).toBe(true);
    expect(fingerprint(res.cursor.state)).toBe(fingerprint(reduce([e0, e1, e2, e3], BASE + 300)));
  });

  it("detects out-of-order shift even when orderVersion was not bumped (same-timestamp tie)", () => {
    const rec = makeRec("r4", 10);
    const e1 = fileEv("b", 100, "b.ts");
    const e2 = fileEv("c", 200, "c.ts");
    const e3 = fileEv("d", 300, "d.ts");
    rec.add([e1, e2, e3]);

    let cursor = createCursor(rec.id, rec.orderVersion);
    cursor = advanceCursor(cursor, rec, BASE + 300).cursor;
    expect(cursor.lastEventId).toBe("test:d");

    // Mutate timeline directly without bumping orderVersion to verify lastEventId guard
    const e0 = fileEv("a", 50, "a.ts");
    rec.tl.add([e0]);

    const res = advanceCursor(cursor, rec, BASE + 300);
    expect(res.rebuilt).toBe(true);
    expect(res.cursor.state.eventCount).toBe(4);
    expect(res.cursor.state.nodes.has("file:C:/proj/a.ts")).toBe(true);
  });

  it("rebuilds when switching recording id even at the same timestamp", () => {
    const recA = makeRec("A", 10);
    const recB = makeRec("B", 10);
    recA.add([fileEv("a1", 100, "alpha.ts")]);
    recB.add([fileEv("b1", 100, "beta.ts")]);

    let cursor = advanceCursor(createCursor("A", 0), recA, BASE + 100).cursor;
    const res = advanceCursor(cursor, recB, BASE + 100);
    expect(res.rebuilt).toBe(true);
    expect(res.cursor.recId).toBe("B");
    expect(res.cursor.state.nodes.has("file:C:/proj/beta.ts")).toBe(true);
    expect(res.cursor.state.nodes.has("file:C:/proj/alpha.ts")).toBe(false);
  });
});

describe("desktop playback: stepping, clock & clamp", () => {
  it("stepEventTime skips resource.sample events in both directions", () => {
    const sample = makeEvent({
      source_event_id: "test:sample",
      occurred_at: new Date(BASE + 150).toISOString(),
      captured_at: new Date(BASE + 150).toISOString(),
      source: "test",
      kind: "resource.sample",
      actor: { provider: "claude-code" },
      resource: { type: "metric", id: "cpu", display: "cpu" },
      evidence: { classification: "os-observed", confidence: "exact", reason: "s" },
    });
    const evs = [fileEv("e1", 100, "a.ts"), sample, fileEv("e2", 200, "b.ts")];
    expect(stepEventTime(evs, BASE + 100, 1)).toBe(BASE + 200);
    expect(stepEventTime(evs, BASE + 200, -1)).toBe(BASE + 100);
    expect(stepEventTime(evs, BASE + 200, 1)).toBe(null);
    expect(stepEventTime(evs, BASE + 100, -1)).toBe(null);
  });

  it("clampPlayhead handles NaN, inverted bounds, and clamping", () => {
    expect(clampPlayhead(50, 100, 500)).toBe(100);
    expect(clampPlayhead(999, 100, 500)).toBe(500);
    expect(clampPlayhead(250, 100, 500)).toBe(250);
    expect(clampPlayhead(NaN, 100, 500)).toBe(100);
    expect(clampPlayhead(200, 500, 100)).toBe(500);
  });

  it("nextPlaybackTime clamps huge background-tab dt and stops at end", () => {
    expect(nextPlaybackTime(1000, 1000, 5000, 10_000, 1)).toEqual({ time: 1250, done: false });
    expect(nextPlaybackTime(1000, 1000, 5000, -50, 2)).toEqual({ time: 1000, done: false });
    expect(nextPlaybackTime(4800, 1000, 5000, 250, 2)).toEqual({ time: 5000, done: true });
    expect(nextPlaybackTime(0, 1000, 5000, 100, 2)).toEqual({ time: 1200, done: false });
  });
});

describe("desktop Timeline & GraphCanvas math", () => {
  it("scrubTimeFromX accounts for right padding and avoids division by zero", () => {
    // rectLeft=100, rectWidth=682, labelW=168, padRight=14 -> trackW = 500
    expect(scrubTimeFromX(268, 100, 682, 168, 14, 1000, 2000)).toBe(1000);
    expect(scrubTimeFromX(518, 100, 682, 168, 14, 1000, 2000)).toBe(1500);
    expect(scrubTimeFromX(768, 100, 682, 168, 14, 1000, 2000)).toBe(2000);
    expect(scrubTimeFromX(999, 100, 682, 168, 14, 1000, 2000)).toBe(2000);
    expect(scrubTimeFromX(50, 100, 682, 168, 14, 1000, 2000)).toBe(1000);
    // Degenerate narrow container (trackW <= 0) must return start, never NaN
    expect(scrubTimeFromX(200, 100, 150, 168, 14, 1000, 2000)).toBe(1000);
    expect(scrubTimeFromX(200, 100, 682, 168, 14, 2000, 2000)).toBe(2000);
  });

  it("segmentTolerance matches the padded track width and guards zero width", () => {
    expect(segmentTolerance(682, 168, 14, 1000, 6000, 4)).toBe(40);
    expect(segmentTolerance(150, 168, 14, 1000, 6000, 4)).toBe(0);
    expect(segmentTolerance(682, 168, 14, 2000, 2000, 4)).toBe(0);
  });

  it("fitCamera handles empty nodes, zero-sized canvas, and clamps zoom safely", () => {
    expect(fitCamera([], 1000, 600)).toBeNull();
    expect(fitCamera([{ x: 0, y: 0 }], 0, 600)).toBeNull();
    expect(fitCamera([{ x: 0, y: 0 }], 1000, 0)).toBeNull();
    const cam = fitCamera([{ x: 0, y: 0 }, { x: 1000, y: 500 }], 1200, 700);
    expect(cam).not.toBeNull();
    expect(cam!.k).toBeGreaterThanOrEqual(0.25);
    expect(cam!.k).toBeLessThanOrEqual(1.6);
    expect(Number.isFinite(cam!.x) && Number.isFinite(cam!.y)).toBe(true);
  });
});
