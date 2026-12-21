import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, extname, join, resolve } from "node:path";
import type { IPty } from "node-pty";
import { watchProgress, type Item, type Progress } from "@xray/engine";

export interface TermInfo { id: string; title: string; agent: string | null; folder: string; pid: number; startedAt: number; exit: number | null; progress: Progress | null; asked: Item[] }
interface Term extends TermInfo { pty: IPty; text: string; pending: string; timer?: ReturnType<typeof setTimeout>; unwatch?: () => void }

const KEEP = 400_000; // characters kept per terminal, so it can be shown again after switching pages

/** Finds a program on PATH. npm installs programs as small scripts: those are started through node, never through a shell. */
export function findProgram(name: string, path = process.env.PATH ?? ""): { file: string; before: string[] } | null {
  const dirs = path.split(delimiter).map((d) => d.replace(/^"|"$/g, "")).filter(Boolean);
  for (const d of dirs) if (existsSync(join(d, `${name}.exe`))) return { file: join(d, `${name}.exe`), before: [] };
  for (const d of dirs) {
    const shim = join(d, `${name}.cmd`);
    if (!existsSync(shim)) continue;
    const script = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c|m)?js)"/i.exec(readFileSync(shim, "utf8"))?.[1];
    const node = script && existsSync(resolve(dirname(shim), script)) ? findProgram("node", path) : null;
    if (node && extname(node.file) === ".exe") return { file: node.file, before: [resolve(dirname(shim), script!)] };
  }
  return null;
}

/** The terminals inside X-RAY. Each one is a real Windows console with one program in it. */
export class Terminals {
  private all = new Map<string, Term>();
  private count = 0;
  private asks = 0;
  constructor(private send: (id: string, data: string) => void, private changed: () => void) {}

  list(): TermInfo[] { return [...this.all.values()].map(({ id, title, agent, folder, pid, startedAt, exit, progress, asked }) => ({ id, title, agent, folder, pid, startedAt, exit, progress, asked: asked.filter((a) => ![...(progress?.goals ?? []), ...(progress?.tasks ?? [])].some((x) => x.id === a.id)) })); }
  get running() { return [...this.all.values()].filter((t) => t.exit === null).length; }
  text(id: string) { return this.all.get(id)?.text ?? ""; }

  open(o: { title: string; agent: string | null; folder: string; file: string; args: string[]; env?: Record<string, string>; cols?: number; rows?: number }): string {
    if (this.running >= 8) throw new Error("Eight terminals are open already. Close one first.");
    const { spawn } = require("node-pty") as typeof import("node-pty");
    // What X-RAY itself was started with must not change how the agents behave.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^(ELECTRON_|XRAY_|CLAUDE_CODE|CLAUDECODE|NODE_OPTIONS)/i.test(k))) as Record<string, string>;
    const pty = spawn(o.file, o.args, { name: "xterm-256color", cols: o.cols ?? 100, rows: o.rows ?? 30, cwd: o.folder, env: { ...env, ...o.env }, useConpty: true });
    const t: Term = { id: `t${++this.count}`, title: o.title, agent: o.agent, folder: o.folder, pid: pty.pid, startedAt: Date.now(), exit: null, progress: null, asked: [], pty, text: "", pending: "" };
    this.all.set(t.id, t);
    pty.onData((d) => {
      t.text = (t.text + d).slice(-KEEP);
      t.pending += d;
      t.timer ??= setTimeout(() => { t.timer = undefined; const p = t.pending; t.pending = ""; this.send(t.id, p); }, 16);
    });
    if (o.agent) t.unwatch = watchProgress(o.folder, (p) => { t.progress = p; this.changed(); });
    pty.onExit(({ exitCode }) => { t.exit = exitCode; setTimeout(() => t.unwatch?.(), 2000); this.changed(); });
    this.changed();
    return t.id;
  }

  /** Types a message to the lead, the way the user would. Control characters are removed so that text can never press keys. */
  tell(id: string, message: string) {
    const t = this.all.get(id), text = message.replace(/[\0-\x08\x0b-\x1f\x7f-\x9f]/g, " ").trim();
    if (!t || t.exit !== null || !text) throw new Error("That build has ended.");
    t.pty.write(`\x1b[200~${text}\x1b[201~`);
    setTimeout(() => { if (t.exit === null) t.pty.write("\r"); }, 250);
  }
  add(id: string, kind: "goal" | "task", text: string) {
    const t = this.all.get(id);
    if (!t) throw new Error("That build has ended.");
    const item: Item = { id: `U${++this.asks}`, text, state: "todo", who: "", note: "" };
    this.tell(id, kind === "goal" ? `New goal ${item.id}: ${text}\nAdd it to the goals in the progress file with the id ${item.id}, and change the plan if it needs to.` : `New task ${item.id}: ${text}\nAdd it to the tasks in the progress file with the id ${item.id}. Finish what you are doing first unless this is more urgent.`);
    t.asked.push({ ...item, note: kind });
    this.changed();
  }
  drop(id: string, item: Item) { this.tell(id, `Please drop ${item.id} (${item.text}). Stop any work on it, leave the rest as it is, and take it out of the progress file.`); }

  write(id: string, data: string) { const t = this.all.get(id); if (t && t.exit === null) t.pty.write(data); }
  resize(id: string, cols: number, rows: number) { const t = this.all.get(id); if (t && t.exit === null) try { t.pty.resize(cols, rows); } catch { /* it is just closing */ } }
  get(id: string) { return this.list().find((t) => t.id === id) ?? null; }
  kill(id: string) { const t = this.all.get(id); if (t && t.exit === null) try { t.pty.kill(); } catch { /* already gone */ } }
  /** Takes a finished terminal off the list. */
  close(id: string) { const t = this.all.get(id); if (t && t.exit !== null) { this.all.delete(id); this.changed(); } }
  killAll() { for (const id of this.all.keys()) this.kill(id); }
}

/** Models an agent offers, from what its own app already knows. An empty list means only its default can be chosen. */
export async function listModels(agent: string, home: string): Promise<{ id: string; name: string }[]> {
  if (agent === "claude-code") return [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }]; // short names: Claude Code picks the newest
  if (agent === "codex") {
    try {
      const all = JSON.parse(readFileSync(join(home, ".codex", "models_cache.json"), "utf8")).models as { slug?: unknown; display_name?: unknown; visibility?: unknown }[];
      return all.filter((m) => typeof m.slug === "string" && m.visibility !== "hide").slice(0, 40).map((m) => ({ id: m.slug as string, name: typeof m.display_name === "string" ? m.display_name : m.slug as string }));
    } catch { return []; }
  }
  return (await agy(["models"])).flatMap((l) => { const [id, name] = l.split("\t"); return name && /^[\w.:-]+$/.test(id) ? [{ id, name: name.trim() }] : []; }).slice(0, 60);
}

/** Antigravity's own report of what is left. It asks Google, so it only runs when the user presses the button. */
export async function antigravityLimits(): Promise<{ name: string; left: number; resetsAt: number }[]> {
  return (await agy(["usage"])).flatMap((l) => {
    const [group, name, left, at] = l.split("\t"), pct = /^(\d+(?:\.\d+)?)%$/.exec(left ?? "");
    return pct ? [{ name: `${group}: ${name}`.replace(/ Limit Remaining$/i, ""), left: Number(pct[1]), resetsAt: Date.parse(at) || 0 }] : [];
  });
}

function agy(args: string[]): Promise<string[]> {
  const p = findProgram("agy");
  if (!p) return Promise.resolve([]);
  return new Promise((done) => execFile(p.file, [...p.before, ...args], { windowsHide: true, timeout: 30_000, maxBuffer: 1 << 20 }, (_e, out) => done(String(out ?? "").split(/\r?\n/).filter(Boolean))));
}
