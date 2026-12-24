import { VOICE_AUDIO_LIMITS, VOICE_MODELS } from "@openbot/contracts/ipc";
import { samplesToWav } from "@openbot/ui/voice-recording";
import { createSignal } from "solid-js";
import { microphoneName, silentMicrophoneText, voiceCaptureError, voiceTranscriptionError } from "../features/conversation/voice-status";

const PREVIEW_MS = 350;
/** This much quiet after speech ends a request. */
const PAUSE_MS = { whole: 480, unknown: 800, open: 1_500 } as const;
const UNFINISHED = /(?:,|\b(?:and|then|to|the|a|an|in|into|on|for|with|of|open|type|write|click|press|go|search|my|or|called|named|um|uh))$/iu;
const LONGEST_MS = Math.min(60, VOICE_AUDIO_LIMITS.maximumSeconds - 1) * 1_000;
const WORD = /[\p{L}\p{N}]/u;

/** off, asks: the speech files are missing and the person decides, loading, listening */
export type HearingPhase = "off" | "asks" | "loading" | "listening";

/** Who stops after "and then" goes on in a moment; a whole sentence is carried out at once. */
export function pauseAfter(words: string): number {
  const text = words.trim().replace(/[.…]+$/u, "");
  if (!text) return PAUSE_MS.unknown;
  return UNFINISHED.test(text) ? PAUSE_MS.open : PAUSE_MS.whole;
}

const BLOCK = 1024;
const QUEUE = 6;
export const RATE = 16_000;
/** Kept from before somebody is loud enough, so that the first sound of a word is not cut off. */
const BEFORE_MS = 450;

/** How loud a piece of sound is, in decibels. */
export function decibels(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return 20 * Math.log10(Math.max(Math.sqrt(sum / Math.max(1, samples.length)), 1e-5));
}

/**
 * Cuts an endless recording into what was said. It learns how loud the room is, so a quiet microphone is heard as well as a
 * loud one, and it never stops: the next sentence can begin while the last one is still being written down.
 */
export function createEar(pause: () => number, longest = LONGEST_MS) {
  let room = Number.NaN;
  let blocks: Float32Array[] = [];
  let loud = 0;
  let quiet = 0;
  let speaking = false;
  const ms = (list: readonly Float32Array[]) => (list.reduce((sum, block) => sum + block.length, 0) / RATE) * 1000;
  const reset = () => {
    blocks = [];
    loud = quiet = 0;
    speaking = false;
  };
  return {
    get speaking() {
      return speaking;
    },
    /** what was said since the last sentence */
    get blocks(): readonly Float32Array[] {
      return blocks;
    },
    reset,
    /** Gives the sentence when it is over. */
    hear(block: Float32Array): { level: number; said: Float32Array[] | null } {
      const now = decibels(block);
      const length = ms([block]);
      // quieter counts at once, louder slowly; a voice does not become the room within a sentence
      if (now > -95) room = Number.isNaN(room) ? Math.min(now, -45) : now < room ? now : Math.min(now, room + (speaking ? 0.4 : 3) * (length / 1000));
      const over = Number.isNaN(room) ? 0 : now - room;
      const voice = over > 9 && now > -62;
      blocks.push(block);
      if (voice) {
        loud += length;
        quiet = 0;
        if (loud >= 110) speaking = true;
      } else {
        quiet += length;
        if (!speaking && quiet > 200) loud = 0;
      }
      const level = Math.min(1, Math.max(0, (over - 6) / 24));
      if (!speaking) {
        while (blocks.length > 1 && ms(blocks.slice(1)) >= BEFORE_MS) blocks.shift();
        return { level, said: null };
      }
      if (quiet < pause() && ms(blocks) < longest) return { level, said: null };
      const said = blocks;
      reset();
      return { level, said };
    },
  };
}

/** Said while OpenDive works. Only the ways to stop count: a yes must be pressed, because a video could say it too. */
export function meansStop(text: string): boolean {
  return /^(?:please |no,? |okay,? |hey,? )*(?:stop|cancel|halt|abort|wait|no|quit)\b/iu.test(text.trim()) && text.trim().split(/\s+/u).length <= 6;
}

/**
 * Listens to the person with the speech recognition of the app. By default that is a model on this computer: then nothing
 * said leaves it. Nothing is kept: a recording is gone as soon as it was written down.
 */
export function createHearing(heard: (text: string) => void) {
  const [phase, setPhase] = createSignal<HearingPhase>("off");
  const [level, setLevel] = createSignal(0);
  const [words, setWords] = createSignal("");
  const [progress, setProgress] = createSignal(0);
  const [problem, setProblem] = createSignal("");
  const [waiting, setWaiting] = createSignal(0);
  let turn = 0;
  let release: (() => void) | undefined;
  /** an answer is read aloud: that is not the person */
  let deaf = false;
  const voice = () => window.openbot.voice;

  function off(): void {
    turn += 1;
    release?.();
    release = undefined;
    deaf = talks = false;
    setPhase("off");
    setLevel(0);
    setWords("");
    setWaiting(0);
  }
  function fail(text: string): void {
    off();
    setProblem(text);
  }
  async function start(download = false): Promise<void> {
    off();
    setProblem("");
    const own = turn;
    const current = () => own === turn;
    try {
      let preview = true;
      const [settings, server] = await Promise.all([voice().getSettings(), voice().getServer()]);
      const model = VOICE_MODELS.find((candidate) => candidate.id === settings.modelId);
      if (server?.routes.dictation !== true) {
        if (model?.kind === "cloud" && model.provider === "elevenlabs") throw new Error("Choose a speech model on this computer first, in Settings, Voice.");
        preview = model?.livePreview ?? false;
        let status = await voice().getModelStatus();
        if (!current()) return;
        if (status.phase !== "ready") {
          if (!download && status.phase !== "downloading") {
            setPhase("asks");
            return;
          }
          setPhase("loading");
          setProgress(0);
          let over = false;
          const ready = voice().prepareModel().finally(() => {
            over = true;
          });
          while (!over && current()) {
            await Promise.race([ready.catch(() => undefined), new Promise((next) => setTimeout(next, 500))]);
            if (!over) setProgress((await voice().getModelStatus()).progress ?? 0);
          }
          if (!current()) return void ready.catch(() => undefined);
          status = await ready;
          if (status.phase !== "ready") throw new Error(status.message ?? "The speech files could not be downloaded.");
        } else void voice().prepareModel().catch(() => undefined); // it loads while the person speaks
      }
      if (!current()) return;
      await listen(own, preview);
    } catch (error) {
      if (current()) fail(error instanceof DOMException ? voiceCaptureError(error) : voiceTranscriptionError(error));
    }
  }
  /** sentences are handed on in the order in which they were said */
  let line: Promise<void> = Promise.resolve();
  let talks = false;
  async function listen(own: number, preview: boolean): Promise<void> {
    const current = () => own === turn;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    const shut = () => {
      for (const track of stream.getTracks()) track.stop();
    };
    if (!current()) return shut();
    // from here on the microphone is open: whatever goes wrong, it is closed again
    release = shut;
    const context = new AudioContext({ sampleRate: RATE });
    const source = context.createMediaStreamSource(stream);
    const tap = context.createScriptProcessor(BLOCK, 1, 1);
    release = () => {
      tap.onaudioprocess = null;
      source.disconnect();
      tap.disconnect();
      void context.close();
      shut();
    };
    if (context.state === "suspended") await context.resume();
    if (!current()) return;
    const ear = createEar(() => pauseAfter(words()));
    const written = async (blocks: readonly Float32Array[]) => {
      const all = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
      let at = 0;
      for (const block of blocks) {
        all.set(block, at);
        at += block.length;
      }
      return (await voice().transcribe({ audio: samplesToWav(all) })).text.trim();
    };
    const opened = performance.now();
    let sound = false;
    let looked = 0;
    let sentence = 0;
    let previewing = false;
    tap.onaudioprocess = (event) => {
      if (!current()) return;
      const block = new Float32Array(event.inputBuffer.getChannelData(0));
      if (!sound) {
        sound = block.some((sample) => sample !== 0);
        if (!sound && performance.now() - opened > 6_000) return fail(silentMicrophoneText(microphoneName(stream)));
      }
      if (deaf) {
        ear.reset();
        setLevel(0);
        return;
      }
      const { level: loudness, said } = ear.hear(block);
      setLevel(loudness);
      talks = ear.speaking;
      if (said) {
        const over = performance.now();
        sentence += 1;
        setWords("");
        // a computer that cannot keep up: better to miss one sentence than to answer minutes late
        if (waiting() >= QUEUE) return setProblem("Too much at once. Please say the last one again.");
        setWaiting((count) => count + 1);
        line = line
          .then(() => (current() ? written(said) : ""))
          .then(
            (text) => {
              if (!current()) return;
              document.documentElement.dataset.heardMs = String(Math.round(performance.now() - over)); // for scripts/dive-check.mjs
              if (WORD.test(text)) heard(text);
            },
            (error) => {
              if (current()) setProblem(voiceTranscriptionError(error)); // it goes on listening: the next sentence may work
            },
          )
          .finally(() => {
            if (current()) setWaiting((count) => Math.max(0, count - 1));
          });
        return;
      }
      const now = performance.now();
      if (!preview || !ear.speaking || previewing || waiting() > 0 || now - looked < PREVIEW_MS) return;
      looked = now;
      previewing = true;
      const mine = sentence;
      void written(ear.blocks.slice())
        .then((text) => {
          if (current() && mine === sentence) setWords(text);
        })
        .catch(() => undefined)
        .finally(() => {
          previewing = false;
        });
    };
    source.connect(tap);
    tap.connect(context.destination); // it stays silent: nothing is written to its output
    // a headset that was switched off, or another program that took the microphone: the usual one is opened instead
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (!current()) return;
      release?.();
      release = undefined;
      setTimeout(() => {
        if (current()) void listen(own, preview).catch((error: unknown) => current() && fail(error instanceof DOMException ? voiceCaptureError(error) : voiceTranscriptionError(error)));
      }, 400);
    });
    setPhase("listening");
  }
  return {
    phase,
    level,
    words,
    progress,
    problem,
    start,
    off,
    /** While an answer is read aloud, nothing is heard. The microphone stays open. */
    cover: (on: boolean) => {
      deaf = on;
    },
    /** somebody is in the middle of a sentence, or it is being written down */
    amid: () => talks || waiting() > 0,
    /** something was said and is being written down */
    understanding: () => waiting() > 0,
    /** whether the microphone is open or about to be */
    active: () => phase() !== "off" && phase() !== "asks",
  };
}
