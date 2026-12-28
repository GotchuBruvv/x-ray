import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AgentModelOption, ConversationMessageSender } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentService } from "../../backend/agent-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import { botLook } from "../../xray-look";
import { OWNER_PIN_KEY, type SidebarPinStore } from "../sidebar-pin-store";

/** The same shapes as in packages/engine/src/content.ts of the X-RAY project. */
export type ContentRole = "maker" | "poster" | "checker";
export interface ContentSpec {
  role: ContentRole;
  name: string;
  title: string;
  description: string;
  routine: { name: string; instruction: string; time: string } | null;
}
export interface ContentBot {
  role: ContentRole;
  name: string;
  id: string;
  model: string;
  working: boolean;
  on: boolean | null;
  next: string;
  look?: ReturnType<typeof botLook>;
}
export type ContentAsk =
  | { what: "state" | "make" | "on" | "off" }
  | { what: "say"; role: ContentRole; text: string }
  | { what: "run"; role: ContentRole };

type Service = Pick<
  AgentService,
  | "listAgents"
  | "listModels"
  | "listRoutines"
  | "getRuntimeSnapshot"
  | "createAgentProfile"
  | "updateAgent"
  | "createRoutine"
  | "updateRoutine"
  | "testRoutine"
  | "sendMessage"
>;
interface Made {
  id: string;
  /** the model that this app chose; a model that the person chose later stays */
  model: string;
  routine: string | null;
}
type Book = Record<string, Partial<Record<ContentRole, Made>>>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isMade = (value: unknown): value is Made =>
  isRecord(value) &&
  typeof value.id === "string" &&
  value.id.trim() !== "" &&
  typeof value.model === "string" &&
  value.model.trim() !== "" &&
  (value.routine === null || (typeof value.routine === "string" && value.routine.trim() !== ""));
const isBook = (value: unknown): value is Book =>
  isRecord(value) &&
  Object.values(value).every(
    (team) =>
      isRecord(team) &&
      new Set(Object.values(team).map((made) => isMade(made) && made.id)).size === Object.keys(team).length &&
      Object.entries(team).every(([role, made]) => ["maker", "poster", "checker"].includes(role) && isMade(made)),
  );

const FILE = "xray-content-team-v1.json";
/** While Claude Code has not told its list yet. */
const USUAL_OPUS = "claude-opus-5-6";
const OPUS = /^claude-opus-(\d+)(?:-(\d{1,2}))?$/;
const age = (id: string): number => {
  const found = OPUS.exec(id);
  return found ? Number(found[1]) * 100 + Number(found[2] ?? 0) : -1;
};
/** The newest Opus that this computer can use. */
export function latestOpus(models: readonly AgentModelOption[]): Pick<AgentModelOption, "id" | "defaultReasoningEffort"> {
  const opus = models.filter((model) => model.provider === "claude" && age(model.id) >= 0);
  return opus.reduce<Pick<AgentModelOption, "id" | "defaultReasoningEffort">>(
    (best, model) => (age(model.id) > age(best.id) || model.id === best.id ? model : best),
    { id: USUAL_OPUS, defaultReasoningEffort: "medium" },
  );
}

/** The three agents that make films, put them online and look every day how it goes: one team for a project. */
export function createContentTeam({
  folder: dataFolder,
  service,
  sidebarPins,
  sender,
}: {
  folder: string;
  service: Service;
  sidebarPins: SidebarPinStore;
  sender: () => ConversationMessageSender | undefined;
}) {
  const file = join(dataFolder, FILE);
  const read = (): Book => {
    if (!existsSync(file)) return {};
    // a file that cannot be read must not look like an empty one: the team would be made a second time and post twice
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isBook(value)) throw new Error("The list of the content agents is damaged.");
    return value;
  };
  const write = (book: Book): void => {
    writeFileSync(`${file}.new`, JSON.stringify(book, null, 1));
    renameSync(`${file}.new`, file);
  };
  const keyOf = (project: string) => {
    let path = resolve(project);
    try {
      path = realpathSync.native(path); // the same folder through a link is the same team
    } catch {
      // not there at the moment: its written path has to do
    }
    return process.platform === "win32" ? path.toLowerCase() : path;
  };
  const routineOf = (made: Made) => (made.routine ? service.listRoutines(made.id).find((routine) => routine.id === made.routine) : undefined);

  const state = (project: string, specs: readonly ContentSpec[]): ContentBot[] => {
    const team = read()[keyOf(project)] ?? {};
    const agents = new Map(service.listAgents().map((agent) => [agent.id, agent]));
    const busy = new Set(service.getRuntimeSnapshot().activeTurns.map((turn) => turn.agentId));
    return specs.map((spec) => {
      const made = team[spec.role];
      const agent = made ? agents.get(made.id) : undefined;
      if (!made || !agent) return { role: spec.role, name: spec.name, id: "", model: "", working: false, on: null, next: "" };
      const routine = routineOf(made);
      return {
        role: spec.role,
        name: agent.name,
        id: agent.id,
        model: agent.model,
        working: busy.has(agent.id),
        on: spec.routine ? (routine?.active ?? false) : null,
        next: routine?.active && "nextRunAt" in routine.trigger ? routine.trigger.nextRunAt : "",
        look: botLook(agent),
      };
    });
  };

  const make = async (project: string, specs: readonly ContentSpec[]): Promise<void> => {
    const book = read();
    const team = (book[keyOf(project)] ??= {});
    const model = latestOpus(service.listModels());
    const fresh: string[] = [];
    for (const spec of specs) {
      let made = team[spec.role];
      const seed = `xray-content-${spec.role}`;
      if (!made || !service.listAgents().some((agent) => agent.id === made?.id)) {
        // the app may have ended between making it and writing it down
        const known = service.listAgents().find((agent) => agent.avatarSeed === seed && agent.description.trim().toLowerCase() === spec.description.trim().toLowerCase());
        const agent = known ?? await runCauseEffect(
          service.createAgentProfile({
            name: spec.name,
            title: spec.title,
            description: spec.description,
            avatarSeed: seed,
            avatarHue: null,
            provider: "claude",
            model: model.id,
            reasoningEffort: model.defaultReasoningEffort,
          }),
        );
        made = { id: agent.id, model: known ? known.model : model.id, routine: null };
        team[spec.role] = made;
        write(book); // at once: when the next step fails, trying again goes on from here
        fresh.push(agent.id);
      }
      if (spec.routine && !routineOf(made)) {
        const { name, instruction, time } = spec.routine;
        const agentId = made.id;
        made.routine = service.listRoutines(agentId).find((routine) => routine.name === name)?.id ?? service.createRoutine({
          agentId,
          name,
          instruction,
          active: true,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          schedule: { kind: "daily", time },
          limitPolicy: "wait",
          missedPolicy: "run-once",
        }).id;
        write(book);
      }
    }
    if (fresh.length > 0) {
      const pins = sidebarPins.snapshot(OWNER_PIN_KEY).items;
      await Effect.runPromise(sidebarPins.set(OWNER_PIN_KEY, [...pins, ...fresh.map((id) => ({ kind: "agent" as const, id }))]));
    }
  };

  /** A newer Opus came out: the three take it, unless the person has chosen another model for one of them. */
  const keepNew = async (project: string): Promise<void> => {
    const book = read();
    const team = book[keyOf(project)];
    if (!team) return;
    const newest = latestOpus(service.listModels());
    for (const made of Object.values(team)) {
      const agent = service.listAgents().find((candidate) => candidate.id === made.id);
      if (!agent || agent.model !== made.model || age(newest.id) <= age(made.model)) continue;
      await runCauseEffect(service.updateAgent({ agentId: made.id, provider: "claude", model: newest.id, reasoningEffort: newest.defaultReasoningEffort }));
      made.model = newest.id;
      write(book);
    }
  };

  let line: Promise<unknown> = Promise.resolve();
  return {
    /** One after the other, so that two presses never make two teams. */
    ask(project: string, specs: readonly ContentSpec[], ask: ContentAsk): Promise<ContentBot[]> {
      const run = async (): Promise<ContentBot[]> => {
        if (ask.what === "make") await make(project, specs);
        await keepNew(project);
        const team = read()[keyOf(project)] ?? {};
        if (ask.what === "on" || ask.what === "off") {
          for (const made of Object.values(team)) {
            const routine = routineOf(made);
            if (routine) service.updateRoutine({ agentId: made.id, routineId: routine.id, active: ask.what === "on" });
          }
        } else if (ask.what === "say" || ask.what === "run") {
          const made = team[ask.role];
          if (!made || !service.listAgents().some((agent) => agent.id === made.id)) throw new Error("This agent does not exist yet.");
          if (ask.what === "say") {
            await runCauseEffect(service.sendMessage({ agentId: made.id, text: ask.text, clientMessageId: randomUUID() }, sender()));
          } else {
            const routine = routineOf(made);
            if (!routine) throw new Error("This agent has no daily work.");
            await runCauseEffect(service.testRoutine({ agentId: made.id, routineId: routine.id }));
          }
        }
        return state(project, specs);
      };
      const next = line.then(run, run);
      line = next.catch(() => undefined);
      return next;
    },
  };
}
