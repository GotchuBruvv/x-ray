import { saysStop } from "@openbot/contracts/spoken-languages";
import type { DiveEvent } from "../../../xray-pages";

export interface DiveLine {
  text: string;
  state: "now" | "verified" | "unknown" | "failed";
}
export interface DiveTask {
  goal: string;
  lines: DiveLine[];
  /** what has to be confirmed on the screen */
  ask: string;
  /** why it waits for the person */
  paused: string;
  /** two or three words about what it is at, from the model */
  status: string;
  /** the person has the mouse; it goes on by itself */
  yours: boolean;
  end: DiveEvent | null;
}
const KEPT = 40;

/** What the island shows of a request, from what OpenDive tells one by one. */
export function follow(task: DiveTask | null, event: DiveEvent): DiveTask | null {
  if (event.ev === "task_started") return { goal: event.goal ?? "", lines: [], ask: "", paused: "", status: "", yours: false, end: null };
  if (!task) return task;
  const closed = (state: DiveLine["state"]) => task.lines.map((line) => (line.state === "now" ? { ...line, state } : line));
  switch (event.ev) {
    case "added":
      return { ...task, goal: event.text ?? task.goal, paused: "" };
    case "status":
      return { ...task, status: event.text ?? "" };
    case "yours":
      return { ...task, yours: true };
    case "back":
      return { ...task, yours: false, paused: "" };
    case "acting":
      return { ...task, paused: "", yours: false, lines: [...closed("verified"), { text: event.text ?? "", state: "now" as const }].slice(-KEPT) };
    case "acted":
      return { ...task, lines: closed(event.verdict === "failed" ? "failed" : "verified") };
    case "approval_needed":
      return { ...task, ask: event.why || "this step" };
    case "approval_over":
      return { ...task, ask: "" };
    case "paused":
      return { ...task, ask: "", paused: event.why ?? "" };
    case "task_done":
      return { ...task, ask: "", yours: false, end: event, lines: closed(event.verdict === "verified" ? "verified" : "failed") };
    default:
      return task;
  }
}

/** Somebody who wants to learn it is shown the places and does it themselves. */
export function wantsToLearn(text: string): boolean {
  return /^(?:(?:hey|okay|ok|please|now|so|um|uh|can you|could you|would you)[ ,]+)*(?:teach me|(?:show|tell) me (?:how|where)|how (?:do|can|would) (?:i|you|we)|where (?:is|are|do|can))\b/iu.test(text.trim());
}

/** Whether the words are a piece of the answer that was just read aloud. */
export function isEcho(heard: string, answer: string): boolean {
  const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;
  return plain(heard).length > 2 && plain(answer).includes(plain(heard));
}

/** Said beside the work and not meant for it: a sound, a thank you, or talk about how it goes. */
export function meansNothing(text: string): boolean {
  if (/^right[.!]?$/iu.test(text.trim())) return false; // the way, in a game or a menu
  return /^(?:(?:u[hm]+|h[mu]+m*|m+h*m*|oh|ah+|wow|okay|ok|yeah|yep|yes|right|alright|all right|good|great|nice|cool|perfect|awesome|super|very good|so|well|and|but|the|a|thanks?|thank you|let'?s see|there (?:it is|we go|you go))[\s,.!?-]*)+$/iu.test(text.trim());
}

const SCRIPTS: readonly [RegExp, string][] = [
  [/\p{Script=Devanagari}/u, "hi"], [/\p{Script=Tamil}/u, "ta"], [/\p{Script=Telugu}/u, "te"], [/\p{Script=Bengali}/u, "bn"], [/\p{Script=Gujarati}/u, "gu"], [/\p{Script=Kannada}/u, "kn"],
  [/\p{Script=Malayalam}/u, "ml"], [/\p{Script=Gurmukhi}/u, "pa"], [/\p{Script=Arabic}/u, "ar"], [/\p{Script=Hebrew}/u, "he"], [/\p{Script=Thai}/u, "th"], [/\p{Script=Hangul}/u, "ko"],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "ja"], [/\p{Script=Han}/u, "zh"], [/\p{Script=Cyrillic}/u, "ru"], [/\p{Script=Greek}/u, "el"],
];
/** The language that a voice needs for this text, or nothing when it is written in Latin letters. */
export function scriptLanguage(text: string): string {
  return SCRIPTS.find(([script]) => script.test(text))?.[1] ?? "";
}

/** A thank you after the work. It is no wish, and the conversation goes on. */
export function meansThanks(text: string): boolean {
  return /^(?:okay,? |ok,? |no,? |great,? |perfect,? )*(?:thanks?(?: a lot| so much)?|thank you(?: very much| so much)?|never ?mind|cancel|shukriya|dhanyavaad|dhanyawad|धन्यवाद|शुक्रिया|gracias|merci|danke|obrigad[oa]|terima kasih|teşekkürler|شكرا|شكراً|ありがとう|谢谢)[.!। ]*$/iu.test(text.trim());
}

/** Said when nothing runs: the conversation is over. Only words that say so. */
export function meansBye(text: string): boolean {
  if (saysStop(text)) return true;
  return /^(?:okay,? |ok,? |no,? |thanks?,? |thank you,? )*(?:stop(?: listening)?|close|good ?bye|bye(?: bye)?|that'?s all|go away|quit)[.! ]*$/iu.test(text.trim());
}

export function outcome(end: DiveEvent): string {
  if (end.note) return end.note;
  return end.verdict === "verified" ? "Done." : end.verdict === "cancelled" ? "Stopped." : "That did not work.";
}
