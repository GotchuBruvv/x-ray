import { describe, expect, it } from "vitest";
import { makeEvent, type XEvent } from "@xray/schema";
import { reduce } from "@xray/graph";
import { say, toSteps } from "../apps/desktop/src/components/Steps";

const ev = (n: number, x: Partial<Parameters<typeof makeEvent>[0]>): XEvent => makeEvent({
  kind: "tool.start", source: "test", source_event_id: `s${n}`, occurred_at: new Date(1e12 + n * 1000).toISOString(), actor: { provider: "codex", session_id: "s" },
  resource: { type: "tool", id: "shell", display: "shell" }, operation: { status: "reported" }, evidence: { classification: "provider-reported", confidence: "exact", reason: "test" }, ...x } as Parameters<typeof makeEvent>[0]);

describe("steps", () => {
  it("puts a tool's start and end in one step, and keeps what never finished", () => {
    const events = [
      ev(0, { links: { tool_use_id: "a" }, operation: { status: "reported", detail: "npm test" } }),
      ev(1, { links: { tool_use_id: "b" } }),
      ev(2, { kind: "file.write", resource: { type: "file", id: "C:/p/a.ts", display: "a.ts" }, operation: { status: "reported", lines_added: 3 }, links: { tool_use_id: "a" } }),
      ev(3, { kind: "resource.sample" }),
      ev(4, { kind: "tool.error", links: { tool_use_id: "a" }, operation: { status: "error", detail: "npm test" } }),
    ];
    const steps = toSteps(events, reduce(events));
    expect(steps.map((s) => s.e.kind)).toEqual(["tool.start", "tool.start", "file.write"]);
    expect(steps[0].end?.operation.status).toBe("error");
    expect(steps[1].end).toBeUndefined();
    expect(say(steps[0])).toMatchObject({ did: "Ran", what: "npm test" });
    expect(say(steps[2])).toEqual({ did: "Changed", what: "a.ts", more: "+3 −0 lines" });
  });

  it("keeps an end whose start was not recorded, and does not mix up sessions", () => {
    const events = [ev(0, { links: { tool_use_id: "a" } }), ev(1, { kind: "tool.end", actor: { provider: "codex", session_id: "other" }, links: { tool_use_id: "a" } })];
    expect(toSteps(events, reduce(events))).toHaveLength(2);
  });
});
