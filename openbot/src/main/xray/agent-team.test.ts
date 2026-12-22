import { decodeAgentTeam, parseGenerateAgentTeam, TEAM_SIZE_LIMIT } from "@openbot/contracts/ipc-agent-team";
import { expect, it } from "vitest";

const member = (name: string) => ({ name, title: "Job", description: "Does the job." });

it("gives every bot a name of its own, also when an agent has it already", () => {
  const team = decodeAgentTeam({ channel: "Studio", members: [member("Ada"), member("ada"), member("Max")] }, ["Max"]);
  expect(team.members.map((bot) => bot.name)).toEqual(["Ada", "ada 2", "Max 2"]);
  expect(team.instructions).toBe("");
});

it("leaves out what is no bot and keeps the team small", () => {
  const many = Array.from({ length: 20 }, (_item, index) => member(`Bot ${index}`));
  expect(decodeAgentTeam({ members: many }).members).toHaveLength(TEAM_SIZE_LIMIT);
  expect(decodeAgentTeam({ members: [null, { name: "Ada" }, member("Max")] }).members).toHaveLength(1);
  expect(() => decodeAgentTeam({ members: [] })).toThrow();
  expect(() => decodeAgentTeam("no team")).toThrow();
});

it("asks for a prompt", () => {
  expect(parseGenerateAgentTeam({ prompt: "  a team " })).toEqual({ prompt: "a team" });
  expect(() => parseGenerateAgentTeam({ prompt: " " })).toThrow();
});
