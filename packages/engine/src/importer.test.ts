import { expect, it } from "vitest";
import { importArtifacts, MAX_IMPORT_BYTES } from "./importer.ts";
import { Ingestor } from "./ingest.ts";

const opts = { provider: "antigravity" } as const;
const file = (path: string, text = "") => ({ path, text, size: Buffer.byteLength(text), mtimeMs: 1000 });

it("uses the heading, folder and file time and keeps only redacted checklist items", () => {
  const secret = "sk-" + "a".repeat(24);
  const input = file("C:\\exports\\notes.md", "# Implementation plan\nprivate body\n- [ ] review " + secret + "\r\n  - [x] done");
  const [event] = importArtifacts([input], opts);
  expect(event).toMatchObject({
    source: "import", kind: "plan.reported", occurred_at: "1970-01-01T00:00:01.000Z",
    actor: { provider: opts.provider, session_id: "import:antigravity:exports" },
    resource: { display: "Implementation plan" },
    operation: { detail: "○ review sk-[REDACTED]\n✓ done" },
    evidence: { classification: "provider-reported", confidence: "probable" },
    privacy: { content_retained: false },
  });
  expect(JSON.stringify(event)).not.toContain("private body");
  expect(importArtifacts([input], opts)).toEqual([event]);
  const extra = importArtifacts([file(secret + ".patch", "+++ b/" + secret)], { ...opts, sessionLabel: secret });
  expect(JSON.stringify([event, ...extra])).not.toContain(secret);
});

it("limits tasks to 20 and ignores invalid JSON and report bodies", () => {
  const [plan, json, report] = importArtifacts([
    file("tasks.txt", "- [X] ok\n".repeat(25)), file("plan.json", "{broken"), file("walkthrough.markdown", "private"),
  ], { provider: "unknown", sessionLabel: "demo" });
  expect(plan.operation.detail?.split("\n")).toHaveLength(20);
  expect(plan.actor.session_id).toBe("import:unknown:demo");
  expect([json.kind, report.kind]).toEqual(["artifact.reported", "artifact.reported"]);
  expect(JSON.stringify([json, report])).not.toMatch(/broken|private/);
});

it("counts only hunk lines, including header-like changes and /dev/null additions", () => {
  const patch = [
    "--- a/foo", "+++ b/foo", "@@ -1,2 +1,2 @@", " context", "--- old", "+++ b/content",
    "@@ -20 +20,2 @@", "-removed", "+replacement", "+another", "\\ No newline at end of file",
    "--- /dev/null", "+++ b/new file.ts\tdate", "@@ -0,0 +1,2 @@", "+first", "+second", "-- footer",
    "--- a/deleted", "+++ /dev/null", "@@ -1 +0,0 @@", "-gone",
  ].join("\r\n");
  const events = importArtifacts([file("plan.diff", patch)], opts);
  expect(events.map(e => e.kind)).toEqual(["artifact.reported", "file.write", "file.write"]);
  expect(events.slice(1).map(e => [e.resource.id, e.resource.display, e.operation.lines_added, e.operation.lines_removed]))
    .toEqual([["foo", "foo", 3, 2], ["new file.ts", "new file.ts", 2, 0]]);
  expect(JSON.stringify(events)).not.toContain("replacement");
});

it("caps both declared and actual bytes and limits the selection to 50", () => {
  const f = file("todo.MD");
  expect(importArtifacts([{ ...f, size: MAX_IMPORT_BYTES + 1 }, { ...f, text: "é".repeat(MAX_IMPORT_BYTES / 2 + 1) }, file("x.db")], opts)).toEqual([]);
  expect(importArtifacts(Array(51).fill({ ...f, size: MAX_IMPORT_BYTES }), opts)).toHaveLength(50);
});

it("allows only imported relative metadata through the file scope exception", () => {
  const [, write] = importArtifacts([file("x.patch", "+++ b/src/a.ts")], opts);
  const ingest = new Ingestor({ roots: [] });
  const event = { ...write, resource: { ...write.resource, id: "import:src/a.ts" } };
  expect(ingest.push(write)).toBe(false);
  expect(ingest.push({ ...event, source: "fallback.fs" })).toBe(false);
  for (const path of ["../outside", "/absolute", "C:\\other", ".env"]) {
    expect(ingest.push({ ...event, resource: { ...event.resource, id: "import:" + path } })).toBe(false);
  }
  expect(ingest.push(event)).toBe(true);
});
