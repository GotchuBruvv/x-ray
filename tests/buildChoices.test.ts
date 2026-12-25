import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { checkPlan } from "@xray/engine";
import { BuildChoices, rightsOf, within } from "../apps/desktop/electron/buildChoices";

let dir: string, project: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "xray-choices-")); project = join(dir, "p"); mkdirSync(project); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const plan = (x: object = {}) => checkPlan({ folder: project, goal: "Secret wish", goals: [], tasks: [], lead: { agent: "claude-code", model: "", effort: "" }, workers: [{ agent: "codex", model: "", job: "any" }], atOnce: 2, freedom: "ask", ...x });

it("asks once for a project and remembers it after a new start, but nothing that was asked for", () => {
  const free = plan({ auto: true, outside: true }), c = new BuildChoices(dir);
  expect(c.allows(free)).toBe(false); c.keep(free, true);
  const again = new BuildChoices(dir);
  expect(again.allows(free)).toBe(true); expect(again.get(project).plan).toMatchObject({ auto: true, outside: true, freedom: "edits" });
  expect(readFileSync(join(dir, "build-choices.json"), "utf8")).not.toContain("Secret wish");
  again.askAgain(project); expect(again.allows(free)).toBe(false); expect(again.get(project).plan).toMatchObject({ auto: true });
});
it("asks again for more than was agreed to", () => {
  const c = new BuildChoices(dir); c.keep(plan({ freedom: "edits" }), true);
  expect(c.allows(plan({ freedom: "edits" }))).toBe(true);
  for (const more of [{ auto: true }, { freedom: "edits", outside: true }, { freedom: "edits", fullPermissions: true }, { freedom: "edits", workers: [{ agent: "antigravity", model: "", job: "any" }] }]) expect(c.allows(plan(more))).toBe(false);
  expect(c.allows(plan({ freedom: "edits" }), true)).toBe(false);
  c.keep(plan({ auto: true, fullPermissions: true }), false); expect(c.allows(plan({ auto: true }))).toBe(false); expect(c.get(project).plan).not.toHaveProperty("fullPermissions");
  expect(within(rightsOf(plan()), undefined)).toBe(false);
  c.askAgain(project); c.keep(plan({ freedom: "edits", browser: false }), true); expect(c.allows(plan({ freedom: "edits", browser: false }))).toBe(true);
  for (const more of [{ freedom: "edits", yesMode: true, browser: false }, { freedom: "edits", browser: true }]) expect(c.allows(plan(more))).toBe(false);
});
it("never adds two agreements up to something that nobody agreed to", () => {
  const c = new BuildChoices(dir), one = { workers: [] }, codex = { ...one, lead: { agent: "codex", model: "", effort: "" } };
  c.keep(plan({ ...one, freedom: "edits", fullPermissions: true }), true); c.keep(plan({ ...codex, freedom: "edits" }), true);
  expect(c.allows(plan({ ...one, freedom: "edits", fullPermissions: true }))).toBe(true); expect(c.allows(plan({ ...codex, freedom: "edits" }))).toBe(true);
  expect(c.allows(plan({ ...codex, freedom: "edits", fullPermissions: true }))).toBe(false);
});
it("keeps the choices of a worktree with its project", () => {
  const tree = join(dir, "tree"), git = join(project, ".git", "worktrees", "tree"), c = new BuildChoices(dir); for (const d of [tree, git]) mkdirSync(d, { recursive: true });
  writeFileSync(join(git, "commondir"), "../.."); writeFileSync(join(git, "gitdir"), join(tree, ".git")); writeFileSync(join(tree, ".git"), `gitdir: ${git}`);
  c.keep(plan({ folder: tree, freedom: "edits" }), true); expect(c.allows(plan({ freedom: "edits" }))).toBe(true); expect(c.allows(plan({ folder: tree, freedom: "edits" }))).toBe(true);
  rmSync(join(tree, ".git")); expect(c.allows(plan({ folder: tree, freedom: "edits" }))).toBe(false);
});
it("knows a project that was opened by a link", () => {
  const c = new BuildChoices(dir), link = join(dir, "link"); symlinkSync(project, link, "junction");
  c.keep(plan({ folder: link, freedom: "edits" }), true); expect(c.allows(plan({ freedom: "edits" }))).toBe(true); expect(c.get(link).agreed).toBe(true);
});
it("does not take answers from a file that is broken or from the project", () => {
  mkdirSync(join(project, ".xray")); writeFileSync(join(project, ".xray", "build-choices.json"), "{}"); writeFileSync(join(dir, "build-choices.json"), JSON.stringify({ [project]: { plan: 5, agreed: { edits: "yes", apps: "all" } } }));
  const c = new BuildChoices(dir); expect(c.allows(plan({ freedom: "edits" }))).toBe(false); expect(c.get(project).plan).toBeNull();
});
