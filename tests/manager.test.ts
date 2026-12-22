import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botEvents, botForPhone, findProjects, pickAnswer, pickPrompt, plansFor, settle, type BotStep, type Project } from "../apps/desktop/electron/manager.ts";
import { checkPlan } from "@xray/engine";
import { Ingestor } from "@xray/engine";
import { parseEvent } from "@xray/schema";
import { emptyState, applyEvent, buildLanes } from "@xray/graph";

const root = mkdtempSync(join(tmpdir(), "xray-manager-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const free = () => ({ building: false, browser: null });
const project = (name: string): Project => ({ folder: join(root, name), name, changed: 0, ...free() });

describe("Build Manager", () => {
  it("finds the projects in a folder, but not the parts of one project", async () => {
    for (const d of ["many/shop/.git", "many/blog", "many/notes", "many/node_modules/x", "one/.git", "one/part"]) mkdirSync(join(root, d), { recursive: true });
    for (const f of ["many/blog/package.json", "many/node_modules/package.json", "one/part/package.json"]) writeFileSync(join(root, f), "{}");
    expect((await findProjects([join(root, "many"), join(root, "one"), join(root, "gone")])).map((p) => p.name).sort()).toEqual(["blog", "one", "shop"]);
    expect((await findProjects([join(root, "many", "notes")])).map((p) => p.name)).toEqual(["notes"]);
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
    const made: string[] = [];
    const [job] = settle([{ fresh: "new", goal: "g", goals: [] }], root, (f) => made.push(f));
    expect(made).toEqual([job.folder]);
    expect(job.folder).toBe(join(root, "new-2"));
    expect(existsSync(job.folder)).toBe(true);
    expect(() => settle([{ fresh: "x", goal: "g", goals: [] }], null, () => {})).toThrow();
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
  const look = { shape: "poulpe", color: "#12aBcD", expression: "heureux", phase: 0.4 };
  it("keeps the bot picture, name and app on the node and lane", () => {
    const events = botEvents({ what: "begin", id: "turn", bot: { ...bot, look } });
    const node = run({ to: { id: bot.id, name: bot.name }, bot: { ...bot, id: "other" } }, { what: "begin", bot: { ...bot, look } }).nodes.get("agent:bot:b1");
    const expected = { label: "Ada", provider: "claude-code", look };
    expect(node).toMatchObject({ ...expected, model: "opus" });
    expect(buildLanes(events)[0]).toMatchObject(expected);
  });
  it("shows the recipient before its first turn", () => {
    const to = { id: "b2", name: "Bob", provider: "codex", model: "small", look };
    expect(run({ to }).nodes.get("agent:bot:b2")).toMatchObject({
      label: "Bob", provider: "codex", model: "small", status: "idle", look,
    });
  });
  it("uses the same id-based fallback for missing and invalid pictures", () => {
    const picture = (value?: unknown) => run({ what: "begin", bot: { ...bot, look: value } }).nodes.get("agent:bot:b1")!.look;
    const fallback = picture();
    expect(fallback?.color).toMatch(/^#[0-9a-f]{6}$/i);
    for (const bad of [{ shape: "constructor" }, { color: "url(x)" }, { phase: Infinity }, { expression: "a".repeat(33) }]) {
      expect(picture({ ...look, ...bad })).toEqual(fallback);
    }
    expect(run({ to: { id: "b2", name: "Bob" } }).nodes.get("agent:bot:b2")!.look).not.toEqual(fallback);
  });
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
  it("lets only the bot's own step name its folder", () => {
    const own = join(root, "bot-home"), ingest = new Ingestor({ roots: [join(root, "many")] });
    mkdirSync(own, { recursive: true });
    const [event] = botEvents({ bot, id: "f", what: "done", wrote: [join(own, "a.md")] }).filter((e) => e.resource.type === "file");
    expect(ingest.push(event)).toBe(false);
    expect(ingest.push(event, [own])).toBe(true);
    expect(ingest.push({ ...event, source_event_id: "other" })).toBe(false);
  });
  it("tells a phone no folder, page or search word", () => {
    const all = botEvents({ bot, id: "p", what: "done", tool: "Terminal", detail: "cat C:/secret/plan", wrote: [join(root, "x", "a.ts")], url: "https://a.test/reset/abc123", query: "my illness" }).map(botForPhone);
    const text = JSON.stringify(all);
    expect(text).toContain("a.ts");
    expect(text).toContain("https://a.test");
    for (const no of ["xray-manager-", "abc123", "illness", "secret"]) expect(text).not.toContain(no);
    for (const e of all) expect(parseEvent(e).ok).toBe(true);
  });
  it("drops steps without an owner", () => expect(botEvents({} as BotStep)).toEqual([]));
});

describe("bots on the Agents map", () => {
  const step = (over: Partial<BotStep> = {}): BotStep => ({ bot: { id: "b1", name: "Ada", provider: "claude", model: "opus", folder: null }, id: "s1", what: "step", tool: "Read files", ...over });
  const look = { shape: "carre", color: "#112233", expression: "attentif", phase: 0.5 };
  const run = (steps: BotStep[]) => { const s = emptyState(); for (const x of steps) for (const e of botEvents(x)) applyEvent(s, e as Parameters<typeof applyEvent>[1]); return s; };
  it("never lets an unchecked look through to the drawing", () => {
    const s = emptyState();
    for (const e of botEvents(step())) applyEvent(s, { ...e, links: { ...e.links, bot_look: { shape: "constructor", color: 5, expression: "", phase: NaN } } } as never);
    expect(s.nodes.get("agent:bot:b1")?.look?.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(s.nodes.get("agent:bot:b1")?.look?.shape).not.toBe("constructor");
  });
  it("gives bots of older recordings a look, also without a name", () => {
    const s = emptyState();
    for (const e of botEvents(step())) applyEvent(s, { ...e, links: {} } as never);
    expect(s.nodes.get("agent:bot:b1")?.look).toBeTruthy();
  });
  it("learns the look of a bot that got a message before it was known", () => {
    const to = (id: string, extra: object) => step({ id, to: { id: "b2", name: "Bob", ...extra } });
    expect(run([to("m1", {}), to("m2", { look, provider: "claude", model: "opus" })]).nodes.get("agent:bot:b2")).toMatchObject({ look, provider: "claude-code", model: "opus" });
  });
});
