import { describe, it, expect } from "vitest";
import { reduce, emptyState, applyEvent, CORRELATION_RETENTION_MS } from "@xray/graph";
import { makeEvent } from "@xray/schema";

describe("correlation memory bounds (orchestrator review)", () => {
  it("evicts unlinkable watcher observations by event time", () => {
    const s = emptyState();
    const t0 = Date.parse("2026-12-21T10:00:00Z");
    for (let i = 0; i < 2000; i++) {
      applyEvent(s, makeEvent({ kind: "file.write", source: "fallback.fs", source_event_id: `w${i}`, occurred_at: new Date(t0 + i * 1000).toISOString(),
        resource: { type: "file", id: `C:/p/f${i % 50}.ts`, display: `f${i % 50}.ts` }, evidence: { classification: "os-observed", confidence: "unknown", reason: "t" } }));
    }
    expect(s.watchers.size).toBeLessThanOrEqual(CORRELATION_RETENTION_MS / 1000 + 1);
    expect(s.pendingLinks.size).toBe(0);
  });
});
