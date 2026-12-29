import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkPlan, readProgress, removeItem, sideCommand, startProgress } from "@xray/engine";
import { Beside } from "../apps/desktop/electron/beside";

let folder = ""; beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "xray-beside-")); startProgress(folder, ["Sell plants"], ["Draw it"]); }); afterEach(() => { vi.useRealTimers(); rmSync(folder, { recursive: true, force: true }); });
const file = (n: string) => join(folder, ".xray", n), task = (id = "S1") => readProgress(folder)!.tasks.find((t) => t.id === id), say = (o: object) => writeFileSync(file("side-S1.json"), JSON.stringify(o));
const setup = (ai = true, text = "Write the tests") => {
  const term = { exit: null as number | null, text: "npm test sk-secret", end: 18, asks: false }, b = new Beside({ get: () => term as never, text: () => term, privatePrompt: () => term.asks } as never, (s) => s.replace("sk-secret", "[hidden]"));
  const item = b.task(folder, ai ? "Codex" : "Terminal", text); expect(b.follow("t1", folder, item, ai, !!text)).toBe(true); return { b, term, item };
};

it("gives the terminal a task of its own, and follows what the AI in it says", () => {
  const { b } = setup(); expect(task()).toMatchObject({ text: "Write the tests", state: "doing", who: "Codex, another terminal" }); expect(b.has(folder, "S1")).toBe(true);
  b.look(); expect(readFileSync(file("side-S1.txt"), "utf8")).toBe("npm test [hidden]");
  say({ state: "doing", note: "Two of five" }); b.look(); expect(task()).toMatchObject({ state: "doing", note: "Two of five" });
  say({ state: "done", note: "All pass", text: "Something else" }); b.look(); expect(task()).toMatchObject({ state: "done", note: "All pass", text: "Write the tests" });
  writeFileSync(file("side-S1.json"), "{half"); b.look(); expect(task()?.state).toBe("done"); b.look(true);
});
it("puts the task back when the lead wrote an older list, but not when the person took it out", () => {
  const { b } = setup(); say({ state: "doing", note: "Half way" }); b.look();
  removeItem(folder, "task", "S1"); b.look(); expect(task()).toMatchObject({ state: "doing", note: "Half way" });
  b.forget(folder, "S1"); removeItem(folder, "task", "S1"); b.look(); expect(task()).toBeUndefined(); expect(b.has(folder, "S1")).toBe(false);
});
it("gives unfinished work back when the terminal closes, and leaves what is done", () => {
  const { b, term } = setup(); term.exit = 0; b.look(); expect(task()).toMatchObject({ state: "todo", note: expect.stringContaining("side-S1.txt") }); expect(b.has(folder, "S1")).toBe(false);
  const c = setup(false, ""); expect(c.item.id).toBe("S2"); c.term.exit = 0; c.b.look(); expect(task("S2")).toMatchObject({ state: "done" });
  const d = setup(); d.b.look(true); expect(task("S3")?.state).toBe("todo"); // X-RAY closes
});
it("writes nothing while a password is asked for", () => { const { b, term } = setup(false); term.asks = true; b.look(); expect(existsSync(file("side-S1.txt"))).toBe(false); b.look(true); });
it("starts the AI beside a build without the rights to go on unasked, to publish, or with all protections off", () => {
  const plan = checkPlan({ folder, goal: "Shop", lead: { agent: "claude-code", model: "", effort: "" }, workers: [{ agent: "codex", model: "", job: "any" }], atOnce: 1, auto: true, outside: true, fullPermissions: true, freedom: "edits", browser: false });
  const parts = { claudeSettings: null, codexWrapper: null, programs: {} }, claude = sideCommand(plan, { agent: "claude-code", model: "opus" }, "S1", "Write the tests", parts), codex = sideCommand(plan, { agent: "codex", model: "" }, "S1", "", parts);
  expect(claude.args).toEqual(expect.arrayContaining(["--model", "opus", "--permission-mode", "acceptEdits"])); expect(claude.args.join(" ")).not.toMatch(/dangerously|YOUR WORKERS/); expect(claude.args.at(-1)).toMatch(/YOUR TASK \(S1\)\nWrite the tests/);
  expect(codex.args).toEqual(expect.arrayContaining(["-a", "on-request", "-s", "workspace-write"])); expect(codex.args.at(-1)).toMatch(/side-S1\.json.*"text"/);
});
