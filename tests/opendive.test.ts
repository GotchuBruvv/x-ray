import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appCommand, diveModel, fetchFile, openDive } from "../apps/desktop/electron/opendive";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dive-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fake() {
  const sent: Record<string, any>[] = [], tell = vi.fn(), needs = vi.fn(), states: unknown[] = [];
  let child: any;
  const launch = vi.fn(() => { child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() }); child.stdin.on("data", (d: Buffer) => sent.push(...String(d).trim().split("\n").map((l) => JSON.parse(l)))); return child; });
  const exe = join(dir, "opendive.exe");
  writeFileSync(exe, "");
  const dive = openDive({ dir, exe, lock: (s) => "locked:" + Buffer.from(s).toString("base64"), unlock: (s) => Buffer.from(s.slice(7), "base64").toString(), tell, change: (s) => { states.push(s); }, needsPerson: needs, launch: launch as never });
  return { dive, states, sent, tell, needs, launch, say: (e: object) => child.stdout.write(JSON.stringify(e) + "\n") };
}
it.runIf(process.platform === "win32")("starts by itself the next time and tells its state before it has returned", () => {
  // This took every page of X-RAY down from the second start on (alpha.17): the state was asked back from something not made yet.
  mkdirSync(join(dir, "opendive"), { recursive: true });
  writeFileSync(join(dir, "opendive", "settings.json"), JSON.stringify({ accepted: true }));
  const f = fake();
  expect(f.launch).toHaveBeenCalledOnce();
  expect(f.states[0]).toMatchObject({ accepted: true, running: "starting" });
  f.dive.stop();
});
const soon = () => new Promise((r) => setTimeout(r, 20));

it.runIf(process.platform === "win32")("does nothing before the warning was accepted, then runs, asks and stops", async () => {
  const f = fake();
  expect((await f.dive.handle("state", null)).accepted).toBe(false);
  await expect(f.dive.handle("run", { goal: "open Notepad" })).rejects.toThrow("Switch OpenDive on");
  expect(f.launch).not.toHaveBeenCalled();
  await f.dive.handle("accept", null);
  f.say({ ev: "ready", model: null }); await soon();
  expect((await f.dive.handle("run", { goal: " open Notepad " })).running).toBe("ready");
  await soon();
  expect(f.sent.at(-1)).toEqual({ cmd: "run", goal: "open Notepad", dry: false, show: false });
  f.say({ ev: "approval_needed", approval: "0123456789abcdef", action: "Click Send", why: "It sends." }); await soon();
  expect(f.needs).toHaveBeenCalledWith("Click Send? It sends.");
  await f.dive.handle("answer", { approval: "0123456789abcdef", yes: true });
  await expect(f.dive.handle("answer", { approval: "x", yes: true })).rejects.toThrow();
  await f.dive.handle("stop", null); await soon();
  expect(f.sent.slice(-2).map((m) => m.cmd)).toEqual(["answer", "stop"]);
  f.dive.stop();
});
it.runIf(process.platform === "win32")("keeps a key encrypted and never hands it to another server", async () => {
  const f = fake();
  await f.dive.handle("accept", null);
  const m = { kind: "http", url: "https://models.example/v1", model: "m", key: "very-secret", remote: true };
  const s = await f.dive.handle("model", m); await soon();
  expect(f.sent.at(-1)!.config).toEqual(m);
  expect(JSON.stringify(s) + readFileSync(join(dir, "opendive", "settings.json"), "utf8")).not.toContain("very-secret");
  await f.dive.handle("model", { ...m, key: "" }); await soon();
  expect(f.sent.at(-1)!.config.key).toBe("very-secret");
  await f.dive.handle("model", { ...m, key: "", url: "https://other.example/v1" }); await soon();
  expect(f.sent.at(-1)!.config.key).toBeUndefined();
  f.dive.stop();
});
it("takes only whole model settings", () => {
  expect(diveModel({ kind: "http", url: "http://localhost:11434/v1/", model: "qwen", key: "", remote: false })).toMatchObject({ url: "http://localhost:11434/v1" });
  for (const bad of [null, { kind: "x" }, { kind: "app", app: "calc.exe", model: "", effort: "" }, { kind: "app", app: "codex", model: "--sandbox danger", effort: "" }, { kind: "app", app: "codex", model: "", effort: "extreme" }, { kind: "http", url: "file:///c", model: "m", key: "", remote: true }, { kind: "http", url: "https://a:b@c.d", model: "m", key: "", remote: true }, { kind: "http", url: "http://x", model: "", key: "", remote: true }]) expect(() => diveModel(bad)).toThrow();
});
it("throws away a download that is not the known file", async () => {
  mkdirSync(join(dir, "d"));
  const server = createServer((_q, a) => a.end("model")).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`, to = join(dir, "d", "m"), never = new AbortController().signal;
  await expect(fetchFile(to, url, "0".repeat(64), never, () => {})).rejects.toThrow("damaged");
  expect(existsSync(to) || existsSync(to + ".part")).toBe(false);
  await fetchFile(to, url, createHash("sha256").update("model").digest("hex"), never, () => {});
  expect(readFileSync(to, "utf8")).toBe("model");
  server.close();
});
it("asks every subscription without giving it a tool, with its model and effort", () => {
  const p = { file: "x", before: ["y"] };
  const claude = appCommand("claude-code", p, "haiku", "low"), codex = appCommand("codex", p, "gpt-6", "high"), gemini = appCommand("antigravity", p, "gemini-helium-low", ""), open = appCommand("opencode", p, "deepseek/chat", "high");
  expect(claude).toMatchObject({ talk: "stream", name: "Claude, haiku, low" });
  expect(claude.args.join(" ")).toContain("--tools  --strict-mcp-config");
  expect(claude.args.slice(-4)).toEqual(["--model", "haiku", "--effort", "low"]);
  expect(codex.args).toEqual(expect.arrayContaining(["read-only", "features.shell_tool=false", "gpt-6", 'model_reasoning_effort="high"']));
  expect([gemini.args.at(-1), open.args.at(-1)]).toEqual(["{question}", "{question}"]);
  expect(open.args).toContain("deepseek/chat#high");
  expect(JSON.parse((open as { env: Record<string, string> }).env.OPENCODE_CONFIG_CONTENT).permission).toEqual({ "*": "deny" });
  expect(appCommand("opencode", p, "", "high").args).not.toContain("--model");
});
