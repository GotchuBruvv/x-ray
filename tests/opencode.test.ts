import { describe, expect, it, test } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newOpenCodeState, parseOpenCodeLine } from "../packages/engine/src/adapters.ts";
import { parseEvent } from "@xray/schema";

const secret = "sk-" + "A".repeat(22);
const row = (type: string, part: object) => JSON.stringify({ type, timestamp: 2000, sessionID: secret, part });
const tool = (tool: string, status: string, filePath = "src/a.ts") => row("tool_use", {
  type: "tool", tool, callID: secret, state: { status, time: { start: 1000, end: 2000 },
    input: { filePath, content: "PRIVATE", command: "PRIVATE", newString: "PRIVATE" }, output: "PRIVATE", error: "PRIVATE" },
});

test("one session, linked tool snapshots, successful writes and numeric usage only", () => {
  const state = newOpenCodeState(process.cwd());
  const events = [
    row("step_start", {}), row("text", { text: "PRIVATE" }), row("reasoning", { text: "PRIVATE" }),
    tool("edit", "running"), tool("edit", "completed"), row("step_start", {}),
    tool("write", "completed", ".env"), tool("write", "error"),
    row("step_finish", { tokens: { input: 42, output: 9, cache: { read: 5 }, reasoning: "PRIVATE" } }),
  ].flatMap(line => parseOpenCodeLine(line, state));
  expect(events.map(e => e.kind)).toEqual(["session.start", "tool.start", "tool.end", "file.write",
    "tool.start", "tool.end", "file.write", "tool.start", "tool.error", "usage.reported"]);
  expect(events.every(e => parseEvent(e).ok && e.actor.provider === "opencode")).toBe(true);
  expect(events[3].resource.id).toBe(join(process.cwd(), "src/a.ts"));
  expect(events[3].links?.tool_use_id).toBe(events[1].links?.tool_use_id);
  expect(events[4].occurred_at).toBe(new Date(1000).toISOString());
  expect(events[6].resource.display).toBe("[sensitive file]");
  expect(events.at(-1)?.operation.detail).toContain("input 42 tok, output 9 tok, cache read 5 tok");
  expect(JSON.stringify([events, state, ...state.running])).not.toMatch(/PRIVATE|sk-A{22}/);
});

test("ignores malformed and unrelated records", () => {
  const state = newOpenCodeState(".");
  for (const line of ["null", "{", "[]", row("tool_use", {}), row("unknown", {}), row("step_finish", { tokens: { input: {} } })])
    expect(parseOpenCodeLine(line, state)).toEqual([]);
  expect(state.sessionId).toBeNull();
});

test.each([true, false])("passes literal argv and exit status with bridge=%s", async connected => {
  const dir = mkdtempSync(join(tmpdir(), "xray oc "));
  const bin = join(dir, "fake opencode.mjs");
  const received: any[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => { received.push(...JSON.parse(body)); res.writeHead(204).end(); });
  });
  try {
    if (connected) {
      await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
      const address = server.address();
      if (!address || typeof address === "string") throw Error("missing address");
      writeFileSync(join(dir, "bridge.json"), JSON.stringify({ port: address.port, token: "test" }));
    }
    writeFileSync(bin, [
      "console.error(JSON.stringify(process.argv.slice(2)))",
      "process.stdout.write(" + JSON.stringify(tool("edit", "completed")) + ")",
      "process.exitCode = 23",
    ].join("\n"));
    const args = ['say "hello" & echo unexpected', "a&b", ""];
    const child = spawn(process.execPath, ["adapters/opencode/xray-opencode.mjs", "run", ...args], {
      env: { ...process.env, APPDATA: dir, XRAY_DATA_DIR: dir, XRAY_OPENCODE_BIN: bin },
    });
    let stderr = "";
    child.stderr.on("data", data => stderr += data);
    child.stdout.resume();
    const code = await new Promise((done, reject) => child.on("error", reject).on("close", done));
    expect(code, stderr).toBe(23);
    expect(stderr).toContain(JSON.stringify(["run", ...(connected ? ["--format", "json"] : []), ...args]));
    expect(received.map(e => e.kind)).toEqual(connected ? ["session.start", "tool.start", "tool.end", "file.write"] : []);
    expect(JSON.stringify(received)).not.toContain("PRIVATE");
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("OpenCode 2.x (shapes from the v2.4.2 source and its tests)", () => {
  it("maps the renamed path field, web tools and shell addresses", async () => {
    const { parseOpenCodeLine, newOpenCodeState } = await import("@xray/engine");
    const st = newOpenCodeState("D:/p");
    const use = (tool: string, input: object, n: number) => parseOpenCodeLine(JSON.stringify({ type: "tool_use", timestamp: 1766300000000 + n, sessionID: "s", part: { type: "tool", id: `c${n}`, tool, state: { status: "completed", input, output: "OUTPUT TEXT" } } }), st);
    const events = [...use("write", { path: "a.ts", content: "SECRET BODY" }, 1), ...use("webfetch", { url: "https://sqlite.org/wal.html?x=1" }, 2), ...use("websearch", { query: "wal mode" }, 3), ...use("shell", { command: "curl https://nodejs.org/x" }, 4)];
    expect(events.filter((e) => /^(file|web|search)/.test(e.kind)).map((e) => [e.kind, e.resource.id.replace(/\\/g, "/")])).toEqual([
      ["file.write", "D:/p/a.ts"], ["web.visit.reported", "https://sqlite.org/wal.html"], ["search.reported", "wal mode"], ["web.visit.reported", "https://nodejs.org/x"]]);
    expect(JSON.stringify(events)).not.toMatch(/OUTPUT TEXT|SECRET BODY/);
  });
});
