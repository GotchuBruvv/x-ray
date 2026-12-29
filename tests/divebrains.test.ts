import { EventEmitter } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { openCodeBrain, serverBrain } from "../apps/desktop/electron/diveBrains";
import { BRAINS, LINES } from "../apps/desktop/electron/diveMind";
import { DRIVERS } from "../apps/desktop/electron/diveDriver";

const open: (() => void)[] = []; afterEach(() => { for (const f of open.splice(0)) f(); });
const soon = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function serve(answer: (q: IncomingMessage, body: any, r: ServerResponse) => void) {
  const s = createServer((q, r) => { let b = ""; q.on("data", (x) => { b += x; }).on("end", () => answer(q, b ? JSON.parse(b) : undefined, r)); }); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  open.push(() => { s.closeAllConnections(); s.close(); }); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const heard = () => { const text: string[] = [], over: [number, string][] = [], gone: string[] = []; return { text, over, gone, on: { text: (n: number, t: string) => { text.push(`${n}:${t}`); }, over: (n: number, p: string) => { over.push([n, p]); }, gone: (n: string) => { gone.push(n); } } }; };
const setup = { program: { file: "x", before: [] }, model: "home/eye", effort: "", dir: ".", rules: LINES };

it("gives every app that can use the computer the lines, and so the notes on the screen", () => { for (const a of Object.keys(DRIVERS)) expect(BRAINS[a as "codex"], a).toBeTypeOf("function"); expect(BRAINS.http).toBeTypeOf("function"); });

it("talks to a server with the common chat format, and keeps only the last pictures", async () => {
  const asked: any[] = [], keys: unknown[] = [], url = await serve((q, body, r) => { asked.push(body); keys.push([q.url, q.headers.authorization]); r.writeHead(200, { "content-type": "text/event-stream" }); r.write('data: {"choices":[{"delta":{"content":"say "}}]}\n\ndata: {"choi'); setTimeout(() => r.end('ces":[{"delta":{"content":"Hi\\n"}}]}\n\ndata: [DONE]\n\n'), 5); });
  const h = heard(), b = serverBrain({ ...setup, server: { url: `${url}/v1`, key: "k" }, ...h.on }); for (let i = 1; i <= 5; i++) { b.send(`m${i}`, `p${i}`); await vi.waitFor(() => expect(h.over).toHaveLength(i), 5000); }
  expect(h.text.slice(0, 2)).toEqual(["1:say ", "1:Hi\n"]); expect(h.over).toEqual([1, 2, 3, 4, 5].map((n) => [n, ""])); expect(keys[0]).toEqual(["/v1/chat/completions", "Bearer k"]);
  const last = asked[4].messages; expect(last[0]).toEqual({ role: "system", content: LINES }); expect(last.map((m: any) => m.role)).toEqual(["system", ...Array(4).fill(["user", "assistant"]).flat(), "user"]); expect(JSON.stringify(last).match(/image_url":\{/g)).toHaveLength(3); expect(JSON.stringify(last)).not.toMatch(/,p1"|,p2"/); expect(last[1].content).toBe("m1"); b.stop();
});
it("ends an answer of a server that is not wanted any more, and says what went wrong", async () => {
  let n = 0; const url = await serve((_q, _b, r) => { if (++n === 1) { r.writeHead(200); r.write('data: {"choices":[{"delta":{"content":"click 1 1\\n"}}]}\n\n'); } else if (n === 2) { r.writeHead(503, { "content-type": "application/json" }); r.end('{"error":{"message":"loading"}}'); } });
  const h = heard(), b = serverBrain({ ...setup, server: { url, key: "" }, ...h.on }); b.send("a"); await soon(); b.send("never sent"); b.cancel(); await soon(); b.send("c"); await soon();
  expect(h.over.map((x) => x[0])).toEqual([2, 3]); expect(h.over).toEqual([[2, ""], [3, "The server answered 503: loading"]]); b.stop();
});
it("holds one conversation with OpenCode without tools, stops an answer, and deletes the record", async () => {
  const calls: [string, any][] = []; let stream!: ServerResponse; const tell = (type: string, data: object = {}) => stream.write(`data: ${JSON.stringify({ type, data: { sessionID: "ses_1", ...data } })}\n\n`);
  let word = ""; const url = await serve((q, body, r) => {
    if (!word || q.headers.authorization !== `Basic ${Buffer.from(`opencode:${word}`).toString("base64")}`) { r.writeHead(401); return void r.end("{}"); }
    if (q.url === "/api/event") { stream = r; r.writeHead(200); return void r.write(": hi\n\n"); }
    calls.push([`${q.method} ${q.url}`, body]); r.end(JSON.stringify({ data: { id: "ses_1" } }));
  });
  const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn(), exitCode: 0 }), launch = vi.fn((..._: any[]) => c), h = heard(), b = openCodeBrain({ ...setup, launch: launch as never, ...h.on });
  b.send("look", "abc"); word = launch.mock.calls[0]![2].env.OPENCODE_SERVER_PASSWORD; expect(word).toMatch(/^[0-9a-f]{48}$/); expect(launch.mock.calls[0]![1]).toContain("--stdio"); expect(JSON.stringify(launch.mock.calls[0]![1])).not.toContain(word); c.stdout.write(`{"url":"${url}"}\n`); await soon(80);
  expect(JSON.parse(launch.mock.calls[0]![2].env.OPENCODE_CONFIG_CONTENT)).toMatchObject({ share: "disabled", permission: { "*": "deny" }, agent: { opendive: { prompt: LINES, permission: { "*": "deny" } } } });
  expect(calls[0]).toMatchObject(["POST /api/session", { agent: "opendive", model: { providerID: "home", id: "eye" }, permissions: [{ effect: "deny" }] }]); expect(calls[1]).toEqual(["POST /api/session/ses_1/prompt", { text: "look", files: [{ uri: "data:image/jpeg;base64,abc", name: "screen.jpg" }] }]);
  tell("session.text.delta", { delta: "note 1 1 Hi\n" }); stream.write(`data: ${JSON.stringify({ type: "session.text.delta", data: { sessionID: "ses_other", delta: "no" } })}\n\n`); tell("session.execution.succeeded"); await soon(); expect(h.text).toEqual(["1:note 1 1 Hi\n"]); expect(h.over).toEqual([[1, ""]]);
  b.send("more"); await soon(); b.cancel(); await soon(); expect(calls.at(-1)![0]).toBe("POST /api/session/ses_1/interrupt"); tell("session.execution.interrupted"); await soon(); expect(h.over.at(-1)).toEqual([2, ""]);
  b.send("again"); await soon(); tell("session.execution.failed", { error: { message: "Overloaded" } }); await soon(); expect(h.over.at(-1)).toEqual([3, "Overloaded"]);
  b.stop(); await vi.waitFor(() => expect(calls.at(-1)![0]).toBe("DELETE /api/session/ses_1"), 5000); expect(h.gone).toEqual([]);
});
it("never shows the key, also when a server repeats it, and ends at [DONE] although the line stays open", async () => {
  let n = 0; const url = await serve((_q, _b, r) => { if (++n === 1) { r.writeHead(401); r.end('{"error":{"message":"Wrong key sk-very-secret given"}}'); } else { r.writeHead(200); r.write('data: {"choices":[{"delta":{"content":"done\\n"}}]}\n\ndata: [DONE]\n\n'); } });
  const h = heard(), b = serverBrain({ ...setup, server: { url, key: "sk-very-secret" }, ...h.on }); b.send("a"); await vi.waitFor(() => expect(h.over).toHaveLength(1), 5000); b.send("b"); await vi.waitFor(() => expect(h.over).toHaveLength(2), 5000);
  expect(h.over).toEqual([[1, "The server answered 401: Wrong key (key) given"], [2, ""]]); b.stop();
});
