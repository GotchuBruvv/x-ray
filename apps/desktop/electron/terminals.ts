import { execFile } from "node:child_process";
import { randomInt } from "node:crypto";
import { accessSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, extname, isAbsolute, join, resolve } from "node:path";
import type { IPty } from "node-pty";
import { PROFILE_VARIABLE, watchProgress, type AiProfile, type BuildPlan, type Item, type ProfileApp, type Progress } from "@xray/engine";

export interface TermInfo { needs?: import("@xray/engine").Service[]; id: string; title: string; agent: string | null; /** what the person calls it */ name?: string; folder: string; pid: number; startedAt: number; exit: number | null; progress: Progress | null; asked: Item[]; plan: BuildPlan | null; /** its text says that it has used up its limit */ spent: boolean; /** it seems to wait for an answer from the person */ asking: boolean; /** nobody has any limit left: when it goes on, 0 when not known. -1: a takeover failed and is tried again */ waitUntil: number | null; /** a phone looks at it, so it has the size of the phone */ phone?: boolean; /** opened beside the build in this folder: its task there, and the AI in it */ beside?: { task: string; agent: string | null } }
interface Term extends TermInfo { /** the size the window gives it, and the one of a phone that looks at it */ cols: number; rows: number; held?: { cols: number; rows: number }; /** when it last wrote something */ heard: number; pty: IPty; text: string; end: number; /** up to where a question was answered */ answered: number; /** a private question is being answered; what came before `openFrom` is not left for others */ private?: string; openFrom?: number; answers?: string[]; /** counts what the person did there */ touched?: number; /** the person has begun to write something there */ writing?: boolean; pending: string; timer?: ReturnType<typeof setTimeout>; settled?: ReturnType<typeof setTimeout>; /** keys that are about to be pressed for the person */ keys?: ReturnType<typeof setTimeout>[]; unwatch?: () => void }

/** How the three apps say that nothing is left for now. Only used to offer a button, never to act. */
export const SPENT = /(usage|session|weekly|5-hour|rate|quota) limit (has been )?(reached|hit|exceeded)|(hit|reached) (your|the) [\w -]{0,24}limit|quota (exceeded|exhausted)|out of (usage|quota|credits)/i;
/** How the three apps ask for a yes, such as whether a folder may be trusted. Only used to point it out, never to answer. */
export const ASKING = /do you (want to (proceed|make|create|allow|run)|trust (the|this))|trust this folder\?|would you like to run|requires permission to|yes, i trust|allow (this|once|command)\b|permission required|\[y\/n\]|\(y\/n\)/i;
/** Waits for a key, whatever the key says. */
const WAITS = /press (enter|return|any key)|\b(enter|return) to (continue|confirm|select|submit)|\besc to cancel\b/i;
/** What a terminal answers by itself: where the cursor is, what it can do, its colours, and whether it is in front. */
const REPORT = /^(?:\x1b\[\??\d+(?:;\d+)*R|\x1b\[[?>=]?[\d;]*c|\x1b\[\d*n|\x1b\[\?[\d;]+\$y|\x1b\[\?\d+u|\x1b\[[IO]|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\))+$/;
export const plainText = (s: string) => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g, " ").replace(/\s+/g, " ");

export function privatePrompt(output: string) {
  const tail = plainText(output.slice(-1200).split(/[\r\n]/).filter(l => plainText(l).trim()).slice(-3).join(" ")).trim();
  return /\b(?:password|passphrase|otp|2fa|verification[ _-]*code|one.time (?:code|password)|api[ _-]*key|token|pin)\b/i.test(tail) &&
    (/(?:[:?>]|\b(?:password|passphrase|otp|pin))\s*$/i.test(tail) || /\b(?:enter|type|paste|provide|input|what is)\b/i.test(tail));
}

export function yesModeReply(output: string): string | null {
  const clean = output.slice(-4000).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").trim();
  const tail = plainText(clean), prompt = plainText(clean.split(/[\r\n]/).pop() ?? "").trim();
  if (/password|passphrase|otp|2fa|verification[\s_-]*code|captcha|sign[\s_-]*in|login|api[\s_-]*key|token|sudo|delete|force[\s_-]*push/i.test(tail)) return null;
  if (/(?:\[y\/n\]|\(y\/n\)|do you want to proceed\?)\s*:?$/i.test(tail)) return "y\r";
  if (/^(?:[>??]\s*)?(?:(?:do you |yes, i )?trust this folder\??|press enter(?: to continue)?|go\. the plan is fine(?:, start with it)?)\.?$/i.test(prompt)) return "\r";
  return null;
}

/**
 * The keys that say yes to an app's own question about trusting the project folder: first to the right line, then Enter.
 * Some apps begin on "No", so the line is looked for. Null when the question is not on the screen exactly as expected.
 */
export function trustKeys(output: string): string[] | null {
  const text = output.slice(-6000).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;]*[Hf]/g, "\n").replace(/\x1b\[\d*C/g, " ").replace(/\x1b\[[0-9;?>]*[ -/]*[@-~]/g, "").replace(/\r/g, "");
  const asked = [...text.matchAll(/trust (?:this folder|the (?:contents|files) (?:of|in) this (?:project|folder))\?/gi)].at(-1);
  if (!asked) return null;
  const rows = text.slice(asked.index).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => /^([\u203a\u276f>])?\s*(?:\d[.)]\s*)?(.*)$/.exec(l)!);
  const at = rows.findIndex((m) => m[1]), yes = rows.findIndex((m) => /^(?:yes, i trust this folder|trust and continue)$/i.test(m[2])), no = rows.findIndex((m) => /^(?:no, exit|back to agent command center)$/i.test(m[2]));
  // exactly these two answers, one below the other, with one of them chosen: anything else is left to the person
  if (yes < 0 || Math.abs(yes - no) !== 1 || no < 0 || (at !== yes && at !== no) || rows.filter((m) => m[1]).length !== 1) return null;
  return [...(yes > at ? ["\x1b[B"] : yes < at ? ["\x1b[A"] : []), "\r"];
}

const KEEP = 400_000; // characters kept per terminal, so it can be shown again after switching pages

/** Finds a program on PATH. npm installs programs as small scripts: those are started through node, never through a shell. */
export function findProgram(name: string, path = process.env.PATH ?? ""): { file: string; before: string[] } | null {
  if (process.platform !== "win32") {
    for (const d of path.split(delimiter)) if (isAbsolute(d)) try { const f = join(d, name); accessSync(f, constants.X_OK); if (statSync(f).isFile()) return { file: f, before: [] }; } catch { /* not here */ }
    return null;
  }
  // In the order Windows itself would look, and never in a folder given relative to where we happen to be.
  for (const d of path.split(delimiter).map((x) => x.replace(/^"|"$/g, "")).filter((x) => isAbsolute(x) && !x.startsWith("\\\\"))) {
    if (existsSync(join(d, `${name}.exe`))) return { file: join(d, `${name}.exe`), before: [] };
    const shim = join(d, `${name}.cmd`);
    if (!existsSync(shim)) continue;
    const script = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:(?:c|m)?js|exe))"/i.exec(readFileSync(shim, "utf8"))?.[1];
    if (script?.toLowerCase().endsWith(".exe")) { // some packages bring a real program
      const own = resolve(dirname(shim), script);
      if (existsSync(own)) return { file: own, before: [] };
      continue;
    }
    const node = script && existsSync(resolve(dirname(shim), script)) ? findProgram("node", path) : null;
    if (node && extname(node.file) === ".exe") return { file: node.file, before: [resolve(dirname(shim), script!)] };
  }
  return null;
}

/**
 * Apps opened from the Dock get a very short PATH. This asks the user's own shell for the real one, once, so that programs
 * installed with Homebrew, npm or an installer script are found.
 */
export function macPath(home: string): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  const usual = [join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  const shell = /^\/[\w/.-]+$/.test(process.env.SHELL ?? "") ? process.env.SHELL! : "/bin/zsh";
  return new Promise((done) => execFile(shell, ["-ilc", 'printf "<<%s>>" "$PATH"'], { timeout: 5000 }, (_e, out) => {
    const own = /<<([^>]*)>>/.exec(String(out ?? ""))?.[1].split(":") ?? [];
    process.env.PATH = [...new Set([...own, ...(process.env.PATH ?? "").split(":"), ...usual])].filter((d) => isAbsolute(d)).join(":");
    done();
  }));
}

/** Blanks out secrets in text that arrives in pieces. An end that could be the start of a secret waits for the next piece, or a moment. */
export function hider(secrets: string[], show: (text: string) => void): (piece: string) => void {
  const all = secrets.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!all.length) return show;
  let held = "", visible = 0, timer: ReturnType<typeof setTimeout> | undefined;
  return (piece) => {
    clearTimeout(timer);
    let text = held + piece; held = "";
    for (const s of all) {
      const index = text.indexOf(s);
      if (index < 0) continue;
      visible = Math.min(visible, index);
      text = text.split(s).join("[hidden]");
    }
    let keep = 0;
    for (const s of all) for (let n = Math.min(s.length - 1, text.length); n > keep; n--) if (text.endsWith(s.slice(0, n))) { keep = n; break; }
    if (keep) {
      held = text.slice(-keep); text = text.slice(0, -keep);
      // Remember a short prefix even after displaying it, so a slow split cannot reveal the full value.
      timer = setTimeout(() => {
        if (held.length > visible) show(held.length >= 8 ? "[hidden]" : held.slice(visible));
        visible = held.length;
      }, 300);
    }
    if (text.length > visible) show(text.slice(visible));
    visible = Math.max(0, visible - text.length);
  };
}

/** The terminals inside X-RAY. Each one is a real console with one program in it. */
export class Terminals {
  private all = new Map<string, Term>();
  /** begins anywhere, so that a phone never takes a terminal for one from before X-RAY was started again */
  private count = randomInt(100_000_000, 900_000_000);
  private asks = 0;
  constructor(private send: (id: string, data: string, end: number) => void, private changed: () => void) {}

  list(): TermInfo[] { return [...this.all.values()].map(({ needs, name, held, beside, id, title, agent, folder, pid, startedAt, exit, progress, asked, plan, spent, asking, waitUntil }) => ({ needs, name, ...(held ? { phone: true } : {}), ...(beside ? { beside } : {}), plan, spent, asking, waitUntil, id, title, agent, folder, pid, startedAt, exit, progress, asked: asked.filter((a) => ![...(progress?.goals ?? []), ...(progress?.tasks ?? [])].some((x) => x.id === a.id)) })); }
  get running() { return [...this.all.values()].filter((t) => t.exit === null).length; }
  /** What the terminal has shown, and how many characters that was since it opened, so later pieces join up exactly. */
  text(id: string) { const t = this.all.get(id); return { text: t?.text ?? "", end: t?.end ?? 0 }; }
  /** How long a terminal has been silent, in milliseconds. */
  privatePrompt(id: string) {
    const t = this.all.get(id);
    return !!t && privatePrompt(t.text.slice(Math.max(0, t.text.length - (t.end - t.answered))));
  }
  /** What may be left for others to read: nothing from before an answer to a private question, and null while one is open. */
  openText(id: string): { text: string; end: number } | null {
    const t = this.all.get(id);
    if (!t || t.private !== undefined || this.privatePrompt(id)) return null;
    let text = plainText(t.text.slice(Math.max(0, t.text.length - (t.end - (t.openFrom ?? 0)))));
    // colours or moves of the cursor between its characters have become spaces
    for (const a of t.answers ?? []) text = text.replace(new RegExp([...a.replace(/\s+/g, "")].map((c) => c.replace(/[\\^$.*+?()[\]{}|\/-]/g, "\\$&")).join("\\s*"), "g"), "[hidden]");
    return { text, end: t.end };
  }
  /** Remembers, only here, what the person answers to a private question, so that it is blanked out also when a program shows it later. */
  private keepPrivate(t: Term, data: string) {
    if (t.private === undefined && this.privatePrompt(t.id)) t.private = "";
    if (t.private === undefined) return;
    for (const c of data.replace(/\x1b\[20[01]~/g, "").replace(/\x1b\[[\d;]*[A-Za-z~]/g, "")) {
      if (c === "\x7f" || c === "\b") t.private = t.private.slice(0, -1);
      else if (c >= " ") t.private += c;
      else if (/[\r\n\x03]/.test(c)) {
        if (c !== "\x03" && t.private.length > 2) t.answers = [...(t.answers ?? []), t.private].slice(-20);
        setTimeout(() => { t.openFrom = t.end; t.private = undefined; }, 400);
      }
    }
  }
  silent(id: string) { const t = this.all.get(id); return t ? Date.now() - t.heard : 0; }
  busy(folder: string) { return [...this.all.values()].some((t) => t.agent && t.exit === null && t.folder.toLowerCase() === folder.toLowerCase()); }
  closing = false;
  /** Throws when another terminal cannot be opened, before anything was changed for it. */
  room() { if (this.closing) throw new Error("X-RAY is closing."); if (this.running >= 8) throw new Error("Eight terminals are open already. Close one first."); }

  private settle(t: Term) {
    clearTimeout(t.settled);
    t.settled = setTimeout(() => {
      if (t.exit !== null || this.closing) return;
      const fresh = t.text.slice(Math.max(0, t.text.length - (t.end - t.answered))); // an answered question stays in the text
      const trust = t.plan?.yesMode === true ? trustKeys(fresh) : null, reply = !trust && t.plan?.yesMode === true && yesModeReply(t.text);
      if (trust) {
        t.answered = t.end;
        t.keys = trust.map((key, i) => setTimeout(() => { try { if (t.exit === null) t.pty.write(key); } catch { /* terminal closed */ } }, i * 250)); // one key at a time, as a hand would
        if (t.asking) { t.asking = false; this.changed(); }
        return;
      }
      if (reply) {
        try { t.pty.write(reply); } catch { /* terminal closed */ }
      }
      const asks = !reply && ASKING.test(plainText(t.text.slice(-1800)));
      if (asks !== t.asking) { t.asking = asks; this.changed(); }
    }, 1500);
  }

  open(o: { title: string; agent: string | null; beside?: TermInfo["beside"]; folder: string; plan?: BuildPlan; file: string; args: string[]; env?: Record<string, string>; /** inherited variables it must not get */ clear?: string[]; /** blanked out wherever they appear in the terminal */ secrets?: string[]; cols?: number; rows?: number }): string {
    this.room();
    const { spawn } = require("node-pty") as typeof import("node-pty");
    // What X-RAY itself was started with must not change how the agents behave.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^(ELECTRON_|XRAY_|CLAUDE_CODE|CLAUDECODE|NODE_OPTIONS)/i.test(k))) as Record<string, string>;
    for (const k of [...(o.clear ?? []), ...Object.keys(o.env ?? {})]) for (const old of Object.keys(env)) if (old.toLowerCase() === k.toLowerCase()) delete env[old]; // Windows has "Path" and "PATH" as one
    const pty = spawn(o.file, o.args, { name: "xterm-256color", cols: o.cols ?? 100, rows: o.rows ?? 30, cwd: o.folder, env: { ...env, ...o.env }, useConpty: true });
    const t: Term = { id: `t${++this.count}`, title: o.title, agent: o.agent, ...(o.beside ? { beside: o.beside } : {}), folder: o.folder, pid: pty.pid, startedAt: Date.now(), exit: null, progress: null, asked: [], heard: Date.now(), plan: o.plan ?? null, spent: false, asking: false, waitUntil: null, pty, cols: o.cols ?? 100, rows: o.rows ?? 30, text: "", end: 0, answered: 0, pending: "" };
    this.all.set(t.id, t);
    const show = (d: string) => {
      t.text = (t.text + d).slice(-KEEP);
      t.end += d.length; t.heard = Date.now();
      if (o.agent && !t.spent && SPENT.test(plainText(t.text.slice(-3000)))) { t.spent = true; this.changed(); }
      if (o.agent || o.beside?.agent) this.settle(t);
      t.pending += d;
      t.timer ??= setTimeout(() => { t.timer = undefined; const p = t.pending; t.pending = ""; this.send(t.id, p, t.end); }, 16);
    };
    const hide = hider(o.secrets ?? [], show);
    pty.onData(hide);
    if (o.agent) t.unwatch = watchProgress(o.folder, (p) => { t.progress = p; this.accept(t.id, p); this.changed(); });
    pty.onExit(({ exitCode }) => { t.exit = exitCode; t.asking = false; clearTimeout(t.settled); setTimeout(() => t.unwatch?.(), 2000); this.changed(); });
    this.changed();
    return t.id;
  }

  /**
   * Writes a message into the lead's terminal for the user to send. It never presses Enter: the lead may be asking for
   * permission at that moment, and only the user may answer that.
   */
  tell(id: string, message: string) {
    const t = this.all.get(id), text = message.replace(/[\0-\x1f\x7f-\x9f]+/g, " ").trim();
    if (!t || !t.agent || t.exit !== null || !text) throw new Error("That build has ended.");
    clearTimeout(t.settled); t.touched = (t.touched ?? 0) + 1;
    t.pty.write(`\x1b[200~${text} \x1b[201~`);
  }
  /** Changes what X-RAY remembers about a build. */
  set(id: string, x: { needs?: TermInfo["needs"]; plan?: BuildPlan; progress?: Progress; waitUntil?: number | null }) {
    const t = this.all.get(id);
    if (!t || (x.waitUntil !== undefined && x.waitUntil === t.waitUntil && !x.plan && !x.progress)) return;
    if (x.plan?.yesMode && !t.plan?.yesMode) this.settle(t);
    Object.assign(t, x);
    this.changed();
  }
  add(id: string, kind: "goal" | "task", text: string) {
    const t = this.all.get(id);
    if (!t) throw new Error("That build has ended.");
    const used = new Set([...t.asked, ...(t.progress?.goals ?? []), ...(t.progress?.tasks ?? [])].map((x) => x.id)); // some are from before X-RAY was closed
    do this.asks++; while (used.has(`U${this.asks}`));
    const item: Item = { id: `U${this.asks}`, text, state: "todo", who: "", note: "" };
    this.tell(id, kind === "goal" ? `New goal ${item.id}: ${text}. Add it to the goals in the progress file with the id ${item.id}, and change the plan if it needs to.` : `New task ${item.id}: ${text}. Add it to the tasks in the progress file with the id ${item.id}. Finish what you are doing first unless this is more urgent.`);
    t.asked.push({ ...item, note: kind });
    this.changed();
  }
  /** Takes back something the lead has not put into its list yet. */
  unask(id: string, item: string) {
    const t = this.all.get(id), at = t?.asked.findIndex((x) => x.id === item) ?? -1;
    if (!t || at < 0) return false;
    if (t.exit === null) this.drop(id, t.asked[at]);
    t.asked.splice(at, 1);
    this.changed();
    return true;
  }
  /** What was asked for and is in the list of the lead now is only there from now on. */
  accept(id: string, p: Progress) {
    const t = this.all.get(id), taken = new Set([...p.goals, ...p.tasks].map((x) => x.id));
    if (t) t.asked = t.asked.filter((x) => !taken.has(x.id));
  }
  /** Whether words typed into this terminal now could answer a question, or end up in something the person is writing there. */
  occupied(id: string): "asks" | "writes" | null {
    const t = this.all.get(id);
    if (!t || t.exit !== null) return null;
    return t.asking || ASKING.test(plainText(t.text.slice(-1800))) || WAITS.test(plainText(t.text.slice(Math.max(t.text.length - 600, t.text.length - (t.end - t.answered))))) || this.privatePrompt(id) ? "asks" : t.writing ? "writes" : null;
  }
  /**
   * Presses Enter after tell(), for a change made on the phone, where nobody sits at the terminal. Only in a build that works on
   * its own, and never when a question came up or anybody touched that terminal in the meantime. One at a time: the caller waits for it.
   */
  press(id: string): Promise<boolean> {
    const touched = this.all.get(id)?.touched;
    return new Promise((done) => setTimeout(() => {
      const t = this.all.get(id);
      if (!t || t.exit !== null || this.closing || !t.plan?.auto || t.touched !== touched || this.occupied(id)) return done(false);
      try { t.pty.write("\r"); done(true); } catch { done(false); }
    }, 400));
  }
  /** It does not belong to a build any more. */
  alone(id: string) { const t = this.all.get(id); if (t?.beside) { t.beside = undefined; this.changed(); } }
  drop(id: string, item: Item) { this.tell(id, `Please drop ${item.id} (${item.text}). Stop any work on it, leave the rest as it is, and take it out of the progress file.`); }

  write(id: string, data: string) { const t = this.all.get(id); if (t && t.exit === null) { if (t.beside && !REPORT.test(data)) this.keepPrivate(t, data); clearTimeout(t.settled); t.keys?.forEach(clearTimeout); /* the person answers */ if (!REPORT.test(data)) t.touched = (t.touched ?? 0) + 1; if (/[\r\n]/.test(data)) t.answered = t.end; if (/[\r\n]\s*$|^[\x03\x15]$/.test(data)) t.writing = false; else if (/^[^\x00-\x1f\x7f]|^\x1b\[200~/.test(data)) t.writing = true; t.pty.write(data); } }
  /** The size the window gives it. While a phone looks at it, that waits. */
  resize(id: string, cols: number, rows: number) { const t = this.all.get(id); if (!t) return; t.cols = cols; t.rows = rows; if (!t.held) this.fit(t, cols, rows); }
  private fit(t: Term, cols: number, rows: number) { if (t.exit === null) try { t.pty.resize(cols, rows); } catch { /* it is just closing */ } }
  /** counts what was typed there, from here or from a phone */
  touched(id: string) { return this.all.get(id)?.touched ?? 0; }
  /** the size it has now */
  size(id: string) { const t = this.all.get(id); return t?.held ?? { cols: t?.cols ?? 100, rows: t?.rows ?? 30 }; }
  /** A phone looks at it: its program draws for the phone until release(). */
  hold(id: string, cols: number, rows: number) { const t = this.all.get(id); if (!t) return; const fresh = !t.held; t.held = { cols, rows }; this.fit(t, cols, rows); if (fresh) this.changed(); }
  release(id: string) { const t = this.all.get(id); if (!t?.held) return; t.held = undefined; this.fit(t, t.cols, t.rows); this.changed(); }
  get(id: string) { return this.list().find((t) => t.id === id) ?? null; }
  kill(id: string) {
    const t = this.all.get(id);
    if (!t || t.exit !== null) return;
    if (process.platform === "win32") {
      // node-pty lists the programs of a terminal with a helper that the installed app may not start: that failed unheard and
      // left them running. Windows ends the whole family itself, and node-pty is told only of the first.
      const pid = t.pty.pid, agent = (t.pty as unknown as { _agent?: { _getConsoleProcessList?: () => Promise<number[]> } })._agent;
      if (agent) agent._getConsoleProcessList = () => Promise.resolve([]);
      execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => { try { if (t.exit === null) t.pty.kill(); } catch { /* already gone */ } });
      return;
    }
    try { t.pty.kill(); } catch { /* already gone */ }
  }
  /** Takes a finished terminal off the list. */
  /** An empty name takes the usual one back. */
  rename(id: string, name: string) { const t = this.all.get(id); if (t) { t.name = name.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || undefined; this.changed(); } }
  close(id: string) { const t = this.all.get(id); if (t && t.exit !== null) { this.all.delete(id); this.changed(); } }

}

export interface Account { id: string; name: string; found: boolean; /** null: it does not say */ signedIn: boolean | null; plan: string; /** the address it is signed in with, when the app says it. Only for the pages on this computer: it is never stored and never sent. */ mail?: string; canLead: boolean }

/** Which AI apps are on this computer and whether they are signed in, asked from the apps themselves. Nothing of it is stored. */
export async function accounts(): Promise<Account[]> {
  const ask = (name: string, args: string[]) => { const p = findProgram(name); return p ? output(p, args, 12_000) : Promise.resolve(null); };
  const [claude, codex] = await Promise.all([ask("claude", ["auth", "status"]), ask("codex", ["login", "status"])]);
  const others: [string, string, string][] = [["gemini-cli", "Gemini CLI", "gemini"], ["ollama", "Ollama", "ollama"]];
  return [
    { id: "claude-code", name: "Claude Code", found: claude !== null, ...claudeState(claude), canLead: true },
    { id: "codex", name: "Codex", found: codex !== null, ...codexState(codex), canLead: true },
    { id: "antigravity", name: "Antigravity", found: !!findProgram("agy"), signedIn: null, plan: "", canLead: true },
    { id: "opencode", name: "OpenCode", found: !!findProgram("opencode"), signedIn: null, plan: findProgram("opencode") ? "Free models and your own keys" : "", canLead: true },
    ...others.map(([id, name, file]) => ({ id, name, found: !!findProgram(file), signedIn: null, plan: "", canLead: false })),
  ];
}

/** Keys and tokens that an app would use instead of the sign-in in the folder of a profile. */
export const PROFILE_CLEAR: Record<ProfileApp, string[]> = { "claude-code": ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"], codex: ["OPENAI_API_KEY", "CODEX_API_KEY"], opencode: [] };
/** The environment in which an app uses one of its other profiles. */
export function profileEnv(p: Pick<AiProfile, "agent" | "folder">): NodeJS.ProcessEnv {
  const gone = [...PROFILE_CLEAR[p.agent], PROFILE_VARIABLE[p.agent]];
  return { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !gone.includes(k.toUpperCase()))), [PROFILE_VARIABLE[p.agent]]: p.folder };
}
const claudeState = (text: string | null) => {
  let c: { loggedIn?: unknown; subscriptionType?: unknown; email?: unknown } = {};
  try { c = JSON.parse(text ?? ""); } catch { /* an older version that says it in words */ }
  const kind = typeof c.subscriptionType === "string" && /^[a-z0-9_ -]{1,24}$/i.test(c.subscriptionType) ? c.subscriptionType : "";
  return { signedIn: typeof c.loggedIn === "boolean" ? c.loggedIn : null, plan: kind ? kind[0].toUpperCase() + kind.slice(1) : "", ...(c.loggedIn === true && typeof c.email === "string" && /^[^\s@<>]{1,120}@[^\s@<>]{1,120}$/.test(c.email) ? { mail: c.email } : {}) };
};
const codexState = (text: string | null) => ({ signedIn: text === null ? null : /not logged in/i.test(text) ? false : /logged in/i.test(text) ? true : null, plan: /chatgpt/i.test(text ?? "") ? "ChatGPT" : /api key/i.test(text ?? "") ? "API key" : "" });
/** Whether a profile is signed in, asked from the app itself. */
export async function profileState(p: AiProfile): Promise<{ signedIn: boolean | null; plan: string; mail?: string }> {
  const program = p.agent === "claude-code" ? findProgram("claude") : p.agent === "codex" ? findProgram("codex") : null;
  if (!program) return { signedIn: null, plan: "" };
  const said = await output(program, p.agent === "codex" ? ["login", "status"] : ["auth", "status"], 12_000, true, profileEnv(p));
  return p.agent === "codex" ? codexState(said) : claudeState(said);
}

/** Models an agent offers, from what its own app already knows. An empty list means only its default can be chosen. */
export async function listModels(agent: string, home: string): Promise<{ id: string; name: string }[]> {
  if (agent === "claude-code") return [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }, { id: "fable", name: "Fable" }]; // short names: Claude Code picks the newest
  if (agent === "codex") {
    try {
      const all = JSON.parse(readFileSync(join(home, ".codex", "models_cache.json"), "utf8")).models as { slug?: unknown; display_name?: unknown; visibility?: unknown }[];
      return all.filter((m) => typeof m.slug === "string" && m.visibility !== "hide").slice(0, 40).map((m) => ({ id: m.slug as string, name: typeof m.display_name === "string" ? m.display_name : m.slug as string }));
    } catch { return []; }
  }
  if (agent === "opencode") return openCodeModels();
  return (await agy(["models"])).flatMap((l) => { const [id, name] = l.split("\t"); return name && /^[\w.:-]+$/.test(id) ? [{ id, name: name.trim() }] : []; }).slice(0, 60);
}

let ocModels: { at: number; list: { id: string; name: string }[] } | null = null;
const BY: Record<string, string> = { commandcode: "Command Code", deepinfra: "DeepInfra" };
const pretty = (id: string) => id.split(/[-_]/).map((w) => /^(gpt|glm|ai|vl)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
/** Every model of every service that is connected in OpenCode, DeepSeek and OpenRouter for example, and its own free ones. */
export async function openCodeModels(fresh = false): Promise<{ id: string; name: string }[]> {
  if (!fresh && ocModels && Date.now() - ocModels.at < 60_000) return ocModels.list;
  const p = findProgram("opencode");
  if (!p) return [];
  const list = (await output(p, ["models"], 20_000, false)).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w.@-]+\/[\w.:/@+-]+$/.test(l) && l.length <= 120).slice(0, 400)
    .map((id) => { const [by, ...rest] = id.split("/"); return { id, name: by === "opencode" ? pretty(rest.join("/")) : `${Object.hasOwn(BY, by) ? BY[by] : pretty(by)}: ${pretty(rest.at(-1)!)}` }; });
  if (list.length) ocModels = { at: Date.now(), list };
  return list;
}
/** For a plan without a chosen model: OpenCode's own preset can be one that is not offered any more. Only a model that is marked as free, so that nothing costs money unasked; without one, OpenCode decides as the person set it up. */
export function openCodeUsual(list: { id: string }[]): string {
  const free = list.filter((m) => /^opencode\/.*-free$/.test(m.id));
  return (free.find((m) => m.id.includes("deepseek")) ?? free[0])?.id ?? "";
}
export async function openCodeStats(days: number, folder?: string): Promise<string> {
  const p = findProgram("opencode");
  return p ? output(p, ["stats", "--json", "--models", "--cost", "--days", String(days), "--limit", "100"], 20_000, false, folder ? profileEnv({ agent: "opencode", folder }) : undefined) : "";
}

/** Antigravity's own report of what is left. It asks Google. */
export async function antigravityLimits(): Promise<{ name: string; left: number; resetsAt: number }[]> {
  return (await agy(["usage"])).flatMap((l) => {
    const [group, name, left, at] = l.split("\t"), pct = /^(\d+(?:\.\d+)?)%$/.exec(left ?? "");
    return pct ? [{ name: `${group}: ${name}`.replace(/ Limit Remaining$/i, ""), left: Number(pct[1]), resetsAt: Date.parse(at) || 0 }] : [];
  });
}

/** What a program prints. Its input is closed at once: some wait for it and then add a warning to their errors. */
function output(p: { file: string; before: string[] }, args: string[], timeout: number, errors = true, env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((done) => { const c = execFile(p.file, [...p.before, ...args], { windowsHide: true, timeout, cwd: homedir(), maxBuffer: 1 << 20, ...(env ? { env } : {}) }, (_e, out, err) => done(`${out ?? ""}${errors ? err ?? "" : ""}`)); c.stdin?.on("error", () => {}); c.stdin?.end(); });
}

/** Claude Code's own answer to /usage. It uses no tokens, and settings, hooks and extensions of the user are left out. */
export async function askClaude(/** of another profile */ folder?: string): Promise<string> {
  const p = findProgram("claude");
  if (!p) return "";
  try { return String(JSON.parse(await output(p, ["-p", "/usage", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--output-format", "json"], 40_000, false, folder ? profileEnv({ agent: "claude-code", folder }) : undefined)).result ?? ""); } catch { return ""; }
}

async function agy(args: string[]): Promise<string[]> {
  const p = findProgram("agy");
  return p ? (await output(p, args, 30_000)).split(/\r?\n/).filter(Boolean) : [];
}
