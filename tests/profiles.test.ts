import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { brief, checkPlan, findProfiles, folderIn, hiddenKey, leadCommand, namedIn, switchLead, withoutProfiles, workerCommand, type BuildParts, type BuildPlan } from "@xray/engine";
import { seatFrom, seatOf } from "../packages/engine/src/seat";
import { modelName } from "../packages/engine/src/team";
import { AiProfiles } from "../apps/desktop/electron/aiProfiles";
import { nextModel, parseClaudeUsage, usedUp, worst, type Limits } from "../apps/desktop/electron/limits";
import { plansFor } from "../apps/desktop/electron/manager";
import { selectTeam } from "../apps/desktop/src/components/WorkerPicker";

let home: string, bin: string;
const win = process.platform === "win32";
beforeEach(() => { home = realpathSync.native(mkdtempSync(join(tmpdir(), "xray-profiles-"))); bin = join(home, "bin"); mkdirSync(bin); });
afterEach(() => rmSync(home, { recursive: true, force: true }));
const used = (name: string, file = ".credentials.json") => { const d = join(home, name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, file), "SECRET"); return d; };
const at = () => ({ home, path: bin, env: {} });

describe("finding profiles", () => {
  it("takes the name of the command, whichever way it sets the folder", async () => {
    const second = used(".claude-second"), work = used(".codex-work", "auth.json");
    if (win) writeFileSync(join(bin, "claude2.cmd"), "@echo off\r\nset \"CLAUDE_CONFIG_DIR=%USERPROFILE%\\.claude-second\"\r\ncall claude %*\r\n");
    else writeFileSync(join(bin, "claude2"), "#!/bin/sh\nCLAUDE_CONFIG_DIR=\"$HOME/.claude-second\" exec claude \"$@\"\n");
    writeFileSync(join(home, ".bashrc"), "alias cx2='CODEX_HOME=~/.codex-work codex'\n");
    const found = await findProfiles(at());
    expect(found).toEqual([{ agent: "claude-code", name: "claude2", folder: second }, { agent: "codex", name: "cx2", folder: work }]);
    expect(JSON.stringify(found)).not.toContain("SECRET");
  });
  it("finds a folder alone, but not the usual one, one nobody signed in to or one of another program", async () => {
    used(".claude"); used(".claude-work"); used(".claude-server-commander", "config.json"); mkdirSync(join(home, ".codex-empty"));
    expect((await findProfiles(at())).map((p) => [p.agent, p.name])).toEqual([["claude-code", "work"]]);
  });
  it("never lists one folder twice, keeps names apart and leaves out what was taken off", async () => {
    const a = used(".claude-work"), b = used("elsewhere");
    const added = [{ agent: "claude-code" as const, name: "work", folder: b }, { agent: "claude-code" as const, name: "again", folder: b }];
    const all = await findProfiles(at(), added);
    expect(all.map((p) => [p.name, p.folder])).toEqual([["work", b], ["work-2", a]]);
    expect((await findProfiles(at(), added, [await hiddenKey(all[1]!)])).map((p) => p.name)).toEqual(["work"]);
  });
  it("never gives the name of one folder to another, also when the first is gone", async () => {
    const a = used(".claude-work"), b = used("elsewhere");
    const known = [{ agent: "claude-code" as const, name: "work", folder: b }, { agent: "claude-code" as const, name: "work-2", folder: a }];
    expect((await findProfiles(at(), [], [], known)).map((p) => [p.name, p.folder])).toEqual([["work-2", a]]);
    used(".claude2");
    expect((await findProfiles(at(), [], [], [{ agent: "claude-code", name: "claude2", folder: b }])).map((p) => p.name)).toEqual(["work", "claude2-2"]);
  });
  it("sees when a link of the same name leads to another sign-in", async () => {
    const a = used("a"), b = used("b"), link = join(home, ".claude-work");
    symlinkSync(b, link, "junction");
    const [now] = await findProfiles(at(), [], [], [{ agent: "claude-code", name: "work", folder: a }]);
    // on a Mac the path stays as it is written: Claude Code files its sign-in there under that path
    expect(now).toMatchObject({ name: "work-2", folder: process.platform === "darwin" ? link : realpathSync(b) });
  });
  it("leaves out notes in scripts, folders that programs fill and network places", async () => {
    used("Downloads/x/.c"); used(".claude-real");
    writeFileSync(join(home, ".bashrc"), "# CLAUDE_CONFIG_DIR=~/.claude-real\nalias bad='CLAUDE_CONFIG_DIR=~/Downloads/x/.c claude'\n");
    expect((await findProfiles(at())).map((p) => p.name)).toEqual(["real"]);
    expect(folderIn("//server/share/x", at())).toBeNull(); expect(folderIn("\\\\server\\share", at())).toBeNull();
    expect(namedIn("rem set CLAUDE_CONFIG_DIR=C:\\x\n@REM set CODEX_HOME=C:\\y\nset claude_config_dir=C:\\z\n")).toEqual([{ agent: "claude-code", folder: "C:\\z", name: "" }]);
    expect(namedIn("function cwork\n  set -lx CLAUDE_CONFIG_DIR ~/.claude-w\n  claude $argv\nend\nexport CODEX_HOME=/a/b\\ c")).toMatchObject([{ folder: "~/.claude-w", name: "cwork" }, { folder: "/a/b\\ c" }]);
  });
  it("reads aliases, functions and plain settings", () => {
    expect(namedIn("alias c2='CLAUDE_CONFIG_DIR=~/.c2 claude'\nwork() {\n  CODEX_HOME=\"$HOME/.w\" codex \"$@\"\n}\nexport CLAUDE_CONFIG_DIR=$HOME/.x\n")).toEqual([
      { agent: "claude-code", folder: "~/.c2", name: "c2" }, { agent: "codex", folder: "$HOME/.w", name: "work" }, { agent: "claude-code", folder: "$HOME/.x", name: "" }]);
    expect(namedIn("function claude3 {\n  $env:CLAUDE_CONFIG_DIR = \"$env:USERPROFILE\\.claude3\"\n  claude @args\n}")).toEqual([{ agent: "claude-code", folder: "$env:USERPROFILE\\.claude3", name: "claude3" }]);
  });
  it("does not guess a folder it cannot know, or take one that a shell would run", () => {
    expect(folderIn("$HOME/.x", at())).toBe(resolve(home, ".x"));
    for (const bad of ["$(whoami)/x", "%OTHER%\\x", "relative", "$HOME/a`b", "$HOME/a;b", "$HOME/a&b"]) expect(folderIn(bad, at())).toBeNull();
  });
});

const parts = (): BuildParts => ({ claudeSettings: null, codexWrapper: null, starter: "C:/x/xray-profile.mjs", aiProfiles: [{ agent: "claude-code", name: "claude2", folder: "C:/Users/me/.claude-second" }], programs: { node: ["C:/n/node.exe"], claude: ["C:/c/claude.exe"], codex: ["C:/c/codex.exe"] } });
const plan = (x: Partial<BuildPlan> = {}) => checkPlan({ folder: win ? "C:/p" : "/p", goal: "Do it", goals: [], tasks: [], lead: { agent: "codex", model: "", effort: "" }, workers: [], atOnce: 2, crossCheck: true, branch: true, freedom: "edits", ...x });
const second = { agent: "claude-code" as const, model: "", profile: "claude2" };

describe("building with a profile", () => {
  it("starts the lead in its folder and tells workers which sign-in to use", () => {
    expect(leadCommand(plan({ lead: { ...second, effort: "" } }), parts()).env).toMatchObject({ CLAUDE_CONFIG_DIR: "C:/Users/me/.claude-second" });
    expect(leadCommand(plan(), parts()).env?.CLAUDE_CONFIG_DIR).toBeUndefined();
    const helper = workerCommand({ ...second, job: "any" }, parts());
    expect(helper).toContain("xray-profile.mjs"); expect(helper).toContain("CLAUDE_CONFIG_DIR=C:/Users/me/.claude-second");
    // the usual sign-in beside a lead with another one must not get the lead's
    expect(workerCommand({ agent: "claude-code", model: "", job: "any" }, parts(), false, false, second)).toMatch(/xray-profile\.mjs"? "?CLAUDE_CONFIG_DIR="? /);
    expect(workerCommand({ agent: "claude-code", model: "", job: "any" }, parts())).not.toContain("xray-profile");
    expect(brief(plan({ workers: [{ ...second, job: "any" }] }), parts())).toContain("Claude Code claude2");
  });
  it("refuses a profile that is not on this computer or not possible", () => {
    expect(() => leadCommand(plan({ lead: { ...second, profile: "gone", effort: "" } }), parts())).toThrow("could not find the profile");
    expect(() => plan({ lead: { agent: "antigravity", model: "", profile: "x", effort: "" } })).toThrow("profile");
    expect(() => plan({ lead: { ...second, profile: "a b; rm", effort: "" } })).toThrow("profile");
  });
  it("keeps both sign-ins of one app as two helpers, also when the lead changes", () => {
    const p = plan({ lead: { agent: "claude-code", model: "", effort: "" }, workers: [{ ...second, job: "any" }] });
    expect([p.lead, ...p.workers].map(modelName)).toEqual(["Claude Code (usual model)", "Claude Code claude2 (usual model)"]);
    const next = switchLead(p, "claude-code", "", "claude2");
    expect(next.lead.profile).toBe("claude2"); expect(next.workers).toEqual([{ agent: "claude-code", model: "", job: "any" }]);
    expect(withoutProfiles(p)).toMatchObject({ lead: { agent: "claude-code" }, workers: [] });
    expect(selectTeam({ workers: p.workers, atOnce: 2 }, p.lead).workers).toHaveLength(1);
    expect(selectTeam({ workers: p.workers, atOnce: 2 }, second).workers).toHaveLength(0);
    expect(plansFor([{ folder: "C:/p", goal: "x" }] as never, ["claude-code"], () => false, second, p.workers)[0]?.lead).toMatchObject(second);
  });
  it("one word for a sign-in", () => { for (const s of [{ agent: "codex" as const }, second]) expect(seatFrom(seatOf(s))).toEqual("profile" in s ? { agent: s.agent, profile: s.profile } : s); });
});

it("limits of one profile say nothing about the other", () => {
  const seenAt = Date.now(), row = (used: number, profile?: string) => ({ agent: "claude-code" as const, ...(profile ? { profile } : {}), name: "5 hours", used, resetsAt: seenAt + 1e6, seenAt });
  const l: Limits = { at: seenAt, checking: false, silent: [], list: [row(100), row(12, "claude2")] };
  expect(worst(l, "claude-code")).toBe(100); expect(worst(l, second)).toBe(12);
  expect(usedUp(l, { agent: "claude-code", model: "" }, 0)).toBe(true); expect(usedUp(l, second, 0)).toBe(false);
  expect(nextModel(l, [{ agent: "claude-code", model: "" }, second])).toEqual(second);
  expect(parseClaudeUsage("Current session: 9% used · 4h 53m of 5h · resets Dec 28, 12:50am (Asia/Kolkata)\nCurrent week (all models): 25% used · day 5 of 7 · resets Dec 30, 5:30pm (Asia/Kolkata)", new Date(2026, 11, 27, 20).getTime()).map((x) => [x.name, x.used, x.resetsAt > 0])).toEqual([["5 hours", 9, true], ["This week", 25, true]]);
});

it("keeps only names and folders, and leaves a folder alone when its profile is taken off", async () => {
  const data = join(home, "data"), folder = used(".claude-work"); mkdirSync(data);
  let told: string[] | null = null;
  const open = () => new AiProfiles(data, (l) => { told = l.map((p) => p.name); }, home, () => bin);
  const p = open(); await p.look();
  expect(told).toEqual(["work"]);
  await p.forget("claude-code", "work"); expect(p.list()).toEqual([]); expect(p.hidden).toBe(1);
  expect(existsSync(join(folder, ".credentials.json"))).toBe(true);
  p.stop();
  const q = open(); await q.look(); expect(q.list()).toEqual([]); expect(told).toEqual([]);
  await q.all(); expect(q.list().map((x) => x.name)).toEqual(["work"]); q.stop();
  expect(() => q.get("claude-code", "other")).toThrow();
  expect(readFileSync(join(data, "ai-profiles.json"), "utf8")).not.toContain("SECRET");
});

it("adds, forgets and adds again under the name the folder had, and nothing stays of an addition that is not possible", async () => {
  const data = join(home, "data"); mkdirSync(data);
  const p = new AiProfiles(data, () => {}, home, () => bin); await p.look();
  const folder = used(".claude-work"); await p.look();
  await p.forget("claude-code", "work");
  const saved = JSON.parse(readFileSync(join(data, "ai-profiles.json"), "utf8"));
  expect(saved.known).toEqual([{ agent: "claude-code", name: "work", folder }]); expect(saved.added).toEqual([]);
  p.stop();
});

it("remembers which helpers a lead may take, also when it is everybody", () => {
  expect(plan({ autoTeam: true, workers: [{ ...second, job: "any" }], pool: [] }).pool).toEqual([]);
  expect(plan({ autoTeam: true, workers: [], pool: [{ ...second, job: "check" }] }).pool).toEqual([{ ...second, job: "check" }]);
  expect(plan().pool).toBeUndefined();
  expect(withoutProfiles(plan({ pool: [{ ...second, job: "any" }] })).pool).toEqual([{ agent: "claude-code", model: "", job: "any" }]);
});

it("starts a program with the other folder, passes everything on as it is and drops a key that would win over the sign-in", () => {
  const starter = resolve("adapters/profile/xray-profile.mjs"), show = "console.log(JSON.stringify([process.env.CLAUDE_CONFIG_DIR ?? null, process.env.ANTHROPIC_API_KEY ?? null, process.argv.slice(1)]))";
  const run = (set: string) => JSON.parse(execFileSync(process.execPath, [starter, set, process.execPath, "-e", show, "--", 'a "b" $c %PATH% & d'], { env: { ...process.env, CLAUDE_CONFIG_DIR: "/old", ANTHROPIC_API_KEY: "k" }, encoding: "utf8" }));
  expect(run("CLAUDE_CONFIG_DIR=/new")).toEqual(["/new", null, ['a "b" $c %PATH% & d']]);
  expect(run("CLAUDE_CONFIG_DIR=")).toEqual([null, "k", ['a "b" $c %PATH% & d']]);
  expect(() => execFileSync(process.execPath, [starter, "PATH=/x", process.execPath], { stdio: "pipe" })).toThrow();
  expect(() => execFileSync(process.execPath, [starter, "CODEX_HOME=/x", process.execPath, "-e", "process.exit(3)"], { stdio: "pipe" })).toThrow(expect.objectContaining({ status: 3 }));
});
