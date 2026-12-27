import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { contentDir, contentSettings, contentSpecs, writePlaybooks } from "../packages/engine/src/content.ts";

const folder = () => mkdtempSync(join(tmpdir(), "content-"));
test("the first version of the playbooks is written once and never over the person's words", () => {
  const d = folder(); mkdirSync(join(d, "launch-video"));
  expect(writePlaybooks(d)).toEqual({ films: "launch-video", goal: 5, post: "15:50", check: "20:30" });
  writeFileSync(join(contentDir(d), "maker.md"), "mine");
  writeFileSync(join(contentDir(d), "settings.json"), JSON.stringify({ films: "../x", goal: 7, post: "9:00", check: "21:00" }));
  writePlaybooks(d);
  expect(readFileSync(join(contentDir(d), "maker.md"), "utf8")).toBe("mine");
  expect(contentSettings(d)).toEqual({ films: "launch-video", goal: 7, post: "15:50", check: "21:00" });
  expect(contentSettings(folder()).films).toBe("videos");
});
test("each agent knows its files, and only two have daily work", () => {
  const d = folder(), specs = contentSpecs(d);
  expect(specs.map((s) => [s.role, s.routine?.time ?? null])).toEqual([["maker", null], ["poster", "15:50"], ["checker", "20:30"]]);
  for (const s of specs) expect(s.description).toContain(join(contentDir(d), `${s.role}.md`));
});
test("nothing is written through a link that leads out of the project", () => {
  const d = folder(), other = folder(); symlinkSync(other, join(d, ".xray"), "junction");
  expect(() => writePlaybooks(d)).toThrow("leads out");
});
