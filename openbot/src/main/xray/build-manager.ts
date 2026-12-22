import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Effect } from "effect";
import type { AgentService } from "../../backend/agent-service";
import { BUILD_MANAGER_SEED } from "../../xray-pages";
import { runCauseEffect } from "../../backend/effect-boundary";
import { readSetupState } from "../setup-store";
import { OWNER_PIN_KEY, type SidebarPinStore } from "../sidebar-pin-store";

const logger = createOpenBotLogger("x-ray");
const MADE_FILE = "xray-build-manager-v1.json";
const SETUP_FILE = "openbot-setup-v2.json";
const CHECK_MS = 4_000;

const PROFILE = {
  name: "Build Manager",
  title: "Starts builds in all your projects",
  description: [
    "You manage the user's software projects with X-RAY's Build.",
    "One request from the user is enough to begin. Look at openbot.list_projects, decide which projects the request is about, and call openbot.start_build with the full request and those folders. For something new, leave out the folders.",
    "Do not write the code yourself, and do not ask for details that the builders can decide. Ask only when several projects fit equally well.",
    "When the user asks how it goes, call openbot.build_status and answer in a few plain sentences: what is done, what runs, and what needs the user.",
    "For anything that is not about building, help as any other agent does.",
  ].join("\n"),
} as const;

/**
 * Adds the Build Manager to the bots once, after the first setup, and pins it. The person can change or delete it like
 * any other bot; it does not come back.
 */
export function addBuildManager(
  folder: string,
  { service, sidebarPins }: { service: AgentService; sidebarPins: SidebarPinStore },
): () => void {
  const made = join(folder, MADE_FILE);
  if (existsSync(made)) return () => undefined;
  let working = false;
  const timer = setInterval(() => {
    if (working) return;
    working = true;
    void add()
      .catch((error: unknown) => {
        logger.warn("The Build Manager was not added.", toLogValue(error));
        clearInterval(timer);
      })
      .finally(() => {
        working = false;
      });
  }, CHECK_MS);
  timer.unref();

  async function add(): Promise<void> {
    if (!(await runCauseEffect(readSetupState(join(folder, SETUP_FILE)))).completed) return;
    clearInterval(timer);
    const agent = await runCauseEffect(
      service.createAgentProfile({ ...PROFILE, avatarSeed: BUILD_MANAGER_SEED, avatarHue: null, startOnRunnableProvider: true }),
    );
    writeFileSync(made, JSON.stringify({ agentId: agent.id }));
    const pins = sidebarPins.snapshot(OWNER_PIN_KEY).items;
    await Effect.runPromise(sidebarPins.set(OWNER_PIN_KEY, [{ kind: "agent", id: agent.id }, ...pins]));
  }

  return () => clearInterval(timer);
}
