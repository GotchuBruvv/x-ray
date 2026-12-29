import { phoneText } from "@xray/schema";
import { type Answer, type Ask, type DiveView } from "@xray/remote";
import type { DiveState } from "./opendive.ts";
import { phoneSounds, type Hear } from "./phoneSound.ts";
export { wav } from "./phoneSound.ts";

/** OpenDive on a paired phone: the phone asks by voice or in writing, and sees each step with a picture of the screen after it.
 *  Pictures are only in memory, and only while a phone looks. What has to be confirmed is confirmed at the computer. */
const STEPS = 40, SHOTS = 24;
type Event = { ev?: string; goal?: string; text?: string; why?: string; note?: string; verdict?: string };
type DiveAsk = Extract<Ask, { what: `dive${string}` }>;
export interface PhoneDiveSetup {
  act(action: "run" | "stop" | "resume" | "fresh", input?: unknown): Promise<unknown>;
  /** writes down what was said; `stop`: it only means stop */
  hear?: Hear | undefined;
  changed(): void;
  /** makes a picture small enough for a phone */
  small(jpeg: string): string;
}

export function phoneDive(o: PhoneDiveSetup) {
  let state: DiveState | null = null, steps: DiveView["steps"] = [], count = 0, shots: { n: number; jpeg: string }[] = [], taken = 0;
  let view = { goal: "", busy: false, status: "", ask: "", paused: "", said: "", end: "" as DiveView["end"] };
  const sounds = phoneSounds(o.hear);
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
    forget() { shots = []; steps = steps.map(({ shot: _, ...s }) => s); },
    /** `still`: the phone is connected and may use OpenDive, asked again before anything is done */
    async ask(ask: DiveAsk, from = "", still: () => boolean = () => true): Promise<Answer> {
      switch (ask.what) {
        case "diveRun": await o.act("run", { goal: ask.text.trim(), show: false }); break;
        case "diveStop": await o.act("stop"); break;
        case "diveGo": await o.act("resume"); break;
        case "diveFresh": await o.act("fresh"); steps = []; shots = []; view = { goal: "", busy: false, status: "", ask: "", paused: "", said: "", end: "" }; break;
        case "diveShot": return { shot: shots.find((s) => s.n === ask.shot)?.jpeg ?? "" };
        case "diveSound": {
          const heard = await sounds(ask, from); if (!heard) return {};
          const { text, also, stop } = heard;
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
