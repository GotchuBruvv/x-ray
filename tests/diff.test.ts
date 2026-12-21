import { expect, it } from "vitest";
import { parseDiff, MAX_LINES } from "../apps/desktop/src/lib/diff.ts";

it("resets both counters at each hunk and ignores no-newline markers", () => {
  const diff = parseDiff("f.ts", [
    "--- a/f.ts", "+++ b/f.ts", "@@ -2,2 +2,3 @@ fn", " same", "-old",
    "\\ No newline at end of file", "+new", "+more", "@@ -20 +21 @@", "-x", "+y",
  ].join("\r\n"));
  expect(diff).toMatchObject({ added: 3, removed: 2, truncated: false });
  expect(diff.hunks.map(h => h.lines.map(l => [l.type, l.oldNo, l.newNo, l.text]))).toEqual([
    [[" ", 2, 2, "same"], ["-", 3, null, "old"], ["+", null, 3, "new"], ["+", null, 4, "more"]],
    [["-", 20, null, "x"], ["+", null, 21, "y"]],
  ]);
});

it("skips binary messages", () => {
  expect(parseDiff("f.txt", "Binary files a/f.txt and b/f.txt differ").hunks).toEqual([]);
});

it("skips rename metadata while retaining edits", () => {
  const diff = parseDiff("b.ts", "rename from a.ts\nrename to b.ts\n--- a/a.ts\n+++ b/b.ts\n@@ -0,0 +1 @@\n+edit");
  expect(diff).toMatchObject({ added: 1, removed: 0, hunks: [{ lines: [{ text: "edit" }] }] });
});

it("redacts headers and content and counts beyond the display limit", () => {
  const secret = "sk-" + "a".repeat(32);
  const diff = parseDiff("f.ts", "@@ -0,0 +1,5001 @@ " + secret + "\n+" + secret + "\n" + "+x\n".repeat(MAX_LINES));
  expect(diff.truncated).toBe(true);
  expect(diff.added).toBe(MAX_LINES + 1);
  expect(diff.hunks[0].lines).toHaveLength(MAX_LINES);
  expect(JSON.stringify(diff)).not.toContain(secret);
});
