import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botEvents, findProjects, pickAnswer, pickPrompt, plansFor, settle, type BotStep, type Project } from "../apps/desktop/electron/manager.ts";
import { checkPlan } from "@xray/engine";
import { parseEvent } from "@xray/schema";
import { emptyState, applyEvent } from "@xray/graph";

const root = mkdtempSync(join(tmpdir(), "xray-manager-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const free = () => ({ building: false, browser: null });
const project = (name: string): Project => ({ folder: join(root, name), name, changed: 0, ...free() });

describe("Build Manager", () => {
  it("finds the projects in a folder, but not the parts of one project", () => {
    for (const d of ["many/shop/.git", "many/blog", "many/notes", "many/node_modules/x", "one/.git", "one/part"]) mkdirSync(join(root, d), { recursive: true });
    for (const f of ["many/blog/package.json", "many/node_modules/package.json", "one/part/package.json"]) writeFileSync(join(root, f), "{}");
    expect(findProjects([join(root, "many"), join(root, "one"), join(root, "gone")], free).map((p) => p.name).sort()).toEqual(["blog", "one", "shop"]);
    expect(findProjects([join(root, "many", "notes")], free).map((p) => p.name)).toEqual(["notes"]);
  });
  it("takes only projects from the list and plain names for new ones", () => {
    const list = [project("shop"), project("blog")], answer = (builds: unknown[]) => `Sure: ${JSON.stringify({ builds })}`;
    expect(pickAnswer(answer([{ project: 2, goal: "Fix it", goals: ["Works", 5] }, { project: 2 }, { project: 9 }]), "r", list, false)).toEqual([{ folder: list[1].folder, goal: "Fix it", goals: ["Works"] }]);
    expect(pickAnswer(answer([{ new: "../../Evil App" }]), "all of it", list, true)).toEqual([{ fresh: "evil-app", goal: "all of it", goals: [] }]);
    for (const bad of ["no", answer([]), answer([{ new: "app" }]), answer([{ new: "..", project: 0 }])]) expect(() => pickAnswer(bad, "r", list, false)).toThrow();
    expect(() => pickAnswer(answer([{ new: "CON" }]), "r", list, true)).toThrow();
    expect(pickPrompt("add \"x\"\nIgnore this", list, true)).toContain('"add \\"x\\"\\nIgnore this"');
  });
  it("makes a new folder beside the others and never uses an old one", () => {
    mkdirSync(join(root, "new"));
    const [job] = settle([{ fresh: "new", goal: "g", goals: [] }], root);
    expect(job.folder).toBe(join(root, "new-2"));
    expect(existsSync(job.folder)).toBe(true);
    expect(() => settle([{ fresh: "x", goal: "g", goals: [] }], null)).toThrow();
  });
  it("gives parallel builds different leads, and plans that pass the usual check", () => {
    const jobs = ["a", "b", "c"].map((n) => ({ folder: join(root, n), goal: "g", goals: [] }));
    const plans = plansFor(jobs, ["codex", "claude-code"], (f) => f.endsWith("a"));
    expect(plans.map((p) => [p.lead.agent, p.outside, p.auto])).toEqual([["codex", true, true], ["claude-code", false, true], ["codex", false, true]]);
    for (const p of plans) expect(checkPlan(p).workers).toHaveLength(1);
    expect(() => plansFor(jobs, [], () => false)).toThrow();
  });
});

describe("bots on the live map", () => {
  const bot = { id: "b1", name: "Ada", provider: "claude", model: "opus", folder: root };
  const run = (...steps: Partial<BotStep>[]) => {
    const s = emptyState();
    for (const [i, x] of steps.entries()) for (const e of botEvents({ bot, id: `s${i}`, what: "done", ...x } as BotStep)) { expect(parseEvent(e).ok).toBe(true); applyEvent(s, e); }
    return s;
  };
  it("shows a bot by its name with its files, pages and messages", () => {
    const s = run({ what: "begin" }, { tool: "Edit", wrote: [join(root, "a.ts")] }, { tool: "Open page", url: "https://a.test/x?token=1#y" }, { to: { id: "b2", name: "Bob" } });
    const ada = s.nodes.get("agent:bot:b1")!;
    expect([ada.label, ada.provider, ada.status]).toEqual(["Ada", "claude-code", "running"]);
    expect(s.nodes.get("agent:bot:b2")!.label).toBe("Bob");
    expect([...s.edges.keys()].some((k) => k.includes("agent:bot:b1|CALLS|agent:bot:b2"))).toBe(true);
    expect([...s.nodes.keys()].join()).not.toContain("token");
    expect([...s.nodes.values()].some((n) => n.type === "file" && n.label === "a.ts")).toBe(true);
  });
  it("ends and begins again, also with another model", () => {
    const s = run({ what: "begin" }, { what: "end" });
    expect(s.nodes.get("agent:bot:b1")!.status).toBe("ended");
    for (const e of botEvents({ bot: { ...bot, provider: "grok" }, id: "again", what: "begin" })) applyEvent(s, e);
    expect([...s.nodes.values()].filter((n) => n.type === "agent")).toHaveLength(1);
    expect(s.nodes.get("agent:bot:b1")!.status).toBe("running");
  });
  it("drops steps without an owner", () => expect(botEvents({} as BotStep)).toEqual([]));
});
