import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import type { AgentProfile } from "@openbot/ui/data";
import { Bot, Button, buttonVariants, DropdownMenu, Plus } from "@openbot/ui";
import { For, Show } from "solid-js";
import { useAgents } from "../features/agents/agents-context";
import { useWindowPage } from "../features/window/window-page-context";
import { openXrayPage, xrayAvailable } from "./xray-pages";
import { xrayStatus } from "./xray-status";

const TEXT = {
  label: "Add to the schedule",
  bot: "Schedule a bot",
  first: "Create a bot first",
  build: "Schedule a build",
  planned: "Planned builds",
  none: "No builds planned yet.",
  all: "See all",
} as const;
const when = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

/** Bots and builds have schedules of their own. From here both can be added, and both are seen. */
export function ScheduleBar(props: { agents: readonly AgentProfile[]; onCreate: (agentId: string) => void }) {
  const { openAgentSetup } = useAgents();
  const windowPage = useWindowPage();
  const only = () => (props.agents.length === 1 ? props.agents[0] : undefined);
  return (
    <section class="xray-schedule" aria-label={TEXT.label}>
      <div class="xray-schedule-add">
        <Show
          when={props.agents.length > 1}
          fallback={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                const agent = only();
                if (agent) props.onCreate(agent.id);
                else {
                  windowPage.showAgents();
                  openAgentSetup();
                }
              }}
            >
              <Show when={only()} fallback={<Bot aria-hidden="true" />}>
                <Plus aria-hidden="true" />
              </Show>
              {only() ? TEXT.bot : TEXT.first}
            </Button>
          }
        >
          <DropdownMenu.Root placement="bottom-start" gutter={4}>
            <DropdownMenu.Trigger class={buttonVariants({ size: "sm" })}>
              <Plus aria-hidden="true" />
              {TEXT.bot}
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content>
                <For each={props.agents} keyed={(agent) => agent.id}>
                  {(agent) => (
                    <DropdownMenu.Item onSelectAfterClose={() => props.onCreate(agent().id)}>
                      <AgentAvatar agent={agent()} class="routine-planner-avatar" />
                      <span>{agent().name}</span>
                    </DropdownMenu.Item>
                  )}
                </For>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </Show>
        <Show when={xrayAvailable()}>
          <Button type="button" size="sm" variant="outline" onClick={() => openXrayPage("build-schedule")}>
            <Plus aria-hidden="true" />
            {TEXT.build}
          </Button>
        </Show>
      </div>
      <Show when={xrayAvailable()}>
        <div class="xray-schedule-builds">
          <strong>{TEXT.planned}</strong>
          <Show when={xrayStatus().planned.length > 0} fallback={<span>{TEXT.none}</span>}>
            <For each={xrayStatus().planned.slice(0, 3)} keyed={(plan) => plan.id}>
              {(plan) => (
                <button type="button" onClick={() => openXrayPage("build-schedule")}>
                  {plan().name} <time>{when.format(new Date(plan().at))}</time>
                </button>
              )}
            </For>
            <Show when={xrayStatus().planned.length > 3}>
              <button type="button" onClick={() => openXrayPage("build-schedule")}>
                {TEXT.all}
              </button>
            </Show>
          </Show>
        </div>
      </Show>
    </section>
  );
}
