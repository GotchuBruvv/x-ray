import { spawn, execFile, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BUILDERS, EFFORTS, isModel, type Builder } from "@xray/engine";
import { findProgram } from "./terminals.ts";

/** OpenDive uses the computer by itself. It is a program of its own (opendive/): this file starts it, passes on what the person says and shows what it tells. */
export type DiveModel = { kind: "none" } | { kind: "local" } | { kind: "http"; url: string; model: string; key: string; remote: boolean } | { kind: "app"; app: Builder; model: string; effort: (typeof EFFORTS)[number] };
/** The apps whose subscriptions can be used, and whether they take an effort of its own. Gemini comes through Antigravity, whose model names say the effort. */
export const APPS: Record<Builder, { name: string; program: string; efforts: boolean }> = {
  "claude-code": { name: "Claude", program: "claude", efforts: true }, codex: { name: "Codex", program: "codex", efforts: true },
  antigravity: { name: "Gemini", program: "agy", efforts: false }, opencode: { name: "OpenCode", program: "opencode", efforts: true },
};
export interface DiveState {
  /** false: this system has no OpenDive, or its program is missing */
  available: boolean;
  /** the person read the warning and wants to use it */
  accepted: boolean;
  running: "off" | "starting" | "ready" | "failed";
  model: { kind: DiveModel["kind"]; name: string; url: string; model: string; hasKey: boolean; remote: boolean; app: string; effort: string };
  local: { there: boolean; bytes: number; got: number; busy: boolean; note: string };
  apps: { id: Builder; name: string; efforts: boolean }[];
  learn: boolean;
  /** the island listens as soon as it is opened with the keys */
  listen: boolean;
  /** a pause before each action, in milliseconds */
  pace: number;
  /** of the island and its marks */
  color: string;
  blocked: string[];
  note: string;
}
interface Saved { accepted: boolean; model: Omit<Extract<DiveModel, { kind: "http" }>, "key" | "kind"> & { kind: DiveModel["kind"]; app: Builder | ""; appModel: string; effort: string; lockedKey: string }; learn: boolean; listen: boolean; pace: number; color: string; blocked: string[] }

export const COLORS = ["#ffb84d", "#5ea0ff", "#5ee0a0", "#ff7ab8", "#b48cff", "#f2f2ee"];
const HUB = "https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266/";
const RUNS = "https://github.com/ggml-org/llama.cpp/releases/download/b13636/";
interface Part { name: string; url: string; sha256: string; bytes: number; /** the model itself; everything else is unpacked */ model?: true }
/** Pinned with their published checksums: what differs by one byte is thrown away. NVIDIA cards get a build of their own, which answers nearly twice as fast. */
export const files = (nvidia: boolean): Part[] => [
  ...(nvidia ? [
    { name: "llama-cuda.zip", url: RUNS + "llama-b13636-bin-win-cuda-12.4-x64.zip", sha256: "4fe46c186de34e3cbaa6388fa358d7e5dfb065726079c7313e07e6f11b176509", bytes: 409_000_000 },
    { name: "cuda.zip", url: RUNS + "cudart-llama-bin-win-cuda-12.4-x64.zip", sha256: "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6", bytes: 391_000_000 },
  ] : [{ name: "llama.zip", url: RUNS + "llama-b13636-bin-win-vulkan-x64.zip", sha256: "53b2798a10f5a336992037d8801986596dfb0050c068c7cfff16e9ee789596eb", bytes: 30_000_000 }]),
  { name: "Qwen3VL-4B-Instruct-Q4_K_M.gguf", url: HUB + "Qwen3VL-4B-Instruct-Q4_K_M.gguf", sha256: "66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a", bytes: 2_497_000_000, model: true },
];
const system = (file: string) => join(process.env.SystemRoot ?? "C:\\Windows", "System32", file);

export function diveModel(raw: unknown): DiveModel {
  const m = (raw ?? {}) as Record<string, unknown>, text = (v: unknown, max: number) => typeof v === "string" && v.length <= max && !/[\x00-\x1f]/.test(v);
  if (m.kind === "none" || m.kind === "local") return { kind: m.kind };
  if (m.kind === "app" && BUILDERS.includes(m.app as Builder) && isModel(m.model) && EFFORTS.includes(m.effort as "")) return { kind: "app", app: m.app as Builder, model: m.model as string, effort: APPS[m.app as Builder].efforts ? m.effort as "" : "" };
  if (m.kind === "http" && text(m.url, 300) && text(m.model, 200) && m.model && text(m.key, 400) && typeof m.remote === "boolean" && URL.canParse(m.url as string)) {
    const url = new URL(m.url as string);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return { kind: "http", url: url.href.replace(/\/$/, ""), model: m.model as string, key: m.key as string, remote: m.remote };
  }
  throw new Error("Give the server's address, such as http://localhost:11434/v1, and the model's name.");
}

/** How each app is asked. It gets the question and nothing else: no tools, no project and no settings of its own, so all it can do is answer. */
export function appCommand(app: Builder, p: { file: string; before: string[] }, model: string, effort: string) {
  const base = { kind: "command", name: [APPS[app].name, model.split("/").at(-1), effort].filter(Boolean).join(", "), program: p.file };
  switch (app) {
    case "claude-code": return { ...base, talk: "stream", args: [...p.before, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", "", "--system-prompt", "{system}", ...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : [])] };
    case "codex": return { ...base, talk: "input", args: [...p.before, "exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "-c", "features.shell_tool=false", ...(model ? ["-m", model] : []), ...(effort ? ["-c", `model_reasoning_effort="${effort}"`] : []), "-"] };
    case "antigravity": return { ...base, talk: "argument", args: [...p.before, ...(model ? ["--model", model] : []), "-p", "{question}"] };
    // a variant belongs to a model, so without one there is no effort
    case "opencode": return { ...base, talk: "argument", args: [...p.before, "run", ...(model ? ["--model", model + (effort ? `#${effort}` : "")] : []), "{question}"], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { "*": "deny" }, share: "disabled", autoupdate: false }) } };
  }
}

export async function fetchFile(to: string, url: string, sha256: string, signal: AbortSignal, got: (bytes: number) => void): Promise<void> {
  const part = to + ".part";
  const r = await fetch(url, { signal });
  if (!r.ok || !r.body) throw new Error("The download did not start. Check the internet connection.");
  const hash = createHash("sha256");
  try {
    await pipeline(Readable.fromWeb(r.body as never), new Transform({ transform(chunk, _e, done) { hash.update(chunk); got(chunk.length); done(null, chunk); } }), createWriteStream(part), { signal });
    if (hash.digest("hex") !== sha256) throw new Error("The download was damaged and was thrown away. Try again.");
    renameSync(part, to);
  } catch (e) { rmSync(part, { force: true }); throw e; }
}

export function openDive(o: { dir: string; exe: string; lock: (s: string) => string; unlock: (s: string) => string; tell: (event: unknown) => void; /** gets the state itself: this can come before openDive has returned */ change: (state: DiveState) => void; needsPerson: (text: string) => void; launch?: typeof spawn }) {
  const dir = join(o.dir, "opendive"), file = join(dir, "settings.json"), models = join(dir, "models"), server = join(models, "llama", "llama-server.exe"), FILES = files(existsSync(system("nvidia-smi.exe"))), weights = join(models, FILES.at(-1)!.name), whole = join(models, "llama", "whole");
  const saved: Saved = { accepted: false, model: { kind: "none", url: "", model: "", remote: false, app: "", appModel: "", effort: "", lockedKey: "" }, learn: true, listen: true, pace: 0, color: COLORS[0], blocked: [] };
  try { const s = JSON.parse(readFileSync(file, "utf8")); if (typeof s.accepted === "boolean") saved.accepted = s.accepted; if (typeof s.learn === "boolean") saved.learn = s.learn; if (typeof s.listen === "boolean") saved.listen = s.listen; if ([0, 500, 1200].includes(s.pace)) saved.pace = s.pace; if (COLORS.includes(s.color)) saved.color = s.color; if (Array.isArray(s.blocked)) saved.blocked = s.blocked.filter((x: unknown) => typeof x === "string").slice(0, 100); if (s.model && typeof s.model.kind === "string") Object.assign(saved.model, s.model); } catch { /* first time */ }
  const save = () => { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify(saved), { mode: 0o600 }); };
  let child: ChildProcess | undefined, running: DiveState["running"] = "off", note = "", modelName = "", download: AbortController | undefined, got = 0, dlNote = "", failures = 0;
  const available = process.platform === "win32" && existsSync(o.exe);
  const localThere = () => existsSync(whole) && existsSync(server) && existsSync(weights) && statSync(weights).size > 1e9;
  const app = (id: Builder) => findProgram(APPS[id].program);
  const state = (): DiveState => ({
    available, accepted: saved.accepted, running, note, learn: saved.learn, listen: saved.listen, pace: saved.pace, color: saved.color, blocked: saved.blocked,
    model: { kind: saved.model.kind, name: modelName, url: saved.model.url, model: saved.model.kind === "app" ? saved.model.appModel : saved.model.model, hasKey: !!saved.model.lockedKey, remote: saved.model.remote, app: saved.model.app, effort: saved.model.effort },
    local: { there: localThere(), bytes: FILES.reduce((n, f) => n + f.bytes, 0), got, busy: !!download, note: dlNote },
    apps: BUILDERS.filter((a) => !!app(a)).map((id) => ({ id, name: APPS[id].name, efforts: APPS[id].efforts })),
  });
  const changed = () => o.change(state());
  const send = (m: object) => { if (child?.stdin?.writable) child.stdin.write(JSON.stringify(m) + "\n"); };

  function config(): object | null {
    const m = saved.model;
    if (m.kind === "local") return localThere() ? { kind: "local", server, model: weights } : null;
    if (m.kind === "http") return { kind: "http", url: m.url, model: m.model, remote: m.remote, ...(m.lockedKey ? { key: o.unlock(m.lockedKey) } : {}) };
    if (m.kind === "app" && m.app && isModel(m.appModel) && EFFORTS.includes(m.effort as "")) {
      const p = app(m.app);
      return p ? appCommand(m.app, p, m.appModel, m.effort) : null;
    }
    return null;
  }
  function hear(line: string) {
    let e: { ev?: string; text?: string; model?: string | null; why?: string; action?: string };
    try { e = JSON.parse(line); } catch { return; }
    if (e.ev === "ready") { running = "ready"; failures = 0; modelName = e.model ?? ""; changed(); }
    if (e.ev === "note") { note = e.text ?? ""; changed(); }
    if (e.ev === "approval_needed") o.needsPerson(`${e.action}? ${e.why}`);
    if (e.ev === "needs_person") o.needsPerson(e.why ?? "");
    o.tell(e);
  }
  function start() {
    if (child || !available || !saved.accepted) return;
    running = "starting"; note = "";
    const c = child = (o.launch ?? spawn)(o.exe, ["serve", "--own", String(process.pid), "--data", dir], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    createInterface({ input: c.stdout! }).on("line", (line) => { if (child === c) hear(line); }); // not from one that was switched off
    c.stdin!.on("error", () => {});
    const ended = () => {
      if (child !== c) return;
      child = undefined; modelName = "";
      running = "failed"; note = "OpenDive ended unexpectedly.";
      o.tell({ ev: "task_done", task: 0, verdict: "failed", note, ms: 0 });
      changed();
      if (++failures < 3) setTimeout(start, 1000);
    };
    c.once("error", ended).once("exit", ended);
    send({ cmd: "options", learn: saved.learn, pace_ms: saved.pace, rules: { blocked_apps: saved.blocked } });
    const m = config();
    if (m) send({ cmd: "model", config: m });
    changed();
  }
  function stop() { const c = child; child = undefined; running = "off"; modelName = ""; if (c) { c.stdin?.end(); setTimeout(() => c.kill(), 1500).unref(); } }

  async function getModel() {
    if (download) return;
    const mine = download = new AbortController();
    got = 0; dlNote = "";
    let told = 0;
    const count = (n: number) => { got += n; if (Date.now() - told > 500) { told = Date.now(); changed(); } };
    changed();
    try {
      mkdirSync(models, { recursive: true });
      const folder = join(models, "llama"), unpacked = existsSync(whole);
      if (!unpacked) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }); }
      for (const f of FILES) {
        const to = join(models, f.name);
        if (f.model ? existsSync(to) : unpacked) { got += f.bytes; continue; }
        await fetchFile(to, f.url, f.sha256, mine.signal, count);
        if (f.model) continue;
        await new Promise<void>((done, fail) => execFile(system("tar.exe"), ["-xf", to, "-C", folder], { windowsHide: true }, (e) => e ? fail(new Error("The program that runs the model could not be unpacked.")) : done()));
        rmSync(to, { force: true });
      }
      if (!unpacked) writeFileSync(whole, ""); // only now is every part of it there
      if (!localThere()) throw new Error("The model is not complete. Try again.");
      saved.model.kind = "local"; save();
      send({ cmd: "model", config: config() });
    } catch (e) { dlNote = mine.signal.aborted ? "Stopped." : (e as Error).message; }
    finally { download = undefined; changed(); }
  }

  if (saved.accepted) start();
  return {
    stop: () => { download?.abort(); stop(); },
    async handle(action: unknown, input: unknown): Promise<DiveState> {
      if (action !== "state" && !available) throw new Error("OpenDive works on Windows only so far.");
      if (action === "accept") { saved.accepted = true; failures = 0; save(); start(); }
      else if (action === "off") { saved.accepted = false; save(); stop(); }
      else if (action === "listen") { if (typeof input !== "boolean") throw new Error("Invalid setting"); saved.listen = input; save(); }
      else if (action === "stop") send({ cmd: "stop" });
      else if (action === "wake") send({ cmd: "wake" });
      else if (action === "run") {
        const { goal, dry, show } = (input ?? {}) as { goal?: unknown; dry?: unknown; show?: unknown };
        if (typeof goal !== "string" || !goal.trim() || goal.length > 4000) throw new Error("Say what OpenDive should do.");
        if (!saved.accepted) throw new Error("Switch OpenDive on first.");
        if (running === "failed") { failures = 0; start(); }
        send({ cmd: "run", goal: goal.trim(), dry: dry === true, show: show === true });
      } else if (action === "answer") {
        const { approval, yes } = (input ?? {}) as { approval?: unknown; yes?: unknown };
        if (typeof approval !== "string" || !/^[0-9a-f]{16}$/.test(approval) || typeof yes !== "boolean") throw new Error("Invalid answer");
        send({ cmd: "answer", approval, yes });
      } else if (action === "model") {
        const m = diveModel(input), old = saved.model;
        saved.model = { kind: m.kind, url: m.kind === "http" ? m.url : old.url, model: m.kind === "http" ? m.model : old.model, remote: m.kind === "http" && m.remote, app: m.kind === "app" ? m.app : old.app, appModel: m.kind === "app" ? m.model : old.appModel, effort: m.kind === "app" ? m.effort : old.effort,
          // an empty key keeps the one that is there, but only for the same server
          lockedKey: m.kind !== "http" ? "" : m.key ? o.lock(m.key) : old.url === m.url ? old.lockedKey : "" };
        save(); note = "";
        send({ cmd: "model", config: config() });
      } else if (action === "get") void getModel();
      else if (action === "cancelGet") download?.abort();
      else if (action === "removeLocal") { if (saved.model.kind === "local") { saved.model.kind = "none"; save(); send({ cmd: "model", config: null }); await new Promise((r) => setTimeout(r, 800)); } rmSync(models, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
      else if (action === "options") {
        const { learn, blocked, pace, color } = (input ?? {}) as { learn?: unknown; blocked?: unknown; pace?: unknown; color?: unknown };
        if (pace === 0 || pace === 500 || pace === 1200) saved.pace = pace;
        if (COLORS.includes(color as string)) saved.color = color as string;
        if (typeof learn === "boolean") saved.learn = learn;
        if (Array.isArray(blocked) && blocked.length <= 100 && blocked.every((x) => typeof x === "string" && /^[\w .+-]{1,60}$/.test(x))) saved.blocked = blocked;
        save(); send({ cmd: "options", learn: saved.learn, pace_ms: saved.pace, rules: { blocked_apps: saved.blocked } });
      } else if (action === "forget") send({ cmd: "forget" });
      else if (action !== "state") throw new Error("Unknown action");
      return state();
    },
  };
}
