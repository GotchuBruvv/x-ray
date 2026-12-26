import { VOICE_AUDIO_LIMITS, VOICE_MODELS } from "@openbot/contracts/ipc";
import { meansStop } from "@openbot/contracts/spoken-languages";
import { samplesToWav } from "@openbot/ui/voice-recording";
import { createSignal } from "solid-js";
import { microphoneName, silentMicrophoneText, voiceCaptureError, voiceTranscriptionError } from "../features/conversation/voice-status";
import { createClauses, pauseAfter } from "./clauses";
export { pauseAfter } from "./clauses";

const PREVIEW_MS = 350;
/** After so much quiet the words are written down already, while it waits whether more comes. */
const AHEAD_MS = 160;
/** After so long a sentence is given up, so that the next ones get their turn. */
const WRITE_MS = 45_000;
/** So long the text from the pause may still take. */
const EARLY_MS = 3_000;
const LONGEST_MS = Math.min(60, VOICE_AUDIO_LIMITS.maximumSeconds - 1) * 1_000;
const WORD = /[\p{L}\p{N}]/u;

/** What was written down, and what a second model made of the same words. */
interface Words {
  text: string;
  also: string;
  unsure: boolean;
}

/** off, asks: the speech files are missing and the person decides, loading, listening */
export type HearingPhase = "off" | "asks" | "loading" | "listening";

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
  /** too quiet for a voice, but more than the room: the t at the end of a word */
  let faint = 0;
  let quiet = 0;
  let speaking = false;
  const ms = (list: readonly Float32Array[]) => (list.reduce((sum, block) => sum + block.length, 0) / RATE) * 1000;
  const reset = () => {
    blocks = [];
    loud = faint = quiet = 0;
    speaking = false;
  };
  return {
    get speaking() {
      return speaking;
    },
    /** milliseconds of sound in this sentence, faint ones included, and of quiet since */
    get loud() {
      return loud + faint;
    },
    get quiet() {
      return quiet;
    },
    /** what was said since the last sentence */
    get blocks(): readonly Float32Array[] {
      return blocks;
    },
    reset,
    /** Gives the sentence when it is over. */
    hear(block: Float32Array, reading = false): { level: number; said: Float32Array[] | null; loud?: number } {
      const now = decibels(block);
      const length = ms([block]);
      // quieter counts at once, louder slowly; a voice does not become the room within a sentence
      if (now > -95) room = Number.isNaN(room) ? Math.min(now, -45) : now < room ? now : Math.min(now, room + (speaking ? 0.4 : 3) * (length / 1000));
      const over = Number.isNaN(room) ? 0 : now - room;
      const voice = reading ? over > 18 && now > -34 : over > 9 && now > -62;
      blocks.push(reading && !voice ? new Float32Array(block.length) : block);
      if (voice) {
        loud += length;
        quiet = 0;
        if (loud >= 110) speaking = true;
      } else {
        quiet += length;
        if (speaking && over > 6 && now > -68) faint += length;
        if (!speaking && quiet > 200) loud = 0;
      }
      const level = Math.min(1, Math.max(0, (over - 6) / 24));
      if (!speaking) {
        while (blocks.length > 1 && ms(blocks.slice(1)) >= BEFORE_MS) blocks.shift();
        return { level, said: null };
      }
      if (quiet < pause() && ms(blocks) < longest) return { level, said: null };
      const said = blocks;
      const all = loud + faint;
      reset();
      return { level, said, loud: all };
    },
  };
}

/**
 * Listens to the person with the speech recognition of the app. By default that is a model on this computer: then nothing
 * said leaves it. Nothing is kept: a recording is gone as soon as it was written down.
 */
export function createHearing(/** `also`: the same words as a second model heard them */ heard: (text: string, also: string) => void, /** what was said so far; `rests`: it may be all of it */ ahead?: (text: string, rests: boolean) => void, interrupt?: () => void, allow = () => true) {
  const [phase, setPhase] = createSignal<HearingPhase>("off");
  const [level, setLevel] = createSignal(0);
  const [words, setWords] = createSignal("");
  const [progress, setProgress] = createSignal(0);
  const [problem, setProblem] = createSignal("");
  const [waiting, setWaiting] = createSignal(0);
  let turn = 0;
  let release: (() => void) | undefined;
  /** an answer is read aloud: that is not the person */
  let reading = false;
  /** goes up when the person stops everything: what was said before that is not carried out any more */
  let dropped = 0;
  let wipe = false;
  const voice = () => window.openbot.voice;

  function off(): void {
    if (talks || waiting()) ahead?.("", false);
    turn += 1;
    release?.();
    release = undefined;
    reading = talks = false;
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
    line = Promise.resolve(); // nothing from before holds this up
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
    /** what was written down last, and how much voice was in it: when no more came, it is the whole sentence */
    let latest: { sentence: number; loud: number; text: Promise<Words>; ready: boolean; /** only a first impression */ rough: boolean } | null = null;
    let sentence = 0;
    const fresh = () => createClauses((text) => {
      if (meansStop(text)) dropped++; // older recordings may still be waiting to be written down
      heard(text, "");
    });
    let clauses = fresh();
    const whole = (loud: number) => latest !== null && latest.sentence === sentence && latest.loud === loud && !latest.rough;
    const ear = createEar(() => pauseAfter(words(), whole(ear.loud) && latest?.ready === true));
    const written = async (blocks: readonly Float32Array[], quick = false): Promise<Words> => {
      const all = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
      let at = 0;
      for (const block of blocks) {
        all.set(block, at);
        at += block.length;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error("Writing down what you said took too long. Please say it again.")), WRITE_MS);
      });
      try {
        const { text, also, unsure } = await Promise.race([voice().transcribe({ audio: samplesToWav(all), ...(quick ? { quick } : {}) }), late]);
        return { text: text.trim(), also: also?.trim() ?? "", unsure: unsure === true };
      } finally {
        clearTimeout(timer);
      }
    };
    /** The text from the pause, unless it has no words in it or does not come. */
    const usable = async (early: Promise<Words> | undefined): Promise<Words | null> => {
      if (!early) return null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const words = await Promise.race([
        early.catch(() => null),
        new Promise<null>((next) => {
          timer = setTimeout(next, EARLY_MS, null);
        }),
      ]);
      clearTimeout(timer);
      return words && !words.unsure && WORD.test(words.text) ? words : null; // a guess is never carried out
    };
    /** Writes a finished sentence down and hands it on. */
    const hand = (said: readonly Float32Array[], loud: number) => {
      const over = performance.now();
      const mine = dropped;
      const part = clauses; clauses = fresh();
      const early = whole(loud) ? latest?.text : undefined;
      sentence += 1;
      setWords("");
      // a computer that cannot keep up: better to miss one sentence than to answer minutes late
      if (waiting() >= QUEUE) { ahead?.("", false); return setProblem("Too much at once. Please say the last one again."); }
      setWaiting((count) => count + 1);
      line = line
        .then(async () => (current() ? ((await usable(early)) ?? (current() ? await written(said) : null)) : null))
        .then(
          (words) => {
            if (!words || !current() || mine !== dropped) return;
            document.documentElement.dataset.heardMs = String(Math.round(performance.now() - over)); // for scripts/dive-check.mjs
            const rest = part.final(words.text);
            if (WORD.test(rest)) heard(rest, rest === words.text ? words.also : "");
            else ahead?.("", false);
          },
          (error) => {
            if (current()) { ahead?.("", false); setProblem(voiceTranscriptionError(error)); } // it goes on listening: the next sentence may work
          },
        )
        .finally(() => {
          if (current()) setWaiting((count) => Math.max(0, count - 1));
        });
    };
    const opened = performance.now();
    let sound = false;
    let looked = 0;
    let previewing = false;
    tap.onaudioprocess = (event) => {
      if (!current()) return;
      const block = new Float32Array(event.inputBuffer.getChannelData(0));
      if (!sound) {
        sound = block.some((sample) => sample !== 0);
        if (!sound && performance.now() - opened > 6_000) return fail(silentMicrophoneText(microphoneName(stream)));
      }
      if (wipe) {
        clauses = fresh();
        wipe = false;
        ear.reset();
        latest = null; // what was heard before is not part of the next sentence
        sentence += 1;
        talks = false;
        setWords("");
        setLevel(0);
        return;
      }
      const { level: loudness, said, loud = 0 } = ear.hear(block, reading);
      if (reading && ear.speaking) interrupt?.();
      if (latest?.ready && whole(ear.loud)) clauses.quiet(ear.quiet);
      setLevel(loudness);
      talks = ear.speaking;
      if (said) {
        hand(said, loud);
        return;
      }
      const now = performance.now();
      if (!preview || !ear.speaking || previewing) return;
      const resting = ear.quiet >= AHEAD_MS;
      // while somebody speaks a first impression is enough; at the first rest the whole is written down properly
      if (whole(ear.loud) ? latest?.ready || resting : now - looked < PREVIEW_MS && !resting) return;
      looked = now;
      previewing = true;
      const mine = sentence;
      const next = { sentence, loud: ear.loud, text: written(ear.blocks.slice(), !resting), ready: false, rough: false };
      latest = next;
      void next.text
        .then(({ text, unsure }) => {
          if (!current() || mine !== sentence || wipe) return;
          next.rough = unsure; // another language: this model only guesses, and the sentence is written down again at its end
          next.ready = WORD.test(text) && !unsure;
          if (unsure) { clauses.preview(""); return setWords("..."); }
          setWords(text);
          const rest = clauses.preview(text, whole(ear.loud) ? ear.quiet : 0, allow() && !waiting());
          if (rest) ahead?.(rest, whole(ear.loud) && ear.quiet >= AHEAD_MS && pauseAfter(rest) < 1500);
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
      if (ear.speaking && !reading) hand(ear.blocks.slice(), ear.loud); // what was said up to here counts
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
    /** Only a louder voice can interrupt an answer. */
    cover: (on: boolean) => {
      reading = on;
    },
    /** The person pressed Stop: nothing that was said before counts any more. It goes on listening. */
    forget: () => {
      dropped += 1;
      wipe = true;
    },
    /** somebody is in the middle of a sentence, or it is being written down */
    amid: () => talks || waiting() > 0,
    /** something was said and is being written down */
    understanding: () => waiting() > 0,
    /** whether the microphone is open or about to be */
    active: () => phase() !== "off" && phase() !== "asks",
  };
}
