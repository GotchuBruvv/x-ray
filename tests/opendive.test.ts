import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claudeArgs, codexThread, openDriver, stepText, type DriverNews, type Picture } from "../apps/desktop/electron/diveDriver";
import { diveModel, engineConfig, openDive } from "../apps/desktop/electron/opendive";

const windows = it.runIf(process.platform === "win32");
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dive-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const soon = () => new Promise((r) => setTimeout(r, 20));
const process_ = (sent: Record<string, any>[]) => { const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn(), exitCode: 0 }); c.stdin.on("data", (d: Buffer) => sent.push(...String(d).trim().split("\n").map((l) => JSON.parse(l)))); return c; };

function fake(before?: object, apps = ["claude"], more: object = {}) {
  const sent: Record<string, any>[] = [], told: Record<string, any>[] = [], states: any[] = [], needs = vi.fn(), said: string[] = [];
  let child: any, tell!: (n: DriverNews) => void, busy = false; let look = async (): Promise<Picture | undefined> => ({ data: "x", id: 7 }); const pictures: unknown[] = []; const interrupt = vi.fn(() => { busy = false; }), end = vi.fn();
  const launch = vi.fn((..._a: any[]) => child = process_(sent)), exe = join(dir, "deskdive.exe");
  writeFileSync(exe, "");
  if (before) { mkdirSync(join(dir, "opendive"), { recursive: true }); writeFileSync(join(dir, "opendive", "settings.json"), JSON.stringify(before)); }
  const driver = vi.fn((d: any) => { tell = d.tell; return { get busy() { return busy; }, say: (t: string, p?: Picture) => { busy = true; said.push(t); pictures.push(p); }, interrupt, stop: end, ...more }; });
  const dive = openDive({ dir, exe, lock: (s) => "locked:" + Buffer.from(s).toString("base64"), unlock: (s) => Buffer.from(s.slice(7), "base64").toString(), tell: (e) => told.push(e as object), change: (s) => { states.push(s); }, needsPerson: needs, launch: launch as never, driver: driver as never, eyes: (() => ({ look: () => look(), stop: () => {} })) as never, find: ((p: string) => apps.includes(p) ? { file: p, before: [] } : null) as never });
  return { slow: (f: typeof look) => { look = f; }, pictures, dive, states, sent, told, needs, launch, said, driver, interrupt, end, engine: async (e: object) => { child.stdout.write(JSON.stringify(e) + "\n"); await soon(); }, app: (n: DriverNews) => { if (n.is === "done") busy = false; tell(n); } };
}

windows("starts by itself the next time and tells its state before it has returned", () => {
  // This took every page of X-RAY down from the second start on (alpha.17): the state was asked back from something not made yet.
  const f = fake({ accepted: 2 });
  expect(f.launch).toHaveBeenCalledOnce();
  expect(f.states[0]).toMatchObject({ accepted: true, running: "starting" });
  f.dive.stop();
});
windows("asks again who agreed to the version that sent no pictures", async () => {
  const f = fake({ accepted: true, model: { kind: "local" } });
  expect(f.launch).not.toHaveBeenCalled();
  expect(await f.dive.handle("state", null)).toMatchObject({ accepted: false, again: true, model: { kind: "none" } });
});
windows("is one conversation: changes reach the work that runs, and the next request goes on from it", async () => {
  const f = fake();
  await expect(f.dive.handle("run", { goal: "open Notepad" })).rejects.toThrow("Switch OpenDive on");
  expect((await f.dive.handle("accept", null)).model).toMatchObject({ kind: "app", app: "claude-code" }); // nobody had to choose
  await f.engine({ ev: "ready" });
  await f.dive.handle("run", { goal: " open Notepad " });
  f.app({ is: "step", text: "Opening Notepad" }); f.app({ is: "stepped", ok: true });
  await f.dive.handle("run", { goal: "and write hello" });
  f.app({ is: "done", ok: true, note: "Done, it says hello." });
  await f.dive.handle("run", { goal: "now close it" });
  expect(f.said).toEqual(["open Notepad", "and write hello", "now close it"]);
  expect(f.driver).toHaveBeenCalledOnce();
  expect(f.told.map((e) => e.ev)).toEqual(["task_started", "acting", "acted", "added", "task_done", "task_started"]);
  f.dive.stop(); expect(f.end).toHaveBeenCalled();
});
windows("sends the screen along with a new request, and nothing after a stop", async () => {
  const f = fake({ accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" } });
  await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "one" }); await f.dive.handle("run", { goal: "two" });
  expect(f.pictures).toEqual([{ data: "x", id: 7 }, undefined]); // a change goes to work that has seen the screen
  f.app({ is: "done", ok: true, note: "" });
  let show!: (p: Picture) => void; f.slow(() => new Promise((r) => { show = r; }));
  const run = f.dive.handle("run", { goal: "three" }); await soon(); await f.dive.handle("stop", null); show({ data: "y", id: 8 }); await run;
  expect(f.said).toEqual(["one", "two"]); f.dive.stop();
});
windows("keeps two quick sentences in their order while the first waits for its picture", async () => {
  const f = fake({ accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" } });
  await f.engine({ ev: "ready" }); let n = 0; f.slow(() => new Promise((r) => setTimeout(() => r(undefined), n++ ? 0 : 60)));
  await Promise.all([f.dive.handle("run", { goal: "one" }), f.dive.handle("run", { goal: "two" })]);
  expect(f.said).toEqual(["one", "two"]); expect(f.told.map((e) => e.ev)).toEqual(["task_started", "added"]); f.dive.stop();
});
windows("stops at once, waits when the person takes over, and goes on when asked", async () => {
  const f = fake({ accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" } });
  await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  await f.engine({ ev: "state", state: "paused", cause: "physical_takeover" });
  expect(f.interrupt).toHaveBeenCalled(); expect(f.told.at(-1)).toMatchObject({ ev: "paused" });
  await f.dive.handle("resume", null); await soon();
  expect(f.sent.at(-1)).toEqual({ cmd: "resume" }); expect(f.said.at(-1)).toMatch(/^Go on/);
  await f.dive.handle("stop", null); await soon();
  expect(f.sent.at(-1)).toEqual({ cmd: "stop" }); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "cancelled" });
  f.dive.stop();
});
windows("shows a question of the engine, but has no way to answer it", async () => {
  const f = fake({ accepted: 2 }); await f.engine({ ev: "ready" });
  await f.engine({ ev: "review", text: "Send" }); await f.engine({ ev: "state", state: "reviewing" }); await f.engine({ ev: "state", state: "running" });
  expect(f.needs).toHaveBeenCalledWith("Send? Press Confirm on the screen, or Cancel.");
  expect(f.told.map((e) => e.ev)).toContain("approval_over");
  for (const a of ["answer", "confirm", "approve"]) await expect(f.dive.handle(a, { yes: true })).rejects.toThrow("Unknown action");
  f.dive.stop();
});
windows("keeps the microphone of the engine shut until it is wanted", async () => {
  const f = fake({ accepted: 2 }); await f.engine({ ev: "ready" });
  expect(f.sent.filter((m) => m.cmd === "mute")).toEqual([{ cmd: "mute", on: true }]);
  await f.dive.handle("mic", true); await soon(); expect(f.sent.at(-1)).toEqual({ cmd: "mute", on: false });
  await f.dive.handle("options", { pace: 500 }); await f.engine({ ev: "ready" }); // a new start does not open it again
  expect(f.sent.at(-1)).toEqual({ cmd: "mute", on: true });
  f.dive.stop();
});
windows("keeps a key encrypted, out of files and commands, and never hands it to another server", async () => {
  const f = fake({ accepted: 2 }), m = { kind: "http", url: "https://models.example/v1", model: "m", key: "very-secret", remote: true };
  const key = async () => { await f.engine({ ev: "ready" }); await f.dive.handle("wake", null); return f.driver.mock.calls.at(-1)![0].server; };
  const s = await f.dive.handle("model", m), last = () => f.launch.mock.calls.at(-1)!;
  expect(await key()).toEqual({ url: m.url, key: "very-secret" });
  expect(JSON.stringify([s, last()[1], last()[2]]) + readFileSync(join(dir, "opendive", "settings.json"), "utf8") + readFileSync(join(dir, "opendive", "engine", "deskdive.toml"), "utf8")).not.toContain("very-secret");
  await f.dive.handle("model", { ...m, key: "" }); expect((await key()).key).toBe("very-secret");
  await f.dive.handle("model", { ...m, key: "", url: "https://other.example/v1" }); expect((await key()).key).toBe("");
  f.dive.stop();
});
it("takes only whole model settings, and no server elsewhere without a yes", () => {
  expect(diveModel({ kind: "http", url: "http://localhost:11434/v1/", model: "qwen", key: "", remote: false })).toMatchObject({ url: "http://localhost:11434/v1" });
  for (const bad of [null, { kind: "x" }, { kind: "local" }, { kind: "app", app: "calc.exe", model: "", effort: "" }, { kind: "app", app: "codex", model: "--sandbox danger", effort: "" }, { kind: "app", app: "codex", model: "", effort: "extreme" }, { kind: "live", live: "other", key: "k" }, { kind: "http", url: "https://models.example", model: "m", key: "", remote: false }, { kind: "http", url: "file:///c", model: "m", key: "", remote: true }, { kind: "http", url: "https://a:b@c.d", model: "m", key: "", remote: true }, { kind: "http", url: "http://x", model: "", key: "", remote: true }]) expect(() => diveModel(bad)).toThrow();
});
it("writes settings that keep DeskDive's own questions on, and blocks programs by their real names", () => {
  const base = { url: "", model: "", remote: false, app: "" as const, appModel: "", effort: "", live: "gemini" as const, lockedKey: "" };
  const c = engineConfig({ model: { ...base, kind: "live" }, pace: 0, blocked: ["Excel", "a.exe"] }, true);
  expect(c).toContain('execution_mode = "standard"'); expect(c).toContain('kind = "gemini-live"'); expect(c).toContain('speech = "passthrough"');
  expect(c).toContain('excluded_apps = ["excel","excel.exe","a.exe"]');
  expect(engineConfig({ model: { ...base, kind: "app" }, pace: 500, blocked: [] }, false)).toContain('brain = "disabled"');
});

windows("does everything without asking only after the person switched that on, and remembers what was said over a new start", async () => {
  const f = fake({ accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" }, free: "yes" });
  expect((await f.dive.handle("state", null)).free).toBe(false); expect(f.launch.mock.calls[0]![2].env.OPENDIVE_FREE).toBe("");
  await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "one" }); expect(f.driver.mock.calls[0]![0].trusted).toBe(false);
  await expect(f.dive.handle("free", "true")).rejects.toThrow("Invalid"); await expect(f.dive.handle("free", true)).rejects.toThrow("Press Stop first"); // while it works, its own click could have done that
  await f.dive.handle("stop", null); expect((await f.dive.handle("free", true)).free).toBe(true);
  expect(f.interrupt).toHaveBeenCalled(); expect(f.launch).toHaveBeenCalledTimes(2); expect(f.launch.mock.calls[1]![2].env.OPENDIVE_FREE).toBe("1");
  f.driver.mock.calls[0]![0].past.push("The person said: one"); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "two" }); expect(f.driver.mock.calls[1]![0]).toMatchObject({ trusted: true, past: ["The person said: one"] });
  await f.dive.handle("fresh", null); expect(f.driver.mock.calls[2]![0].past).toEqual([]);
  expect((await f.dive.handle("off", null)).free).toBe(false); // whoever switches it on again reads the warning first, and begins with the careful way
  f.dive.stop();
});
windows("takes words that are still being said also while working", async () => {
  const f = fake({ accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" } }), ahead = vi.fn();
  await f.dive.handle("ahead", { text: "a", rests: true }); await f.engine({ ev: "ready" });
  f.driver.mockImplementationOnce((() => ({ busy: false, say: vi.fn(), interrupt: vi.fn(), stop: vi.fn(), free: vi.fn(), ahead })) as never);
  await f.dive.handle("ahead", { text: "save it", rests: true }); expect(ahead).toHaveBeenCalledWith("save it", true); expect(f.told).toEqual([]);
  await f.dive.handle("run", { goal: "save it" }); await f.dive.handle("ahead", { text: "and close", rests: true }); expect(ahead).toHaveBeenLastCalledWith("and close", true); f.dive.stop();
});
describe("the apps that think", () => {
  const setup = (app: any, sent: any[], news: DriverNews[]) => { let child: any; const d = openDriver({ app, program: { file: "x", before: [] }, model: "", effort: "low", dir, tools: { command: "deskdive.exe", args: ["mcp"], env: {} }, tell: (n) => news.push(n), launch: (() => child = process_(sent)) as never }); return { d, hear: async (m: object) => { child.stdout.write(JSON.stringify(m) + "\n"); await soon(); } }; };
  it("get the six desktop tools and nothing else", () => {
    const d = { app: "claude-code", program: { file: "x", before: [] }, model: "sonnet", effort: "low", dir, tools: { command: "deskdive.exe", args: ["mcp"], env: {} }, tell: () => {} } as const, a = claudeArgs(d as never);
    expect(a[a.indexOf("--tools") + 1]).toBe(""); expect(a).toContain("--strict-mcp-config"); expect(a[a.indexOf("--allowedTools") + 1]).toBe("mcp__deskdive"); expect(a.join(" ")).not.toMatch(/dangerously/);
    const c = codexThread(d as never); expect(c).toMatchObject({ sandbox: "read-only", approvalPolicy: "never" }); expect(c.config["features.shell_tool"]).toBe(false);
  });
  it("Claude hears a change while it works, and a stopped turn tells nothing", async () => {
    const sent: any[] = [], news: DriverNews[] = [], { d, hear } = setup("claude-code", sent, news);
    d.say("one"); d.say("two"); await soon();
    expect(sent.map((m) => m.message.content[0].text)).toEqual(["one", "two"]);
    await hear({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__deskdive__desktop_act", input: { action: { click: { target: { point: { x: 0, y: 0 } }, button: "left", count: 1 } } } }] } });
    d.interrupt(); await soon(); expect(sent.at(-1).request.subtype).toBe("interrupt");
    await hear({ type: "result", subtype: "error_during_execution", is_error: true, result: "" });
    d.say("three"); await soon(); await hear({ type: "result", subtype: "success", result: "Done." });
    expect(news).toEqual([{ is: "step", text: "Clicking" }, { is: "done", ok: true, note: "Done." }]);
  });
  it("Codex puts a change into the turn that runs, and allows only our own tools", async () => {
    const sent: any[] = [], news: DriverNews[] = [], { d, hear } = setup("codex", sent, news);
    await soon(); await hear({ id: 1, result: {} }); await hear({ id: 2, result: { thread: { id: "t" } } });
    d.say("one"); await soon(); expect(sent.at(-1)).toMatchObject({ method: "turn/start", params: { threadId: "t" } });
    await hear({ id: 3, result: { turn: { id: "u" } } }); d.say("two"); await soon();
    expect(sent.at(-1)).toMatchObject({ method: "turn/steer", params: { expectedTurnId: "u" } });
    await hear({ id: 90, method: "mcpServer/elicitation/request", params: { serverName: "deskdive" } }); expect(sent.at(-1).result.action).toBe("accept");
    await hear({ id: 91, method: "item/commandExecution/requestApproval", params: {} }); expect(sent.at(-1).error).toBeTruthy();
    await hear({ method: "turn/completed", params: { threadId: "t", turn: { id: "u", status: "completed" } } });
    expect(news.at(-1)).toMatchObject({ is: "done", ok: true });
  });
  it("Claude: nothing of a stopped turn comes through, and the next request waits for its end", async () => {
    const sent: any[] = [], news: DriverNews[] = [], { d, hear } = setup("claude-code", sent, news);
    d.say("one"); d.interrupt(); d.say("two"); await soon();
    expect(sent.filter((m) => m.type === "user")).toHaveLength(1);
    await hear({ type: "assistant", message: { content: [{ type: "tool_use", name: "desktop_act", input: { action: { text: "x" } } }] } });
    expect(news).toEqual([]);
    await hear({ type: "result", subtype: "error_during_execution", is_error: true });
    expect(sent.at(-1).message.content[0].text).toBe("two"); expect(news).toEqual([]);
    d.interrupt(); d.stop();
  });
  it("Codex: a change that was refused after Stop does not begin again", async () => {
    const sent: any[] = [], news: DriverNews[] = [], { d, hear } = setup("codex", sent, news);
    await soon(); await hear({ id: 1, result: {} }); await hear({ id: 2, result: { thread: { id: "t" } } });
    d.say("one"); await soon(); await hear({ id: 3, result: { turn: { id: "u" } } }); d.say("two"); await soon();
    d.interrupt(); await hear({ id: 4, error: { message: "no active turn" } });
    expect(sent.filter((m) => m.method === "turn/start")).toHaveLength(1);
    await hear({ method: "item/started", params: { threadId: "t", item: { type: "mcpToolCall", tool: "desktop_act", arguments: { action: { text: "x" } } } } });
    expect(news).toEqual([]); d.stop();
  });
  it("tell the model the number of the picture it gets", async () => {
    const sent: any[] = [], { d } = setup("claude-code", sent, []); d.say("one", { data: "abc", id: 12 }); await soon();
    expect(sent[0].message.content[0].source.data).toBe("abc"); expect(sent[0].message.content[1].text).toContain('"seen":12'); d.stop();
  });
  it("say what they do without repeating what is typed", () => {
    expect(stepText("mcp__deskdive__desktop_act", { action: { text: "my secret" } })).toBe("Typing");
    expect(stepText("deskdive_desktop_act", { update: { semantic_action: { intent: "open_url", target: "https://x.y", expected_effect: "" } } })).toBe("Opening https://x.y");
    expect(stepText("desktop_observe", {})).toBe("Looking"); expect(stepText("session_status", {})).toBe("");
  });
});

const app = { accepted: 2, model: { kind: "app", app: "claude-code", appModel: "", effort: "low" } };
windows("answers while the person has the mouse, and goes on by itself when they let go", async () => {
  const free = vi.fn(), f = fake(app, ["claude"], { free }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  await f.engine({ ev: "state", state: "paused", cause: "physical_takeover" }); expect(free).toHaveBeenLastCalledWith(false); expect(f.interrupt).not.toHaveBeenCalled();
  await f.dive.handle("run", { goal: "what is this?" }); await soon(); expect(f.said.at(-1)).toBe("what is this?"); expect(free).toHaveBeenLastCalledWith(false); expect(f.sent.at(-1)).not.toEqual({ cmd: "resume" }); // the mouse stays theirs
  await f.engine({ ev: "state", state: "ready" }); expect(free).toHaveBeenLastCalledWith(true, expect.stringContaining("used the mouse")); expect(f.told.some((e) => e.ev === "task_done" || e.ev === "paused")).toBe(false); f.dive.stop();
});
windows("asks the engine again until it goes on after a fault, but not after Esc twice", async () => {
  const free = vi.fn(), f = fake(app, ["claude"], { free }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  await f.engine({ ev: "state", state: "paused", cause: "monitor_lost" }); await new Promise((r) => setTimeout(r, 700)); expect(f.sent.filter((m) => m.cmd === "recover").length).toBeGreaterThan(1); expect(f.sent.some((m) => m.cmd === "resume")).toBe(false);
  await f.engine({ ev: "state", state: "ready" }); expect(free).toHaveBeenLastCalledWith(true, expect.any(String));
  await f.engine({ ev: "state", state: "terminated" }); expect(f.interrupt).toHaveBeenCalled(); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "cancelled" }); f.dive.stop();
});
windows("goes on with the work after its engine ended, unless it was stopped", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  f.launch.mock.results[0]!.value.emit("exit", 1); expect(f.told.some((e) => e.ev === "task_done")).toBe(false); await new Promise((r) => setTimeout(r, 1100)); expect(f.launch).toHaveBeenCalledTimes(2);
  await f.engine({ ev: "ready" }); expect(f.said.at(-1)).toMatch(/^Go on/); f.launch.mock.results[1]!.value.emit("exit", 1); await f.dive.handle("stop", null); await new Promise((r) => setTimeout(r, 1100));
  const said = f.said.length; await f.engine({ ev: "ready" }); expect(f.said).toHaveLength(said); f.dive.stop();
});
windows("writes what a live model says on the screen, and lets it go on after the person used the mouse", async () => {
  const f = fake({ accepted: 2, model: { kind: "live", live: "gemini", lockedKey: "locked:" + Buffer.from("k").toString("base64") } }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "sort my files" });
  await f.engine({ ev: "state", state: "running" }); await f.engine({ ev: "text", text: "I am sorting them." }); expect(f.told.at(-1)).toEqual({ ev: "said", text: "I am sorting them." });
  await f.engine({ ev: "done", id: 1, outcome: "cancelled", hands: true }); await new Promise((r) => setTimeout(r, 300)); await f.engine({ ev: "state", state: "paused", cause: "physical_takeover" }); expect(f.told.some((e) => e.ev === "task_done")).toBe(false);
  await f.engine({ ev: "state", state: "ready" }); expect(f.sent.at(-1)).toMatchObject({ cmd: "say", id: 2, text: expect.stringContaining("sort my files") }); await f.engine({ ev: "state", state: "listening" }); expect(f.told.some((e) => e.ev === "task_done")).toBe(false); // it has only just been asked
  await f.engine({ ev: "state", state: "running" });
  await f.engine({ ev: "done", id: 2, outcome: "completed" }); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "verified" }); f.dive.stop();
});
windows("does not go on by itself after a Pause that came while it was trying to", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  await f.engine({ ev: "state", state: "paused", cause: "monitor_lost" }); await f.engine({ ev: "state", state: "paused", cause: "operator" }); expect(f.told.at(-1)).toMatchObject({ ev: "paused" }); expect(f.interrupt).toHaveBeenCalled();
  const n = f.sent.length; await new Promise((r) => setTimeout(r, 1200)); expect(f.sent).toHaveLength(n); f.dive.stop();
});
windows("leaves the mouse to the person who speaks while they use it", async () => {
  const free = vi.fn(), f = fake(app, ["claude"], { free }); await f.engine({ ev: "ready" }); await f.engine({ ev: "state", state: "paused", cause: "physical_takeover" }); // nothing runs yet
  await f.dive.handle("run", { goal: "what is this?" }); await f.dive.handle("mic", true); expect(free).toHaveBeenLastCalledWith(false); expect(f.sent.some((m) => m.cmd === "resume")).toBe(false); expect(f.said.at(-1)).toBe("what is this?");
  await f.engine({ ev: "state", state: "ready" }); expect(free).toHaveBeenLastCalledWith(true, expect.any(String)); f.dive.stop();
});
windows("tells the island of a second stop, so that words from before it do not start anything", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.engine({ ev: "state", state: "terminated" }); await f.engine({ ev: "state", state: "terminated" }); expect(f.told.filter((e) => e.ev === "stopped")).toHaveLength(2); f.dive.stop();
});
windows("believes the result of a live request and not the engine that is ready again", async () => {
  const f = fake({ accepted: 2, model: { kind: "live", live: "gemini", lockedKey: "locked:" + Buffer.from("k").toString("base64") } }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" });
  await f.engine({ ev: "state", state: "running" }); await f.engine({ ev: "state", state: "ready" }); expect(f.told.some((e) => e.ev === "task_done")).toBe(false);
  await f.engine({ ev: "done", id: 1, outcome: "failed", text: "It broke." }); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "failed" }); f.dive.stop();
});
windows("does not take back the words after a stop that was said, and keeps a Pause right after a no", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" }); await f.dive.handle("stop", null); await f.engine({ ev: "state", state: "terminated" }); expect(f.told.some((e) => e.ev === "stopped")).toBe(false);
  await f.engine({ ev: "state", state: "terminated" }); expect(f.told.at(-1)).toEqual({ ev: "stopped" }); // Esc twice after it
  await f.dive.handle("run", { goal: "g" }); await f.engine({ ev: "state", state: "ready" }); await f.engine({ ev: "state", state: "reviewing" }); await f.engine({ ev: "state", state: "paused", cause: "operator" }); expect(f.sent.at(-1)).toEqual({ cmd: "recover", refused: true });
  await f.engine({ ev: "state", state: "paused", cause: "operator" }); expect(f.told.at(-1)).toMatchObject({ ev: "paused" }); await f.dive.handle("resume", null); expect(f.sent.at(-1)).toEqual({ cmd: "resume" }); f.dive.stop();
});

const clears = (f: ReturnType<typeof fake>) => f.told.filter((e) => e.ev === "clear").length;
windows("takes everything off the screen with every stop, also when nothing works, when it is switched off and when its engine ends", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("stop", null);
  expect(clears(f)).toBe(1); expect(f.sent.at(-1)).toEqual({ cmd: "stop" }); expect(f.told.some((e) => e.ev === "task_done")).toBe(false);
  await f.engine({ ev: "state", state: "terminated" }); expect(clears(f)).toBe(1); // only the answer to it
  await f.engine({ ev: "state", state: "terminated" }); expect(clears(f)).toBe(2); // Esc twice
  f.launch.mock.results[0]!.value.emit("exit", 1); expect(clears(f)).toBe(3);
  await f.dive.handle("off", null); expect(clears(f)).toBe(4);
});
windows("shows nothing any more that comes from before a stop", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "g" }); await f.dive.handle("stop", null);
  const n = f.told.length; f.app({ is: "draw", shape: { is: "label", x: 1, y: 1, text: "late" } } as never); f.app({ is: "said", text: "late" } as never); f.app({ is: "step", text: "Clicking" }); expect(f.told).toHaveLength(n);
  await f.dive.handle("run", { goal: "next" }); f.app({ is: "said", text: "new" } as never); expect(f.told.at(-1)).toEqual({ ev: "said", text: "new" }); f.dive.stop();
});
windows("does not take the engine's late answer to a stop for a stop of the next request", async () => {
  const f = fake(app, ["claude"], { free: () => {} }); await f.engine({ ev: "ready" }); await f.dive.handle("run", { goal: "one" });
  await f.dive.handle("stop", null); await f.dive.handle("stop", null); await f.dive.handle("run", { goal: "two" }); expect(f.sent.at(-1)).toEqual({ cmd: "resume" });
  const n = f.told.length; for (const state of ["paused", "terminated", "terminated", "ready"]) await f.engine({ ev: "state", state, cause: state === "paused" ? "operator" : null });
  expect(f.told).toHaveLength(n); await f.engine({ ev: "state", state: "terminated" }); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "cancelled" }); f.dive.stop();
});
windows("stops at a click of the person only while it carries out steps", async () => {
  const more = { free: () => {}, acting: false }, f = fake(app, ["claude"], more), click = () => f.engine({ ev: "state", state: "paused", cause: "physical_takeover", click: true }), stopped = () => f.sent.filter((m) => m.cmd === "stop").length;
  const driver = () => f.driver.mock.results.at(-1)!.value; await f.engine({ ev: "ready" }); await click(); await f.dive.handle("run", { goal: "g" }); await click(); expect(stopped()).toBe(0); // it thinks or watches
  expect(f.told.some((e) => e.ev === "yours")).toBe(false); // and it is no news of the state
  driver().acting = true; await click(); expect(stopped()).toBe(1); expect(f.told.at(-1)).toMatchObject({ ev: "task_done", verdict: "cancelled" }); await f.engine({ ev: "state", state: "terminated" });
  await f.dive.handle("run", { goal: "how do I print?", show: true }); await click(); expect(stopped()).toBe(1); await f.dive.handle("stop", null); await f.engine({ ev: "state", state: "terminated" });
  expect((await f.dive.handle("click", false)).click).toBe(false); await f.dive.handle("run", { goal: "g" }); await click(); expect(stopped()).toBe(2); f.dive.stop();
  expect(JSON.parse(readFileSync(join(dir, "opendive", "settings.json"), "utf8")).click).toBe(false); const again = fake(); expect((await again.dive.handle("state", null)).click).toBe(false); again.dive.stop();
});
windows("lets a click stop a live model within two seconds of its last step, and listens on", async () => {
  const f = fake({ accepted: 2, model: { kind: "live", live: "gemini", lockedKey: "locked:" + Buffer.from("k").toString("base64") } }), click = () => f.engine({ ev: "state", state: "running", click: true }), stopped = () => f.sent.filter((m) => m.cmd === "stop").length;
  await f.engine({ ev: "ready" }); expect((await f.dive.handle("state", null)).click).toBe(true); await f.dive.handle("mic", true); await f.dive.handle("run", { goal: "g" }); await f.engine({ ev: "state", state: "running" });
  await f.engine({ ev: "step", text: "Looking" }); await click(); expect(stopped()).toBe(0);
  await f.engine({ ev: "step", text: "Clicking" }); await f.engine({ ev: "stepped" }); const now = Date.now(), clock = vi.spyOn(Date, "now").mockReturnValue(now + 2500); await click(); expect(stopped()).toBe(0);
  clock.mockReturnValue(now + 500); await click(); expect(stopped()).toBe(1); clock.mockRestore();
  await f.engine({ ev: "state", state: "terminated" }); expect(f.sent.at(-1)).toEqual({ cmd: "resume" }); f.dive.stop();
});
