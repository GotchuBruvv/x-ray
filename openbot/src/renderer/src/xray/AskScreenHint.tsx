import { Button } from "@openbot/ui";
import { TalkKeyCaps } from "@openbot/ui/features/conversation/TalkKeyCaps";
import { resolveShortcut } from "@openbot/ui/features/settings/keyboard-shortcuts";
import { Show } from "solid-js";
import { useAgents } from "../features/agents/agents-context";
import { openScreenAsk, screenAskAgents } from "../features/screen-ask/screen-ask-preference";
import { useServers } from "../features/servers/servers-context";
import { useSettings } from "../features/settings/settings-context";
import { screenShortcut } from "../global-shortcut-preference";
import { shortcutEnvironment, useShortcutOverrides } from "../keyboard-shortcut-preference";

const TEXT = {
  title: "Ask about your screen",
  how: "Press, drag over something, ask.",
  first: "Make an agent first. Then these keys work in any app.",
  off: "Keys are off. Switch them on",
  taken: "Keys in use. Choose others",
} as const;

/** The shortcut that asks an agent about a part of the screen, with a small picture of how it goes. A click does the same. */
export function AskScreenHint() {
  const { activeAgent, agentList, userHiddenAgentIds, userPausedAgentIds } = useAgents();
  const { activeServerId } = useServers();
  const { openAppSettingRow } = useSettings();
  const overrides = useShortcutOverrides();
  const environment = shortcutEnvironment();
  const agentId = () => {
    const current = activeAgent()?.id;
    const agents = screenAskAgents(agentList(), current, userHiddenAgentIds(), userPausedAgentIds());
    return (agents.find((agent) => agent.id === current) ?? agents[0])?.id;
  };
  const keys = () => resolveShortcut("askScreen", overrides(), environment);
  const problem = () => {
    if (!agentId()) return null;
    if (!screenShortcut.enabled()) return TEXT.off;
    return screenShortcut.status() === "taken" ? TEXT.taken : null;
  };

  function ask(): void {
    const id = agentId();
    if (id) openScreenAsk(activeServerId(), id);
  }

  return (
    <Show when={!agentId() || screenShortcut.available()}>
      <section class="xray-ask" aria-label={TEXT.title}>
        <button type="button" class="xray-ask-open" disabled={!agentId()} onClick={ask}>
          <span class="xray-ask-scene" aria-hidden="true">
            <i class="xray-ask-page" />
            <i class="xray-ask-area" />
            <i class="xray-ask-reply" />
          </span>
          <span class="xray-ask-text">
            <b>{TEXT.title}</b>
            <TalkKeyCaps binding={{ key: keys(), platform: environment.platform }} class="xray-ask-keys" />
            <small>{agentId() ? TEXT.how : TEXT.first}</small>
          </span>
        </button>
        <Show when={problem()}>
          {(text) => (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openAppSettingRow("keyboard", "agent.screenAsk.title")}
            >
              {text()}
            </Button>
          )}
        </Show>
      </section>
    </Show>
  );
}
