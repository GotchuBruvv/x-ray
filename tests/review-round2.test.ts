import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { makeEvent } from "@xray/schema";
import {
  applyEvent,
  cloneState,
  emptyState,
  fingerprint,
  reduce,
  sessionStats,
  Timeline,
} from "@xray/graph";
import { fileIcon } from "../apps/desktop/src/lib/iconKey";
import { readDiff } from "../apps/desktop/electron/fileDiff";

vi.mock("../apps/desktop/src/lib/api", () => ({
  api: {
    programIcon: vi.fn((name: string) => Promise.resolve(`data:image/png;base64,${name}`)),
  },
}));

describe("round 2 review regression tests", () => {
  it("does not match extensionless files or bare dotfiles against EXT icons", () => {
    for (const name of ["go", "c", "h", "json", "md", "py", "rs", "ts", "css", "html", "yaml", "toml", "sql", ".ts", ".json"]) {
      expect(fileIcon(name), name).toBe("program/file");
    }
    expect(fileIcon("main.go")).toBe("program/go");
    expect(fileIcon("app.ts")).toBe("program/typescript");
    expect(fileIcon("math.js.tmp.24120.abcd")).toBe("program/javascript");
    expect(fileIcon(".gitignore")).toBe("program/git");
  });

  it("notifies only matching key listeners when a Windows program icon resolves", async () => {
    const { iconUrl, onIconChanged, onIconsChanged } = await import("../apps/desktop/src/lib/icons");
    const fooCalls = vi.fn();
    const barCalls = vi.fn();
    const allCalls = vi.fn();
    const unsubFoo = onIconChanged("win/foo.exe", fooCalls);
    const unsubBar = onIconChanged("win/bar.exe", barCalls);
    const unsubAll = onIconsChanged(allCalls);
    try {
      expect(iconUrl("win/foo.exe")).toBeTruthy();
      await new Promise((r) => setTimeout(r, 10));
      expect(fooCalls).toHaveBeenCalledTimes(1);
      expect(barCalls).toHaveBeenCalledTimes(0);
      expect(allCalls).toHaveBeenCalledTimes(1);
      expect(iconUrl("win/foo.exe")).toBe("data:image/png;base64,foo.exe");

      // A subsequent unrelated icon load must not re-notify foo listeners (auto-cleaned on resolve).
      iconUrl("win/bar.exe");
      await new Promise((r) => setTimeout(r, 10));
      expect(fooCalls).toHaveBeenCalledTimes(1);
      expect(barCalls).toHaveBeenCalledTimes(1);
    } finally {
      unsubFoo();
      unsubBar();
      unsubAll();
    }
  });

  it("evicts stale correlation entries even when applyEvent receives out-of-order timestamps", () => {
    const t0 = Date.parse("2026-12-21T10:00:00Z");
    const watch = (id: string, sec: number) =>
      makeEvent({
        kind: "file.write",
        source: "fallback.fs",
        source_event_id: id,
        occurred_at: new Date(t0 + sec * 1000).toISOString(),
        resource: { type: "file", id: `C:/p/${id}.ts`, display: `${id}.ts` },
        evidence: { classification: "os-observed", confidence: "unknown", reason: "test" },
      });

    const s = emptyState();
    const e120 = watch("w120", 120);
    const e100 = watch("w100", 100);
    const e10 = watch("w10", 10);
    const e140 = watch("w140", 140);

    applyEvent(s, e120);
    applyEvent(s, e100);
    applyEvent(s, e10); // already outside retention relative to lastAt=120s
    expect(s.watchers.has(e10.event_id)).toBe(false);
    expect(s.watchers.has(e100.event_id)).toBe(true);
    expect(s.watchers.has(e120.event_id)).toBe(true);

    // Clone must preserve unsorted tracking so the cloned state also evicts e100 at t=140s.
    const cloned = cloneState(s);
    applyEvent(s, e140);
    applyEvent(cloned, e140);
    for (const st of [s, cloned]) {
      expect(st.watchers.has(e100.event_id)).toBe(false);
      expect(st.watchers.has(e120.event_id)).toBe(true);
      expect(st.watchers.has(e140.event_id)).toBe(true);
    }
  });

  it("tracks linesKnown separately for missing counts vs explicit 0/0 across shared files", () => {
    const t0 = Date.parse("2026-12-21T10:00:00Z");
    const makeWrite = (i: number, provider: "claude-code" | "codex" | "gemini-cli", added?: number, removed?: number) =>
      makeEvent({
        kind: "file.write",
        source: "test",
        source_event_id: `ln-${i}`,
        occurred_at: new Date(t0 + i * 1000).toISOString(),
        actor: { provider, session_id: `${provider}-s` },
        resource: { type: "file", id: "C:/p/shared.ts", display: "shared.ts" },
        operation: { status: "reported", ...(added != null ? { lines_added: added } : {}), ...(removed != null ? { lines_removed: removed } : {}) },
        evidence: { classification: "provider-reported", confidence: "exact", reason: "test" },
      });

    const stats = sessionStats(reduce([
      makeWrite(0, "claude-code", 12, 4),
      makeWrite(1, "codex"),
      makeWrite(2, "gemini-cli", 0, 0),
    ]));
    const by = (p: string) => stats.find((x) => x.id.includes(p))!;
    expect(by("claude-code")).toMatchObject({ linesAdded: 12, linesRemoved: 4, linesKnown: true });
    expect(by("codex")).toMatchObject({ linesAdded: 0, linesRemoved: 0, linesKnown: false });
    expect(by("gemini-cli")).toMatchObject({ linesAdded: 0, linesRemoved: 0, linesKnown: true });
  });

  it("does not let resolveLaunches overwrite s.lastEdge for a process SPAWNS edge", () => {
    const t0 = Date.parse("2026-12-21T10:00:00Z");
    const s = emptyState();
    applyEvent(s, makeEvent({
      kind: "session.start",
      source: "codex.exec-json",
      source_event_id: "ss1",
      occurred_at: new Date(t0).toISOString(),
      actor: { provider: "codex", session_id: "s1" },
      evidence: { classification: "provider-reported", confidence: "exact", reason: "test" },
    }));
    applyEvent(s, makeEvent({
      kind: "process.start",
      source: "fallback.process",
      source_event_id: "ps1",
      occurred_at: new Date(t0 + 500).toISOString(),
      actor: { provider: "codex", process_key: "local:10:1", agent_id: "local:10:1", session_id: "os:codex" },
      resource: { type: "process", id: "local:10:1", display: "codex.exe" },
      evidence: { classification: "os-observed", confidence: "exact", reason: "test" },
    }));
    expect(s.lastEdge).toBe("agent:codex:os:codex|SPAWNS|proc:local:10:1");
  });

  it("matches full reduce across incremental Timeline checkpoint rebuilds with out-of-order writes and links", () => {
    const t0 = Date.parse("2026-12-21T10:00:00Z");
    const events = Array.from({ length: 20 }, (_, i) =>
      makeEvent({
        kind: "file.write",
        source: i % 3 === 0 ? "fallback.fs" : "test",
        source_event_id: `tl-${i}`,
        occurred_at: new Date(t0 + i * 1000).toISOString(),
        actor: i % 3 === 0 ? { provider: "unknown" } : { provider: i % 2 === 0 ? "claude-code" : "codex", session_id: `s-${i % 2}` },
        resource: { type: "file", id: "C:/p/a.ts", display: "a.ts" },
        operation: { status: "reported", ...(i % 3 === 0 ? {} : { lines_added: i + 1, lines_removed: 1 }) },
        evidence: i % 3 === 0
          ? { classification: "os-observed", confidence: "unknown", reason: "watch" }
          : { classification: "provider-reported", confidence: "exact", reason: "test" },
      }),
    );
    const tl = new Timeline(4);
    tl.add(events.slice(0, 10).filter((_, i) => i !== 2 && i !== 6));
    tl.add([events[2], events[6], events[0]]); // out-of-order + duplicate
    tl.add(events.slice(10));
    expect(fingerprint(tl.current)).toBe(fingerprint(reduce(events)));
    expect(sessionStats(tl.current)).toEqual(sessionStats(reduce(events)));
  });

  it("rejects out-of-root and directory paths in readDiff and reads untracked files cleanly", async () => {
    // readDiff expects real paths, as main.ts passes them; the temp folder can be a short name (RUNNER~1) on Windows
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "xray-diff-r2-")));
    try {
      execFileSync("git", ["init", "-q"], { cwd: root });
      const file = join(root, "hello.ts");
      writeFileSync(file, "export const x = 1;\n", "utf8");
      const outside = join(dirname(root), "outside.ts");

      await expect(readDiff(root, root)).rejects.toThrow("Unavailable file");
      await expect(readDiff(root, outside)).rejects.toThrow("Unavailable file");

      const diff = await readDiff(root, file);
      expect(diff.added).toBe(1);
      expect(diff.removed).toBe(0);
      expect(diff.hunks[0].lines[0].text).toBe("export const x = 1;");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
