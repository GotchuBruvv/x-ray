import { accounts, forBot } from "./xray-accounts";
import { isAbsolute } from "node:path";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { type DynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { z } from "zod";
import { type OpenBotToolResponse, openBotToolFailure, openBotToolResult } from "./agent/routine-tools";
import { stepLabel } from "./agent/step-labels";
import { fileChangePaths, shellReadPaths } from "./agent/thread-file-history";
import { browserTool, openBotTool, toolUsage, toThreadItem } from "./agent/thread-items";
import { getRecord, getString } from "./protocol";
import { botLook } from "../xray-look";
import { START_BUILD_SHAPE, USE_PROFILE_SHAPE } from "./xray-tools";

/**
 * The bots' link to X-RAY's Build and its live map. X-RAY runs in the main process and connects itself here once it
 * has started; without it the tools say so, and no step is reported.
 */
export interface XrayBotStep {
  bot: { look: ReturnType<typeof botLook>; id: string; name: string; provider: string; model: string | null; folder: string | null };
  id: string;
  what: "begin" | "end" | "step" | "done" | "failed";
  tool?: string;
  detail?: string;
  read?: string[];
  wrote?: string[];
  url?: string;
  query?: string;
  to?: Omit<XrayBotStep["bot"], "folder">;
}

export interface XrayBots {
  projects(): Promise<{ folder: string; name: string; changed: number; building: boolean; browser: string | null }[]>;
  startBuild(
    request: string,
    folders: string[],
  ): Promise<{ started: { id: string; folder: string }[]; failed: { folder: string; why: string }[] } | null>;
  builds(): Record<string, unknown>[];
  step(step: XrayBotStep): void;
}

let bots: XrayBots | null = null;
export function connectXray(next: XrayBots | null): void {
  bots = next;
}

export type XrayBot = Pick<AgentSummary, "id" | "name" | "provider" | "model" | "avatarSeed" | "avatarHue" | "avatarColor"> & { workspacePath?: string | null };
const about = (agent: XrayBot): XrayBotStep["bot"] => ({
  look: botLook(agent),
  id: agent.id,
  name: agent.name,
  provider: agent.provider,
  model: agent.model,
  folder: agent.workspacePath ?? null,
});

/** A bot begins or ends its turn. */
export function reportXrayTurn(agent: XrayBot | undefined, turnId: string, begins: boolean): void {
  if (agent) bots?.step({ bot: about(agent), id: turnId, what: begins ? "begin" : "end" });
}

const KIND_NAMES: Partial<Record<string, string>> = {
  command: "Terminal",
  file_change: "Change files",
  file_read: "Read files",
  web_search: "Web search",
  web_fetch: "Open page",
  image_generation: "Make image",
  video_generation: "Make video",
  subagent: "Helper",
};
/** Housekeeping of the app that says nothing about the work. */
const QUIET = /^(?:tool_|toolsearch|react_to_|remember$|forget_|search_memories$|routine_no_update$)/iu;

/** What a tool was asked is told when it starts, and often left out when it ends. */
const asked = new Map<string, { query?: string; url?: string }>();
const ASKED_LIMIT = 300;
const questionOf = (item: object, args: unknown): { query?: string; url?: string } => {
  const query = getString(item, "query") ?? getString(args, "query");
  const url = getString(item, "url") ?? getString(args, "url");
  return { ...(query ? { query } : {}), ...(url ? { url } : {}) };
};

/** One step of a bot for the live map: which tool, which files and pages. Never what was written or answered. */
export function xrayStep(
  value: DynamicRecord,
  completed: boolean,
  filePaths: readonly string[],
  findBot: (id: string) => XrayBot | undefined,
): Omit<XrayBotStep, "bot"> | null {
  const item = toThreadItem(value);
  const id = item && getString(item, "id");
  const used = item && toolUsage(item);
  if (!item || !id || !used) return null;
  const own = openBotTool(item);
  const page = browserTool(item);
  const name = page ? "Browser" : (own ?? KIND_NAMES[used.kind] ?? used.tool ?? getString(item, "name"));
  if (!name || QUIET.test(name)) return null;
  const outer = getRecord(item, "arguments");
  const args = getRecord(outer, "arguments") ?? outer;
  const label = stepLabel(item);
  const question = { ...asked.get(id), ...questionOf(item, args) };
  if (completed) asked.delete(id);
  else if (question.query || question.url) {
    asked.set(id, question);
    if (asked.size > ASKED_LIMIT) asked.delete(asked.keys().next().value ?? id);
  }
  const what = !completed ? "step" : used.failed ? "failed" : "done";
  const step: Omit<XrayBotStep, "bot"> = {
    id,
    what,
    tool: own && !page ? own.replaceAll("_", " ") : name,
    ...(label ? { detail: label } : {}),
  };
  if (own === "send_message" && !completed) {
    const recipients = args?.recipientAgentIds;
    const to = Array.isArray(recipients) ? recipients.find(isString) : undefined;
    const target = to && findBot(to);
    if (target) {
      const { id, name, provider, model, look } = about(target);
      return { ...step, to: { id, name, provider, model, look } };
    }
  }
  if (what !== "done") return step;
  const changed = used.kind === "file_change";
  const wrote = [...(changed ? filePaths : []), ...fileChangePaths(item)].filter((path) => isAbsolute(path));
  const read = [...(changed ? [] : filePaths), ...shellReadPaths(item)].filter((path) => isAbsolute(path));
  if (wrote.length > 0) step.wrote = [...new Set(wrote)];
  if (read.length > 0) step.read = [...new Set(read)];
  const { query, url } = question;
  if (query && (used.kind === "web_search" || own === "web_search")) step.query = query;
  if (url && (page || used.kind === "web_fetch")) step.url = url;
  return step;
}

export function reportXrayItem(
  agent: XrayBot | undefined,
  item: DynamicRecord,
  completed: boolean,
  filePaths: readonly string[],
  findBot: (id: string) => XrayBot | undefined,
): void {
  if (!bots || !agent) return;
  try {
    const step = xrayStep(item, completed, filePaths, findBot);
    if (step) bots.step({ bot: about(agent), ...step });
  } catch {
    // the map is only a view: a step that it cannot read must never disturb the bot
  }
}

/** The question to the person can stay open for long, and a tool call must not wait that long. */
const ASK_MS = 50_000;

export async function runXrayTool(tool: string, args: unknown, external: boolean, agent = "", thread = ""): Promise<OpenBotToolResponse> {
  if (external) return openBotToolFailure("Only the user of this app can work with their projects, not a chat outside it.");
  if (tool === "list_accounts") {
    try { return openBotToolResult({ accounts: forBot(await accounts?.list(agent) ?? []) }); }
    catch { return openBotToolFailure("Could not check Accounts."); }
  }
  if (tool === "use_account_profile") {
    const wanted = z.strictObject(USE_PROFILE_SHAPE).safeParse(args ?? {});
    if (!wanted.success || !accounts) return openBotToolFailure("Give profile as a name from list_accounts.");
    const problem = accounts.use(agent, thread, wanted.data.profile);
    return problem ? openBotToolFailure(problem) : openBotToolResult({ status: "ok", next: "Open the site in a new tab. Tabs that are open already keep their old accounts." });
  }
  const link = bots;
  if (!link) return openBotToolFailure("X-RAY's Build is not running here. Tell the user to open the Build page once.");
  if (tool === "list_projects") {
    const projects = (await link.projects()).map(({ changed, browser: _browser, ...project }) => ({
      ...project,
      changed: new Date(changed).toISOString(),
    }));
    return openBotToolResult({
      projects,
      ...(projects.length === 0 ? { next: "Tell the user to choose a folder with projects on X-RAY's Home page." } : {}),
    });
  }
  if (tool === "build_status") return openBotToolResult({ builds: link.builds() });
  const parsed = z.strictObject(START_BUILD_SHAPE).safeParse(args ?? {});
  if (!parsed.success) return openBotToolFailure("Give request, and projects only as folders from list_projects.");
  const starting = link.startBuild(parsed.data.request, parsed.data.projects ?? []).then(
    (result) =>
      result
        ? openBotToolResult({
            status: "started",
            ...result,
            next: "Tell the user in one or two sentences what is being built, where, and that they can follow it on the Build page. Do not wait for it. Use build_status when the user asks.",
          })
        : openBotToolResult({ status: "declined", next: "The user said no in the window. Do not ask again unprompted." }),
    (error: unknown) => openBotToolFailure(error instanceof Error ? error.message : "The build could not be started."),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Promise<OpenBotToolResponse>((done) => {
    timer = setTimeout(
      () =>
        done(
          openBotToolResult({
            status: "waiting_for_user",
            next: "A window of X-RAY asks the user to confirm. Tell them, and end your turn. The build starts when they agree; do not call start_build again for it.",
          }),
        ),
      ASK_MS,
    );
  });
  return Promise.race([starting, waiting]).finally(() => clearTimeout(timer));
}
