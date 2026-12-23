import { VOICE_AUDIO_LIMITS, VOICE_MODELS } from "@openbot/contracts/ipc";
import { recordingToSamples, samplesToWav, startVoiceMeter } from "@openbot/ui/voice-recording";
import { createSignal } from "solid-js";
import { microphoneName, silentMicrophoneText, voiceCaptureError, voiceTranscriptionError } from "../features/conversation/voice-status";

const SLICE_MS = 250;
const PREVIEW_MS = 300;
/** This much quiet after speech ends a request. */
const PAUSE_MS = { whole: 550, unknown: 900, open: 1_600 } as const;
const UNFINISHED = /(?:,|\b(?:and|then|to|the|a|an|in|into|on|for|with|of|open|type|write|click|press|go|search|my|or|called|named|um|uh))$/iu;
const NOTHING_MS = 9_000;
const LONGEST_MS = Math.min(60, VOICE_AUDIO_LIMITS.maximumSeconds - 1) * 1_000;
const LOUD = 0.12;
const WORD = /[\p{L}\p{N}]/u;

/** off, asks: the speech files are missing and the person decides, loading, listening, understanding */
export type HearingPhase = "off" | "asks" | "loading" | "listening" | "understanding";

/** Who stops after "and then" goes on in a moment; a whole sentence is carried out at once. */
export function pauseAfter(words: string): number {
  const text = words.trim().replace(/[.…]+$/u, "");
  if (!text) return PAUSE_MS.unknown;
  return UNFINISHED.test(text) ? PAUSE_MS.open : PAUSE_MS.whole;
}

/** Tells from the loudness when somebody began to speak and when they are done. */
export function createEar(pause: () => number, nothing = NOTHING_MS) {
  let began = 0;
  let loud = 0;
  let last = 0;
  let spoke = false;
  return {
    get spoke() {
      return spoke;
    },
    /** when it was last loud */
    get last() {
      return began;
    },
    hear(level: number, now: number): "go on" | "done" | "nothing" {
      if (!began) began = last = now;
      const step = now - last;
      last = now;
      if (level >= LOUD) {
        loud += step;
        if (loud >= 120) spoke = true;
        began = now;
        return "go on";
      }
      loud = 0;
      if (spoke) return now - began >= pause() ? "done" : "go on";
      return now - began >= nothing ? "nothing" : "go on";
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
export function createHearing(heard: (text: string) => void, quiet: () => void, sofar: (text: string) => void) {
  const [phase, setPhase] = createSignal<HearingPhase>("off");
  const [level, setLevel] = createSignal(0);
  const [words, setWords] = createSignal("");
  const [progress, setProgress] = createSignal(0);
  const [problem, setProblem] = createSignal("");
  let turn = 0;
  let release: (() => void) | undefined;
  let finish: (() => void) | undefined;
  const voice = () => window.openbot.voice;

  function off(): void {
    turn += 1;
    release?.();
    release = finish = undefined;
    setPhase("off");
    setLevel(0);
    setWords("");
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
  async function listen(own: number, preview: boolean): Promise<void> {
    const current = () => own === turn;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    if (!current()) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    // from here on the microphone is open: whatever goes wrong, it is closed again
    release = () => {
      for (const track of stream.getTracks()) track.stop();
    };
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const ear = createEar(() => pauseAfter(words()));
    /** the newest preview and up to when it heard */
    let known = { text: "", until: 0 };
    const written = async () => {
      const wav = samplesToWav(await recordingToSamples(new Blob(chunks, { type: recorder.mimeType })));
      return (await voice().transcribe({ audio: wav })).text.trim();
    };
    const began = performance.now();
    let sound = false;
    let looked = began;
    let previewing: Promise<void> | undefined;
    const meter = startVoiceMeter(stream, (levels) => {
      if (!current() || phase() !== "listening") return;
      const now = performance.now();
      const value = levels.at(-1) ?? 0;
      if (value > 0) sound = true;
      setLevel(value);
      const says = ear.hear(value, now);
      const late = now - began > LONGEST_MS;
      if (says === "done" || (ear.spoke && late)) finish?.();
      else if (says === "nothing" || late) {
        if (!sound) fail(silentMicrophoneText(microphoneName(stream)));
        else {
          off();
          quiet();
        }
      }
    });
    release = () => {
      meter?.();
      if (recorder.state !== "inactive") recorder.stop();
      for (const track of stream.getTracks()) track.stop();
    };
    if (!meter) return fail("The microphone could not be measured. Try again.");
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
      const now = performance.now();
      if (!preview || !ear.spoke || previewing || phase() !== "listening" || now - looked < PREVIEW_MS) return;
      looked = now;
      previewing = written()
        .then((text) => {
          known = { text, until: now };
          if (!current() || phase() !== "listening") return;
          setWords(text);
          sofar(text);
        })
        .catch(() => undefined)
        .finally(() => {
          previewing = undefined;
        });
    });
    // a headset that was switched off, or another program that took the microphone
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (current() && phase() === "listening") {
        if (ear.spoke) finish?.();
        else fail("The microphone stopped. Try again.");
      }
    });
    finish = () => {
      if (!current() || phase() !== "listening") return;
      finish = undefined;
      setPhase("understanding");
      setLevel(0);
      const lastSound = ear.last;
      const last = new Promise<void>((done) => recorder.addEventListener("stop", () => done(), { once: true }));
      release?.();
      release = undefined;
      void last
        .then(() => previewing)
        .then(() => (known.text && known.until > lastSound + 150 ? known.text : written())) // nothing was said after it
        .then(
          (text) => {
            if (!current()) return;
            off();
            document.documentElement.dataset.heardMs = String(Math.round(performance.now() - lastSound)); // for scripts/dive-check.mjs
            if (WORD.test(text)) heard(text);
            else quiet();
          },
          (error) => {
            if (current()) fail(voiceTranscriptionError(error));
          },
        );
    };
    setPhase("listening");
    recorder.start(SLICE_MS);
  }
  return {
    phase,
    level,
    words,
    progress,
    problem,
    start,
    off,
    /** Takes what was said so far, without waiting for the pause. */
    done: () => finish?.(),
    /** whether the microphone is open or about to be */
    active: () => phase() !== "off" && phase() !== "asks",
  };
}
