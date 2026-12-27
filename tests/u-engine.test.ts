import { afterEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkPlan, editItem, leadCommand, moveItem, readProgress, removeItem, sortItems, startProgress, type ItemState } from "@xray/engine";
import { LimitWatch } from "../apps/desktop/electron/limits.ts";
import { askClaude, trustKeys, yesModeReply } from "../apps/desktop/electron/terminals.ts";
import { lanAddress } from "../apps/desktop/electron/remote.ts";

vi.mock("@xray/engine", async (original) => ({ ...await original<typeof import("@xray/engine")>(), readUsage: async () => ({ codexLimits: [] }) }));
vi.mock("../apps/desktop/electron/terminals.ts", async (original) => ({ ...await original<typeof import("../apps/desktop/electron/terminals.ts")>(), askClaude: vi.fn(), antigravityLimits: async () => [] }));
afterEach(() => { vi.useRealTimers(); });

it("checks every five seconds and waits for unfinished checks", async () => {
  vi.useFakeTimers();
  let finish!: (s: string) => void;
  const ask = vi.mocked(askClaude).mockResolvedValue("").mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const watch = new LimitWatch(() => {}, () => true);
  watch.want();
  await vi.advanceTimersByTimeAsync(10000);
  expect(ask).toHaveBeenCalledTimes(1);
  finish("");
  await vi.advanceTimersByTimeAsync(4000);
  watch.want();
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6000);
  expect(ask).toHaveBeenCalledTimes(3);
  watch.stop();
});

it("sorts stably by state", () => {
  const states: ItemState[] = ["done", "todo", "blocked", "doing", "todo", "doing"];
  expect(sortItems(states.map((state, i) => ({ state, id: String(i), text: "item", who: "", note: "" }))).map(x => x.id)).toEqual(["3", "5", "1", "4", "2", "0"]);
});

it("edits, moves both ways and refuses linked metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "xray-items-")), alias = join(root, "alias");
  try {
    startProgress(root, ["one", "two"], ["three"]);
    expect(editItem(root, "goal", "G2", { text: "changed", state: "doing" })?.goals[0]).toMatchObject({ id: "G2", text: "changed" });
    expect(moveItem(root, "goal", "G2")?.tasks.map(x => x.id)).toEqual(["T2", "T1"]);
    expect(moveItem(root, "task", "T1")?.goals.map(x => x.id)).toEqual(["G1", "G2"]);
    expect(removeItem(root, "goal", "G9")).toBeNull();
    expect(removeItem(root, "goal", "G2")?.goals.map(x => x.id)).toEqual(["G1"]);
    expect(readProgress(root)?.goals.map(x => x.id)).toEqual(["G1"]);
    const before = readProgress(root);
    mkdirSync(alias);
    symlinkSync(join(root, ".xray"), join(alias, ".xray"), "junction");
    expect(moveItem(alias, "goal", "G1")).toBeNull();
    expect(editItem(alias, "goal", "G1", { state: "done" })).toBeNull();
    expect(readProgress(root)).toEqual(before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("requires explicit full permissions for each lead", () => {
  for (const [agent, flag] of [["claude-code", "--dangerously-skip-permissions"], ["codex", "--dangerously-bypass-approvals-and-sandbox"], ["antigravity", "--mode"]]) {
    const plan = checkPlan({ folder: ".", goal: "build", lead: { agent, model: "", effort: "" }, workers: [], freedom: "ask", atOnce: 1 });
    expect(plan).toMatchObject({ yesMode: false, fullPermissions: false });
    expect(() => checkPlan({ ...plan, fullPermissions: "true" })).toThrow();
    const parts = { programs: {}, claudeSettings: null, codexWrapper: null };
    expect(leadCommand(plan, parts).args).not.toContain(flag);
    const args = leadCommand({ ...plan, fullPermissions: true }, parts).args;
    expect(args).toContain(flag);
    if (agent === "antigravity") expect(args[args.indexOf(flag) + 1]).toBe("auto");
  }
});

it("only confirms ordinary prompts at the end of safe output", () => {
  for (const text of ["Trust this folder?", "Press Enter", "Go. The plan is fine"]) expect(yesModeReply(text)).toBe("\r");
  for (const text of ["[y/N]", "(y/n)", "Do you want to proceed?"]) expect(yesModeReply(text)).toBe("y\r");
  for (const word of ["password", "passphrase", "OTP", "2fa", "verification code", "CAPTCHA", "sign in", "login", "API key", "token", "sudo", "delete", "force-push"]) expect(yesModeReply(word + "\nProceed? [y/N]")).toBeNull();
  expect(yesModeReply("[y/N] finished")).toBeNull();
});

it("prefers Wi-Fi over virtual adapters", () => {
  const ip = (address: string) => [{ address, family: "IPv4" as const, internal: false, cidr: null, mac: "", netmask: "" }];
  expect(lanAddress({ docker0: ip("172.17.0.1"), "vEthernet (WSL)": ip("172.20.1.1"), VirtualBox: ip("192.168.56.1"), "Wi-Fi": ip("192.168.1.4") })).toBe("192.168.1.4");
});

it("answers the folder question on the right line, and nothing else", () => {
  const claude = "\x1b[1mTrust this folder?\x1b[m\x1b[5;1H C:\\x\x1b[9;1H \x1b[38;2;1;1;1m\u276f No, exit\x1b[m\r\n   Yes, I trust this folder\x1b[12;1H enter to confirm";
  const agy = "Do you trust the contents of this project?\x1b[K\r\n\x1b[94m\r\n> Yes, I trust this folder\x1b[K\r\n  No, exit\x1b[K\r\n enter Confirm";
  const codex = "\x1b[5;3HTrust\x1b[1Cthis\x1b[1Cfolder?\x1b[1CCodex can\x1b[1Cread files.\x1b[8;2H\x1b[K\x1b[7m\r\n\u203a 1. Trust and continue   \x1b[27m\x1b[10;3H2.\x1b[1CBack\x1b[1Cto\x1b[1CAgent\x1b[1CCommand\x1b[1CCenter\x1b[K\x1b[11;2H\x1b[K\x1b[12;3Henter\x1b[22m continue";
  expect([claude, agy, codex].map(trustKeys)).toEqual([["\x1b[B", "\r"], ["\r"], ["\r"]]);
  for (const other of ["Trust this folder?", "Yes, I trust this folder", claude.replace("\u276f", " "), "Trust this folder?\n> Yes, delete it\n  No, exit", "Trust this folder?\n> No, I don't trust this folder\n  Yes, I trust this folder", "Trust this folder?\n> No, exit\n  Yes, for all folders\n  Yes, I trust this folder"]) expect(trustKeys(other)).toBeNull();
});

it("asks less often for a build that nobody watches, until a limit is close", async () => {
  vi.useFakeTimers();
  const usage = (n: number) => `Current session: ${n}% used`, ask = vi.mocked(askClaude); ask.mockReset(); ask.mockResolvedValue(usage(10));
  const watch = new LimitWatch(() => {}, () => true);
  await vi.advanceTimersByTimeAsync(5000); expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15000); expect(ask).toHaveBeenCalledTimes(1);
  ask.mockResolvedValue(usage(85)); await vi.advanceTimersByTimeAsync(5000); expect(ask).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(10000); expect(ask).toHaveBeenCalledTimes(4);
  watch.stop();
});
