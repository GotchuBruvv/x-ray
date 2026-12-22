import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString } from "./ipc-bounded-values";
import { isDynamicRecord } from "./runtime-values";

/** X-RAY: one prompt, or a whole script, becomes several bots and the channel they share. */
export const TEAM_SIZE_LIMIT = 8;

export interface AgentTeamMember {
  name: string;
  title: string;
  description: string;
}

export interface AgentTeamDraft {
  channel: string;
  instructions: string;
  members: AgentTeamMember[];
}

export interface GenerateAgentTeamInput {
  prompt: string;
}

export function parseGenerateAgentTeam(value: unknown): GenerateAgentTeamInput {
  if (!isDynamicRecord(value) || !isBoundedString(value.prompt, INPUT_LIMITS.messageText) || !value.prompt.trim())
    throw new Error("Describe the team first.");
  return { prompt: value.prompt.trim() };
}

/** Reads what the model or the main process answered. Names that are used already, or twice, get a number. */
export function decodeAgentTeam(value: unknown, taken: readonly string[] = []): AgentTeamDraft {
  if (!isDynamicRecord(value) || !Array.isArray(value.members)) throw new Error("The AI did not answer with a team.");
  const used = new Set(taken.map((name) => name.toLowerCase()));
  const members: AgentTeamMember[] = [];
  for (const member of value.members.slice(0, TEAM_SIZE_LIMIT)) {
    if (!isDynamicRecord(member)) continue;
    const wanted = text(member.name, INPUT_LIMITS.agentName - 3);
    const description = text(member.description, INPUT_LIMITS.agentDescription);
    if (!wanted || !description) continue;
    let name = wanted;
    for (let number = 2; used.has(name.toLowerCase()); number += 1) name = `${wanted} ${number}`;
    used.add(name.toLowerCase());
    members.push({ name, title: text(member.title, INPUT_LIMITS.agentTitle), description });
  }
  if (members.length === 0) throw new Error("The AI did not name any bots. Say more about the team and try again.");
  return {
    channel: text(value.channel, INPUT_LIMITS.agentName) || "Team",
    instructions: text(value.instructions, INPUT_LIMITS.agentDescription),
    members,
  };
}

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit).trim() : "";
}
