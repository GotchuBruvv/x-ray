import type { AgentEvent, AgentSummary, ConversationMessage } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { createPhoneBots, phoneEventBot, phoneMessage, routineWhen } from "./phone-bots";

const message = (id: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({
  id,
  author: "assistant",
  text: `Text ${id}`,
  createdAt: "2026-12-22T10:00:00.000Z",
  status: "completed",
  ...more,
});

function setup(messages: ConversationMessage[] = [message("1")]) {
  const agent = { id: "a", name: "Ann", title: "", description: "Helps", provider: "claude", model: "haiku", avatarSeed: "s", avatarHue: null, preview: "", updatedAt: null } as unknown as AgentSummary;
  const snapshot = {
    activeTurns: [{ agentId: "a", threadId: "t", turnId: "turn" }],
    pendingPrompts: [
      { requestId: 7, agentId: "a", threadId: "t", turnId: "turn", questions: [{ id: "q", header: "", question: "Key?", isSecret: true, options: null }] },
    ],
    pendingApprovals: [
      { requestId: 8, agentId: "a", threadId: "t", turnId: "turn", kind: "command", command: "npm test", cwd: null, reason: null, grantRoot: null, permissions: null, truncated: false },
    ],
  };
  const done = vi.fn(() => Effect.void);
  const service = {
    listAgents: () => [agent, { ...agent, id: "hidden", hiddenAt: "2026-01-01" }],
    getRuntimeSnapshot: () => snapshot,
    listModels: () => [],
    listRoutines: vi.fn((): object[] => []),
    updateRoutine: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    generateTeam: () => Effect.succeed({ channel: "Studio", instructions: "Work together", members: [{ name: "Ann", title: "Writer", description: "Write" }] }),
    createAgentProfile: vi.fn(() => Effect.succeed(agent)),
    channels: {
      command: vi.fn(() => Effect.void),
      store: {
        list: () => ["a", "hidden"].map(id => ({ id, name: id, members: [{ agentId: id }] })),
        messages: () => [{ message: message("1"), author: { id: "a" } }],
      },
    },
    deleteAgent: done,
    createRoutine: vi.fn(),
    sendMessage: done,
    interrupt: done,
    respondToPrompt: done,
    respondToApproval: done,
  };
  const page = vi.fn((_id: string, _anchor: unknown, limit: number) =>
    Effect.succeed({ messages: messages.slice(-limit), pageInfo: { hasOlder: messages.length > limit, olderCursor: "c" } }),
  );
  const host = { channelActor: () => ({ id: "me", name: "Me" }), readAgentConversationPage: page, listAgentConversationReads: () => ({}), conversationSender: () => undefined };
  const bots = createPhoneBots({ service, host } as unknown as Parameters<typeof createPhoneBots>[0]);
  return { bots, done, page, service };
}

describe("the bots on a paired phone", () => {
  it("shows only bots that are not hidden, without folders of the computer", async () => {
    const list = (await setup().bots.ask({ what: "bots" })).bots as Record<string, unknown>[];
    expect(list.map((bot) => bot.id)).toEqual(["a"]);
    expect(list[0]).toMatchObject({ busy: true, asks: true, model: "claude/haiku" });
    expect(list[0]).not.toHaveProperty("workspacePath");
  });

  it("takes a shorter page when messages are long, so that nothing is skipped", async () => {
    const long = Array.from({ length: 30 }, (_, i) => message(String(i), { text: "x".repeat(15_000) }));
    const { bots, page } = setup(long);
    const { chat } = (await bots.ask({ what: "chat", bot: "a" })) as { chat: { messages: { id: string }[]; older: string } };
    expect(page.mock.calls.map((call) => call[2])).toEqual([30, 15, 7]);
    expect(chat.messages.at(-1)?.id).toBe("29");
    expect(chat.older).toBe("c");
  });

  it("never answers for a password, for another bot, or twice", async () => {
    const { bots, done } = setup();
    await expect(bots.ask({ what: "answer", bot: "a", request: "7", answers: { q: ["x"] } })).rejects.toThrow("computer");
    await expect(bots.ask({ what: "approve", bot: "b", request: "8", yes: true })).rejects.toThrow("not there");
    await expect(bots.ask({ what: "approve", bot: "a", request: "9", yes: true })).rejects.toThrow("already");
    for (const what of ["stop", "approve", "answer"] as const)
      await expect(bots.ask({ what, bot: "hidden", request: "8", yes: true, answers: {} } as never)).rejects.toThrow("not there");
    await expect(bots.ask({ what: "say", bot: "hidden", text: "hi", key: "k" })).rejects.toThrow("not there");
    expect(done).not.toHaveBeenCalled();
    await bots.ask({ what: "approve", bot: "a", request: "8", yes: false });
    expect(done).toHaveBeenCalledWith({ requestId: 8, decision: "decline" });
  });

  it("makes messages plain and leaves housekeeping out", () => {
    const names = new Map([["b", "Bob"]]);
    expect(phoneMessage(message("1", { author: "user" }), names)).toMatchObject({ from: "me" });
    expect(phoneMessage(message("2", { author: "agent", senderAgentId: "b" }), names)).toMatchObject({ from: "other", name: "Bob" });
    expect(phoneMessage(message("3", { text: " " }), names)).toBeNull();
    expect(phoneMessage(message("4", { itemType: "routine_quiet_answer" }), names)).toBeNull();
  });

  it("knows which bot an event is about", () => {
    expect(phoneEventBot({ type: "conversation-invalidated", agentId: "a", revision: 1 })).toBe("a");
    expect(phoneEventBot({ type: "agents-changed", agents: [] })).toBeUndefined();
    expect(phoneEventBot({ type: "crm-changed" } as AgentEvent)).toBeNull();
  });

  it("says in words when something runs", () => {
    const when = (schedule: object) => routineWhen({ kind: "schedule", schedule } as unknown as Parameters<typeof routineWhen>[0]);
    expect(when({ kind: "weekly", weekday: 1, time: "08:00" })).toBe("Every Monday at 08:00");
    expect(when({ kind: "hourly", minute: 5 })).toBe("Every hour at :05");
  });
});

it("limits deletion and routine changes to visible bots", async () => {
  const { bots, done, service } = setup();
  await expect(bots.ask({ what: "deleteBot", bot: "hidden" })).rejects.toThrow();
  expect(done).not.toHaveBeenCalled();
  await bots.ask({ what: "deleteBot", bot: "a" });
  expect(done).toHaveBeenCalledWith("a");
  const job = { what: "saveRoutine", name: "Check", instruction: "Check it", time: "09:20", bot: "a" } as const;
  await expect(bots.ask({ ...job, routine: "gone" })).rejects.toThrow();
  service.listRoutines.mockReturnValue([{ id: "r", trigger: { kind: "schedule", schedule: { kind: "weekdays", time: "08:00" } } }]);
  await bots.ask({ ...job, routine: "r", time: undefined });
  expect(service.updateRoutine.mock.calls[0]?.[0]).not.toHaveProperty("schedule");
  await bots.ask({ ...job, routine: "r" });
  expect(service.updateRoutine.mock.calls[1]?.[0].schedule).toEqual({ kind: "weekdays", time: job.time });
  await bots.ask(job);
  expect(service.createRoutine).toHaveBeenCalledWith(expect.objectContaining({ schedule: { kind: "daily", time: "09:20" } }));
});

it("previews a team before creating its members and channel once", async () => {
  const { bots, service } = setup();
  const { team } = await bots.ask({ what: "team", prompt: "Write" }) as { team: { draft: string } };
  expect(service.createAgentProfile).not.toHaveBeenCalled();
  await bots.ask({ what: "makeTeam", draft: team.draft });
  expect(service.channels.command).toHaveBeenCalledWith(expect.objectContaining({ type: "save", channelId: team.draft }), expect.anything());
  await expect(bots.ask({ what: "makeTeam", draft: team.draft })).rejects.toThrow();
  expect(service.createAgentProfile).toHaveBeenCalledTimes(1);
});

it("reads and posts only to visible channels", async () => {
  const { bots, service } = setup();
  expect(await bots.ask({ what: "channels" })).toEqual({ channels: [{ id: "a", name: "a" }] });
  await expect(bots.ask({ what: "channel", channel: "hidden", text: "Hi" })).rejects.toThrow();
  expect(service.channels.command).not.toHaveBeenCalled();
  expect(await bots.ask({ what: "channel", channel: "a", text: "Hi" })).toEqual({ posts: [{ name: "Ann", text: "Text 1" }] });
  expect(service.channels.command).toHaveBeenCalledTimes(1);
});
