import { bloubAvatarProfile } from "@openbot/brand/bloub-avatar";
import type { AgentSummary } from "@openbot/contracts/ipc";

const phase = (seed: string) => {
  let sum = 0;
  for (const letter of seed) sum = (sum * 31 + letter.charCodeAt(0)) % 997;
  return sum / 997;
};

export function botLook(agent: Pick<AgentSummary, "id" | "avatarSeed" | "avatarHue" | "avatarColor">) {
  const seed = agent.avatarSeed || agent.id;
  const { shape, color, expression } = bloubAvatarProfile(seed, agent.avatarHue, agent.avatarColor ?? null);
  return { shape, color, expression, phase: phase(seed) };
}
