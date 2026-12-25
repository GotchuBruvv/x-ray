import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_VOICE_MODEL_IDS, type LocalVoiceModelId } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";

const SMALL = vi.hoisted(() => (name: string) => [
  { name: "tokens.txt", url: `https://example.com/${name}`, bytes: name.length, sha256: "" },
]);
vi.mock("@openbot/contracts/speech-models", async (original) => {
  const real = await original<typeof import("@openbot/contracts/speech-models")>();
  const { createHash: hash } = await import("node:crypto");
  const files = (name: string) => SMALL(name).map((file) => ({ ...file, sha256: hash("sha256").update(name).digest("hex") }));
  return { ...real, PARAKEET_MODEL_FILES: files("parakeet"), COHERE_NANO_MODEL_FILES: files("nano") };
});

const { VoicePreferenceStore } = await import("./voice-preference-store");
const { VoiceTranscriptionService } = await import("./voice-transcription-service");
const { VOICE_RUNTIME_ADDON } = await import("./voice-model-service");
const { defaultVoiceSettings } = await import("@openbot/contracts/ipc");

let home = "";
afterEach(() => rmSync(home, { recursive: true, force: true }));

function service(options: { parakeet: boolean; locale?: string }) {
  home = mkdtempSync(join(tmpdir(), "xray-voice-"));
  const directory = (id: LocalVoiceModelId) => join(home, id);
  mkdirSync(join(home, "runtime"));
  writeFileSync(join(home, "runtime", VOICE_RUNTIME_ADDON), "");
  if (options.parakeet) {
    mkdirSync(directory("parakeet-tdt-0.6b-v3"));
    writeFileSync(join(directory("parakeet-tdt-0.6b-v3"), "tokens.txt"), "parakeet");
  }
  const preferences = new VoicePreferenceStore(join(home, "voice.json"), () => defaultVoiceSettings(options.locale ?? "en-IN"));
  const asked: string[] = [];
  let arrive: () => void = () => {};
  const waiting = new Promise<void>((done) => {
    arrive = done;
  });
  const key = { get: () => null } as never;
  const voice = new VoiceTranscriptionService({
    resourcesRoot: home,
    modelDirectories: Object.fromEntries(LOCAL_VOICE_MODEL_IDS.map((id) => [id, directory(id)])) as Record<LocalVoiceModelId, string>,
    preferences,
    apiKeys: { elevenlabs: key, groq: key },
    spawnHost: () => {
      let answer: (response: never) => void = () => {};
      return {
        send: (question: { id: number; modelDirectory: string; language: string }) => {
          asked.push(`${question.modelDirectory.slice(home.length + 1)} ${question.language}`.trim());
          queueMicrotask(() => answer({ id: question.id, text: "hello" } as never));
        },
        onResponse: (listen: typeof answer) => {
          answer = listen;
        },
        onExit: () => {},
        kill: () => {},
        stop: () => {},
      } as never;
    },
    openStreamSocket: (() => {}) as never,
    modelFetch: async () => {
      await waiting;
      return new Response("nano");
    },
  });
  return { voice, preferences, asked, arrive };
}
const wav = new Uint8Array(44 + 32_000);

test("the test files are what the mock says", () => {
  expect(createHash("sha256").update("nano").digest("hex")).toHaveLength(64);
  expect(defaultVoiceSettings("en-IN").modelId).toBe("cohere-transcribe-2.0-nano");
  expect(defaultVoiceSettings("de-DE").modelId).toBe("parakeet-tdt-0.6b-v3");
  expect(defaultVoiceSettings("hi-IN").modelId).toBe("whisper-turbo");
});

test("an update goes on hearing with the earlier model until the better one is here", async () => {
  const { voice, asked, arrive } = service({ parakeet: true });
  expect(await Effect.runPromise(voice.prepareModel())).toMatchObject({ modelId: "parakeet-tdt-0.6b-v3", phase: "ready" });
  expect(await Effect.runPromise(voice.transcribe(wav))).toEqual({ text: "hello" });
  expect(new Set(asked)).toEqual(new Set(["parakeet-tdt-0.6b-v3"]));
  arrive();
  await vi.waitFor(() => expect(asked.at(-1)).toBe("cohere-transcribe-2.0-nano en"));
  expect(await Effect.runPromise(voice.getModelStatus())).toMatchObject({ modelId: "cohere-transcribe-2.0-nano", phase: "ready" });
  await Effect.runPromise(voice.transcribe(wav));
  expect(asked.at(-1)).toBe("cohere-transcribe-2.0-nano en");
  await Effect.runPromise(voice.shutdown());
});

test("a new installation gets the better model, and a choice of the person stays", async () => {
  const fresh = service({ parakeet: false });
  fresh.arrive();
  expect(await Effect.runPromise(fresh.voice.prepareModel())).toMatchObject({ modelId: "cohere-transcribe-2.0-nano", phase: "ready" });
  await Effect.runPromise(fresh.voice.shutdown());
  rmSync(home, { recursive: true, force: true });
  const chosen = service({ parakeet: true });
  await Effect.runPromise(chosen.preferences.set({ modelId: "parakeet-tdt-0.6b-v3", language: "automatic", preferredLanguages: null }));
  chosen.arrive();
  await Effect.runPromise(chosen.voice.prepareModel());
  await Effect.runPromise(chosen.voice.transcribe(wav));
  expect(new Set(chosen.asked)).toEqual(new Set(["parakeet-tdt-0.6b-v3"]));
  await Effect.runPromise(chosen.voice.shutdown());
});
