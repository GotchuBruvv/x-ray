import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { EventStore, generateFixture } from "@xray/engine";
import { reduce, sessionStats } from "@xray/graph";
import { makeEvent } from "@xray/schema";
import { overlaps, listSessions, openReadOnlyDb, queryEvents } from "../packages/mcp-server/src/index.ts";

const write = (n: number, provider: "claude-code" | "codex", added: number, path = "C:/p/shared.ts") =>
  makeEvent({
    kind: "file.write", source: "test", source_event_id: `a${n}`,
    occurred_at: new Date(Date.parse("2026-12-21T10:00:00Z") + n * 1000).toISOString(),
    actor: { provider, session_id: `${provider}-s` }, resource: { type: "file", id: path, display: "shared.ts" },
    operation: { status: "reported", lines_added: added, lines_removed: 1 },
    evidence: { classification: "provider-reported", confidence: "exact", reason: "test" },
  });

describe("changed lines are attributed to the agent that wrote them", () => {
  it("does not credit one agent with another agent's lines on a shared file", () => {
    const stats = sessionStats(reduce([write(0, "claude-code", 10), write(1, "codex", 3), write(2, "claude-code", 5)]));
    const by = (p: string) => stats.find((s) => s.id.includes(p))!;
    expect([by("claude-code").linesAdded, by("claude-code").linesRemoved]).toEqual([15, 2]);
    expect([by("codex").linesAdded, by("codex").linesRemoved]).toEqual([3, 1]);
  });
  it("matches the demo fixture's ground truth", () => {
    const stats = sessionStats(reduce(generateFixture()));
    expect(stats.find((s) => s.id.includes("codex"))!.linesAdded).toBe(31 + 6 + 12);
    expect(stats.find((s) => s.id.includes("claude-code"))!.linesAdded).toBe(48 + 9);
  });
});

describe("mcp-server review fixes", () => {
  const dir = mkdtempSync(join(tmpdir(), "xray-mcp-review-"));
  const dbPath = join(dir, "x.sqlite");
  it("keeps the newest events, hides foreign captures and hides the home directory", () => {
    const store = new EventStore(dbPath);
    const home = join(homedir(), "proj", "shared.ts");
    const foreign = store.startCapture("foreign", "live");
    store.append([write(0, "codex", 1, home)]);
    (store as unknown as { captureId: string }).captureId = "cap_shared";
    store.append([write(1, "claude-code", 2, home), write(2, "codex", 3, home)]);
    const db = openReadOnlyDb(dbPath); // opened while the writer is still live (WAL)
    try {
      expect(queryEvents(db, { limit: 2 }).map((r) => r.event.source_event_id)).toEqual(["a1", "a2"]);
      const ctx = { db, onlySession: "claude-code-s" };
      const message = (id: string) => { try { listSessions(ctx, { capture_id: id }); return "no error"; } catch (e) { return (e as Error).message.replace(id, "ID"); } };
      expect(message(foreign)).toBe(message("cap_missing"));
      const found = overlaps(ctx);
      expect(found.total).toBe(1);
      expect(JSON.stringify(found).replace(/\\+/g, "/").toLowerCase()).not.toContain(homedir().replace(/\\/g, "/").toLowerCase());
    } finally {
      db.close(); store.close(); rmSync(dir, { recursive: true, force: true });
    }
  });
});