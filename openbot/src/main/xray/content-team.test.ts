import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentModelOption } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { type ContentSpec, createContentTeam, latestOpus } from "./content-team";

const option = (id: string, provider = "claude") => ({ id, provider, defaultReasoningEffort: "high" }) as AgentModelOption;
const specs: ContentSpec[] = [
  { role: "maker", name: "Video Maker", title: "t", description: "d", routine: null },
  { role: "poster", name: "Poster", title: "t", description: "d", routine: { name: "Post", instruction: "Post", time: "15:50" } },
  { role: "checker", name: "Content Checker", title: "t", description: "d", routine: { name: "Look", instruction: "Look", time: "20:30" } },
];

function setup(folder = mkdtempSync(join(tmpdir(), "content-team-"))) {
  let made = 0;
  const agents: any[] = [];
  const routines: any[] = [];
  const sent: any[] = [];
  const pins: any[] = [];
  const models = [option("claude-opus-5-5"), option("claude-sonnet-5-6")];
  let failRoutine = false;
  const service: any = {
    listAgents: () => agents,
    listModels: () => models,
    listRoutines: (id: string) => routines.filter((routine) => routine.agentId === id),
    getRuntimeSnapshot: () => ({ activeTurns: agents.slice(0, 1).map((agent) => ({ agentId: agent.id })) }),
    createAgentProfile: (input: any) => Effect.sync(() => { const agent = { ...input, id: `a${++made}` }; agents.push(agent); return agent; }),
    updateAgent: ({ agentId, ...rest }: any) => Effect.sync(() => Object.assign(agents.find((agent) => agent.id === agentId), rest)),
    createRoutine: (input: any) => { if (failRoutine) throw new Error("no"); const routine = { ...input, id: `r${routines.length + 1}`, trigger: { nextRunAt: "2026-12-28T10:20:00.000Z" } }; routines.push(routine); return routine; },
    updateRoutine: ({ routineId, active }: any) => Object.assign(routines.find((routine) => routine.id === routineId), { active }),
    testRoutine: (input: any) => Effect.sync(() => sent.push(input)),
    sendMessage: (input: any) => Effect.sync(() => sent.push(input)),
  };
  const team = createContentTeam({
    folder,
    service,
    sender: () => undefined,
    sidebarPins: { snapshot: () => ({ items: pins }), set: (_key: string, items: any) => Effect.sync(() => { pins.splice(0, pins.length, ...items); }) } as any,
  });
  return { folder, team, agents, routines, sent, pins, models, fail: (value: boolean) => { failRoutine = value; } };
}

describe("content team", () => {
  it("takes the newest Opus", () => {
    expect(latestOpus([]).id).toBe("claude-opus-5-6");
    expect(latestOpus([option("claude-opus-5-5"), option("claude-opus-5")]).id).toBe("claude-opus-5-6");
    expect(latestOpus([option("claude-opus-5-6")]).defaultReasoningEffort).toBe("high");
    expect(latestOpus([option("claude-opus-6"), option("claude-opus-5-6"), option("claude-opus-9", "opencode")]).id).toBe("claude-opus-6");
  });
  it("makes one team, also when it is asked twice at the same time", async () => {
    const s = setup();
    expect((await s.team.ask("C:/p", specs, { what: "state" })).every((bot) => bot.id === "")).toBe(true);
    const [, bots] = await Promise.all([s.team.ask("C:/p", specs, { what: "make" }), s.team.ask("C:/p", specs, { what: "make" })]);
    expect(s.agents).toHaveLength(3);
    expect(s.agents.every((agent) => agent.model === "claude-opus-5-6" && agent.provider === "claude")).toBe(true);
    expect(s.routines).toHaveLength(2);
    expect(s.routines[0]).toMatchObject({ active: true, schedule: { kind: "daily", time: "15:50" }, missedPolicy: "run-once" });
    expect(s.pins).toHaveLength(3);
    expect(bots.map((bot) => [bot.role, bot.working, bot.on])).toEqual([["maker", true, null], ["poster", false, true], ["checker", false, true]]);
    expect((await setup(s.folder).team.ask("C:/p", specs, { what: "state" }))[0]?.id).toBe(""); // its agents were deleted
  });
  it("goes on where a try failed, and brings back only a deleted one", async () => {
    const s = setup();
    s.fail(true);
    await expect(s.team.ask("C:/p", specs, { what: "make" })).rejects.toThrow("no");
    expect(s.agents).toHaveLength(2);
    s.fail(false);
    await s.team.ask("C:/p", specs, { what: "make" });
    expect(s.agents).toHaveLength(3);
    s.agents.splice(0, 1);
    await s.team.ask("C:/p", specs, { what: "make" });
    expect(s.agents).toHaveLength(3);
    expect(s.routines).toHaveLength(2);
  });
  it("follows a newer Opus, but not over a model that the person chose", async () => {
    const s = setup();
    await s.team.ask("C:/p", specs, { what: "make" });
    s.agents[1].model = "claude-sonnet-5-6";
    s.models.push(option("claude-opus-6"));
    await s.team.ask("C:/p", specs, { what: "state" });
    expect(s.agents.map((agent) => agent.model)).toEqual(["claude-opus-6", "claude-sonnet-5-6", "claude-opus-6"]);
  });
  it("switches the daily work, starts it, and hands on a wish", async () => {
    const s = setup();
    await expect(s.team.ask("C:/p", specs, { what: "say", role: "maker", text: "x" })).rejects.toThrow("does not exist");
    await s.team.ask("C:/p", specs, { what: "make" });
    expect((await s.team.ask("C:/p", specs, { what: "off" }))[1]).toMatchObject({ on: false, next: "" });
    await s.team.ask("C:/p", specs, { what: "say", role: "maker", text: "A film" });
    await s.team.ask("C:/p", specs, { what: "run", role: "checker" });
    expect(s.sent).toMatchObject([{ agentId: "a1", text: "A film" }, { agentId: "a3", routineId: "r2" }]);
    await expect(s.team.ask("C:/p", specs, { what: "run", role: "maker" })).rejects.toThrow("no daily work");
  });
  it("does not make a second team when its list cannot be read", async () => {
    const s = setup();
    writeFileSync(join(s.folder, "xray-content-team-v1.json"), "{");
    await expect(s.team.ask("C:/p", specs, { what: "make" })).rejects.toThrow();
    writeFileSync(join(s.folder, "xray-content-team-v1.json"), JSON.stringify({ "c:/p": { poster: { model: "x" } } }));
    await expect(s.team.ask("C:/p", specs, { what: "make" })).rejects.toThrow("damaged");
    expect(s.agents).toHaveLength(0);
  });
  it("finds its agents and routines again when the app ended before it wrote them down", async () => {
    const s = setup();
    await s.team.ask("C:/p", specs, { what: "make" });
    writeFileSync(join(s.folder, "xray-content-team-v1.json"), "{}");
    const bots = await s.team.ask("C:/p", specs, { what: "make" });
    expect([s.agents.length, s.routines.length]).toEqual([3, 2]);
    expect(bots.map((bot) => bot.id)).toEqual(["a1", "a2", "a3"]);
    await s.team.ask("C:/other", specs.map((spec) => ({ ...spec, description: "other" })), { what: "make" });
    expect(s.agents).toHaveLength(6);
  });
});
