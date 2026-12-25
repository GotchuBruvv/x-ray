import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeEvent, type XEvent } from "@xray/schema";
import { buildLanes, reduce } from "@xray/graph";
import { FileCorrelator, FsWatchCollector } from "@xray/engine";

const command = (kind: "tool.start" | "tool.end", session: string, id = "1") => makeEvent({ kind, source: "test", actor: { provider: "claude-code", session_id: session }, resource: { type: "tool", id: "Bash", display: "Bash" }, operation: { status: "reported" }, evidence: { classification: "provider-reported", confidence: "exact", reason: "t" }, links: { tool_use_id: id } });

it("does not turn X-RAY's own notes into an unknown agent", () => {
  const note = (kind: XEvent["kind"], type: "none" | "repo") => makeEvent({ kind, source: "git", resource: { type, id: "p", display: "p" }, operation: { status: "observed", detail: "d" }, evidence: { classification: "os-observed", confidence: "exact", reason: "t" } } as Parameters<typeof makeEvent>[0]);
  const events = [note("adapter.status", "none"), note("git.diff_summary", "repo")], s = reduce(events);
  expect([...s.nodes.values()].map((n) => n.type)).toEqual(["repo"]);
  expect(buildLanes(events)).toEqual([]);
});

describe("who changed a file", () => {
  let dir = "", seen: XEvent[] = [], fc: FileCorrelator, w: FsWatchCollector;
  beforeEach(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), "xray-who-"))); seen = []; fc = new FileCorrelator(); w = new FsWatchCollector([dir], (e) => seen.push(e), fc); w.start(); });
  afterEach(() => { w.stop(); rmSync(dir, { recursive: true, force: true }); });
  const change = async (name: string) => { const there = () => seen.some((e) => e.resource.display === name); for (let i = 0; i < 200 && !there(); i++) { if (i % 40 === 0) writeFileSync(join(dir, name), "x".repeat(i / 40 + 1)); /* a Mac begins to watch a moment late */ await new Promise((r) => setTimeout(r, 50)); } return seen.find((e) => e.resource.display === name)!; };

  it("guesses, and says it is unsure, when one agent's command was running", async () => {
    fc.remember(command("tool.start", "a"));
    expect(await change("a.txt")).toMatchObject({ actor: { provider: "claude-code", session_id: "a" }, evidence: { classification: "inferred", confidence: "ambiguous" } });
  });
  it("does not guess between two agents, or when none was busy", async () => {
    expect((await change("none.txt")).actor.provider).toBeNull();
    fc.remember(command("tool.start", "a")); fc.remember(command("tool.start", "b", "2"));
    expect((await change("two.txt")).actor.provider).toBeNull();
  });
  it("trusts Windows when it named the writer", async () => {
    fc.sawWriter(join(dir, "w.txt"), { provider: "codex", session_id: "os:codex", agent_id: null, process_key: "k", model: null });
    expect(await change("w.txt")).toMatchObject({ actor: { provider: "codex" }, evidence: { classification: "os-observed", confidence: "probable" } });
  });
});
