import { phoneText } from "@xray/schema";
import { fromMuLaw, SOUND, type Answer, type Ask, type DiveView } from "@xray/remote";
import type { DiveState } from "./opendive.ts";

/** OpenDive on a paired phone: the phone asks by voice or in writing, and sees each step with a picture of the screen after it.
 *  Pictures are only in memory, and only while a phone looks. What has to be confirmed is confirmed at the computer. */
const STEPS = 40, SHOTS = 24, HEAR_MS = 60_000;
type Event = { ev?: string; goal?: string; text?: string; why?: string; note?: string; verdict?: string };
type DiveAsk = Extract<Ask, { what: `dive${string}` }>;
export interface PhoneDiveSetup {
  act(action: "run" | "stop" | "resume" | "fresh", input?: unknown): Promise<unknown>;
  /** writes down what was said; `stop`: it only means stop */
  hear?: ((wav: Uint8Array) => Promise<{ text: string; also?: string; stop?: boolean }>) | undefined;
  changed(): void;
  /** makes a picture small enough for a phone */
  small(jpeg: string): string;
}

export function wav(samples: Float32Array): Uint8Array {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SOUND.rate, 24); out.writeUInt32LE(SOUND.rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return new Uint8Array(out);
}

export function phoneDive(o: PhoneDiveSetup) {
  let state: DiveState | null = null, steps: DiveView["steps"] = [], count = 0, shots: { n: number; jpeg: string }[] = [], taken = 0;
  let view = { goal: "", busy: false, status: "", ask: "", paused: "", said: "", end: "" as DiveView["end"] };
  /** one unfinished recording for each phone */
  const sounds = new Map<string, { id: string; next: number; parts: Buffer[]; at: number }>();
  const short = (text: string | undefined, max: number) => phoneText(text ?? "").slice(0, max);
  const close = (as: "verified" | "failed") => { steps = steps.map((s) => s.state === "now" ? { ...s, state: as } : s); };
  const now = (): DiveView => ({
    state: !state?.available ? state ? "none" : "starting" : !state.accepted ? "off" : state.running !== "ready" ? state.running === "failed" ? "failed" : "starting" : state.model.kind === "none" ? "choose" : "ready",
    model: state?.model.name ?? "", ...view, steps, ...(shots.length ? { shot: shots.at(-1)!.n } : {}),
  });
  function event(raw: unknown) {
    const e = raw as Event;
    switch (e.ev) {
      case "task_started": steps = []; view = { goal: short(e.goal, 600), busy: true, status: "", ask: "", paused: "", said: "", end: "" }; break;
      case "added": view.goal = short(e.text, 600); view.paused = ""; break;
      case "status": view.status = short(e.text, 120); break;
      case "yours": view.paused = "Somebody uses the mouse at the computer. It goes on by itself."; break;
      case "back": view.paused = ""; break;
      case "acting": view.paused = ""; close("verified"); steps = [...steps, { n: ++count, text: short(e.text, 160), state: "now" as const }].slice(-STEPS); break;
      case "acted": close(e.verdict === "failed" ? "failed" : "verified"); break;
      case "said": view.said = short(e.text, 1200); break;
      case "approval_needed": view.ask = short(e.why || "this step", 200); break;
      case "approval_over": view.ask = ""; break;
      case "paused": view.ask = ""; view.paused = short(e.why, 200); break;
      case "stopped": view.busy = false; break;
      case "task_done": {
        const end = (["verified", "unknown", "failed", "cancelled"] as const).find((v) => v === e.verdict) ?? "unknown";
        close(end === "verified" ? "verified" : "failed"); view = { ...view, busy: false, ask: "", status: "", end, said: short(e.note, 1200) || view.said }; break;
      }
      default: return;
    }
    o.changed();
  }
  return {
    event,
    state(next: DiveState) { state = next; o.changed(); },
    /** The screen after the last steps. */
    picture(jpeg: string) {
      const small = o.small(jpeg); if (!small || shots.at(-1)?.jpeg === small) return;
      const n = ++taken; shots = [...shots, { n, jpeg: small }].slice(-SHOTS);
      const at = steps.findLastIndex((s) => s.state !== "now" && s.shot === undefined), last = steps.at(-1);
      const index = last && last.shot === undefined ? steps.length - 1 : at;
      if (index >= 0) steps = steps.map((s, i) => i === index ? { ...s, shot: n } : s);
      o.changed();
    },
    /** Nobody looks any more: nothing of the screen is kept. */
    forget() { shots = []; steps = steps.map(({ shot: _, ...s }) => s); sounds.clear(); },
    /** `still`: the phone is connected and may use OpenDive, asked again before anything is done */
    async ask(ask: DiveAsk, from = "", still: () => boolean = () => true): Promise<Answer> {
      switch (ask.what) {
        case "diveRun": await o.act("run", { goal: ask.text.trim(), show: false }); break;
        case "diveStop": await o.act("stop"); break;
        case "diveGo": await o.act("resume"); break;
        case "diveFresh": await o.act("fresh"); steps = []; shots = []; view = { goal: "", busy: false, status: "", ask: "", paused: "", said: "", end: "" }; break;
        case "diveShot": return { shot: shots.find((s) => s.n === ask.shot)?.jpeg ?? "" };
        case "diveSound": {
          if (!o.hear) throw new Error("Speech is not part of this version.");
          const at = Date.now(); for (const [who, s] of sounds) if (at - s.at > 60_000) sounds.delete(who);
          if (ask.part === 0) sounds.set(from, { id: ask.sound, next: 0, parts: [], at: at });
          const sound = sounds.get(from);
          if (!sound || sound.id !== ask.sound || sound.next !== ask.part) { sounds.delete(from); throw new Error("The recording did not arrive whole. Please say it again."); }
          sound.next++; sound.parts.push(Buffer.from(ask.data, "base64"));
          if (!ask.last) return {};
          const all = Buffer.concat(sound.parts); sounds.delete(from);
          if (all.length < SOUND.rate / 5) throw new Error("That was too short. Hold on until you have said it.");
          // The phone waits a little longer than this, so what it was told has failed is never carried out later.
          let timer: NodeJS.Timeout | undefined;
          const late = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error("Writing down what you said took too long. Please say it again.")), HEAR_MS); });
          const { text, also, stop } = await Promise.race([o.hear(wav(fromMuLaw(all))), late]).finally(() => clearTimeout(timer));
          if (!/[\p{L}\p{N}]/u.test(text)) throw new Error("Nothing was understood. Please say it again.");
          if (!still()) throw new Error("This phone may not use OpenDive any more.");
          if (stop) await o.act("stop"); else await o.act("run", { goal: text, show: false, ...(also ? { also } : {}) });
          return { heard: short(text, 600), dive: now() };
        }
        case "diveLeave": return {};
      }
      return { dive: now() };
    },
  };
}
