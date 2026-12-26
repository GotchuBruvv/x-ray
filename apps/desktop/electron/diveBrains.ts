import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Brain, BrainSetup } from "./diveMind.ts";
import { end } from "./diveDriver.ts";

/** Two more that can think for OpenDive, with the same lines and so with the same notes on the screen as Claude and Codex. */
type Json = Record<string, any>;

/** The parts of an event stream, one JSON after the other. */
async function events(body: ReadableStream<Uint8Array>, hear: (m: Json) => void): Promise<void> {
  const read = new TextDecoder(); let rest = "";
  const line = (l: string) => { const data = /^data: ?(.*)$/.exec(l.trimEnd())?.[1]; if (!data || data === "[DONE]") return; let m: Json; try { m = JSON.parse(data); } catch { return; } hear(m); };
  for await (const part of body as unknown as AsyncIterable<Uint8Array>) { rest += read.decode(part, { stream: true }); let at: number; while ((at = rest.indexOf("\n")) >= 0) { line(rest.slice(0, at)); rest = rest.slice(at + 1); } }
  line(rest);
}

/** OpenCode as a server of its own, only for this conversation and only on this computer. It gets no tools, and its record of the talk is deleted at the end. */
export function openCodeBrain(b: BrainSetup): Brain {
  let over = false, answered = 0, busy = false, session = "", url = "", key = "", slow: ReturnType<typeof setTimeout> | undefined; const later: Json[] = [];
  const agent = "opendive", none = { "*": "deny" }, settings = { share: "disabled", autoupdate: false, instructions: [], permission: none, agent: { [agent]: { mode: "primary", prompt: b.rules, permission: none } } };
  const c = (b.launch ?? spawn)(b.program.file, [...b.program.before, "serve", "--hostname", "127.0.0.1", "--port", "0"], { cwd: b.dir, windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(settings) } });
  const gone = (note = "OpenCode ended. Check that it works by itself.") => { if (over) return; over = true; clearTimeout(slow); end(c); b.gone(note); };
  c.once("error", () => gone()).once("exit", () => gone());
  const ask = async (path: string, body?: object, method = body ? "POST" : "GET"): Promise<Json> => {
    const r = await fetch(url + path, { method, headers: { authorization: key, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }), text = await r.text();
    let m: Json = {}; try { m = JSON.parse(text); } catch { /* no answer in it */ }
    if (!r.ok) throw new Error(String(m.message ?? m.error?.message ?? `OpenCode answered ${r.status}.`)); return m;
  };
  const finish = (problem: string) => { if (!busy || over) return; busy = false; clearTimeout(slow); b.over(++answered, problem); next(); };
  const next = () => { if (busy || over || !session) return; const m = later.shift(); if (!m) return; busy = true; const mine = answered; void ask(`/api/session/${session}/prompt`, m).catch((e) => { if (mine === answered) finish((e as Error).message); }); };
  const hear = (m: Json) => {
    if (over || m.data?.sessionID !== session) return;
    if (m.type === "session.text.delta" && busy) b.text(answered + 1, String(m.data.delta ?? ""));
    else if (m.type === "session.execution.succeeded" || m.type === "session.execution.interrupted") finish("");
    else if (m.type === "session.execution.failed") finish(String(m.data.error?.message ?? "OpenCode did not answer."));
  };
  void (async () => {
    await new Promise<void>((ready) => createInterface({ input: c.stdout! }).on("line", (l) => { url ||= /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(l)?.[1] ?? ""; const word = /server password (\S+)/.exec(l)?.[1]; if (word) key = `Basic ${Buffer.from(`opencode:${word}`).toString("base64")}`; if (url && key) ready(); }));
    const stream = await fetch(`${url}/api/event`, { headers: { authorization: key } }); if (!stream.ok || !stream.body) throw new Error("OpenCode did not start.");
    void events(stream.body, hear).catch(() => {}).then(() => gone());
    const at = b.model.indexOf("/");
    const made = await ask("/api/session", { agent, title: "OpenDive", location: { directory: b.dir }, permissions: [{ action: "*", resource: "*", effect: "deny" }], ...(at > 0 ? { model: { providerID: b.model.slice(0, at), id: b.model.slice(at + 1), ...(b.effort ? { variant: b.effort } : {}) } } : {}) });
    session = String(made.data?.id ?? ""); if (!session) throw new Error("OpenCode did not start."); next();
  })().catch((e) => gone(`OpenCode did not start: ${(e as Error).message}`));
  return {
    send(text, picture) { later.push({ text, ...(picture ? { files: [{ uri: `data:image/jpeg;base64,${picture}`, name: "screen.jpg" }] } : {}) }); next(); },
    cancel() {
      while (later.length) { later.pop(); answered++; }
      if (!busy) return; void ask(`/api/session/${session}/interrupt`, {}).catch(() => {});
      clearTimeout(slow); slow = setTimeout(() => gone(), 4000);
    },
    stop() { if (over) return; over = true; clearTimeout(slow); if (!session) return end(c); void Promise.race([ask(`/api/session/${session}`, undefined, "DELETE").catch(() => {}), new Promise((r) => setTimeout(r, 1500))]).then(() => end(c)); },
  };
}

/** So many pictures stay in a conversation with a server. Models on a computer at home have little room, and old pictures say little. */
const PICTURES = 3, TURNS = 60;

/** A server with the common chat format: Ollama, LM Studio, vLLM and services like them. */
export function serverBrain(b: BrainSetup): Brain {
  let over = false, answered = 0, stop: AbortController | undefined; const later: Json[] = [], talk: Json[] = [];
  const next = () => {
    if (stop || over) return; const m = later.shift(); if (!m) return;
    const mine = stop = new AbortController(); talk.push(m); if (talk.length > TURNS) talk.splice(0, talk.length - TURNS + 10); while (talk[0] && talk[0].role !== "user") talk.shift();
    let left = PICTURES; for (const x of [...talk].reverse()) if (Array.isArray(x.content) && left-- <= 0) x.content = x.content.find((p: Json) => p.type === "text").text;
    let said = "", problem = "";
    void (async () => {
      const r = await fetch(`${b.server!.url}/chat/completions`, { method: "POST", redirect: "error", signal: mine.signal, headers: { "content-type": "application/json", ...(b.server!.key ? { authorization: `Bearer ${b.server!.key}` } : {}) }, body: JSON.stringify({ model: b.model, stream: true, messages: [{ role: "system", content: b.rules }, ...talk] }) });
      if (!r.ok || !r.body) { const text = await r.text(); let why = ""; try { const e = JSON.parse(text); why = String(e.error?.message ?? e.message ?? ""); } catch { /* not JSON */ } throw new Error(`The server answered ${r.status}${why ? `: ${why.slice(0, 300)}` : "."}`); }
      await events(r.body, (m) => { if (m.error) problem = String(m.error.message ?? m.error).slice(0, 300); const t = m.choices?.[0]?.delta?.content; if (typeof t === "string" && t && !mine.signal.aborted) { said += t; b.text(answered + 1, t); } });
    })().catch((e) => { problem = (e as Error).message === "fetch failed" ? "The server does not answer." : (e as Error).message; }).then(() => {
      if (over) return; stop = undefined; talk.push({ role: "assistant", content: said || "(no answer)" });
      b.over(++answered, mine.signal.aborted ? "" : problem); next();
    });
  };
  return {
    send(text, picture) { later.push({ role: "user", content: picture ? [{ type: "text", text }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${picture}` } }] : text }); next(); },
    cancel() { while (later.length) { later.pop(); answered++; } stop?.abort(); },
    stop() { over = true; stop?.abort(); },
  };
}
