import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentTeamDraft } from "@openbot/contracts/ipc-agent-team";
import { Bot, Button, Textarea } from "@openbot/ui";
import { createSignal, createUniqueId, For, Show } from "solid-js";
import { useAgentActions } from "../features/agents/agent-actions";
import { agentsPort } from "../features/agents/agents-port";
import { useChannels } from "../features/channels/channels-context";
import { useServers } from "../features/servers/servers-context";

const TEXT = {
  open: "Create a team from a prompt",
  label: "Describe your team, or paste a script",
  placeholder: "A small studio for my YouTube channel: one finds topics, one writes, one checks facts.",
  start: "Give them this job right away",
  create: "Create bots",
  again: "Create the rest",
  close: "Close",
  over: "Start over",
  planning: "Planning the team...",
  channel: "Putting them in one channel...",
  failed: "The team was not created. Try again.",
  moved: "You opened another server. Go back to this computer and try again.",
  notSent: "The team is ready, but it did not get the job. Try again, or write to it in its channel.",
} as const;

// Outside the component, because opening another server and coming back makes a new one: the team must not start again.
const [open, setOpen] = createSignal(false);
const [prompt, setPrompt] = createSignal("");
const [step, setStep] = createSignal<string | null>(null);
const [start, setStart] = createSignal(false);
const [problem, setProblem] = createSignal<string | null>(null);
// What is done already, so that a second try after a problem carries on and makes no bot twice.
const [team, setTeam] = createSignal<AgentTeamDraft | null>(null);
const [made, setMade] = createSignal<readonly { id: string; name: string }[]>([]);
let channelId = "";
let channelSaved = false;
let jobId = "";

/** One prompt becomes several bots with names, jobs and instructions, and a channel in which they work together. */
export function TeamFromPrompt() {
  const { createTeamMember } = useAgentActions();
  const channels = useChannels();
  const { activeServerId } = useServers();
  const field = createUniqueId();

  function change(text: string): void {
    setPrompt(text);
    if (made().length === 0) setTeam(null);
  }

  function finish(): void {
    setOpen(false);
    setPrompt("");
    setStart(false);
    setTeam(null);
    setMade([]);
    channelId = "";
    channelSaved = false;
    jobId = "";
    setProblem(null);
  }

  async function create(): Promise<void> {
    const wish = prompt().trim();
    if (!wish || step() !== null) return;
    setProblem(null);
    setStep(TEXT.planning);
    const server = activeServerId();
    const stay = () => {
      if (activeServerId() !== server) throw new Error(TEXT.moved);
    };
    try {
      let plan = team();
      if (!plan) {
        plan = await agentsPort().agent.generateTeam({ prompt: wish });
        setTeam(plan);
        channelId = crypto.randomUUID();
      }
      const bots = [...made()];
      for (const member of plan.members.slice(bots.length)) {
        setStep(`Creating ${member.name} (${bots.length + 1} of ${plan.members.length})...`);
        stay();
        const agent = await createTeamMember(member, `${channelId}:${bots.length}`);
        if (!agent) throw new Error(TEXT.failed);
        bots.push({ id: agent.id, name: agent.name });
        setMade([...bots]);
      }
      setStep(TEXT.channel);
      stay();
      const saved =
        channelSaved ||
        (await channels.command({
          type: "save",
          operationId: crypto.randomUUID(),
          channelId,
          draft: {
            name: plan.channel,
            title: "",
            instructions: plan.instructions,
            members: bots.map((bot) => ({ agentId: bot.id })),
            leadAgentId: bots[0]?.id ?? null,
          },
        }));
      if (!saved) throw new Error(TEXT.failed);
      channelSaved = true;
      await channels.open(channelId);
      stay();
      jobId ||= crypto.randomUUID(); // the same one on a retry, so that the job is not done twice
      if (
        start() &&
        !(await channels.command({
          type: "send",
          operationId: jobId,
          channelId,
          text: wish,
          recipientAgentId: null,
          replyToMessageId: null,
          attachmentDraftIds: [],
        }))
      )
        throw new Error(TEXT.notSent);
      finish();
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : TEXT.failed);
    } finally {
      setStep(null);
    }
  }

  return (
    <section class="xray-team" aria-label={TEXT.open}>
      <Show
        when={open()}
        fallback={
          <Button type="button" variant="outline" size="sm" class="xray-team-open" onClick={() => setOpen(true)}>
            <Bot aria-hidden="true" />
            {TEXT.open}
          </Button>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label for={field}>{TEXT.label}</label>
          <Textarea
            id={field}
            rows={5}
            maxlength={INPUT_LIMITS.messageText}
            placeholder={TEXT.placeholder}
            value={prompt()}
            disabled={step() !== null || made().length > 0}
            onInput={(event) => change(event.currentTarget.value)}
          />
          <label class="xray-team-start">
            <input
              type="checkbox"
              checked={start()}
              disabled={step() !== null}
              onChange={(event) => setStart(event.currentTarget.checked)}
            />
            {TEXT.start}
          </label>
          <Show when={made().length > 0}>
            <ul>
              <For each={made()}>{(bot) => <li>{bot.name}</li>}</For>
            </ul>
          </Show>
          <p role="status">{step()}</p>
          <Show when={problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
          <div class="xray-team-actions">
            <Button type="submit" size="sm" loading={step() !== null} disabled={!prompt().trim()}>
              {made().length > 0 ? TEXT.again : TEXT.create}
            </Button>
            <Show when={made().length > 0}>
              <Button type="button" size="sm" variant="ghost" disabled={step() !== null} onClick={finish}>
                {TEXT.over}
              </Button>
            </Show>
            <Button type="button" size="sm" variant="ghost" disabled={step() !== null} onClick={() => setOpen(false)}>
              {TEXT.close}
            </Button>
          </div>
        </form>
      </Show>
    </section>
  );
}
