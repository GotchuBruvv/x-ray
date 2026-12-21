import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { brief, checkPlan, earlierTasks, earlierText, findSessions, leaveNote, readProgress, readTaskList, startProgress } from "@xray/engine";

const top = mkdtempSync(join(tmpdir(), "xray-sessions-")), home = join(top, "home"), project = join(top, "my project"), other = join(top, "my project two");
afterAll(() => rmSync(top, { recursive: true, force: true }));
const put = (path: string, ...lines: unknown[]) => { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, lines.map((l) => typeof l === "string" ? l : JSON.stringify(l)).join("\n")); };
const key = (p: string) => p.replace(/[^A-Za-z0-9]/g, "-"), id = "01a298e7-ac1d-7603-8878-06fbb08b5704";

put(join(home, ".claude/projects", key(project), `${id}.jsonl`), { type: "ai-title", aiTitle: "Build the clock" },
  { type: "user", cwd: project, message: { role: "user", content: "Build a clock. My key is sk-abcdefghijklmnopqrstuvwx" } }, { type: "user", isMeta: true, message: { content: "hidden" } }, { type: "user", message: { content: "<command-name>/x</command-name>" } },
  { type: "assistant", message: { content: [{ type: "thinking", thinking: "PRIVATE THOUGHT" }, { type: "text", text: "I made the face." }, { type: "tool_use", name: "Write", input: { file_path: join(project, "clock.js") } }, { type: "tool_use", name: "Write", input: { file_path: join(project, ".env") } },
    { type: "tool_use", name: "TaskCreate", input: { subject: "Draw the face" } }, { type: "tool_use", name: "TaskCreate", input: { subject: "Add the hands" } }, { type: "tool_use", name: "TaskUpdate", input: { taskId: "1", status: "completed" } }, { type: "tool_use", name: "TaskUpdate", input: { taskId: "2", status: "in_progress" } }] } }, "{broken");
// the same folder name to Claude Code, but another project
put(join(home, ".claude/projects", key(other), "x1.jsonl"), { type: "user", cwd: other, message: { content: "Not this one" } });
put(join(home, ".claude/projects", key(project), "x2.jsonl"), { type: "user", cwd: join(project, "..", "my project two"), message: { content: "Not this one either" } });
put(join(home, ".codex/sessions/2026/12/21", `rollout-a-${id}.jsonl`), { type: "session_meta", payload: { cwd: project } }, { payload: { type: "item_completed", item: { type: "UserMessage", content: [{ text: "Test the clock" }] } } }, { payload: { type: "item_completed", item: { type: "Reasoning", raw_content: "PRIVATE THOUGHT", summary_text: "PRIVATE THOUGHT" } } },
  { payload: { type: "item_completed", item: { type: "FileChange", changes: { [join(project, "clock.test.js")]: {} } } } }, { payload: { type: "function_call", name: "update_plan", arguments: JSON.stringify({ plan: [{ step: "Write the test", status: "completed" }, { step: "Draw the face", status: "pending" }] }) } });
const agy = join(home, ".gemini/antigravity-cli"); mkdirSync(agy, { recursive: true });
const db = new DatabaseSync(join(agy, "conversation_summaries.db"));
db.exec("CREATE TABLE conversation_summaries (conversation_id, title, preview, last_modified_time, workspace_uris, nesting_depth)");
db.prepare("INSERT INTO conversation_summaries VALUES (?,?,?,?,?,0)").run("abcd-1234", "", "Review the clock", "2026-12-21 10:34:53.721021+00:00", JSON.stringify([`file:///${encodeURI(project.replace(/\\/g, "/").replace(/^\//, ""))}`])); db.close();
put(join(agy, "brain/abcd-1234/.system_generated/logs/transcript.jsonl"), { type: "USER_INPUT", content: "<USER_REQUEST>\nReview the clock\n</USER_REQUEST>" }, { type: "PLANNER_RESPONSE", content: "It is fine.", thinking: "PRIVATE THOUGHT" });
put(join(agy, "brain/abcd-1234/task.md"), "- [x] Read it\n- [/] Check the hands\n- [ ] Report");
put(join(home, ".gemini/tmp", createHash("sha256").update(project).digest("hex"), "chats/session-1.json"), { messages: [{ type: "user", content: "Name the clock" }, { type: "gemini", content: [{ thought: true, text: "PRIVATE THOUGHT" }, { text: "Call it Tock." }], thoughts: [{ description: "PRIVATE THOUGHT" }] }] });

describe("earlier sessions", () => {
  const list = findSessions(project, home), of = (a: string) => list.find((s) => s.agent === a)!;
  it("finds what every app did in this folder, and only in this one", () => {
    expect(list).toHaveLength(4);
    expect(of("claude-code")).toMatchObject({ title: "Build the clock", asked: 1, done: 1, total: 2, files: 1, open: true });
    expect(of("codex")).toMatchObject({ title: "Test the clock", done: 1, total: 2, files: 1 });
    expect(of("antigravity")).toMatchObject({ title: "Review the clock", done: 1, total: 3, open: false });
    expect(of("gemini-cli")).toMatchObject({ title: "Name the clock", asked: 1 });
  });
  it("hands over requests, answers and tasks, but no thinking and no keys", () => {
    const text = earlierText(list);
    expect(text).toContain("I made the face."); expect(text).toContain("- [/] Add the hands"); expect(text).toContain("clock.js");
    expect(text).not.toMatch(/PRIVATE|hidden|command-name|sk-abc|\.env/);
  });
  it("starts the progress bar where they stopped", () => {
    const tasks = earlierTasks(list), draw = tasks.find((t) => t.text === "Draw the face");
    expect(tasks.filter((t) => t.text === "Draw the face")).toHaveLength(1); expect(draw).toBeTruthy();
    mkdirSync(project, { recursive: true }); leaveNote(project, "last-terminal.txt", "old");
    startProgress(project, ["Finish"], [], undefined, false, tasks); leaveNote(project, "earlier.md", earlierText(list));
    expect(readProgress(project)!.tasks.filter((t) => t.state === "done").length).toBeGreaterThan(1);
    expect(() => readFileSync(join(project, ".xray/last-terminal.txt"))).toThrow();
  });
  it("reads task lists", () => expect(readTaskList("- [ ] a\n  - [x] `b` <!-- id: 1 -->\ntext")).toEqual([{ text: "a", state: "todo" }, { text: "b", state: "done" }]));
});

describe("plan first", () => {
  const plan = (x = {}) => checkPlan({ folder: "C:/p", goal: "g", lead: { agent: "codex", model: "", effort: "" }, workers: [], atOnce: 1, freedom: "ask", ...x });
  it("asks for a plan only when that was chosen, and names the earlier work", () => {
    const none = { claudeSettings: null, codexWrapper: null, programs: {} };
    expect(brief(plan({ planFirst: true, sessions: [`codex:${id}`] }), none)).toMatch(/earlier\.md[\s\S]*PLAN FIRST/);
    expect(brief(plan(), none)).not.toMatch(/PLAN FIRST|EARLIER WORK/);
    expect(() => plan({ sessions: ["codex:../../x"] })).toThrow();
  });
  it("keeps an unreadable progress file, and nothing of another build", () => {
    const dir = join(top, "p2"); mkdirSync(join(dir, ".xray"), { recursive: true }); writeFileSync(join(dir, ".xray/progress.json"), "{half"); writeFileSync(join(dir, ".xray/earlier.md"), "old");
    startProgress(dir, ["G"], [], undefined, true);
    expect(readFileSync(join(dir, ".xray/progress-unreadable.json"), "utf8")).toBe("{half"); expect(readProgress(dir)!.goals).toHaveLength(1);
    startProgress(dir, ["G"]); expect(() => readFileSync(join(dir, ".xray/earlier.md"))).toThrow();
  });
});
