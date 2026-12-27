import {
  AUTOMATIC_VOICE_LANGUAGE,
  defaultVoiceSettings,
  ENGLISH_VOICE_MODEL_ID,
  type HostAnalytics,
  isPreferredVoiceLanguages,
  type VoiceSettings,
  WHISPER_LANGUAGES,
  WORKFLOWS_USAGE_ID,
} from "@openbot/contracts/ipc";
import { meansStop } from "@openbot/contracts/spoken-languages";
import type { AgentService } from "../../backend/agent-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { VoiceTranscriptionService } from "../voice-transcription-service";
import type { SpeechFiles, XrayServices } from "./xray-host";

/** The settings for the languages that the person chose; one that only hears English when that is all. */
export function settingsFor(languages: readonly string[]): VoiceSettings {
  const all = languages.includes("en") ? languages : [...languages, "en"]; // people mix it into every language
  if (!isPreferredVoiceLanguages(all)) throw new Error("Choose up to eleven languages.");
  return all.length === 1
    ? { modelId: ENGLISH_VOICE_MODEL_ID, language: "en", preferredLanguages: null }
    : { modelId: ENGLISH_VOICE_MODEL_ID, language: AUTOMATIC_VOICE_LANGUAGE, preferredLanguages: all };
}

const day = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

/** What the bots used, in the few numbers that the page shows. */
export function botUsage(report: HostAnalytics, everybody: HostAnalytics, names: ReadonlyMap<string, string>) {
  const providers = new Map<
    string,
    { provider: string; input: number; cachedInput: number; output: number; tokens: number; requests: number; cost: number | null }
  >();
  for (const row of report.models) {
    const sum = providers.get(row.provider) ?? { provider: row.provider, input: 0, cachedInput: 0, output: 0, tokens: 0, requests: 0, cost: null };
    sum.input += (row.uncachedInput ?? 0) + (row.cacheCreation ?? 0);
    sum.cachedInput += row.cachedInput ?? 0;
    sum.output += row.output ?? 0;
    sum.tokens += row.processedTokens;
    sum.requests += row.turns;
    if (row.estimatedCostUsd !== null) sum.cost = (sum.cost ?? 0) + row.estimatedCostUsd;
    providers.set(row.provider, sum);
  }
  return {
    total: report.totals.processedTokens,
    requests: report.totals.turns,
    cost: report.totals.estimatedCostUsd,
    providers: [...providers.values()].sort((a, b) => b.tokens - a.tokens),
    models: report.models.map(({ provider, model, processedTokens }) => ({ provider, model, tokens: processedTokens })).sort((a, b) => b.tokens - a.tokens).slice(0, 40),
    bots: everybody.agents.map(({ agentId, processedTokens }) => ({
      id: agentId,
      tokens: processedTokens,
      provider: "",
      gone: !names.has(agentId) && agentId !== WORKFLOWS_USAGE_ID,
      name: names.get(agentId) ?? (agentId === WORKFLOWS_USAGE_ID ? "Workflows" : "A bot that was deleted"),
    })),
    days: report.daily.map(({ date, processedTokens }) => ({ day: date, tokens: processedTokens })),
  };
}

export function createXrayServices({
  voice,
  service,
  locale,
  country,
  contentTeam,
}: {
  voice: VoiceTranscriptionService;
  service: AgentService;
  locale: () => string;
  country: () => string;
  contentTeam: XrayServices["contentTeam"];
}): XrayServices {
  const state = async (get: boolean): Promise<SpeechFiles> => {
    const status = await runCauseEffect(get ? voice.prepareModel() : voice.getModelStatus());
    const { languages, files } = await runCauseEffect(voice.getSpoken());
    const usual = defaultVoiceSettings(locale(), country());
    const open = files.find((file) => file.phase !== "ready");
    const settings = voice.getSettings();
    return {
      phase: status.phase,
      progress: status.progress ?? 0,
      note: status.message ?? "",
      languages: languages ? [...languages] : settings.modelId === ENGLISH_VOICE_MODEL_ID && settings.language !== AUTOMATIC_VOICE_LANGUAGE ? [settings.language] : [],
      all: [...WHISPER_LANGUAGES],
      usual: usual.preferredLanguages ? [...usual.preferredLanguages] : ["en"],
      more: files.length === 0 ? "none" : (open?.phase ?? "ready"),
      morePercent: open?.progress ?? 0,
    };
  };
  return {
    contentTeam,
    async speech(action, input) {
      if (action === "languages") {
        if (!Array.isArray(input) || !input.every((code): code is string => typeof code === "string")) throw new Error("Choose at least one language.");
        await runCauseEffect(voice.setSettings(settingsFor(input)));
        if ((await runCauseEffect(voice.getModelStatus())).phase === "ready") void runCauseEffect(voice.prepareModel()).catch(() => undefined); // the files for the new languages
      }
      return state(action === "get");
    },
    async hear(wav) {
      if ((await runCauseEffect(voice.getModelStatus())).phase !== "ready")
        throw new Error("X-RAY on your computer needs its speech files first. Press the microphone in OpenDive there once.");
      const { text, also } = await runCauseEffect(voice.transcribe(wav));
      return { text: text.trim(), ...(also ? { also } : {}), stop: meansStop(text) };
    },
    async aiProfiles(list) {
      await runCauseEffect(service.linkProfiles(list));
    },
    async botUsage(days, bot) {
      const start = new Date();
      start.setDate(start.getDate() - days + 1);
      const range = { startDate: day(start), endDate: day(new Date()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
      const everybody = await runCauseEffect(service.getHostAnalytics(range));
      const report = bot === null ? everybody : await runCauseEffect(service.getHostAnalytics({ ...range, agentId: bot }));
      const agents = service.listAgents();
      const usage = botUsage(report, everybody, new Map(agents.map((agent) => [agent.id, agent.name])));
      // every bot is there, also one that has used nothing yet
      const used = new Map(usage.bots.map((entry) => [entry.id, entry]));
      for (const agent of agents) {
        const entry = used.get(agent.id);
        if (entry) entry.provider = agent.provider;
        else usage.bots.push({ id: agent.id, name: agent.name, tokens: 0, provider: agent.provider, gone: false });
      }
      return usage;
    },
  };
}
