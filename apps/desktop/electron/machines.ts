import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { cpus, freemem, homedir, tmpdir, totalmem } from "node:os";
import { join, relative, resolve } from "node:path";
import {
  attachCommand, awayNote, beatScript, brief, bringScript, cancelScript, checkMachine, chooseMachine, endScript, goScript, inboxScript, isBuildId, isMachineId, isTarget, leadCommand, missingFor, MODES, parseProgress, probeScript,
  PROGRAMS, quote, readProbe, type Moved, receiveScript, runScript, sshArgs, sshHosts, standScript, startScript, stopScript, type BuildPlan, type Health, type Machine, type MachineMode, type Progress, type RemotePhase, type Tool, withoutProfiles,
} from "@xray/engine";
import { redactString } from "@xray/schema";
import { findProgram } from "./terminals.ts";

/** Builds on other computers of the person, over their own ssh. What is written there is in packages/engine/src/machines.ts. */
export interface Away { id: string; machine: string; folder: string; title: string; goal: string; base: string; startedAt: number; phase: RemotePhase; progress: Progress | null; /** the branch the work was brought back to */ branch: string; /** the terminal here that it stands by for */ stands: string | null; plan: BuildPlan; /** how it was begun here, for when it comes back */ first: BuildPlan; /** how often it was brought back */ times: number; /** it waits for a word and never begins by itself */ parked?: boolean }
export interface MachineView extends Machine { state: "new" | "checking" | "ready" | "away"; note: string; health: Health | null; ports: { there: number; here: number }[] }
export interface MachinesView { ssh: boolean; /** new builds go to the machine with the most room */ balance: boolean; here: { mode: MachineMode; stays: boolean; laptop: boolean; /** what closing the lid does; null when not known */ lid: "sleeps" | "nothing" | null; health: Health }; machines: MachineView[]; builds: Omit<Away, "plan" | "first" | "times" | "parked">[]; found: string[] }
interface Saved { balance: boolean; here: MachineMode; machines: Machine[]; builds: Away[]; /** machine|folder: the person agreed that this project may go there */ agreed: string[] }

/** So often a copy that stands by gets what was changed here. */
const SYNC = 2 * 60_000;
const FULL = 1024 * 1024 * 1024;
export interface Ran { code: number | null; out: Buffer; err: string }
/** One program, without a shell. `input` is written to it, or a file is. */
export function run(file: string, args: string[], o: { input?: string | Buffer; cwd?: string; env?: NodeJS.ProcessEnv; ms?: number; max?: number; signal?: AbortSignal } = {}): Promise<Ran> {
  return new Promise((done) => {
    const c = spawn(file, args, { cwd: o.cwd ?? homedir(), env: o.env ?? process.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], ...(o.signal ? { signal: o.signal } : {}) }), out: Buffer[] = []; let size = 0, err = "", over = false;
    const end = (code: number | null) => { if (over) return; over = true; clearTimeout(timer); done({ code, out: Buffer.concat(out), err: err.trim() }); };
    const timer = setTimeout(() => { err += "\nIt took too long."; c.kill(); end(null); }, o.ms ?? 30_000);
    c.stdout.on("data", (d: Buffer) => { size += d.length; if (size > (o.max ?? 32 * 1024 * 1024)) { err += "\nToo much came back."; c.kill(); return end(null); } out.push(d); });
    c.stderr.on("data", (d: Buffer) => { err = (err + d.toString("utf8")).slice(-4000); });
    c.stdin.on("error", () => {}); c.once("error", (e) => { err += e.message; end(null); }); c.once("close", end);
    c.stdin.end(o.input ?? "");
  });
}
/** What went wrong, in words for the person. */
export function sshProblem(err: string): string {
  if (/permission denied|no supported authentication|too many authentication/i.test(err)) return "It does not let X-RAY in yet. Choose Set up, and enter its password there once.";
  if (/host key verification failed|authenticity of host/i.test(err)) return "This computer has not met it before. Choose Set up, and compare its fingerprint there.";
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(err)) return "It answers with another key than before. Find out why before you connect to it.";
  if (/could not resolve|name or service not known|no such host/i.test(err)) return "That address was not found.";
  if (/timed out|refused|unreachable|no route|took too long|closed by|reset by/i.test(err)) return "It does not answer. Is it switched on, and does it allow ssh?";
  return err.split("\n").filter((l) => !/^\*\*|post-quantum|store now, decrypt|upgraded\. See/i.test(l)).at(-1)?.slice(0, 200) || "It did not work.";
}

export interface MachinesSetup {
  dir: string; changed: (v: MachinesView) => void;
  /** opens a terminal of X-RAY and gives its id */
  terminal: (o: { title: string; file: string; args: string[]; folder: string }) => string;
  /** a build of this computer was taken over by a machine: the one here has to end */
  taken: (b: Away) => void; /** whether the build in that terminal still runs */ works: (term: string) => boolean; ended: (b: Away) => void;
  ssh?: { file: string; before: string[] } | null; git?: string | null; /** for tests */ beatMs?: number; goneS?: number;
}

export class Machines {
  private saved: Saved = { balance: false, here: "normal", machines: [], builds: [], agreed: [] };
  private live = new Map<string, { state: MachineView["state"]; note: string; health: Health | null; checking?: Promise<Health | null>; full?: boolean }>();
  private tunnels = new Map<string, { there: number; here: number; child: ChildProcess }[]>();
  private beat: ReturnType<typeof setInterval> | undefined; private looking = false; private idle = new Map<string, number>(); private left = new Map<string, string>(); private pushed = new Map<string, { tree: string; at: Moved }>(); private synced = new Map<string, number>(); private watched = 0; private stopped = false;
  private load = { at: 0, idle: 0, total: 0, cpu: 0 as number }; private laptop = false; private lid: MachinesView["here"]["lid"] = null;
  constructor(private o: MachinesSetup) {
    try {
      const s = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
      this.saved.balance = s.balance === true; if (MODES.includes(s.here as MachineMode)) this.saved.here = s.here!;
      for (const m of Array.isArray(s.machines) ? s.machines : []) if (isMachineId(m?.id)) try { this.saved.machines.push({ id: m.id, ...checkMachine(m) }); } catch { /* from another version */ }
      this.saved.builds = (Array.isArray(s.builds) ? s.builds : []).filter((b) => isBuildId(b?.id) && this.saved.machines.some((m) => m.id === b.machine) && typeof b.folder === "string").map((b) => ({ ...b, stands: null, first: b.first ?? b.plan, times: b.times ?? 0 }));
      this.saved.agreed = (Array.isArray(s.agreed) ? s.agreed : []).filter((x) => typeof x === "string").slice(-500);
    } catch { /* nothing kept yet */ }
    this.measure();
    if (this.saved.machines.length) { this.watch(); if (this.saved.builds.some((b) => ["running", "standby"].includes(b.phase))) setTimeout(() => void this.look(), 3000).unref?.(); }
    void this.power();
  }
  private get file() { return join(this.o.dir, "machines.json"); }
  private save() { mkdirSync(this.o.dir, { recursive: true }); const next = join(this.o.dir, `.${randomBytes(6).toString("hex")}`); writeFileSync(next, JSON.stringify(this.saved, null, 2), { mode: 0o600 }); renameSync(next, this.file); }
  private tell() { if (!this.stopped) this.o.changed(this.view()); }
  private get program() { return this.o.ssh === undefined ? findProgram("ssh") : this.o.ssh; }
  private get git() { const g = this.o.git ?? findProgram("git")?.file; if (!g) throw new Error("Git is not installed on this computer."); return g; }
  private machine(id: unknown): Machine { const m = this.saved.machines.find((x) => x.id === id); if (!m) throw new Error("That machine is not in the list any more."); return m; }
  private build(id: unknown): Away { const b = this.saved.builds.find((x) => x.id === id); if (!b) throw new Error("That build is not in the list any more."); return b; }
  name(id: string) { return this.saved.machines.find((m) => m.id === id)?.name ?? ""; }

  // ---- this computer
  private measure() {
    const now = cpus().reduce((n, c) => { const t = Object.values(c.times).reduce((a, b) => a + b, 0); return { idle: n.idle + c.times.idle, total: n.total + t }; }, { idle: 0, total: 0 }), d = now.total - this.load.total;
    if (Date.now() - this.load.at < 400) return;
    this.load = { ...now, at: Date.now(), cpu: d > 0 ? Math.max(0, Math.min(1, 1 - (now.idle - this.load.idle) / d)) : 0 };
  }
  private async power() {
    if (process.platform === "win32") {
      const sys = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
      const b = await run(join(sys, "WindowsPowerShell\\v1.0\\powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "@(Get-CimInstance Win32_Battery).Count"], { ms: 15_000 }), q = await run(join(sys, "powercfg.exe"), ["/q", "SCHEME_CURRENT", "SUB_BUTTONS", "LIDACTION"], { ms: 5000 });
      this.laptop = Number(b.out.toString().trim()) > 0; this.lid = lidAction(q.out.toString("utf8"));
    } else if (process.platform === "darwin") { this.laptop = /InternalBattery/.test((await run("/usr/bin/pmset", ["-g", "batt"], { ms: 5000 })).out.toString()); this.lid = this.laptop ? "sleeps" : null; }
    this.tell();
  }
  private here(): Health { this.measure(); return { at: Date.now(), os: process.platform, cpus: cpus().length, cpu: this.load.cpu, memory: totalmem(), free: freemem(), disk: FULL * 100, tools: [], out: [], builds: [] }; }

  view(): MachinesView {
    let found: string[] = []; try { found = sshHosts(readFileSync(join(homedir(), ".ssh", "config"), "utf8")).filter((h) => !this.saved.machines.some((m) => m.target === h)); } catch { /* none */ }
    return { ssh: !!this.program, balance: this.saved.balance, here: { mode: this.saved.here, stays: !this.laptop, laptop: this.laptop, lid: this.lid, health: this.here() }, found,
      machines: this.saved.machines.map((m) => { const l = this.live.get(m.id); return { ...m, state: l?.state ?? "new", note: l?.note ?? "", health: l?.health ?? null, ports: (this.tunnels.get(m.id) ?? []).map(({ there, here }) => ({ there, here })) }; }),
      builds: this.saved.builds.map(({ plan: _, first: _f, times: _t, parked: _p, ...b }) => b) };
  }

  // ---- talking to one
  private sh(m: Machine, script: string, o: { ms?: number; max?: number } = {}): Promise<Ran> {
    const p = this.program; if (!p) return Promise.resolve({ code: null, out: Buffer.alloc(0), err: "ssh is not installed on this computer." });
    return run(p.file, [...p.before, ...sshArgs(m), "sh -s"], { input: script, ...o });
  }
  /** For data: the script goes in the command, so that the input is free for it. */
  private put(m: Machine, script: string, data: Buffer): Promise<Ran> {
    const p = this.program; if (!p) return Promise.resolve({ code: null, out: Buffer.alloc(0), err: "ssh is not installed on this computer." });
    return run(p.file, [...p.before, ...sshArgs(m), `sh -c ${quote(script)}`], { input: data, ms: 15 * 60_000 });
  }
  private must(r: Ran, word: string) { if (r.code !== 0 || !r.out.toString().includes(word)) throw new Error(sshProblem(r.err)); }
  /** How it is right now. Several who ask at once share one answer. */
  check(id: string, full = false): Promise<Health | null> {
    const m = this.machine(id), l = this.live.get(id) ?? { state: "new" as const, note: "", health: null };
    if (l.checking) return full && !l.full ? l.checking.then(() => this.check(id, true)) : l.checking; // a quick look does not say who is signed in
    l.full = full; const old = l.state; if (old === "new" || full) l.state = "checking";
    l.checking = this.sh(m, probeScript(full, this.saved.builds.filter((b) => b.machine === id && ["running", "standby"].includes(b.phase)).map((b) => b.id))).then((r) => {
      const h = r.code === 0 ? readProbe(r.out.toString("utf8"), Date.now()) : null;
      if (h && !full) h.out = l.health?.out ?? [];
      Object.assign(l, h ? { state: "ready", note: "", health: h } : { state: "away", note: r.code === 0 ? "It needs Linux or macOS, with sh." : sshProblem(r.err), health: null });
      if (h) this.learn(m, h);
      return h;
    }).finally(() => { l.checking = undefined; this.tell(); });
    this.live.set(id, l); if (full) this.tell();
    return l.checking;
  }
  /** What the builds there have become. */
  private learn(m: Machine, h: Health) {
    let changed = false;
    for (const b of this.saved.builds) {
      if (b.machine !== m.id) continue; const now = h.builds.find((x) => x.id === b.id); if (!now) continue;
      const p = now.progress ? parseProgress(now.progress, Date.now()) : null; if (p) b.progress = p;
      if (now.phase === b.phase) continue;
      const was = b.phase; b.phase = now.phase; changed = true;
      if (was === "standby" && b.phase !== "cancelled") this.took(b);
      if (!["standby", "cancelled"].includes(b.phase) && was === "running") this.o.ended({ ...b });
    }
    if (changed) this.save();
  }
  /** It began over there. Whether the one here has to end depends on whether that one really runs. */
  private took(b: Away) {
    const term = b.stands; b.stands = null; if (!term) return;
    if (b.phase === "failed") return this.o.ended({ ...b });
    this.left.set(term, b.id); this.o.taken({ ...b, stands: term });
  }
  private watch() { this.beat ??= setInterval(() => void this.look(), this.o.beatMs ?? 30_000); this.beat.unref?.(); }
  /** Machines with a build are looked at every half minute, the others only while somebody looks at them. */
  private async look() {
    if (this.stopped) return;
    for (const b of this.waiting()) { // every sign of life by itself: a slow copy must not look like silence
      if (this.o.works(b.stands!)) this.idle.delete(b.id);
      else { const n = (this.idle.get(b.id) ?? 0) + 1; this.idle.set(b.id, n); if (n >= 3) { void this.cancel(b.id).catch(() => {}); continue; } } // the build here ended or was stopped: nobody is to go on with it
      void this.alive(b);
    }
    if (this.looking) return; this.looking = true;
    try {
      const busy = new Set(this.saved.builds.filter((b) => b.phase === "running" || b.phase === "standby" && !b.stands).map((b) => b.machine));
      await Promise.all(this.saved.machines.filter((m) => busy.has(m.id) || Date.now() - this.watched < 60_000).map((m) => this.check(m.id)));
    } finally { this.looking = false; }
  }
  private waiting() { return this.saved.builds.filter((b) => b.phase === "standby" && b.stands); }

  // ---- the project goes there
  /** One commit of everything that Git does not ignore, made beside the index of the person: nothing of theirs changes. */
  private async snapshot(folder: string): Promise<Moved> {
    const git = this.git, dir = mkdtempSync(join(tmpdir(), "xray-move-")), env = { ...process.env, GIT_INDEX_FILE: join(dir, "index"), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
    const g = async (...a: string[]) => { const r = await run(git, ["-c", "core.fsmonitor=false", ...a], { cwd: folder, env, ms: 5 * 60_000 }); if (r.code !== 0) throw new Error(r.err.split("\n").at(-1)?.slice(0, 200) || "Git could not read the project."); return r.out.toString("utf8").trim(); };
    try {
      const top = await g("rev-parse", "--show-toplevel").catch(() => ""); if (!top) throw new Error("Only a project with Git can go to another machine. Start Git under Changes first.");
      if (await g("rev-parse", "--show-prefix")) throw new Error(`This folder is a part of the project in ${top}. Open that one, so that you see what goes to the machine.`);
      const base = await g("rev-parse", "--verify", "HEAD").catch(() => ""); if (!base) throw new Error("Make a first commit in this project, then it can go to another machine.");
      if (await g("rev-parse", "--is-shallow-repository") === "true") throw new Error("This copy of the project has only a part of its history. Run git fetch --unshallow in it first.");
      // the index of the person knows which files are unchanged, so a large project need not be read again
      try { copyFileSync(resolve(folder, await g("rev-parse", "--git-path", "index")), join(dir, "index")); } catch { await g("read-tree", "HEAD"); }
      await g("add", "-A"); if (/^160000 /m.test(await g("ls-files", "-s"))) throw new Error("This project contains other Git projects (submodules). Those cannot go along, so it cannot be built on another machine yet.");
      const tree = await g("write-tree"), same = tree === await g("rev-parse", "HEAD^{tree}");
      return { base, commit: same ? base : await g("-c", "user.name=X-RAY", "-c", "user.email=x-ray@localhost", "commit-tree", tree, "-p", base, "-m", "Not committed yet") };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  /** The files of the project now; the same tree is not sent twice. It counts as sent (`pushed`) only when the build over there uses it. */
  private async sendProject(m: Machine, id: string, folder: string): Promise<Moved & { sent: boolean; tree: string }> {
    const s = await this.snapshot(folder), git = this.git, tree = (await run(git, ["rev-parse", `${s.commit}^{tree}`, s.base], { cwd: folder })).out.toString(), before = this.pushed.get(id); if (before?.tree === tree) return { ...before.at, sent: false, tree };
    const ref = `refs/xray/away-${id}`, dir = mkdtempSync(join(tmpdir(), "xray-move-")), file = join(dir, "b");
    try {
      const g = async (...a: string[]) => { const r = await run(git, a, { cwd: folder, ms: 10 * 60_000 }); if (r.code !== 0) throw new Error(r.err.split("\n").at(-1)?.slice(0, 200) || "Git could not pack the project."); };
      await g("update-ref", ref, s.commit); await g("bundle", "create", "-q", file, ref, ...(before ? [`^${before.at.commit}`] : []));
      if (statSync(file).size > FULL) throw new Error("The project is larger than 1 GB with its history. That is too much to send.");
      this.must(await this.put(m, receiveScript(id, "bundle"), readFileSync(file)), "received"); return { ...s, sent: true, tree };
    } finally { rmSync(dir, { recursive: true, force: true }); await run(git, ["update-ref", "-d", ref], { cwd: folder }); }
  }
  /** The goals, the notes and the instructions, which Git ignores. */
  private async sendNotes(m: Machine, id: string, folder: string, plan: BuildPlan) {
    const text: Record<string, string> = { "brief.md": brief(plan, { claudeSettings: null, codexWrapper: null, programs: {} }) + "\n" + awayNote(m.name) };
    for (const f of ["progress.json", "earlier.md", "last-terminal.txt", "request-before.md"]) try { // an ordinary small file only: a link could lead to a key
      const dir = join(folder, ".xray"), file = join(dir, f), st = lstatSync(file); if (lstatSync(dir).isSymbolicLink() || !st.isFile() || st.size > 2_000_000) continue; text[f] = redactString(readFileSync(file, "utf8"));
    } catch { /* not there */ }
    this.must(await this.put(m, receiveScript(id, "notes"), tar(text)), "received");
  }
  private async ready(m: Machine, plan: BuildPlan) {
    const h = await this.check(m.id, true); if (!h) throw new Error(`${m.name}: ${this.live.get(m.id)?.note || "It does not answer."}`);
    const lacks = missingFor(h, plan); if (lacks.length) throw new Error(`${m.name} needs ${lacks.map((t) => h.out.includes(t) ? `a sign-in for ${LABEL[t]}` : LABEL[t]).join(" and ")} first. Open Machines to add it.`);
    // helpers that are not there are left out, so that nobody waits for them
    const p = withoutProfiles(plan);
    return { ...p, workers: p.workers.filter((w) => h.tools.includes(PROGRAMS[w.agent]) && !h.out.includes(PROGRAMS[w.agent])) };
  }
  /** Fails with the reason when a build of this kind cannot run there. */
  async able(id: string, plan: BuildPlan) { await this.ready(this.machine(id), plan); await this.snapshot(plan.folder); }
  /** What the list there says now, also of a build that has ended. */
  async refresh(b: Away) { const r = await this.sh(this.machine(b.machine), probeScript(false, [b.id])), text = readProbe(r.out.toString("utf8"), Date.now())?.builds[0]?.progress, p = text ? parseProgress(text, Date.now()) : null; if (p) { b.progress = p; this.save(); } }
  found(id: unknown): Away { return this.build(id); }
  /** Where a new build goes. Null: it stays here. */
  async choose(want: string | undefined, plan: BuildPlan): Promise<string | null> {
    const auto = want === "auto" || !want && this.saved.balance; if (!auto) return want && want !== "here" ? this.machine(want).id : null;
    const able = await Promise.all(this.saved.machines.filter((m) => m.mode !== "manual").map(async (m) => ({ m, h: await this.check(m.id, true).catch(() => null) })));
    this.measure();
    const id = chooseMachine([{ id: "here", mode: this.saved.here, stays: !this.laptop, health: this.here() }, ...able.map(({ m, h }) => ({ id: m.id, mode: m.mode, stays: m.stays, health: h && !missingFor(h, plan).length ? h : null }))], Date.now());
    return id && id !== "here" ? id : null;
  }
  agreed(id: string, folder: string) { return this.saved.agreed.includes(`${id}|${folder}`); }
  agree(id: string, folder: string) { if (!this.agreed(id, folder)) { this.saved.agreed.push(`${id}|${folder}`); this.save(); } }
  /** The build of that folder that runs on a machine. */
  busy(folder: string, but = "") { return this.saved.builds.find((b) => b.id !== but && b.phase === "running" && !relative(b.folder, folder)); }
  /** Starts a build there. `stands`: only a copy, which waits beside the build in that terminal; `alone`: when it takes over, nobody is there to answer it. */
  async start(id: string, plan: BuildPlan, title: string, stands: string | null = null, parked = false): Promise<Away> {
    const alone = !!stands && !parked, m = this.machine(id), p = await this.ready(m, { ...plan, resume: plan.resume || !!stands }), b = `b${randomBytes(6).toString("hex")}`;
    // pushing and publishing need the accounts of this computer
    const away: BuildPlan = { ...p, machine: undefined, outside: false, planFirst: alone ? false : p.planFirst, auto: p.auto || alone, freedom: alone ? "edits" : p.freedom, sessions: [], browser: false };
    const at = await this.sendProject(m, b, plan.folder); await this.sendNotes(m, b, plan.folder, away);
    const one: Away = { id: b, machine: id, folder: plan.folder, title, goal: plan.goal.split("\n")[0]!.slice(0, 200), base: at.base, startedAt: Date.now(), phase: stands ? "standby" : "running", progress: null, branch: "", stands, plan: away, first: plan, times: 0, ...(parked ? { parked } : {}) };
    // kept before it starts: when the answer gets lost on the way, the build is in the list anyway
    this.saved.builds.push(one); this.save(); this.synced.set(b, Date.now());
    const r = await this.sh(m, startScript(b, this.scripts(one, at)), { ms: 60_000 });
    if (r.code !== 0 || !r.out.toString().includes("started")) {
      const h = await this.check(id); if (!h || h.builds.some((x) => x.id === b && x.phase !== "failed")) { this.watch(); this.tell(); if (h) { this.pushed.set(b, { tree: at.tree, at }); return one; } throw new Error(`${m.name} stopped answering just now. Look under Machines whether the build runs there.`); }
      this.saved.builds = this.saved.builds.filter((x) => x !== one); this.save(); throw new Error(sshProblem(r.err));
    }
    this.pushed.set(b, { tree: at.tree, at }); this.watch(); this.tell(); if (!stands) void this.check(id); return one;
  }
  private scripts({ id: b, plan: p, phase, parked }: Away, at: Moved) {
    const lead = p.auto ? null : leadCommand(p, { claudeSettings: null, codexWrapper: null, programs: {} });
    // the instructions are read from their file: they also say where it runs
    const talk = lead && [...Object.entries(lead.env ?? {}).map(([k, v]) => `${k}=${quote(v)}`), lead.program, ...lead.args.slice(0, -1).map(quote), '"$(cat .xray/brief.md)"'].join(" ");
    return { "run.sh": runScript(b, p, at, talk), ...(phase === "standby" ? { "stand.sh": standScript(b, parked ? 1e9 : this.o.goneS) } : {}) };
  }
  /** Says that this computer is still there, and now and then sends what was changed. */
  private async alive(b: Away) {
    const m = this.saved.machines.find((x) => x.id === b.machine); if (!m) return;
    const r = await this.sh(m, beatScript(b.id)), word = r.out.toString().trim().split("\n").at(-1) as RemotePhase;
    if (r.code !== 0 || b.phase !== "standby" || this.stopped) return; // no network: the machine notices that by itself
    if (["running", "done", "blocked", "stuck", "stopped", "failed"].includes(word)) { b.phase = word; this.took(b); this.save(); this.tell(); return; }
    if (word === "standby" && Date.now() - (this.synced.get(b.id) ?? 0) >= SYNC) await this.sync(m, b).catch(() => {}); // the copy from before is still there
  }
  private async sync(m: Machine, b: Away) {
    this.synced.set(b.id, Date.now() + 15 * 60_000); // one at a time, however long it takes
    try {
      const at = await this.sendProject(m, b.id, b.folder);
      if (at.sent) { this.must(await this.sh(m, startScript(b.id, this.scripts(b, at))), "started"); this.pushed.set(b.id, { tree: at.tree, at }); b.base = at.base; this.save(); }
      await this.sendNotes(m, b.id, b.folder, b.plan); // last: a list that is a little old is checked against the files, a list that says too much is not
    } finally { this.synced.set(b.id, Date.now()); }
  }
  standing(term: string) { return this.saved.builds.find((b) => b.stands === term && b.phase === "standby"); }
  /** Another terminal goes on with the same build. When a machine has it already, the new one has to end too. */
  follow(from: string, to: string) {
    const b = this.standing(from); if (b) { b.stands = to; this.idle.delete(b.id); return; }
    const gone = this.saved.builds.find((x) => x.id === this.left.get(from) && x.phase === "running"); if (gone) { this.left.set(to, gone.id); this.o.taken({ ...gone, stands: to }); }
  }
  /** This computer wakes up or got its network back: a machine may have taken over meanwhile. */
  async back() { if (!this.stopped) await Promise.all(this.waiting().map((b) => this.alive(b))); }
  /** The build here has ended and goes on there now, with everything as it is at this moment. */
  async hand(id: string): Promise<void> {
    const b = this.build(id), m = this.machine(b.machine); b.stands = null; await this.sync(m, b); this.must(await this.sh(m, goScript(id), { ms: 15_000 }), "going");
    for (let i = 0; i < 60; i++) { await this.check(m.id); if (b.phase === "running") return; if (b.phase !== "standby") break; await new Promise((r) => setTimeout(r, 1000)); }
    if (b.phase === "standby" || b.phase === "failed") throw new Error(`It did not start on ${m.name}.`);
  }
  /** This computer is going, and the builds here have ended: the machines need not wait for three minutes. */
  private async leave(ids: string[]) {
    await Promise.race([new Promise((r) => setTimeout(r, 20_000)), Promise.all(this.saved.builds.filter((b) => ids.includes(b.id) && b.phase === "standby").map(async (b) => { const m = this.machine(b.machine); await this.sync(m, b).catch(() => {}); await this.sh(m, goScript(b.id), { ms: 8000 }); }))]);
  }
  /** The person stopped the build here: nobody is to go on with it. */
  release(term: string) { const b = this.standing(term); if (b) { this.idle.set(b.id, 99); void this.cancel(b.id).catch(() => {}); } }
  /** Copies that wait for this folder. */
  waits(folder: string) { return this.saved.builds.filter((b) => b.phase === "standby" && !relative(b.folder, folder)); }
  /** False: too late, it has begun over there. */
  async cancel(id: string): Promise<boolean> {
    const b = this.build(id), r = await this.sh(this.machine(b.machine), cancelScript(id)); if (r.code !== 0) throw new Error(sshProblem(r.err));
    if (/taken/.test(r.out.toString())) { await this.alive(b); return false; }
    this.saved.builds = this.saved.builds.filter((x) => x !== b); this.save(); this.tell(); return true;
  }
  async stop(id: string) { const b = this.build(id), r = await this.sh(this.machine(b.machine), stopScript(id)); if (r.code === 6) throw new Error(`Something of that build still runs on ${this.name(b.machine)}. Open its terminal and look.`); this.must(r, "stopped"); b.phase = "stopped"; this.save(); this.tell(); }
  /** The work comes back as branches of its own. What the person has open is not touched. Gives the branch, or nothing when nothing was changed. */
  async bring(id: string): Promise<string> {
    const b = this.build(id), m = this.machine(b.machine), r = await this.sh(m, bringScript(id, b.base), { ms: 10 * 60_000, max: FULL });
    if (r.code === 5) return ""; if (r.code !== 0) throw new Error(sshProblem(r.err));
    const dir = mkdtempSync(join(tmpdir(), "xray-move-")), file = join(dir, "b"); let own = false; const under = `xray/${m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "machine"}-${id.slice(1)}/${b.times + 1}`;
    try {
      writeFileSync(file, r.out);
      const heads = (await run(this.git, ["bundle", "list-heads", file], { cwd: b.folder })).out.toString().split("\n").map((l) => l.trim().split(" ")[1] ?? "").filter((x) => x.startsWith("refs/heads/") || x === "refs/xray/back"); own = heads.includes("refs/xray/back");
      const f = await run(this.git, ["-c", "core.hooksPath=/dev/null", "fetch", "-q", "--no-tags", "--no-write-fetch-head", file, ...heads.map((h) => `${h}:refs/heads/${under}/${h === "refs/xray/back" ? "work" : `branches/${h.slice(11)}`}`)], { cwd: b.folder, ms: 5 * 60_000 }); // names of its own: nothing here is ever written over
      if (f.code !== 0) throw new Error(f.err.split("\n").at(-1)?.slice(0, 200) || "Git could not read what came back.");
    } finally { rmSync(dir, { recursive: true, force: true }); }
    b.times++; b.branch = own ? `${under}/work` : `${under}/branches`; this.save(); this.tell(); return b.branch;
  }

  attach(id: string): string {
    const b = this.build(id), m = this.machine(b.machine), p = this.program!;
    return this.o.terminal({ title: `${b.title} on ${m.name}`, folder: existsSync(b.folder) ? b.folder : homedir(), file: p.file, args: [...p.before, ...sshArgs(m, { terminal: true }), attachCommand(id)] });
  }
  /** A page that runs over there opens on this computer. */
  async forward(id: string, there: number): Promise<number> {
    const m = this.machine(id), p = this.program!; if (!Number.isInteger(there) || there < 1 || there > 65535) throw new Error("The port is a number from 1 to 65535.");
    const open = (this.tunnels.get(id) ?? []).find((t) => t.there === there); if (open) return open.here;
    const here = await freePort(there), child = this.stopped ? null : spawn(p.file, [...p.before, ...sshArgs(m, { before: ["-N", "-o", "ExitOnForwardFailure=yes", "-L", `127.0.0.1:${here}:127.0.0.1:${there}`] })], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    if (!child) throw new Error("X-RAY is closing."); let err = ""; child.stderr!.on("data", (d) => { err = (err + d).slice(-2000); });
    const one = { there, here, child }, drop = () => { this.tunnels.set(id, (this.tunnels.get(id) ?? []).filter((t) => t !== one)); this.tell(); };
    this.tunnels.set(id, [...(this.tunnels.get(id) ?? []), one]); child.once("exit", drop); child.once("error", drop);
    for (let i = 0; i < 60; i++) { if (child.exitCode !== null) throw new Error(sshProblem(err)); if (!await portFree(here)) { this.tell(); return here; } await new Promise((r) => setTimeout(r, 200)); }
    child.kill(); throw new Error("It does not answer.");
  }
  /** The first meeting: the person sees the fingerprint, enters the password once, and X-RAY's calls work with a key from then on. */
  private setup(m: Machine): string {
    const p = this.program!; if (!p) throw new Error("ssh is not installed on this computer.");
    const keep = 'umask 077; mkdir -p ~/.ssh; k=$(cat); grep -qxF "$k" ~/.ssh/authorized_keys 2>/dev/null || printf "%s\\n" "$k" >> ~/.ssh/authorized_keys; echo Connected.';
    const args = [...p.before, ...sshArgs(m, { asks: true }), keep];
    if (process.platform === "win32") {
      const q = (s: string) => `'${s.replace(/'/g, "''")}'`, gen = findProgram("ssh-keygen")?.file ?? "ssh-keygen";
      // Windows PowerShell drops double quotes in arguments of programs unless they are escaped.
      const text = `$k = Join-Path $HOME '.ssh\\id_ed25519'; if (!(Test-Path "$k.pub")) { New-Item -ItemType Directory -Force (Split-Path $k) | Out-Null; & ${q(gen)} -q -t ed25519 -f $k }; Write-Host 'Compare the fingerprint, then enter the password of that machine once.'; Get-Content "$k.pub" | & ${q(p.file)} ${args.map((a) => q(a.replace(/"/g, '\\"'))).join(" ")}; Write-Host 'You can close this terminal and choose Check.'`;
      return this.o.terminal({ title: `Set up ${m.name}`, folder: homedir(), file: join(process.env.SystemRoot ?? "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe"), args: ["-NoLogo", "-NoProfile", "-NoExit", "-EncodedCommand", Buffer.from(text, "utf16le").toString("base64")] });
    }
    return this.o.terminal({ title: `Set up ${m.name}`, folder: homedir(), file: "/bin/sh", args: ["-c", `k="$HOME/.ssh/id_ed25519"; [ -f "$k.pub" ] || ssh-keygen -q -t ed25519 -f "$k"; ${quote(p.file)} ${args.map(quote).join(" ")} < "$k.pub"; exec sh`] });
  }
  private inTerminal(m: Machine, title: string, command: string) { const p = this.program!; return this.o.terminal({ title: `${title} on ${m.name}`, folder: homedir(), file: p.file, args: [...p.before, ...sshArgs(m, { terminal: true, asks: true }), `"\${SHELL:-/bin/sh}" -ilc ${quote(`${command}; exec "\${SHELL:-/bin/sh}" -il`)}`] }); }

  async handle(action: unknown, raw: unknown): Promise<unknown> {
    const o = (raw ?? {}) as Record<string, unknown>;
    switch (action) {
      case "list": { this.watched = Date.now(); this.watch(); for (const m of this.saved.machines) if (Date.now() - (this.live.get(m.id)?.health?.at ?? 0) > 15_000) void this.check(m.id, !this.live.get(m.id)?.health); return this.view(); }
      case "add": { const m = { id: `m${randomBytes(4).toString("hex")}`, ...checkMachine(o) }; if (this.saved.machines.some((x) => x.target === m.target && x.port === m.port)) throw new Error("That machine is in the list already."); if (this.saved.machines.length >= 30) throw new Error("Up to 30 machines can be in the list."); this.saved.machines.push(m); this.save(); void this.check(m.id, true); return this.view(); }
      case "change": { const m = this.machine(o.id); Object.assign(m, checkMachine({ ...m, ...(typeof o.name === "string" ? { name: o.name } : {}), ...(o.mode !== undefined ? { mode: o.mode } : {}), ...(typeof o.stays === "boolean" ? { stays: o.stays } : {}) })); this.save(); break; }
      case "remove": { const m = this.machine(o.id); if (this.saved.builds.some((b) => b.machine === m.id && ["running", "standby"].includes(b.phase))) throw new Error("A build still uses that machine. Stop it first."); for (const b of this.saved.builds) if (b.machine === m.id) void this.sh(m, endScript(b.id)); for (const t of this.tunnels.get(m.id) ?? []) t.child.kill(); this.saved.machines = this.saved.machines.filter((x) => x !== m); this.saved.builds = this.saved.builds.filter((b) => b.machine !== m.id); this.live.delete(m.id); this.save(); break; }
      case "here": { if (!MODES.includes(o.mode as MachineMode)) throw new Error("Invalid setting"); this.saved.here = o.mode as MachineMode; this.save(); break; }
      case "balance": { if (typeof o.on !== "boolean") throw new Error("Invalid setting"); this.saved.balance = o.on; this.save(); break; }
      case "check": await this.check(this.machine(o.id).id, true); break;
      case "setup": return this.setup(this.machine(o.id));
      case "install": { const m = this.machine(o.id), t = String(o.tool); if (!Object.hasOwn(INSTALL, t)) throw new Error("Unknown program"); return this.inTerminal(m, `Install ${LABEL[t as Tool]}`, INSTALL[t as keyof typeof INSTALL]); }
      case "signin": { const m = this.machine(o.id), t = String(o.tool); if (!Object.hasOwn(SIGNIN, t)) throw new Error("Unknown program"); return this.inTerminal(m, `Sign in to ${LABEL[t as Tool]}`, SIGNIN[t as keyof typeof SIGNIN]); }
      case "attach": return this.attach(this.build(o.id).id);
      case "stop": await this.stop(this.build(o.id).id); break;
      case "bring": return this.bring(this.build(o.id).id);
      case "cancel": return this.cancel(this.build(o.id).id);
      case "forget": { const b = this.build(o.id); if (["running", "standby"].includes(b.phase) && this.live.get(b.machine)?.state !== "away") throw new Error("Stop it first."); if (b.phase !== "running") void this.sh(this.machine(b.machine), endScript(b.id));  this.saved.builds = this.saved.builds.filter((x) => x !== b); this.save(); break; }
      case "add-wish": { const b = this.build(o.id); if (typeof o.text !== "string" || !o.text.trim() || o.text.length > 2000) throw new Error("Write what should be added."); if (b.phase !== "running") throw new Error("That build has ended."); this.must(await this.sh(this.machine(b.machine), inboxScript(b.id, o.text.replace(/[\0-\x1f\x7f]+/g, " ").trim())), "added"); break; }
      case "forward": return this.forward(this.machine(o.id).id, Number(o.port));
      case "unforward": { for (const t of this.tunnels.get(this.machine(o.id).id) ?? []) if (t.there === Number(o.port)) t.child.kill(); break; }
      default: throw new Error("Unknown action");
    }
    this.tell(); return this.view();
  }
  /** `on`: with its text when it runs, so that the phone and the window can show it */
  running() { return this.saved.builds.filter((b) => b.phase === "running"); }
/** Before the builds here end: which copies are to go on. */
  leaving(): string[] { clearInterval(this.beat); return this.waiting().filter((b) => this.o.works(b.stands!)).map((b) => b.id); }
  async close(ids: string[] = []) {
    const over = this.waiting().filter((b) => !ids.includes(b.id) && !this.o.works(b.stands!)); // their build ended here, so nobody goes on with it
    await Promise.all([ids.length ? this.leave(ids) : null, over.length ? Promise.race([new Promise((r) => setTimeout(r, 10_000)), Promise.all(over.map((b) => this.cancel(b.id).catch(() => {})))]) : null]);
    this.stopped = true; clearInterval(this.beat); for (const l of this.tunnels.values()) for (const t of l) t.child.kill(); }
}

export const LABEL: Record<Tool, string> = { git: "Git", tmux: "tmux", claude: "Claude Code", codex: "Codex", agy: "Antigravity", opencode: "OpenCode", node: "Node.js" };
const SYSTEM = (p: string) => `if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y ${p}; elif command -v dnf >/dev/null; then sudo dnf install -y ${p}; elif command -v pacman >/dev/null; then sudo pacman -S --noconfirm ${p}; elif command -v apk >/dev/null; then sudo apk add ${p}; elif command -v brew >/dev/null; then brew install ${p}; else echo "Install ${p} with the package manager of this machine."; fi`;
const INSTALL = { git: SYSTEM("git"), tmux: SYSTEM("tmux"), claude: "curl -fsSL https://claude.ai/install.sh | bash", codex: "npm install -g @openai/codex", opencode: "curl -fsSL https://opencode.ai/install | bash" } as const;
const SIGNIN = { claude: "claude auth login", codex: "codex login --device-auth", agy: "agy", opencode: "opencode auth login" } as const;

/** What Windows does when the lid is closed: the worse of plugged in and on battery. */
export function lidAction(out: string): "sleeps" | "nothing" | null {
  const v = [...out.matchAll(/0x([0-9a-f]{8})\s*$/gim)].slice(-2).map((m) => parseInt(m[1]!, 16)); return v.length < 2 ? null : v.some((n) => n !== 0) ? "sleeps" : "nothing";
}
const portFree = (port: number) => new Promise<boolean>((r) => { const s = createServer(); s.once("error", () => r(false)); s.listen(port, "127.0.0.1", () => s.close(() => r(true))); });
async function freePort(like: number): Promise<number> { if (like >= 1024 && await portFree(like)) return like; return new Promise((r, no) => { const s = createServer(); s.once("error", no); s.listen(0, "127.0.0.1", () => { const a = s.address(); s.close(() => r(typeof a === "object" && a ? a.port : 0)); }); }); }
/** A small tar archive of plain texts. */
export function tar(files: Record<string, string>): Buffer {
  const out: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), head = Buffer.alloc(512), put = (s: string, at: number) => head.write(s, at, "ascii");
    put(name.slice(0, 99), 0); put("0000600\0", 100); put("0000000\0", 108); put("0000000\0", 116); put(data.length.toString(8).padStart(11, "0") + "\0", 124); put(Math.floor(Date.now() / 1000).toString(8).padStart(11, "0") + "\0", 136); put("        ", 148); put("0", 156); put("ustar\0" + "00", 257);
    put(head.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0") + "\0 ", 148); out.push(head, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat([...out, Buffer.alloc(1024)]);
}
