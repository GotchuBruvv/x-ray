import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import { screenShortcut } from "../../global-shortcut-preference";
import { screenAskPort } from "./screen-ask-port";

export const screenAskAvailable = screenShortcut.available;

/** The agents that can be asked about the screen: not the hidden ones, except the one that is open and not paused. */
export function screenAskAgents<Agent extends { id: string }>(
  agents: readonly Agent[],
  current: string | undefined,
  hidden: ReadonlySet<string>,
  paused: ReadonlySet<string>,
): Agent[] {
  return agents
    .filter((agent) => !hidden.has(agent.id) || (agent.id === current && !paused.has(agent.id)))
    .slice(0, INPUT_LIMITS.hostAgents);
}

export function openScreenAsk(serverId: string, agentId: string): void {
  void screenAskPort()
    .screenAsk.open({ serverId, agentId })
    .catch(() => undefined);
}

export function screenAskForChat(serverId: string | undefined, agentId: string | undefined) {
  if (!serverId || !agentId || !screenShortcut.available()) return;
  return () => openScreenAsk(serverId, agentId);
}
