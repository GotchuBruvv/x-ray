import { expect, it } from "vitest";
import { brief, checkPlan, switchLead, taskCounts, parseProgress } from "@xray/engine";
import { parseGitStatus } from "../apps/desktop/electron/projectGit";
import { highlight } from "../apps/desktop/src/lib/highlight";
import { fileLanguage } from "../apps/desktop/src/lib/language";

const old = { folder: ".", goal: "Build it", lead: { agent: "claude-code", model: "opus", effort: "" },
  workers: [{ agent: "codex", model: "", job: "any" }], freedom: "ask", atOnce: 2 };
const workers = [["claude-code", "sonnet"], ["codex", "one"], ["codex", "two"], ["antigravity", "three"], ["antigravity", ""]]
  .map(([agent, model]) => ({ agent, model, job: "any" }));
const shared = { ...old, workers, atOnce: 12, shareEqually: true };
const parts = { programs: {}, claudeSettings: null, codexWrapper: null };

it("keeps old briefs unchanged and validates the new roster and limits", () => {
  const text = brief(checkPlan(old), parts);
  expect(text).toEqual(brief(checkPlan({ ...old, shareEqually: false }), parts));
  expect(text).toContain("You decide who does what");
  expect(text).not.toContain("in turn");
  expect(checkPlan(shared)).toMatchObject(shared);
  expect(checkPlan({ ...shared, workers: Array.from({ length: 20 }, (_, i) => ({ ...workers[0], model: String(i) })) }).workers).toHaveLength(20);
  for (const patch of [
    ...[0, 13, 1.5, "2"].map(atOnce => ({ atOnce })),
    ...[1, "true", null].map(shareEqually => ({ shareEqually })),
    ...[[], null, {}, [null], [workers[0], workers[0]], [{ ...old.lead, job: "any" }],
      Array.from({ length: 129 }, (_, i) => ({ ...workers[0], model: String(i) }))].map(workers => ({ workers })),
    ...[{ model: "a".repeat(121) }, { model: "--flag" }, { model: 1 }, { model: "a&b" }, { model: "/etc/x" }, { model: "a/../b" }, { job: "other" }, { agent: "shell" }]
      .map(w => ({ workers: [{ ...workers[0], ...w }] })),
  ]) expect(() => checkPlan({ ...shared, ...patch })).toThrow();
});

it("lists one command per model and explains assignment and review", () => {
  const text = brief(checkPlan(shared), parts);
  for (const phrase of ['claude -p "<task>" --model opus', 'claude -p "<task>" --model sonnet', " -m one ", " -m two ",
    'agy -p "<task>" --model three', 'agy -p "<task>" --mode', "independent tasks", "in turn", "whole build",
    "up to 12", "Git worktree", "immediately", "must wait", "signed out", "different model", '"who": "Claude Code (opus)"']) expect(text).toContain(phrase);
});

it("keeps the roster and concurrency across same-app and cross-app handovers", () => {
  const plan = checkPlan(shared);
  const same = checkPlan({ ...plan, ...switchLead(plan, "claude-code", "sonnet") });
  const next = checkPlan({ ...same, ...switchLead(same, "codex", "two") });
  expect(next).toMatchObject({ shareEqually: true, atOnce: 12, lead: { agent: "codex", model: "two" } });
  expect(next.workers).toHaveLength(workers.length);
  expect(next.workers).toContainEqual(workers[1]);
  expect(next.workers).toContainEqual(workers[0]);
  expect(next.workers).toContainEqual({ agent: "claude-code", model: "opus", job: "any" });
});

it("counts exact who labels across the whole task list, including long IDs", () => {
  const model = "x".repeat(80), name = `Codex (${model})`;
  const plan = checkPlan({ ...shared, workers: [...workers, { ...workers[1], model }] });
  const tasks = [name, "Codex (two)", name, "Codex", "Antigravity (usual model)"].map((who, i) => ({ who, state: i ? "done" : "doing", text: "task" }));
  const rows = taskCounts(plan, parseProgress(JSON.stringify({ tasks }), 0)!.tasks);
  expect(rows.at(-1)).toEqual({ name, total: 2, done: 1 });
  expect(rows[2].total).toBe(0);
  expect(rows[3].done).toBe(1);
  expect(rows[5].done).toBe(1);
});

it("reads NUL-separated destinations, skips rename sources and deletions and scopes paths", () => {
  const output = "R  src/new name.ts\0src/old.ts\0 M src/\u732b.js\0?? src/ a b\0 D src/gone\0!! src/cache/\0A  outside\0";
  expect(Object.fromEntries(parseGitStatus(output, "src/"))).toEqual({ "new name.ts": "M", "\u732b.js": "M", " a b": "U", cache: "ignored" });
  expect(new Map(parseGitStatus(output)).get("src")).toBe("M");
});

it("escapes file markup with every registered grammar and skips oversized previews", () => {
  for (const ext of "ts js tsx jsx json css html md py cs rs go java sh ps1 yaml toml sql".split(" ")) {
    const [, grammar] = fileLanguage("test." + ext);
    const html = highlight('<script>alert(1)</script><img onerror="x">', grammar, 45);
    expect(html).toContain("&lt;");
    expect(html).not.toMatch(/<(script|img)/);
  }
  expect(highlight("const a = 1", "typescript", 100_000)).toContain("hljs-keyword");
  expect(highlight("const a = 1", "typescript", 100_001)).toBeNull();
});
