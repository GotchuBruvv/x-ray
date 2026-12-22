import { randomUUID } from "node:crypto";
import { bloubAvatarProfile } from "@openbot/brand/bloub-avatar";
import type {
  AgentEvent,
  AgentModelOption,
  AgentSummary,
  ConversationMessage,
  RoutineTrigger,
} from "@openbot/contracts/ipc";
import type { AgentTeamDraft } from "@openbot/contracts/ipc-agent-team";
import type { AgentService } from "../../backend/agent-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { HostService } from "../host-service";

/**
 * The bots for a paired phone. X-RAY's core has checked before that the person allowed it for that phone, and that the
 * question has this form (packages/remote/src/ask.ts in the X-RAY project keeps the same types).
 */
export type PhoneAsk =
  | { what: "deleteBot"; bot: string }
  | { what: "team"; prompt: string }
  | { what: "makeTeam"; draft: string }
  | { what: "channels" }
  | { what: "channel"; channel: string; text?: string }
  | { what: "saveRoutine"; bot: string; routine?: string; name: string; instruction?: string; time?: string }
  | { what: "removeRoutine"; bot: string; routine: string }
  | { what: "bots" | "models" | "routines" | "leave" }
  | { what: "chat"; bot: string; before?: string }
  | { what: "say"; bot: string; text: string; key: string }
  | { what: "stop" | "fresh"; bot: string }
  | { what: "answer"; bot: string; request: string; answers: Record<string, string[]> }
  | { what: "approve"; bot: string; request: string; yes: boolean }
  | { what: "create"; name: string; about: string; model?: string }
  | { what: "edit"; bot: string; name?: string; about?: string; model?: string }
  | { what: "routine"; bot: string; routine: string; set: "on" | "off" | "run" };

export interface PhoneBots {
  ask(ask: PhoneAsk): Promise<Record<string, unknown>>;
}

type Service = Pick<
  AgentService,
  | "generateTeam" | "deleteAgent" | "channels" | "createRoutine" | "deleteRoutine"
  | "listAgents"
  | "getRuntimeSnapshot"
  | "listModels"
  | "listRoutines"
  | "updateRoutine"
  | "testRoutine"
  | "sendMessage"
  | "interrupt"
  | "respondToPrompt"
  | "respondToApproval"
  | "createAgentProfile"
  | "updateAgent"
  | "clearAgentContext"
  | "on"
  | "off"
>;
type Host = Pick<
  HostService,
  "readAgentConversationPage" | "listAgentConversationReads" | "markAgentConversationRead" | "conversationSender" | "channelActor"
>;

const PAGE = 30;
const TEXT = 16_000;
/** A page has to fit into one sealed message for the phone. */
const PAGE_TEXT = 110_000;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Housekeeping between the app and a model that says nothing to the person. */
const SILENT = new Set(["routine_quiet_answer", "channel_resume"]);

export function phoneMessage(message: ConversationMessage, names: ReadonlyMap<string, string>) {
  if (message.itemType && SILENT.has(message.itemType)) return null;
  const files = [
    ...(message.attachments ?? []).map((file) => file.name),
    ...(message.voiceRecording ? ["Voice message"] : []),
    ...(message.imageGeneration ? ["Picture"] : []),
    ...(message.videoGeneration ? ["Video"] : []),
  ];
  const question = message.questionPrompt;
  const text =
    message.text.trim() ||
    (question ? question.questions.map((item) => item.question).join("\n") : "") ||
    (message.plan ? message.plan.steps.map((step) => `${step.status === "completed" ? "✓" : "·"} ${step.text}`).join("\n") : "");
  if (!text && files.length === 0) return null;
  const own = message.author === "user" && message.source !== "routine" && message.source !== "agent";
  const from = own ? "me" : message.author === "assistant" ? "bot" : message.author === "system" ? "note" : "other";
  const name =
    from !== "other"
      ? undefined
      : (message.routine?.name ?? (message.senderAgentId ? names.get(message.senderAgentId) : undefined) ?? "Another bot");
  return {
    id: message.id,
    from,
    ...(name ? { name } : {}),
    text: cut(text, TEXT),
    at: message.createdAt,
    state: message.status,
    ...(files.length > 0 ? { files: files.slice(0, 12).map((file) => cut(file, 120)) } : {}),
  };
}

/** Whether a page of messages is small enough to go to a phone in one piece. */
export const fitsPhone = (messages: readonly object[]): boolean => Buffer.byteLength(JSON.stringify(messages)) <= PAGE_TEXT;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function routineWhen(trigger: RoutineTrigger): string {
  if (!("schedule" in trigger)) return "When something happens";
  const { schedule } = trigger;
  switch (schedule.kind) {
    case "hourly":
      return `Every hour at :${String(schedule.minute).padStart(2, "0")}`;
    case "daily":
      return `Every day at ${schedule.time}`;
    case "weekdays":
      return `Every weekday at ${schedule.time}`;
    case "weekly":
      return `Every ${DAYS[schedule.weekday] ?? "week"} at ${schedule.time}`;
    case "monthly":
      return `Every month on day ${schedule.day} at ${schedule.time}`;
    case "interval":
      return `Every ${schedule.amount} ${schedule.unit}`;
    case "once":
      return `Once on ${schedule.date} at ${schedule.time}`;
    default:
      return "On its own schedule";
  }
}

const phase = (seed: string) => {
  let sum = 0;
  for (const letter of seed) sum = (sum * 31 + letter.charCodeAt(0)) % 997;
  return sum / 997;
};

export function createPhoneBots({ service, host }: { service: Service; host: Host }): PhoneBots {
  const doing = new Map<string, string>();
  service.on("event", (event: AgentEvent) => {
    if (event.type === "turn-progress") doing.set(event.agentId, cut(event.detail, 120));
    else if (event.type === "turn-completed" || event.type === "turn-started") doing.delete(event.agentId);
  });

  const drafts = new Map<string, { plan: AgentTeamDraft; until: number; ids: string[]; busy: boolean }>();
  const channels = () => service.channels.store.list(host.channelActor().id, true)
    .filter(c => !c.archived && c.members.every(m => visible().some(a => a.id === m.agentId)));
  const visible = () => service.listAgents().filter((agent) => !agent.hiddenAt);
  const agentOf = (id: string): AgentSummary => {
    const agent = visible().find((candidate) => candidate.id === id);
    if (!agent) throw new Error("That bot is not there any more.");
    return agent;
  };
  const modelOf = (wanted: string): AgentModelOption => {
    const model = service.listModels().find((option) => `${option.provider}/${option.id}` === wanted);
    if (!model) throw new Error("That model is not available any more.");
    return model;
  };
  const runs = (id: string) => service.getRuntimeSnapshot().activeTurns.find((turn) => turn.agentId === id);

  function asksOf(id: string) {
    const { pendingPrompts, pendingApprovals } = service.getRuntimeSnapshot();
    return [
      ...pendingPrompts
        .filter((prompt) => prompt.agentId === id)
        .slice(0, 3)
        .map((prompt) => ({
          kind: "question" as const,
          request: String(prompt.requestId),
          questions: prompt.questions.map((question) => ({
            id: question.id,
            header: cut(question.header, 120),
            question: cut(question.question, 2_000),
            options: (question.options ?? [])
              .slice(0, 20)
              .map((option) => ({ label: option.label, description: cut(option.description, 300) })),
            many: question.multiSelect === true,
            secret: question.isSecret,
          })),
        })),
      ...pendingApprovals
        .filter((approval) => approval.agentId === id)
        .slice(0, 5)
        .map((approval) => ({
          kind: "approval" as const,
          request: String(approval.requestId),
          about: cut(
            approval.command ??
              (approval.kind === "file-change"
                ? "Change files"
                : [
                    approval.permissions?.network ? "Use the network" : "",
                    ...(approval.permissions?.fileSystem.write ?? []).map((path) => `Write in ${path}`),
                    ...(approval.permissions?.fileSystem.read ?? []).map((path) => `Read in ${path}`),
                  ]
                    .filter(Boolean)
                    .join("\n") || "Do something that needs your permission"),
            2_000,
          ),
          reason: cut(approval.reason ?? "", 600),
        })),
    ];
  }

  function bots() {
    const { activeTurns, pendingPrompts, pendingApprovals } = service.getRuntimeSnapshot();
    const reads = host.listAgentConversationReads();
    const busy = new Set(activeTurns.map((turn) => turn.agentId));
    const asks = new Set([...pendingPrompts, ...pendingApprovals].map((item) => item.agentId));
    return visible()
      .slice(0, 100)
      .map((agent) => {
        const { shape, color, expression } = bloubAvatarProfile(agent.avatarSeed, agent.avatarHue, agent.avatarColor ?? null);
        return {
          id: agent.id,
          name: agent.name,
          title: agent.title,
          about: cut(agent.description, 400),
          provider: agent.provider,
          model: `${agent.provider}/${agent.model}`,
          look: { shape, color, expression, phase: phase(agent.avatarSeed) },
          busy: busy.has(agent.id),
          doing: busy.has(agent.id) ? (doing.get(agent.id) ?? "Working") : "",
          asks: asks.has(agent.id),
          unread: reads[agent.id]?.unreadCount ?? 0,
          preview: cut(agent.preview.replace(/\s+/gu, " "), 140),
          at: agent.updatedAt ?? "",
        };
      });
  }

  async function chat(id: string, before?: string) {
    agentOf(id);
    const names = new Map(service.listAgents().map((agent) => [agent.id, agent.name]));
    const read = async (limit: number) => {
      const page = await runCauseEffect(
        host.readAgentConversationPage(id, before ? { type: "before", cursor: before } : { type: "latest" }, limit, "chat"),
      );
      return { page, messages: page.messages.flatMap((message) => phoneMessage(message, names) ?? []) };
    };
    let limit = PAGE;
    let { page, messages } = await read(limit);
    // long messages: a shorter page, so that its cursor still leads to everything before it
    while (!fitsPhone(messages) && limit > 1) {
      limit = Math.floor(limit / 2);
      ({ page, messages } = await read(limit));
    }
    const last = page.messages.at(-1);
    if (!before && last && (page.readState?.unreadCount ?? 0) > 0)
      await runCauseEffect(host.markAgentConversationRead({ agentId: id, throughMessageId: last.id })).catch(() => undefined);
    const turn = runs(id);
    return {
      bot: id,
      busy: turn !== undefined,
      doing: turn ? (doing.get(id) ?? "Working") : "",
      messages,
      asks: asksOf(id),
      older: page.pageInfo.hasOlder ? page.pageInfo.olderCursor : null,
    };
  }

  const pending = (id: string, request: string, kind: "pendingPrompts" | "pendingApprovals") => {
    const found = service.getRuntimeSnapshot()[kind].find((item) => item.agentId === id && String(item.requestId) === request);
    if (!found) throw new Error("That was answered already.");
    return found.requestId;
  };

  return {
    async ask(ask) {
      switch (ask.what) {
        case "deleteBot":
          agentOf(ask.bot);
          await runCauseEffect(service.deleteAgent(ask.bot));
          return { bots: bots() };
        case "team": {
          const plan = await runCauseEffect(service.generateTeam({ prompt: ask.prompt }));
          const draft = randomUUID();
          for (const [id, item] of drafts) if (item.until < Date.now()) drafts.delete(id);
          if (drafts.size >= 12) drafts.delete(drafts.keys().next().value!);
          drafts.set(draft, { plan, until: Date.now() + 900_000, ids: [], busy: false });
          return { team: { draft, channel: plan.channel, instructions: plan.instructions,
            members: plan.members.map(({ name, title, description }) => ({ name, title, description })) } };
        }
        case "makeTeam": {
          const item = drafts.get(ask.draft);
          if (!item || item.until < Date.now() || item.busy) throw new Error("Ask for a new team proposal.");
          item.busy = true;
          const { plan, ids } = item;
          try {
            for (const member of plan.members.slice(ids.length)) {
              const agent = await runCauseEffect(service.createAgentProfile({
                name: member.name, title: member.title, description: member.description,
                avatarSeed: randomUUID(), avatarHue: null, startOnRunnableProvider: true,
              }));
              ids.push(agent.id);
            }
            await runCauseEffect(service.channels.command({
              type: "save", operationId: ask.draft, channelId: ask.draft,
              draft: { name: plan.channel, title: "", instructions: plan.instructions,
                members: ids.map(agentId => ({ agentId })), leadAgentId: ids[0] ?? null },
            }, host.channelActor()));
            drafts.delete(ask.draft);
            return { bots: bots() };
          } finally { item.busy = false; }
        }
        case "channels":
          return { channels: channels().slice(0, 200).map(({ id, name }) => ({ id, name })) };
        case "channel": {
          const channelId = ask.channel;
          if (!channels().some(c => c.id === channelId)) throw new Error("Channel unavailable.");
          if (ask.text) await runCauseEffect(service.channels.command({
            type: "send", operationId: randomUUID(), channelId, text: ask.text,
            recipientAgentId: null, replyToMessageId: null, attachmentDraftIds: [],
          }, host.channelActor()));
          const names = new Map(visible().map(a => [a.id, a.name]));
          return { posts: service.channels.store.messages(channelId, undefined, 30).flatMap(m => {
            const post = phoneMessage(m.message, names);
            return post && !m.superseded ? [{ name: names.get(m.author.id) ?? "Member", text: post.text.slice(0, 2000) }] : [];
          }) };
        }
        case "saveRoutine":
        case "removeRoutine": {
          const agentId = agentOf(ask.bot).id;
          const old = service.listRoutines(agentId).find(r => r.id === ask.routine);
          if (ask.routine && !old) throw new Error("Routine unavailable.");
          if (ask.what === "removeRoutine") await runCauseEffect(service.deleteRoutine({ agentId, routineId: ask.routine }));
          else {
            const input = { agentId, name: ask.name, instruction: ask.instruction };
            const current = old && "schedule" in old.trigger ? old.trigger.schedule : undefined;
            const kind = current?.kind === "weekdays" ? "weekdays" : "daily";
            if (ask.routine) service.updateRoutine({ ...input, routineId: ask.routine,
              ...(ask.time ? { schedule: { kind, time: ask.time } } : {}) });
            else if (ask.instruction && ask.time) service.createRoutine({ ...input, schedule: { kind: "daily", time: ask.time }, instruction: ask.instruction, active: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
            else throw new Error("Enter instructions.");
          }
          return { routines: routines() };
        }
        case "bots":
          return { bots: bots() };
        case "leave":
          return {};
        case "models":
          return {
            models: service
              .listModels()
              .slice(0, 400)
              .map(({ provider, id, name }) => ({ id: `${provider}/${id}`, name, provider })),
          };
        case "chat":
          return { chat: await chat(ask.bot, ask.before) };
        case "say":
          agentOf(ask.bot);
          await runCauseEffect(
            service.sendMessage({ agentId: ask.bot, text: ask.text, clientMessageId: ask.key }, host.conversationSender()),
          );
          return {};
        case "stop": {
          agentOf(ask.bot);
          const turn = runs(ask.bot);
          if (turn) await runCauseEffect(service.interrupt(ask.bot, turn.turnId, undefined, { dropsQueued: true }));
          return {};
        }
        case "fresh":
          agentOf(ask.bot);
          await runCauseEffect(service.clearAgentContext(ask.bot));
          return {};
        case "answer": {
          agentOf(ask.bot);
          const { pendingPrompts } = service.getRuntimeSnapshot();
          const prompt = pendingPrompts.find((item) => item.agentId === ask.bot && String(item.requestId) === ask.request);
          if (!prompt) throw new Error("That was answered already.");
          if (prompt.questions.some((question) => question.isSecret)) throw new Error("Type passwords and keys on your computer.");
          const sender = host.conversationSender();
          await runCauseEffect(
            service.respondToPrompt(
              { requestId: prompt.requestId, answers: ask.answers },
              { ...(sender ? { sender } : {}), privileged: true },
            ),
          );
          return {};
        }
        case "approve": {
          agentOf(ask.bot);
          const requestId = pending(ask.bot, ask.request, "pendingApprovals");
          await runCauseEffect(service.respondToApproval({ requestId, decision: ask.yes ? "accept" : "decline" }));
          return {};
        }
        case "create": {
          const model = ask.model ? modelOf(ask.model) : null;
          const agent = await runCauseEffect(
            service.createAgentProfile({
              name: ask.name.trim(),
              title: "",
              description: ask.about.trim(),
              avatarSeed: randomUUID(),
              avatarHue: null,
              ...(model
                ? { provider: model.provider, model: model.id, reasoningEffort: model.defaultReasoningEffort }
                : { startOnRunnableProvider: true }),
            }),
          );
          return { bot: agent.id, bots: bots() };
        }
        case "edit": {
          agentOf(ask.bot);
          const model = ask.model ? modelOf(ask.model) : null;
          await runCauseEffect(
            service.updateAgent({
              agentId: ask.bot,
              ...(ask.name ? { name: ask.name.trim() } : {}),
              ...(ask.about ? { description: ask.about.trim() } : {}),
              ...(model ? { provider: model.provider, model: model.id, reasoningEffort: model.defaultReasoningEffort } : {}),
            }),
          );
          return { bots: bots() };
        }
        case "routines":
          return { routines: routines() };
        case "routine": {
          agentOf(ask.bot);
          if (!service.listRoutines(ask.bot).some((routine) => routine.id === ask.routine))
            throw new Error("That is not planned any more.");
          if (ask.set === "run") await runCauseEffect(service.testRoutine({ agentId: ask.bot, routineId: ask.routine }));
          else service.updateRoutine({ agentId: ask.bot, routineId: ask.routine, active: ask.set === "on" });
          return { routines: routines() };
        }
      }
    },
  };

  function routines() {
    return visible()
      .flatMap((agent) =>
        service.listRoutines(agent.id).map((routine) => ({
          id: routine.id,
          bot: agent.id,
          botName: agent.name,
          name: routine.name,
          when: routineWhen(routine.trigger),
          ...("schedule" in routine.trigger && (routine.trigger.schedule.kind === "daily" || routine.trigger.schedule.kind === "weekdays")
            ? { repeat: routine.trigger.schedule.kind, time: routine.trigger.schedule.time } : {}),
          on: routine.active,
        })),
      )
      .slice(0, 200);
  }
}

/** Which bot an event is about, for the phones that look at it; null when a phone does not care. */
export function phoneEventBot(event: AgentEvent): string | undefined | null {
  if (event.type === "agents-changed" || event.type === "hidden-agents-changed") return undefined;
  if (event.type === "conversation") return event.snapshot.agentId;
  if (event.type === "conversation-page") return event.page.agentId;
  if (
    event.type === "conversation-delta" ||
    event.type === "conversation-invalidated" ||
    event.type === "turn-progress" ||
    event.type === "turn-started" ||
    event.type === "turn-completed" ||
    event.type === "prompt" ||
    event.type === "agent-input-resolved"
  )
    return event.agentId;
  if (event.type === "approval") return event.approval.agentId;
  return null;
}
