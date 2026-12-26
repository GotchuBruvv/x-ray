import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { beatScript, checkMachine, checkPlan, chooseMachine, isTarget, quote, readProbe, runners, runScript, sshArgs, sshHosts, startProgress, type BuildPlan, type Candidate, type Health } from "@xray/engine";
import { lidAction, Machines, sshProblem, tar, type Away, type MachinesView } from "../apps/desktop/electron/machines";
import { findProgram } from "../apps/desktop/electron/terminals";

const top = mkdtempSync(join(tmpdir(), "xray-machines-"));
const plan = (x: Partial<BuildPlan> = {}): BuildPlan => ({ ...checkPlan({ folder: "C:/p", goal: "Make a clock", goals: ["It ticks"], tasks: [], resume: false, autoSwitch: true, planFirst: false, auto: true, yesMode: false, fullPermissions: false, outside: false, browser: false, sessions: [], lead: { agent: "claude-code", model: "", effort: "" }, workers: [], atOnce: 1, review: false, freedom: "edits", ...x }) });
const health = (x: Partial<Health> = {}): Health => ({ at: 1000, os: "Linux", cpus: 8, cpu: 0.1, memory: 16e9, free: 8e9, disk: 50e9, tools: ["git", "tmux", "claude"], out: [], builds: [], ...x });
const one = (id: string, x: Partial<Candidate> = {}): Candidate => ({ id, mode: "normal", stays: true, health: health(), ...x });

describe("choosing a machine", () => {
  it("takes the one with the most room, and leaves out what is full, old, or for the person only", () => {
    expect(chooseMachine([one("a"), one("b", { health: health({ cpus: 32 }) })], 1000)).toBe("b");
    expect(chooseMachine([one("a"), one("b", { health: health({ cpus: 32, cpu: 0.97 }) })], 1000)).toBe("a");
    expect(chooseMachine([one("a"), one("b", { mode: "prefer" })], 1000)).toBe("b");
    expect(chooseMachine([one("a", { mode: "less" }), one("b")], 1000)).toBe("b");
    for (const x of [{ mode: "manual" as const }, { health: null }, { health: health({ free: 1e8 }) }, { health: health({ cpu: null }) }, { health: health({ disk: 1e9 }) }, { health: health({ at: 1000 - 61_000 }) }]) expect(chooseMachine([one("a", x)], 1000)).toBeNull();
  });
  it("takes a laptop only when nothing else can", () => {
    expect(chooseMachine([one("laptop", { stays: false, health: health({ cpus: 64 }) }), one("server", { health: health({ cpus: 2 }) })], 1000)).toBe("server");
    expect(chooseMachine([one("server", { health: null }), one("laptop", { stays: false })], 1000)).toBe("laptop");
  });
});

describe("addresses and answers", () => {
  it("lets no address look like an option", () => {
    for (const ok of ["me@host.example", "build-box", "10.0.0.4", "me@fe80::1"]) expect(isTarget(ok)).toBe(true);
    for (const bad of ["-oProxyCommand=x", "me@-x", "a b", "a;b", "$(x)", "", "a\nb", "a'b"]) expect(isTarget(bad)).toBe(false);
    expect(() => checkMachine({ target: "x", port: 70000 })).toThrow();
    expect(checkMachine({ target: "me@box.example" })).toMatchObject({ name: "box", port: null, mode: "normal", stays: true });
    const a = sshArgs({ target: "box", port: 2222 }); expect(a.slice(-2)).toEqual(["--", "box"]); expect(a).toContain("BatchMode=yes");
    expect(() => checkPlan({ ...plan(), machine: "x; rm" })).toThrow(); expect(checkPlan({ ...plan(), machine: "auto" }).machine).toBe("auto");
  });
  it("reads names from the ssh settings, without patterns", () => expect(sshHosts("Host box other\n  HostName 1.2.3.4\nHost *\nhost=third # x\nMatch all\nHost *.lan !no")).toEqual(["box", "other", "third"]));
  it("reads what a machine says, also after a greeting", () => {
    const h = readProbe(`Welcome!\ncpus 99\nxray 1\nos Linux\ncpus 4\ncpu 0.250\nmemory 100 50\ndisk 7\ntool git\ntool rm\nout codex\nbuild b0123456789ab running ${Buffer.from("{}").toString("base64")}\nbuild ../../x running\n`, 5)!;
    expect(h).toEqual({ at: 5, os: "Linux", cpus: 4, cpu: 0.25, memory: 100, free: 50, disk: 7, tools: ["git"], out: ["codex"], builds: [{ id: "b0123456789ab", phase: "running", progress: "{}" }] });
    expect(readProbe("nothing", 5)).toBeNull();
  });
  it("says in words what went wrong", () => {
    expect(sshProblem("me@x: Permission denied (publickey).")).toMatch(/does not let X-RAY in/); expect(sshProblem("Host key verification failed.")).toMatch(/not met it/); expect(sshProblem("ssh: connect to host x port 22: Connection timed out")).toMatch(/does not answer/);
  });
  it("knows what the lid does", () => {
    const q = (a: number, b: number) => `  Possible Setting Index: 001\n  Current AC Power Setting Index: 0x0000000${a}\n  Current DC Power Setting Index: 0x0000000${b}\n\n`;
    expect(lidAction(q(0, 0))).toBe("nothing"); expect(lidAction(q(0, 1))).toBe("sleeps"); expect(lidAction("")).toBeNull();
  });
  it("puts no name of the person's into a command unquoted", () => {
    expect(quote("a'b")).toBe("'a'\\''b'"); expect(() => beatScript("b1; rm -rf /")).toThrow();
    const s = runScript("b0123456789ab", plan({ goal: "$(touch /tmp/x)" }), { commit: "a".repeat(40), base: "b".repeat(40) }, null);
    expect(s).not.toContain("touch /tmp/x");
    expect(() => runScript("b0123456789ab", plan(), { commit: "HEAD", base: "b".repeat(40) }, null)).toThrow();
    expect(runners(plan({ workers: [{ agent: "codex", model: "", job: "any" }, { agent: "antigravity", model: "", job: "check" }] }))).toHaveLength(2);
  });
});

/** A machine that is only a folder: `ssh` is a script that runs the command in it, and `tmux` one that starts it in the background. */
const sh = process.platform === "win32" ? (() => { const g = findProgram("git")?.file; const p = g && ["../../..", "../.."].flatMap((up) => ["bin/sh.exe", "usr/bin/sh.exe"].map((f) => join(g, up, f))).find(existsSync); return p ?? null; })() : "/bin/sh";
describe.skipIf(!sh)("a build on another machine", () => {
  const home = join(top, "there"), bin = join(home, "bin"), work = join(top, "here"), git = (...a: string[]) => execFileSync("git", a, { cwd: work, encoding: "utf8" }).trim();
  const posix = (p: string) => process.platform === "win32" ? p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`) : p;
  let m: Machines, seen: MachinesView, taken: Away[] = [], ended: Away[] = [], id = "", online = true;
  const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)); expect(ok()).toBe(true); };
  beforeAll(() => {
    mkdirSync(bin, { recursive: true }); mkdirSync(work);
    const put = (name: string, text: string) => writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
    put("tmux", `case "$1" in has-session) [ -f "$HOME/s-$3" ];; new-session) touch "$HOME/s-$4"; for c; do :; done; c=\${c%"; exec sh"}; (sh -c "$c" >"$HOME/out-$4" 2>&1 </dev/null; rm -f "$HOME/s-$4") >/dev/null 2>&1 & ;; kill-session) rm -f "$HOME/s-$3";; *) :;; esac`);
    // an agent that finishes the list, commits one file and leaves another one uncommitted
    put("claude", `case "$1" in auth) echo '{"loggedIn": true}';; *) echo "$2" > "$HOME/asked"; echo done > made.txt; git add made.txt; git -c user.name=a -c user.email=a@a commit -qm made; echo half > half.txt; sed 's/"todo"/"done"/' .xray/progress.json > p && mv p .xray/progress.json;; esac`);
    writeFileSync(join(top, "ssh.mjs"), `import { spawnSync } from "node:child_process"; import { existsSync } from "node:fs";
if (existsSync(${JSON.stringify(join(top, "offline"))})) { console.error("ssh: connect to host box port 22: Connection timed out"); process.exit(255); }
const r = spawnSync(${JSON.stringify(sh)}, ["-c", process.argv.at(-1)], { stdio: "inherit", env: { ...process.env, HOME: ${JSON.stringify(posix(home))}, SHELL: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", PATH: ${JSON.stringify([bin, ...(process.platform === "win32" ? [join(sh!, "../../usr/bin"), join(sh!, "../../bin"), join(sh!, "../../cmd")] : ["/usr/local/bin", "/usr/bin", "/bin"])].join(process.platform === "win32" ? ";" : ":"))} } }); process.exit(r.status ?? 1);`);
    git("init", "-q", "-b", "main"); git("config", "user.email", "t@t"); git("config", "user.name", "t"); git("config", "core.autocrlf", "false");
    writeFileSync(join(work, "a.txt"), "one\n"); writeFileSync(join(work, ".gitignore"), ".env\n"); git("add", "-A"); git("commit", "-qm", "first"); git("remote", "add", "origin", "https://user:secret@example.com/x.git");
    writeFileSync(join(work, "a.txt"), "two\n"); writeFileSync(join(work, "new.txt"), "new\n"); writeFileSync(join(work, ".env"), "KEY=1\n");
    m = new Machines({ dir: join(top, "data"), changed: (v) => { seen = v; }, terminal: () => "t1", taken: (b) => taken.push(b), works: (t) => t !== "term-gone", ended: (b) => ended.push(b), ssh: { file: process.execPath, before: [join(top, "ssh.mjs")] }, beatMs: 1_000_000 });
  });
  afterAll(async () => { await m?.close(); rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const at = (b: string, ...p: string[]) => join(home, ".xray", "builds", b, ...p);

  it("looks at the machine first", async () => {
    seen = await m.handle("add", { target: "me@box", name: "Box" }) as MachinesView; id = seen.machines[0]!.id;
    const h = await m.check(id, true); expect(h).not.toBeNull(); expect(h!.cpus).toBeGreaterThan(0); expect(h!.disk).toBeGreaterThan(0); expect(h!.tools).toEqual(expect.arrayContaining(["git", "tmux", "claude"]));
    await expect(m.start(id, plan({ folder: work, lead: { agent: "opencode", model: "x/y", effort: "" } }), "x")).rejects.toThrow(/needs OpenCode first/);
  }, 30_000);

  it("takes the project along as it is, without what Git ignores, and brings the work back as branches", async () => {
    const p = plan({ folder: work }); startProgress(work, p.goals, [], p); const before = git("status", "--porcelain"), index = readFileSync(join(work, ".git", "index"));
    const b = await m.start(id, p, "Claude Code");
    expect(git("status", "--porcelain")).toBe(before); expect(readFileSync(join(work, ".git", "index")).equals(index)).toBe(true); expect(git("for-each-ref", "refs/xray")).toBe("");
    await until(() => existsSync(at(b.id, "state")) && readFileSync(at(b.id, "state"), "utf8").trim() === "done");
    expect(readFileSync(at(b.id, "work", "a.txt"), "utf8")).toBe("two\n"); expect(existsSync(at(b.id, "work", "new.txt"))).toBe(true); expect(existsSync(at(b.id, "work", ".env"))).toBe(false);
    expect(readFileSync(at(b.id, "work", ".git", "config"), "utf8")).not.toMatch(/secret|example/); expect(readFileSync(join(home, "asked"), "utf8")).toContain("WHERE YOU ARE");
    await m.check(id); expect(ended.map((x) => x.id)).toEqual([b.id]); expect(m.view().builds[0]).toMatchObject({ phase: "done", progress: { goals: [{ state: "done" }] } });
    const branch = await m.bring(b.id); expect(git("show", `${branch}:made.txt`)).toBe("done"); expect(git("show", `${branch}:half.txt`)).toBe("half"); expect(git("show", `${branch}:a.txt`)).toBe("two");
    const again = await m.bring(b.id); expect(again).not.toBe(branch); expect(again.replace("/2/", "/1/")).toBe(branch); // nothing is written over
    expect(git("branch", "--show-current")).toBe("main"); expect(git("status", "--porcelain")).toBe(before);
  }, 60_000);

  it("stands by, and takes over only when this computer is gone", async () => {
    const b = await m.start(id, plan({ folder: work }), "Claude Code", "term-1"); expect(readFileSync(at(b.id, "state"), "utf8").trim()).toBe("standby"); expect(m.standing("term-1")?.id).toBe(b.id);
    await m.back(); expect(taken).toHaveLength(0);
    expect(await m.cancel(b.id)).toBe(true); expect(readFileSync(at(b.id, "state"), "utf8").trim()).toBe("cancelled");
    startProgress(work, ["It ticks"], [], plan({ folder: work }));
    const c = await m.start(id, plan({ folder: work }), "Claude Code", "term-2"); expect(m.leaving()).toEqual([c.id]); await m.hand(c.id).catch(() => {}); // no terminal waits for it now
    expect(existsSync(at(c.id, "lock"))).toBe(true); expect(m.standing("term-2")).toBeUndefined(); expect(taken).toHaveLength(0);
    await until(() => readFileSync(at(c.id, "state"), "utf8").trim() === "done");
  }, 60_000);

  it("tells the build here to end only when the one there really runs", async () => {
    startProgress(work, ["It ticks"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work }), "Claude Code", "term-3"), n = ended.length;
    writeFileSync(at(b.id, "state"), "failed\n"); await m.back(); expect(taken).toHaveLength(0); expect(ended).toHaveLength(n + 1);
    const c = await m.start(id, plan({ folder: work }), "Claude Code", "term-4"); writeFileSync(at(c.id, "state"), "running\n"); await m.back(); expect(taken.map((x) => [x.id, x.stands])).toEqual([[c.id, "term-4"]]);
    m.follow("term-4", "term-5"); expect(taken.at(-1)).toMatchObject({ id: c.id, stands: "term-5" }); // a new lead that was just starting here ends as well
    writeFileSync(at(c.id, "state"), "stopped\n"); await m.check(id); for (const x of [b, c]) mkdirSync(at(x.id, "lock"), { recursive: true });
  }, 60_000);

  it("keeps a copy that is only being moved from beginning by itself, and frees the project when the build here is stopped", async () => {
    startProgress(work, ["It ticks"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work }), "Claude Code", "term-6", true);
    expect(readFileSync(at(b.id, "stand.sh"), "utf8")).toContain("-lt 200000000"); expect(m.waits(work).map((x) => x.id)).toContain(b.id);
    m.release("term-6"); await until(() => !m.waits(work).some((x) => x.id === b.id)); expect(readFileSync(at(b.id, "state"), "utf8").trim()).toBe("cancelled");
  }, 60_000);

  it("says that a build stopped when its terminal over there is gone", async () => {
    startProgress(work, ["It ticks"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work }), "Claude Code", "term-7"); await m.stop(b.id).catch(() => {}); writeFileSync(at(b.id, "state"), "running\n");
    m.found(b.id).phase = "running"; rmSync(join(home, `s-xray-${b.id}`), { force: true }); await m.check(id); expect(m.found(b.id).phase).toBe("stuck");
  }, 60_000);

  it("sends no part of a larger project, no link as a note, and agrees for each machine alone", async () => {
    mkdirSync(join(work, "sub"), { recursive: true }); await expect(m.start(id, plan({ folder: join(work, "sub") }), "x")).rejects.toThrow(/part of the project/); rmSync(join(work, "sub"), { recursive: true });
    expect(m.agreed(id, work)).toBe(false); m.agree(id, work); expect(m.agreed(id, work)).toBe(true); expect(m.agreed("m00000000", work)).toBe(false);
  }, 30_000);

  it("says when the machine does not answer, and keeps the build in the list", async () => {
    writeFileSync(join(top, "offline"), ""); online = false;
    expect(await m.check(id)).toBeNull(); expect(m.view().machines[0]).toMatchObject({ state: "away" }); expect(m.view().builds.length).toBeGreaterThan(0); expect(online).toBe(false);
    rmSync(join(top, "offline")); await m.check(id); expect(m.view().machines[0]!.state).toBe("ready");
  }, 30_000);
});

it("writes an archive that tar can read", () => {
  const b = tar({ "a.txt": "hello" }); expect(b.length % 512).toBe(0); expect(b.toString("latin1", 257, 262)).toBe("ustar"); expect(b.toString("utf8", 512, 517)).toBe("hello");
});

/** A real machine: real ssh, tmux and Git. Only where XRAY_SSH_BOX names one that is made for tests; see the job "machines" in .github/workflows/ci.yml. */
const box = process.env.XRAY_SSH_BOX;
describe.skipIf(!box)("a real machine", () => {
  const dir = mkdtempSync(join(tmpdir(), "xray-box-")), work = join(dir, "p"), git = (...a: string[]) => execFileSync("git", a, { cwd: work, encoding: "utf8" }).trim();
  const taken: Away[] = []; let m: Machines, id = ""; const opened: { file: string; args: string[] }[] = [];
  const phase = async (b: string, want: string, seconds: number) => { for (let i = 0; i < seconds; i++) { await m.check(id); if (m.found(b).phase === want) return; await new Promise((r) => setTimeout(r, 1000)); } expect(m.found(b).phase).toBe(want); };
  beforeAll(async () => {
    mkdirSync(work); git("init", "-q", "-b", "main"); git("config", "user.email", "t@t"); git("config", "user.name", "t"); writeFileSync(join(work, "a.txt"), "one\n"); git("add", "-A"); git("commit", "-qm", "first"); writeFileSync(join(work, "a.txt"), "two\n");
    m = new Machines({ dir: join(dir, "data"), changed: () => {}, terminal: (o) => { opened.push(o); return "t"; }, taken: (b) => taken.push(b), works: () => true, ended: () => {}, beatMs: 1_000_000, goneS: 20 });
    id = (await m.handle("add", { target: box }) as MachinesView).machines[0]!.id; const h = await m.check(id, true); expect(h, m.view().machines[0]!.note).not.toBeNull(); expect(h!.cpu).not.toBeNull(); expect(h!.memory).toBeGreaterThan(1e8); expect(h!.free).toBeGreaterThan(0);
  }, 60_000);
  afterAll(async () => { await m?.close(); rmSync(dir, { recursive: true, force: true }); });
  it("runs a build in tmux, lets the person look in, and gives the work back", async () => {
    startProgress(work, ["It ticks"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work }), "Claude Code"); m.attach(b.id); expect(opened[0]!.args.join(" ")).toContain("tmux attach");
    await phase(b.id, "done", 40); const branch = await m.bring(b.id); expect(git("show", `${branch}:made.txt`)).toBe("done"); expect(git("show", `${branch}:a.txt`)).toBe("two");
  }, 90_000);
  it("can be stopped, with everything it started", async () => {
    startProgress(work, ["wait here"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work, goal: "SLEEP" }), "Claude Code"); await new Promise((r) => setTimeout(r, 4000)); await m.stop(b.id);
    const left = execFileSync("ssh", ["-o", "BatchMode=yes", box!, "pgrep -af '[s]leep 987' || true"], { encoding: "utf8" }).trim(); expect(left).toBe(""); expect(m.found(b.id).phase).toBe("stopped");
  }, 60_000);
  it("takes over by itself when this computer is silent", async () => {
    startProgress(work, ["It ticks"], [], plan({ folder: work })); const b = await m.start(id, plan({ folder: work }), "Claude Code", "term-9");
    await phase(b.id, "done", 90);
    expect(m.standing("term-9")).toBeUndefined();
  }, 120_000);
  it("opens a page of it here", async () => {
    const port = await m.forward(id, 8765) as number; expect(await (await fetch(`http://127.0.0.1:${port}/hello.txt`)).text()).toContain("hello");
  }, 30_000);
});
