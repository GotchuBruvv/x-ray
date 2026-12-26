import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { BUILDERS, EFFORTS, isModel, type Builder } from "@xray/engine";
import { DRIVERS, openDriver, openEyes, type Driver, type DriverNews } from "./diveDriver.ts";
import { RECENT, type Mind } from "./diveMind.ts";
import { findProgram } from "./terminals.ts";

/** OpenDive uses the computer in one long conversation. The hands, the eyes and the Confirm card are DeskDive (opendive/), which
 *  runs as a program of its own. Who thinks is chosen by the person: an app with their subscription (diveDriver.ts), a live voice
 *  model that hears and sees by itself, or a server of their own. This file joins them and tells the island what goes on. */
export type LiveKind = "gemini" | "qwen";
export type DiveModel = { kind: "none" } | { kind: "app"; app: Builder; model: string; effort: (typeof EFFORTS)[number] } | { kind: "live"; live: LiveKind; key: string } | { kind: "http"; url: string; model: string; key: string; remote: boolean };
/** The apps whose subscriptions can be used, and whether they take an effort of their own. */
export const APPS: Record<Builder, { name: string; program: string; efforts: boolean }> = {
  "claude-code": { name: "Claude", program: "claude", efforts: true }, codex: { name: "Codex", program: "codex", efforts: true },
  antigravity: { name: "Gemini", program: "agy", efforts: false }, opencode: { name: "OpenCode", program: "opencode", efforts: true },
};
export const LIVE: Record<LiveKind, { name: string; kind: string }> = { gemini: { name: "Gemini Live", kind: "gemini-live" }, qwen: { name: "Qwen Omni", kind: "qwen-omni-realtime" } };
const IDLE = 10 * 60_000;
/** Goes up when more of the screen leaves the computer than the person agreed to. */
const AGREED = 2;
export interface DiveState {
  /** false: this system has no OpenDive, or its program is missing */
  available: boolean;
  /** the person read the warning and wants to use it */
  accepted: boolean;
  /** said yes to an earlier version that sent less */
  again: boolean;
  running: "off" | "starting" | "ready" | "failed";
  model: { kind: DiveModel["kind"]; name: string; url: string; model: string; hasKey: boolean; remote: boolean; app: string; effort: string; live: string };
  /** who listens: the app, which writes down what is said, or the live model itself */
  ears: "app" | "model";
  apps: { id: Builder; name: string; efforts: boolean }[];
  /** opens listening; off: opens with the keyboard */
  listen: boolean;
  /** reads its answers aloud */
  speak: boolean;
  /** a click of the person's own mouse ends the work while it carries out steps */
  click: boolean;
  /** everything is done without a Confirm; only passwords stay with the person */
  free: boolean;
  /** a pause before each action, in milliseconds */
  pace: number;
  /** of the island and its marks */
  color: string;
  blocked: string[];
  note: string;
  /** bytes of the model files that earlier versions downloaded */
  old: number;
}
interface Saved { accepted: number; model: { kind: DiveModel["kind"]; url: string; model: string; remote: boolean; app: Builder | ""; appModel: string; effort: string; live: LiveKind; lockedKey: string }; listen: boolean; speak: boolean; click: boolean; free: boolean; pace: number; color: string; blocked: string[] }

/** What the model is told about the people here. Names of songs and people are what speech recognition gets wrong most. */
export function speaking(languages: string[], country: string): string {
  const name = (type: "language" | "region", code: string) => { try { return new Intl.DisplayNames(["en"], { type }).of(code === "jw" ? "jv" : code) ?? ""; } catch { return ""; } };
  const spoken = languages.map((l) => name("language", l)).filter(Boolean), place = /^[A-Z]{2}$/.test(country) ? name("region", country) : "";
  if (spoken.length < 2) return "";
  return `The person${place ? ` lives in ${place} and` : ""} may speak ${spoken.slice(0, -1).join(", ")} or ${spoken.at(-1)}, also mixed in one sentence. Answer in the language and the script that they used. Names of songs, films, singers, places and people from there are often written down wrong, as English words that sound alike: take the real name that is most likely meant, and search for that one, spelled right. When you are given a second hearing of the same words, put both together.`;
}

export const COLORS = ["#ffb84d", "#5ea0ff", "#5ee0a0", "#ff7ab8", "#b48cff", "#f2f2ee"];

export function diveModel(raw: unknown): DiveModel {
  const m = (raw ?? {}) as Record<string, unknown>, text = (v: unknown, max: number) => typeof v === "string" && v.length <= max && !/[\x00-\x1f]/.test(v);
  if (m.kind === "none") return { kind: "none" };
  if (m.kind === "app" && BUILDERS.includes(m.app as Builder) && DRIVERS[m.app as Builder] && isModel(m.model) && EFFORTS.includes(m.effort as "")) return { kind: "app", app: m.app as Builder, model: m.model as string, effort: APPS[m.app as Builder].efforts ? m.effort as "" : "" };
  if (m.kind === "live" && Object.hasOwn(LIVE, String(m.live)) && text(m.key, 400)) return { kind: "live", live: m.live as LiveKind, key: m.key as string };
  if (m.kind === "http" && text(m.url, 300) && text(m.model, 200) && m.model && text(m.key, 400) && typeof m.remote === "boolean" && URL.canParse(m.url as string)) {
    const url = new URL(m.url as string), here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
    if (!here && !m.remote) throw new Error("That server is not on this computer. Say that pictures of your screen may go there.");
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return { kind: "http", url: url.href.replace(/\/$/, ""), model: m.model as string, key: m.key as string, remote: m.remote };
  }
  throw new Error("Give the server's address, such as http://localhost:11434/v1, and the model's name.");
}

/** DeskDive's settings. The key is not in it: it goes to the program in its environment. */
export function engineConfig(s: Pick<Saved, "model" | "pace" | "blocked">, hasKey: boolean): string {
  const q = JSON.stringify, m = s.model, key = hasKey ? '\napi_key_env = "OPENDIVE_KEY"' : "";
  const provider = m.kind === "live" ? `[providers.brain]\nkind = ${q(LIVE[m.live].kind)}${key}\n` : "";
  return `version = 1
${provider}
[routing]
speech = ${q(m.kind === "live" ? "passthrough" : "disabled")}
brain = ${q(provider ? "brain" : "disabled")}
[control]
execution_mode = "standard"
pacing = ${q(s.pace === 0 ? "fast" : s.pace === 500 ? "standard" : "calm")}
[ui]
locale = "en"
hud_style = "tray-only"
[privacy]
excluded_apps = ${JSON.stringify([...new Set(s.blocked.map((b) => b.toLowerCase()).flatMap((b) => /\.exe$/.test(b) ? [b] : [b, `${b}.exe`]))])}
`;
}

const size = (dir: string): number => { try { return readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(dir, e.name)) : e.isFile() ? statSync(join(dir, e.name)).size : 0), 0); } catch { return 0; } };
/** What the model is told when it may go on by itself. Anything else that pauses the engine waits for the person. */
const AGAIN = { hands: "The person used the mouse or the keyboard meanwhile. Go on from what the screen shows now.", stuck: "Three steps one after the other changed nothing, so they were stopped. Look closely and do it in another way.", no: "The person did not allow the step that had to be confirmed. Do not try it again: go on without it, or say so.", eyes: "You could not see what the person does for a moment. Go on from what the screen shows now.", error: "Something went wrong for a moment. Go on from what the screen shows now.", late: "The step that had to be confirmed was not carried out: the time was over, or the screen had changed." };
/** An engine that has not answered a stop by then is believed again, whatever it says. */
const STOP_LOST = 2000;
/** Steps that only look. */
const LOOKS = /^(?:Thinking|Looking|Checking|Waiting|Pointing it out)$/;
const ONWARD = "Go on with what you were doing. The picture shows the screen now.";
const PAUSED: Record<string, string> = { physical_takeover: "You took over. Say or type what to do next, or press Go on.", monitor_lost: "Move the mouse once, then press Go on.", no_progress: "It got nowhere, so it stopped. Say it in another way." };

export function openDive(o: { dir: string; exe: string; lock: (s: string) => string; unlock: (s: string) => string; tell: (event: unknown) => void; /** gets the state itself: this can come before openDive has returned */ change: (state: DiveState) => void; needsPerson: (text: string) => void; /** which languages the person speaks, in a sentence for the model */ speaks?: () => string; /** each new picture of the screen */ seen?: (jpeg: string) => void; launch?: typeof spawn; driver?: typeof openDriver; eyes?: typeof openEyes; find?: typeof findProgram; trace?: (text: string) => void }) {
  const dir = join(o.dir, "opendive"), file = join(dir, "settings.json"), home = join(dir, "engine"), config = join(home, "deskdive.toml"), oldModels = join(dir, "models"), find = o.find ?? findProgram;
  const saved: Saved = { accepted: 0, model: { kind: "none", url: "", model: "", remote: false, app: "", appModel: "", effort: "", live: "gemini", lockedKey: "" }, listen: true, speak: false, click: true, free: false, pace: 0, color: COLORS[0], blocked: [] };
  try {
    const s = JSON.parse(readFileSync(file, "utf8"));
    saved.accepted = s.accepted === true ? 1 : Number.isInteger(s.accepted) ? s.accepted : 0;
    if (typeof s.listen === "boolean") saved.listen = s.listen;
    if (s.text === 1 && typeof s.speak === "boolean") saved.speak = s.speak; // since answers stand on the screen, reading them aloud is something to switch on
    if (s.click === false) saved.click = false;
    if (s.free === true) saved.free = true;
    if ([0, 500, 1200].includes(s.pace)) saved.pace = s.pace;
    if (COLORS.includes(s.color)) saved.color = s.color;
    if (Array.isArray(s.blocked)) saved.blocked = s.blocked.filter((x: unknown) => typeof x === "string").slice(0, 100);
    if (s.model && ["none", "app", "live", "http"].includes(s.model.kind)) Object.assign(saved.model, s.model);
    if (saved.model.kind === "app" && !DRIVERS[saved.model.app as Builder]) saved.model.kind = "none";
  } catch { /* first time */ }
  const save = () => { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify({ ...saved, text: 1 }), { mode: 0o600 }); };
  let child: ChildProcess | undefined, driver: Driver | undefined, eyes: ReturnType<typeof openEyes> | undefined, stops = 0, running: DiveState["running"] = "off", note = "", failures = 0, old = size(oldModels);
  let tired: ReturnType<typeof setTimeout> | undefined;
  /** two sentences said quickly reach the app in their order, also while the first waits for its picture */
  let order: Promise<unknown> = Promise.resolve();
  /** what the engine says it is doing, and what the island was told */
  /** What was said and done, for the app that comes next: one that slept or was changed knows it all. Only in memory, and gone with "fresh". */
  const past: string[] = [];
  let again = "", place: object | undefined;
  /** the engine ended in the middle of the work, which goes on when it is there again */
  let onward = false, steady: ReturnType<typeof setTimeout> | undefined;
  /** who thinks here and not in the engine */
  /** the person has the mouse, as the engine sees it */
  let hands = false;
  /** a request went to a live model, and its result has not come */
  /** How many stops of X-RAY the engine has not answered yet, and when the last one was */
  let bidden = 0, pressed = 0;
  /** it was stopped, and nothing new was asked for since: what still comes from before that is not shown */
  let halted = false;
  /** the person is shown how to do it, and the clicks are theirs; and when the last step of an app without a mind of its own was */
  let teaching = false, stepping = false, stepped = 0;
  let awaited = false, settled: ReturnType<typeof setTimeout> | undefined;
  const ours = () => saved.model.kind === "app" || saved.model.kind === "http";
  let engine = "ready", working = false, goal = "", began = 0, said = "", lastSay = 0, stepOpen = false, muted = true;
  const available = process.platform === "win32" && existsSync(o.exe), agreed = () => saved.accepted >= AGREED;
  const here = () => BUILDERS.filter((a) => DRIVERS[a] && !!find(APPS[a].program));
  const state = (): DiveState => {
    const m = saved.model;
    return { available, accepted: agreed(), again: saved.accepted > 0 && !agreed(), running, note, listen: saved.listen, speak: saved.speak, click: saved.click, free: saved.free, pace: saved.pace, color: saved.color, blocked: saved.blocked, old,
      ears: m.kind === "live" ? "model" : "app",
      model: { kind: m.kind, name: m.kind === "app" && m.app ? [APPS[m.app].name, m.appModel.split("/").at(-1), m.effort].filter(Boolean).join(", ") : m.kind === "live" ? LIVE[m.live].name : m.kind === "http" ? m.model : "", url: m.url, model: m.kind === "app" ? m.appModel : m.model, hasKey: !!m.lockedKey, remote: m.remote, app: m.app, effort: m.effort, live: m.live },
      apps: here().map((id) => ({ id, name: APPS[id].name, efforts: APPS[id].efforts })) };
  };
  const changed = () => o.change(state());
  const send = (m: object) => { if (child?.stdin?.writable) child.stdin.write(JSON.stringify(m) + "\n"); };

  // ---- what the island sees of one request
  const begin = (text: string) => { working = true; goal = text; began = Date.now(); said = ""; stepOpen = false; o.tell({ ev: "task_started", goal: text }); };
  const step = (text: string, at?: object) => { stepping = !LOOKS.test(text); if (stepping) stepped = Date.now(); if (stepOpen) o.tell({ ev: "acted", verdict: "verified" }); stepOpen = true; o.tell({ ev: "acting", text, ...(at ? { at, ...(place ? { bounds: place } : {}) } : {}) }); };
  /** What a live model says stands on the screen too, as with the others. */
  let written = ""; const write = () => { const text = said.trim().slice(-1200); if (!driver && text && text !== written) o.tell({ ev: "said", text: written = text }); };
  const finish = (verdict: "verified" | "unknown" | "failed" | "cancelled", text: string) => {
    if (!working) return;
    if (verdict === "verified") write(); written = "";
    working = stepOpen = false; onward = awaited = false; clearTimeout(settled);
    o.tell({ ev: "task_done", verdict, note: text.trim().slice(0, 2000), ms: Date.now() - began });
  };
  /** Every stop ends here, whoever asked for it and also when nothing was working: nothing goes on, and nothing stays on the screen. */
  const quit = () => { stops++; halted = true; onward = false; again = ""; driver?.interrupt(); o.tell({ ev: "clear" }); };
  /** A stop from X-RAY. The engine hears of it first: from then on nothing is pressed any more, whatever the rest still does. */
  function halt(by: string) {
    pressed = Date.now(); if (child) bidden++; send({ cmd: "stop" });
    if (child) { engine = "terminated"; hands = false; clearTimeout(settled); }
    quit(); finish("cancelled", "Stopped."); o.trace?.(`stop (${by}): told everybody after ${Date.now() - pressed} ms`);
  }
  /** Whether it is carrying out steps, so that a click of the person means stop. Not while it only watches, shows, waits or talks. */
  const acting = () => working && !teaching && engine !== "reviewing" && (mind()?.acting ?? (stepping && (stepOpen || Date.now() - stepped < RECENT)));
  /** One that acts while it thinks. It is never ended by a pause, only by the person. */
  const mind = () => driver && "free" in driver ? driver as Mind : undefined;
  function fromDriver(n: DriverNews) {
    if (halted && n.is !== "gone") return;
    if (n.is === "status") { if (working) o.tell({ ev: "status", text: n.text }); return; }
    if (n.is === "said") { o.tell({ ev: "said", text: n.text }); return; }
    if (n.is === "draw") { o.tell({ ev: "draw", shape: n.shape, ...(place ? { bounds: place } : {}) }); return; }
    if (n.is === "erase") { o.tell({ ev: "erase" }); return; }
    if (n.is === "step") { if (!working) begin(goal || "Going on"); step(n.text, n.at); }
    else if (n.is === "stepped") { if (stepOpen) { stepOpen = false; stepped = Date.now(); o.tell({ ev: "acted", verdict: n.ok ? "verified" : "failed" }); } }
    else if (n.is === "done") finish(n.ok ? "verified" : "failed", n.note || (n.ok ? "Done." : "It did not work."));
    else if (n.is === "gone") { driver = undefined; note = n.note; finish("failed", n.note); changed(); }
  }
  /** Asks the engine to go on until it does. The engine refuses after a Pause, a Stop or Esc, and when the person has the mouse. */
  const rise = (n = 0) => { if (!again || engine !== "paused" || !child) return; send({ cmd: "recover", ...(again === AGAIN.no ? { refused: true } : {}) }); if (again === AGAIN.no) return; setTimeout(() => rise(n + 1), Math.min(10_000, 500 * 2 ** n)).unref(); };
  function hear(line: string) {
    let e: { ev?: string; text?: string; state?: string; cause?: string | null; error?: boolean; id?: number; outcome?: string; hands?: boolean; click?: boolean };
    try { e = JSON.parse(line); } catch { return; }
    if (e.ev === "ready") { running = "ready"; note = ""; send({ cmd: "mute", on: muted }); clearTimeout(steady); steady = setTimeout(() => { failures = 0; }, 30_000); steady.unref(); changed();
      if (onward) { onward = false; wake(); if (mind()) mind()!.say(ONWARD); else finish("failed", note || "OpenDive ended unexpectedly."); } }
    else if (e.ev === "review") { o.tell({ ev: "approval_needed", why: e.text ?? "" }); o.needsPerson(`${e.text ?? "Something"}? Press Confirm on the screen, or Cancel.`); }
    else if (e.ev === "heard") o.tell({ ev: "heard", text: e.text ?? "" });
    else if (e.ev === "state" && e.click) { if (saved.click && acting()) halt("click"); } // no news of the state itself
    else if (e.ev === "state") {
      if (bidden && Date.now() - pressed > STOP_LOST) bidden = 0;
      if (bidden) { // the engine tells each stop exactly once; what comes before that is older than the stop
        if (e.state !== "terminated" || --bidden) return;
        o.trace?.(`stop: the engine stopped after ${Date.now() - pressed} ms`);
        if (saved.model.kind === "live" && !muted && halted) send({ cmd: "resume" }); // it listens by itself, and goes on doing so
        return;
      }
      const before = engine; engine = e.state ?? ""; hands = engine === "paused" && (e.cause === "physical_takeover" || e.cause === "external_input"); clearTimeout(settled);
      if (before === "reviewing" && engine !== "reviewing") o.tell({ ev: "approval_over" });
      if (engine === "running" && !driver && !working) begin("");
      if (hands && !working) { again = AGAIN.hands; mind()?.free(false); return; } // nothing to give up, and the engine goes on by itself
      // Pause was pressed while it waited for something else: that is the person's word, and nothing goes on by itself after it.
      if (engine === "paused" && before === "paused" && (again || awaited) && e.cause === "operator") { again = ""; stops++; driver?.interrupt(); finish("unknown", "Paused."); o.tell({ ev: "paused", why: "Paused." }); return; }
      if (engine === "paused" && before !== "paused" && mind() && working) {
        const cause = e.cause as unknown, by = hands ? "hands" : cause === "no_progress" ? "stuck" : cause === "operator" && before === "reviewing" ? "no" : cause && typeof cause === "object" ? "late" : cause === "monitor_lost" ? "eyes" : e.error ? "error" : "";
        if (by) { again = AGAIN[by]; mind()!.free(false); if (by === "hands") o.tell({ ev: "yours" }); else rise(); return; }
      }
      // A live model is cut off by the hands of the person, and is asked to go on when they let go.
      if (engine === "paused" && before !== "paused" && !driver && working && hands) { again = AGAIN.hands; o.tell({ ev: "yours" }); return; }
      if (engine !== "paused" && engine !== "terminated" && before === "paused" && again) { const why = again; again = ""; if (working) o.tell({ ev: "back" }); if (driver) mind()?.free(true, why); else if (working) { awaited = true; send({ cmd: "say", id: ++lastSay, text: `${why} What the person wants: ${goal || "what they said last"}`.slice(0, 4000) }); } }
      if (engine === "terminated") again = "";
      if (engine === "terminated") { quit(); if (before === "terminated" || !working) o.tell({ ev: "stopped" }); finish("cancelled", "Stopped."); if (saved.model.kind === "live" && !muted) send({ cmd: "resume" }); return; } // Esc twice
      if (before === "terminated") halted = false;
      // the person moved the mouse: the app's turn is over as well, and the conversation waits
      if (engine === "paused" && before !== "paused") { stops++; driver?.interrupt(); const why = PAUSED[e.cause ?? ""] ?? (e.error ? said || "Something went wrong. Try again." : "Paused."); if (working) finish("unknown", why); o.tell({ ev: "paused", why }); }
      else if ((engine === "listening" || engine === "ready") && !driver && working && saved.model.kind === "live") { const id = lastSay, end = () => { if (id === lastSay && !again) finish("verified", said || "Done."); }; if (!awaited) end(); else if (before === "running") { settled = setTimeout(end, 3000); settled.unref(); } } // the result of a request comes beside this, and knows better
    } else if (!driver && !(halted && e.ev !== "error")) { // the engine's own model speaks
      if (e.ev === "text") { said += e.text ?? ""; if (/[.!?]\s*$/.test(said)) write(); }
      else if (e.ev === "step" && e.text !== "Thinking") { if (!working) begin(""); step(e.text ?? ""); }
      else if (e.ev === "stepped" && stepOpen) { stepOpen = false; stepped = Date.now(); o.tell({ ev: "acted", verdict: "verified" }); }
      else if (e.ev === "error") said = e.text ?? "";
      else if (e.ev === "done" && e.hands) { awaited = false; /* cut off by the hands of the person: the state of the engine says when it goes on */ }
      else if (e.ev === "done" && e.id === lastSay && again) awaited = false;
      else if (e.ev === "done" && e.id === lastSay) finish(e.outcome === "completed" ? "verified" : e.outcome === "cancelled" || e.outcome === "stopped" ? "cancelled" : e.outcome === "failed" ? "failed" : "unknown", said || (e.outcome === "failed" ? e.text || "It did not work." : "Done."));
    }
  }
  /** The app gets ready before the first word, so that the first request does not wait for it. */
  function wake() {
    const m = saved.model;
    rest();
    if (driver || !ours() || m.kind === "app" && !m.app || running !== "ready") return;
    const program = m.kind === "app" ? find(APPS[m.app as Builder].program) : { file: "", before: [] };
    if (!program) { note = `${APPS[m.app as Builder].name} is not installed any more. Choose another one.`; return; }
    let key = ""; if (m.kind === "http" && m.lockedKey) try { key = o.unlock(m.lockedKey); } catch { note = "The saved key cannot be read. Enter it again."; return; }
    note = "";
    const tools = { command: o.exe, args: ["--config", config, "mcp"], env: { OPENDIVE_HOME: home, /** only so that a step that will be refused is refused at once; the engine itself decides */ OPENDIVE_FREE: saved.free ? "1" : "" } };
    eyes ??= (o.eyes ?? openEyes)(tools);
    const mine: Driver = driver = (o.driver ?? openDriver)({ ...(m.kind === "http" ? { app: "http", server: { url: m.url, key }, model: m.model, effort: "" } : { app: m.app as Builder, model: m.appModel, effort: m.effort }), program, dir: join(dir, "work"), tools, trusted: saved.free, speaks: o.speaks?.() ?? "", past, hands: { ...eyes, settled: async (moved) => { const s = await eyes?.settled(moved); place = s?.bounds ?? place; if (s && working) o.seen?.(s.data); return s; } }, trace: o.trace, tell: (n) => { if (driver === mine || n.is === "gone" && !driver) fromDriver(n); } });
    if (hands) { again = AGAIN.hands; mind()?.free(false); }
  }
  const sleep = () => { clearTimeout(tired); const d = driver; driver = undefined; eyes?.stop(); eyes = undefined; return d?.stop(); };
  /** An app that nobody talks to any more is closed, and its conversation with it. */
  const rest = () => { clearTimeout(tired); tired = setTimeout(() => working ? rest() : sleep(), IDLE); tired.unref(); };

  function start() {
    if (child || !available || !agreed()) return;
    running = "starting"; note = ""; engine = "ready"; bidden = 0;
    let key = "";
    try { key = saved.model.kind === "live" && saved.model.lockedKey ? o.unlock(saved.model.lockedKey) : ""; } catch { note = "The saved key cannot be read. Enter it again."; }
    mkdirSync(home, { recursive: true }); writeFileSync(config, engineConfig(saved, !!key), { mode: 0o600 });
    const env: Record<string, string | undefined> = { ...process.env, OPENDIVE_HOME: home, OPENDIVE_ISLAND: "1", /** whose windows the island and the notes are */ OPENDIVE_APP: String(process.pid), OPENDIVE_FREE: saved.free ? "1" : "" };
    if (key) env.OPENDIVE_KEY = key;
    const c = child = (o.launch ?? spawn)(o.exe, ["--config", config, "daemon", "run"], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env });
    createInterface({ input: c.stdout! }).on("line", (line) => { if (child === c) hear(line); }); // not from one that was switched off
    c.stdin!.on("error", () => {});
    const ended = () => {
      if (child !== c) return;
      clearTimeout(steady); const lost = working && !!mind() && failures < 2;
      child = undefined; muted = true; void sleep(); again = ""; hands = awaited = false; bidden = 0; o.tell({ ev: "clear" });
      running = "failed"; note = "OpenDive ended unexpectedly.";
      if (lost) { onward = true; o.tell({ ev: "status", text: "Starting again" }); } else finish("failed", note);
      changed();
      if (++failures < 3) setTimeout(start, 1000);
    };
    c.once("error", ended).once("exit", ended);
    changed();
  }
  function stop() { const c = child; child = undefined; muted = true; const over = sleep(); running = "off"; quit(); finish("cancelled", "Stopped."); onward = hands = awaited = false; bidden = 0; clearTimeout(steady); if (c) { c.stdin?.end(); setTimeout(() => c.kill(), 2500).unref(); } return over; }
  const restart = () => { if (child) stop(); failures = 0; start(); };

  /** The first app that is here, so that nobody has to choose before it works. */
  function usual() {
    if (saved.model.kind !== "none") return;
    const app = here()[0];
    if (app) Object.assign(saved.model, { kind: "app", app, appModel: app === "claude-code" ? "sonnet" : "", effort: app === "opencode" ? "" : "low" });
  }
  async function say(text: string, show: boolean, also = "") {
    if (running === "failed") restart();
    if (running !== "ready") throw new Error("OpenDive is still starting. Try again in a moment.");
    if (saved.model.kind === "none") throw new Error("Choose who thinks first, on OpenDive's page in X-RAY.");
    wake();
    const wish = show ? `${text}\n(Do not do it for me. Mark each place on the screen and tell me what to do there.)` : also ? `${text}\n(Another program heard it as: ${also})` : text;
    if (ours()) {
      if (!driver) throw new Error(note || "The app did not start.");
      halted = false; teaching = show && (teaching || !working);
      const theirs = hands && !!mind(); // they have the mouse: it answers at once, and steps go on when they let go
      if (!theirs && (engine === "paused" || engine === "terminated")) send({ cmd: "resume" }); // the person asks for more, so it may go on
      if (working) { goal = `${goal}\n${text}`.slice(-4000); o.tell({ ev: "added", text }); } else begin(text);
      if (mind()) { if (!theirs) { again = ""; mind()!.free(true); } mind()!.say(wish); return; }
      const before = stops, whom = driver, mine = order.then(async () => {
      if (driver !== whom || stops !== before) return;
      if (whom.busy) return whom.say(wish);
      const picture = await eyes?.look(); if (picture) o.seen?.(picture.data);
      if (driver !== whom || stops !== before) return; // stopped while the picture was taken
      whom.say(wish, picture);
      });
      order = mine.catch(() => {});
      await mine;
    } else {
      halted = false; teaching = show && (teaching || !working);
      if (working) o.tell({ ev: "added", text }); else begin(text);
      again = ""; awaited = true; send({ cmd: "say", id: ++lastSay, text: wish }); // the engine waits with it while they have the mouse
    }
  }

  if (agreed()) start();
  return {
    stop,
    async handle(action: unknown, input: unknown): Promise<DiveState> {
      if (action !== "state" && !available) throw new Error("OpenDive works on Windows only so far.");
      if (action === "accept") { saved.accepted = AGREED; failures = 0; usual(); save(); restart(); }
      else if (action === "off") { saved.accepted = 0; saved.free = false; past.length = 0; save(); stop(); }
      else if (action === "listen" || action === "speak" || action === "click") { if (typeof input !== "boolean") throw new Error("Invalid setting"); saved[action] = input; save(); }
      else if (action === "stop") halt("button");
      else if (action === "free") { if (typeof input !== "boolean") throw new Error("Invalid setting"); if (input && working) throw new Error("Press Stop first, then switch this on. OpenDive must not do it itself."); if (input !== saved.free) { saved.free = input; save(); if (agreed()) restart(); } }
      else if (action === "ahead") { // words that are still being said; nothing is carried out for them
        const { text, rests } = (input ?? {}) as { text?: unknown; rests?: unknown };
        if (typeof text === "string" && text.length <= 4000 && agreed() && running === "ready" && engine !== "paused" && engine !== "terminated" && ours()) { wake(); mind()?.ahead(text, rests === true); }
      }
      else if (action === "wake") { if (running === "ready") wake(); }
      else if (action === "mic") { muted = input !== true; send({ cmd: "mute", on: muted }); if (!muted && !hands && (engine === "paused" || engine === "terminated")) send({ cmd: "resume" }); }
      else if (action === "resume") { if (again) return state(); if (engine === "paused" || engine === "terminated") { if (ours()) await say(ONWARD, false); else send({ cmd: "resume" }); } }
      else if (action === "fresh") { past.length = 0; sleep(); send({ cmd: "reset" }); wake(); }
      else if (action === "run") {
        const { goal: text, show, also } = (input ?? {}) as { goal?: unknown; show?: unknown; also?: unknown };
        if (typeof text !== "string" || !text.trim() || text.length > 4000) throw new Error("Say what OpenDive should do.");
        if (!agreed()) throw new Error("Switch OpenDive on first.");
        await say(text.trim(), show === true, typeof also === "string" ? also.replace(/\s+/g, " ").trim().slice(0, 1000) : "");
      } else if (action === "model") {
        const m = diveModel(input), was = saved.model, key = m.kind === "http" || m.kind === "live" ? m.key : "";
        // an empty key keeps the one that is there, but only for the same service
        const same = m.kind === was.kind && (m.kind === "http" ? m.url === was.url : m.kind === "live" && m.live === was.live);
        if (m.kind === "live" && !key && !(same && was.lockedKey)) throw new Error("A live model needs a key.");
        saved.model = { ...was, kind: m.kind, ...(m.kind === "http" ? { url: m.url, model: m.model, remote: m.remote } : m.kind === "app" ? { app: m.app, appModel: m.model, effort: m.effort } : m.kind === "live" ? { live: m.live } : {}), lockedKey: key ? o.lock(key) : same ? was.lockedKey : "" };
        save(); if (agreed()) restart();
      } else if (action === "options") {
        const { blocked, pace, color } = (input ?? {}) as { blocked?: unknown; pace?: unknown; color?: unknown };
        const before = engineConfig(saved, false);
        if (pace === 0 || pace === 500 || pace === 1200) saved.pace = pace;
        if (COLORS.includes(color as string)) saved.color = color as string;
        if (Array.isArray(blocked) && blocked.length <= 100 && blocked.every((x) => typeof x === "string" && /^[\w .+-]{1,60}$/.test(x))) saved.blocked = blocked;
        save(); if (agreed() && engineConfig(saved, false) !== before) restart();
      } else if (action === "removeOld") { rmSync(oldModels, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); old = size(oldModels); }
      else if (action !== "state") throw new Error("Unknown action");
      return state();
    },
  };
}
