import { mkdirSync, linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { editItem, teamNote, agentsIn, brief, checkPlan, lastPlan, leadCommand, parseProgress, progressPath, readProgress, startProgress, type BuildPlan } from "@xray/engine";
import { ASKING, findProgram, plainText, privatePrompt, SPENT } from "../apps/desktop/electron/terminals";
import { isOurs } from "../apps/desktop/electron/updateKey";

const top = mkdtempSync(join(tmpdir(), "xray-build-"));
afterAll(() => rmSync(top, { recursive: true, force: true }));
const plan = (x: Partial<BuildPlan> = {}): BuildPlan => ({ folder: "C:/p", goal: "Make a clock", goals: ["It ticks"], tasks: ["Pick a font"], resume: false, autoSwitch: true, planFirst: false, auto: false, yesMode: false, fullPermissions: false, outside: false, browser: false, sessions: [], lead: { agent: "claude-code", model: "opus", effort: "high" }, workers: [{ agent: "codex", model: "gpt-6.3-astra", job: "build" }, { agent: "antigravity", model: "", job: "check" }], atOnce: 2, crossCheck: true, branch: true, freedom: "edits", ...x });
const none = { claudeSettings: null, codexWrapper: null, programs: {} };

describe("build plan", () => {
  it("accepts a good plan and refuses what could change the command", () => {
    expect(checkPlan(plan())).toEqual(plan());
    expect(checkPlan({ ...plan(), goals: undefined, tasks: undefined })).toMatchObject({ goals: [], tasks: [] });
    for (const bad of [{}, null, plan({ goal: "  " }), plan({ lead: { agent: "bash" as never, model: "", effort: "" } }), plan({ lead: { agent: "codex", model: "x; del *", effort: "" } }), plan({ lead: { agent: "codex", model: "--yolo", effort: "" } }),
      plan({ workers: [{ agent: "codex", model: '"&calc', job: "any" }] }), plan({ atOnce: 99 }), plan({ freedom: "everything" as never }), plan({ goals: ["x".repeat(500)] })]) expect(() => checkPlan(bad)).toThrow();
  });

  it("tells the lead who may help, how to start them, and what stays off limits", () => {
    const text = brief(plan(), { claudeSettings: null, codexWrapper: "C:\\X RAY\\xray-codex.mjs", programs: { node: ["C:\\Program Files\\node.exe"], agy: ["C:\\a\\agy.exe"] } });
    expect(text).toContain("G1. It ticks");
    expect(text).toContain('"C:/a/agy.exe" -p "<task>"');
    expect(text).toContain('"C:/Program Files/node.exe" "C:/X RAY/xray-codex.mjs" exec --skip-git-repo-check --sandbox workspace-write -c approval_policy="never" -m gpt-6.3-astra');
    expect(text).toContain("have a different AI than the one that wrote it review it");
    expect(text).toMatch(/Do not push, publish or deploy/);
    expect(brief(plan({ workers: [] }), none)).not.toContain("YOUR WORKERS");
  });

  it("passes the goal as one argument, and never asks for unlimited rights", () => {
    const goal = 'Say "hi" & del /q * --dangerously-skip-permissions';
    for (const agent of ["claude-code", "codex", "antigravity"] as const) for (const freedom of ["ask", "edits"] as const) {
      const { args } = leadCommand(plan({ goal, freedom, lead: { agent, model: "", effort: "" } }), none);
      expect(args.filter((a) => a.includes(goal))).toHaveLength(1);
      expect(args.at(-1)).toContain(goal);
      expect(args.slice(0, -1).join(" ")).not.toMatch(/dangerously|danger-full-access|bypass|never/);
    }
    expect(leadCommand(plan({ freedom: "ask" }), none).args).not.toContain("--allowedTools");
  });
});

describe("an AI that waits for an answer", () => {
  it("is noticed", () => {
    for (const t of ["Do you trust the contents of this project?\nAntigravity CLI requires permission to read", "Trust this folder? Codex can read, edit, and run files here", "Do you want to make this edit to a.ts?\n\u276f 1. Yes", "Would you like to run the following command?"]) expect(ASKING.test(plainText(t))).toBe(true);
    for (const t of ["All 14 tests passed. No work remains.", "I decided to allow only whole numbers", "The user trusts the result"]) expect(ASKING.test(t)).toBe(false);
  });
});

describe("on its own", () => {
  const parts = { ...none, browser: "C:/x/hutch-mcp.exe", accounts: ["GitHub: Someone"] };
  it("asks nothing, and still never turns a safety check off", () => {
    const p = checkPlan(plan({ auto: true, planFirst: true, freedom: "ask" }));
    expect(p).toMatchObject({ auto: true, planFirst: false, freedom: "edits" });
    const text = brief(p, parts);
    expect(text).toContain("WORK ON YOUR OWN"); expect(text).not.toMatch(/PLAN FIRST|Stop and ask here/); expect(text).toContain("Do not push, publish or deploy.");
    for (const [agent, mode] of [["claude-code", ["--permission-mode", "auto"]], ["codex", ["-s", "workspace-write", "-a", "never"]], ["antigravity", ["--mode", "auto"]]] as const) {
      const { args } = leadCommand({ ...p, lead: { agent, model: "", effort: "" } }, parts), at = args.indexOf(mode[0]);
      expect(args.slice(at, at + mode.length)).toEqual(mode);
      expect(args.slice(0, -1).join(" ")).not.toMatch(/dangerously|danger-full-access|bypass/);
    }
  });
  it("names the accounts and the browser only when they were allowed", () => {
    expect(brief(plan({ outside: true }), parts)).toContain("GitHub: Someone"); expect(brief(plan(), parts)).not.toMatch(/GitHub: Someone|BROWSER/);
    const p = plan({ browser: true });
    expect(brief(p, parts)).toMatch(/do not use clear_challenge/); expect(leadCommand(p, parts).args).toContain("--mcp-config"); expect(leadCommand(plan(), parts).args).not.toContain("--mcp-config");
  });
});

describe("progress file", () => {
  it("starts with the goals, stays out of commits, and is read back", () => {
    const dir = join(top, "a"); mkdirSync(dir);
    startProgress(dir, ["One", "Two"]);
    expect(readFileSync(join(dir, ".xray", ".gitignore"), "utf8")).toBe("*\n");
    expect(readdirSync(join(dir, ".xray")).sort()).toEqual([".gitignore", "progress.json"]);
    expect(readProgress(dir)?.goals.map((g) => [g.id, g.text, g.state])).toEqual([["G1", "One", "todo"], ["G2", "Two", "todo"]]);
  });

  it("lets another AI carry on without losing anything", () => {
    const dir = join(top, "d"); mkdirSync(dir);
    startProgress(dir, ["One"], ["First"], plan());
    writeFileSync(progressPath(dir), JSON.stringify({ now: "x", goals: [{ id: "G1", text: "One", state: "doing" }], tasks: [{ id: "T1", text: "First", state: "done", who: "Codex" }, { id: "U1", text: "Added later" }] }));
    startProgress(dir, ["Other"], ["Other"], plan({ resume: true }), true);
    expect(readProgress(dir)).toMatchObject({ goals: [{ id: "G1", state: "doing" }], tasks: [{ id: "T1", state: "done", who: "Codex" }, { id: "U1", state: "todo" }] });
    expect(checkPlan(lastPlan(dir))).toEqual(plan({ resume: true }));
    // the same request adds nothing; a changed one is a goal of its own, because the list counts from now on
    startProgress(dir, [], [], plan({ resume: true, goal: "Another wish" }), true); startProgress(dir, [], [], plan({ resume: true, goal: "Another wish" }), true);
    expect(readProgress(dir)?.goals.map((g) => [g.id, g.state])).toEqual([["G1", "doing"], ["G2", "todo"]]);
    expect(readFileSync(join(dir, ".xray", "request-before.md"), "utf8").trim()).toBe(plan().goal); expect(readProgress(dir)!.goals[1]!.note).toMatch(/request-before\.md.*leave that out\.$/);
    const stuck = readProgress(dir)!; writeFileSync(progressPath(dir), JSON.stringify({ ...stuck, goals: stuck.goals.map((g) => g.id === "G2" ? { ...g, state: "blocked", note: "No account" } : g) }));
    startProgress(dir, [], [], plan({ resume: true, goal: "A third wish" }), true);
    expect(readProgress(dir)?.goals.map((g) => [g.id, g.state])).toEqual([["G1", "doing"], ["G2", "todo"]]); expect(readProgress(dir)!.goals[1]!.note).toMatch(/request-before/);
    expect(readFileSync(join(dir, ".xray", "request-before.md"), "utf8").trim()).toBe(plan().goal);
    startProgress(dir, [], [], plan({ resume: true }), true);
    expect(brief(plan({ resume: true }), none)).toMatch(/Do not start over/);
    writeFileSync(join(dir, ".xray", "build.json"), "{"); expect(lastPlan(dir)).toBeNull();
  });

  it("notices when an AI says its limit is used up, but not when a limit is only mentioned", () => {
    for (const yes of ["Claude usage limit reached. Your limit will reset at 3pm", "You\u2019ve hit your usage limit", "You've hit your 5-hour limit", "\x1b[31mQuota\x1b[0m exceeded for today"]) expect(SPENT.test(plainText(yes))).toBe(true);
    for (const no of [brief(plan(), none), "limit the title to 40 characters", "rate limiter reached the test"]) expect(SPENT.test(plainText(no))).toBe(false);
  });

  it("copes with whatever an AI writes", () => {
    expect(parseProgress('{"goals": [')).toBeNull();
    expect(parseProgress("[1]")).toBeNull();
    const p = parseProgress(JSON.stringify({ now: "Testing\u001b[2J", goals: ["Plain text", { id: "G1", text: "A", state: "finished" }, { id: "G1", text: "B", state: "done" }, { text: "" }, 7], tasks: { no: 1 } }))!;
    expect(p.now).toBe("Testing [2J");
    expect(p.goals.map((g) => [g.text, g.state])).toEqual([["Plain text", "todo"], ["A", "todo"], ["B", "done"]]);
    expect(new Set(p.goals.map((g) => g.id)).size).toBe(3);
    expect(p.tasks).toEqual([]);
  });

  it("replaces files that a project planted as links to something else", () => {
    const dir = join(top, "c"), victim = join(top, "victim.txt"); mkdirSync(join(dir, ".xray"), { recursive: true });
    writeFileSync(victim, "keep me");
    for (const name of [".gitignore", "progress.json", "progress.json.new"]) linkSync(victim, join(dir, ".xray", name));
    startProgress(dir, ["One"]);
    expect(readFileSync(victim, "utf8")).toBe("keep me");
    expect(readProgress(dir)?.goals).toHaveLength(1);
  });

  it("does not follow a linked folder", () => {
    const dir = join(top, "b"), other = join(top, "other"); mkdirSync(dir); mkdirSync(other);
    symlinkSync(other, join(dir, ".xray"), "junction");
    expect(() => startProgress(dir, [])).toThrow(/link/);
    writeFileSync(join(other, "progress.json"), '{"now":"x"}');
    expect(readProgress(dir)).toBeNull();
    expect(progressPath(dir)).toContain(".xray");
  });
});

describe("updates", () => {
  it("accepts only an installer signed for that version", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519"), file = Buffer.from("installer"), key = publicKey.export({ type: "spki", format: "der" }).toString("base64");
    const sig = sign(null, Buffer.from(`x-ray update\n1.2.3\n${createHash("sha256").update(file).digest("hex")}`), privateKey).toString("base64");
    expect(isOurs(file, "1.2.3", sig, key)).toBe(true);
    expect(isOurs(file, "1.2.4", sig, key)).toBe(false);
    expect(isOurs(Buffer.from("other"), "1.2.3", sig, key)).toBe(false);
    expect(isOurs(file, "1.2.3", sig)).toBe(false); // signed by someone else
    expect(isOurs(file, "1.2.3", "Not Found")).toBe(false);
  });
});

describe("finding programs and agents", () => {
  it.skipIf(process.platform !== "win32")("prefers a real program, and runs npm's scripts through node instead of a shell", () => {
    const one = join(top, "npm"), two = join(top, "bin"); mkdirSync(join(one, "node_modules", "c"), { recursive: true }); mkdirSync(two);
    writeFileSync(join(one, "codex.cmd"), '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\c\\cli.js" %*\r\n'); writeFileSync(join(one, "node_modules", "c", "cli.js"), "");
    expect(findProgram("codex", one)).toBeNull();
    writeFileSync(join(two, "node.exe"), "");
    expect(findProgram("codex", `${one};${two}`)).toEqual({ file: join(two, "node.exe"), before: [join(one, "node_modules", "c", "cli.js")] });
    writeFileSync(join(two, "codex.exe"), "");
    expect(findProgram("codex", `${two};${one}`)).toEqual({ file: join(two, "codex.exe"), before: [] });
    expect(findProgram("codex", `.;bin;\\\\server\\share;${one};${two}`)?.before).toHaveLength(1); // PATH order counts, and only full local folders
  });

  it("lists each agent once, with everything it started", () => {
    const list = agentsIn([[1, 0, "explorer.exe", 1, 5, 0], [10, 1, "claude.exe", 10, 100, 0], [11, 10, "node.exe", 11, 20, 0], [12, 11, "codex.exe", 12, 30, 1], [13, 10, "claude.exe", 13, 40, 0], [14, 12, "codex.exe", 5, 7, 0]]);
    expect(list.map((a) => [a.provider, a.pid, a.parts, a.mem, a.paused])).toEqual([["codex", 12, 1, 30, true], ["claude-code", 10, 4, 190, false], ["codex", 14, 1, 7, false]]);
  });
});


describe("OpenCode, and helpers chosen by the lead", () => {
  const parts = { claudeSettings: null, codexWrapper: null, programs: { opencode: ["C:/x/opencode.exe"] }, browser: "C:/h/hutch.exe" };
  it("leads with its model and servers in a variable, never in the command", () => {
    const { program, args, env } = leadCommand(plan({ lead: { agent: "opencode", model: "openrouter/deepseek/deepseek-v4.1", effort: "" }, auto: true, browser: true }), parts);
    const config = JSON.parse(env!.OPENCODE_CONFIG_CONTENT);
    expect([program, args.slice(0, 3)]).toEqual(["opencode", ["--standalone", "--auto", "--prompt"]]);
    expect(config.model).toBe("openrouter/deepseek/deepseek-v4.1");
    expect(config.mcp.hutch).toMatchObject({ type: "local", command: ["C:/h/hutch.exe"], enabled: true });
    expect(config.permission).toBeUndefined();
  });
  it("asks before it changes anything when the person wants that", () => {
    const { args, env } = leadCommand(plan({ lead: { agent: "opencode", model: "", effort: "" }, freedom: "ask" }), parts);
    expect(args).not.toContain("--auto");
    expect(JSON.parse(env!.OPENCODE_CONFIG_CONTENT)).toMatchObject({ permission: { edit: "ask", bash: "ask" } });
  });
  it("works as a helper, and the lead decides how many it needs", () => {
    const text = brief(plan({ autoTeam: true, auto: true, workers: [{ agent: "opencode", model: "opencode/deepseek-v4.1-flash-free", job: "any" }] }), parts);
    expect(text).toContain('"C:/x/opencode.exe" run --standalone --auto --model opencode/deepseek-v4.1-flash-free "<task>"');
    expect(text).toMatch(/leaves the team to you/);
    expect(brief(plan(), parts)).not.toMatch(/leaves the team to you/);
  });
});

describe("tasks for a certain model", () => {
  const codex = { task: "Pick a font", agent: "codex" as const, model: "gpt-6.3-astra" };
  it("keeps only tasks that are listed and models of the team, and tells the lead", () => {
    const p = checkPlan(plan({ owners: [codex, { ...codex, task: "Gone" }, { task: "Pick a font", agent: "opencode", model: "x/y" }] }));
    expect(p.owners).toEqual([codex]);
    expect(brief(p, { ...none })).toContain("T1. Pick a font [the person gave this to Codex (gpt-6.3-astra)]");
    expect(() => checkPlan(plan({ owners: [{ ...codex, model: "a b" }] }))).toThrow();
    expect(checkPlan(plan())).not.toHaveProperty("owners");
  });
  it("writes the owner into the progress file, at the start and later", () => {
    const dir = mkdtempSync(join(top, "own-")), p = checkPlan(plan({ owners: [codex] }));
    expect(startProgress(dir, p.goals, p.tasks, p).tasks[0].who).toBe("Codex (gpt-6.3-astra)");
    expect(editItem(dir, "task", "T1", { who: "Antigravity (usual model)" })?.tasks[0]).toMatchObject({ who: "Antigravity (usual model)", state: "todo" });
    expect(editItem(dir, "task", "T9", { who: "x" })).toBeNull();
  });
  it("gives a running lead the commands of its new helpers and of nobody else", () => {
    const note = teamNote(checkPlan(plan({ workers: [{ agent: "opencode", model: "opencode/a-free", job: "any" }] })), { ...none });
    expect(note).toContain("--model opencode/a-free"); expect(note).not.toMatch(/codex|agy/);
    expect(teamNote(checkPlan(plan({ workers: [] })), { ...none })).toContain("Nobody");
  });
});

it("keeps working while X-RAY asks for missing accounts", () => {
  const text = brief(plan({ outside: true }), { ...none, accounts: ["GitHub: Alice"], missing: ["vercel", "supabase"] });
  expect(text).toContain("GitHub: Alice");
  expect(text).toContain("No account yet for Vercel, Supabase");
  expect(text).toContain("Do all other work. Do not push or deploy with these services. Do not ask in the terminal. X-RAY asks the person.");
});

it("defers account hand-over at secret prompts, not old output", () => {
  expect(privatePrompt("Password for user: ")).toBe(true);
  expect(privatePrompt("Enter your verification code\n> ")).toBe(true);
  expect(privatePrompt("Enter your password:\nSigned in\nWorking\nTests passed")).toBe(false);
});
