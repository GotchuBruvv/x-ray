import { PROJECT_ID, type BuildAgent } from "./builds";
import { TERM_KEYS, TERM_SIZE, type TermKey, type TermView } from "./term";

/** What a phone with the right "bots" may ask: its person's own bots, and looking at files of the listed projects. */
export type Ask =
  /** OpenDive, for phones with the right "dive": the view (and from then on what changes), a wish, the three buttons, and the picture after a step */
  | { what: "dive" | "diveLeave" | "diveStop" | "diveGo" | "diveFresh" }
  | { what: "diveRun"; text: string }
  | { what: "diveShot"; shot: number }
  /** What was said, in parts: 16 kHz, one byte per sample (mu-law), base64. The last part is written down and carried out. */
  | { what: "diveSound"; sound: string; part: number; last: boolean; data: string }
  /** A terminal, for phones with the right "terminal": all of it (and from then on what changes) at the size of the phone, words, a key, and words that were said */
  | { what: "term"; build?: string; cols: number; rows: number }
  | { what: "termLeave" }
  /** asks the person at the computer for the right to the terminals; a phone can never give it to itself */
  | { what: "wantTerm" }
  | { what: "termType"; build: string; text: string; enter: boolean; /** the same when it is sent again, so that nothing is typed twice */ key: string }
  | { what: "termKey"; build: string; press: TermKey }
  | { what: "termSound"; sound: string; part: number; last: boolean; data: string }
  | { what: "deleteBot"; bot: string }
  | { what: "team"; prompt: string }
  | { what: "makeTeam"; draft: string }
  | { what: "channels" }
  | { what: "channel"; channel: string; text?: string }
  | { what: "saveRoutine"; bot: string; routine?: string; name: string; instruction?: string; time?: string }
  | { what: "removeRoutine"; bot: string; routine: string }
  | { what: "accounts" }
  | { what: "plans" }
  | { what: "usage"; days: 1 | 7 | 30 }
  | { what: "savePlan"; plan?: string; project: string; name: string; goal?: string; time?: string; lead: BuildAgent }
  | { what: "removePlan"; plan: string }
  | { what: "bots" | "models" | "routines" | "leave" | "builders" }
  | { what: "chat"; bot: string; before?: string }
  | { what: "say"; bot: string; text: string; key: string }
  | { what: "stop" | "fresh"; bot: string }
  | { what: "answer"; bot: string; request: string; answers: Record<string, string[]> }
  | { what: "approve"; bot: string; request: string; yes: boolean }
  | { what: "create"; name: string; about: string; model?: string }
  | { what: "edit"; bot: string; name?: string; about?: string; model?: string }
  | { what: "routine"; bot: string; routine: string; set: "on" | "off" | "run" }
  | { what: "files"; project: string; path: string }
  | { what: "file"; project: string; path: string };
export type AskRequest = { t: "ask"; id: string; ask: Ask };

/** What a phone sees of OpenDive. `shot` is the number of the picture that was taken after a step. */
export interface DiveView {
  /** ready; off: not switched on at the computer; none: this computer has none; starting; failed; choose: nobody thinks yet */
  state: "ready" | "off" | "none" | "starting" | "failed" | "choose";
  model: string; goal: string; busy: boolean; status: string; steps: { n: number; text: string; state: "now" | "verified" | "failed"; shot?: number }[];
  /** what has to be confirmed at the computer */ ask: string; /** why it waits */ paused: string; /** what it said, and how it ended */ said: string; end: "" | "verified" | "unknown" | "failed" | "cancelled";
  /** the newest picture */ shot?: number;
}
export const DIVE_ASKS = ["dive", "diveLeave", "diveStop", "diveGo", "diveFresh", "diveRun", "diveShot", "diveSound"] as const;
export const isDiveAsk = (what: Ask["what"] | undefined): boolean => (DIVE_ASKS as readonly string[]).includes(what ?? "");
export const SOUND = { rate: 16_000, /** letters in one part */ part: 120_000, parts: 11 };
/** One byte for each sample, as telephones do it: half the size, and a voice stays as clear. */
export function muLaw(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) { const x = Math.max(-1, Math.min(1, samples[i])); out[i] = Math.round((Math.sign(x) * Math.log1p(255 * Math.abs(x)) / Math.log(256) + 1) * 127.5); }
  return out;
}
export function fromMuLaw(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) { const y = bytes[i] / 127.5 - 1; out[i] = Math.sign(y) * (256 ** Math.abs(y) - 1) / 255; }
  return out;
}

export interface PhoneBot {
  id: string; name: string; title: string; about: string; provider: string; /** "provider/model", as in the list of models */ model: string;
  look: { shape: string; color: string; expression: string; phase: number };
  busy: boolean; /** what it does right now, in a word */ doing: string; asks: boolean; unread: number; preview: string; at: string;
}
export interface ChatMessage { id: string; from: "me" | "bot" | "other" | "note"; name?: string; text: string; at: string; state: "streaming" | "completed" | "failed" | "interrupted"; files?: string[] }
export interface ChatQuestion { id: string; header: string; question: string; options: { label: string; description: string }[]; many: boolean; /** passwords and the like are only ever typed on the computer */ secret: boolean }
export type ChatAsk = { kind: "question"; request: string; questions: ChatQuestion[] } | { kind: "approval"; request: string; about: string; reason: string };
export interface Chat { bot: string; busy: boolean; doing: string; messages: ChatMessage[]; asks: ChatAsk[]; /** cursor of the page before this one */ older: string | null }
/** What changed in an open chat: whole messages, or only the text that was added to one. */
export interface ChatChange { bot: string; busy: boolean; doing: string; asks: ChatAsk[]; /** the phone cannot put this together with what it has: these are all messages, and this leads to the ones before */ fresh?: { older: string | null }; order: string[]; messages: ChatMessage[]; added: { id: string; text: string }[] }
export interface PhoneModel { id: string; name: string; provider: string }
export interface PhoneRoutine { id: string; bot: string; botName: string; name: string; when: string; repeat?: "daily" | "weekdays"; time?: string; on: boolean }
export interface PhoneFile { path: string; text: string; cut: boolean; size: number }
/** An AI app that can build, with every model that can be chosen for it. */
export interface PhoneBuilder { agent: BuildAgent; models: { id: string; name: string }[] }
export type Answer = {
  term?: TermView;
  dive?: DiveView; /** a JPEG in base64; empty when it is not kept any more */ shot?: string; /** what was understood */ heard?: string;
  team?: { draft: string; channel: string; instructions: string; members: { name: string; title: string; description: string }[] };
  channels?: { id: string; name: string }[];
  posts?: { name: string; text: string }[];
  accounts?: { name: string; state: string }[];
  daily?: { day: string; tokens: number }[];
  usage?: { provider: string; model: string; input: number; cachedInput: number; cacheWrite: number; output: number; requests: number; cost?: number }[];
  plans?: { id: string; project: string; name: string; when: string; repeat?: "daily" | "weekdays"; time?: string; on: boolean; lead: string }[];
  builders?: PhoneBuilder[]; bots?: PhoneBot[]; chat?: Chat; models?: PhoneModel[]; routines?: PhoneRoutine[]; bot?: string; entries?: { name: string; path: string; dir: boolean; state?: "M" | "U" }[]; file?: PhoneFile };

const ID = /^[\w.:@-]{1,200}$/;
const str = (x: unknown, max: number, min = 1): x is string => typeof x === "string" && x.length <= max && x.trim().length >= min;
const optional = (x: unknown, max: number) => x === undefined || str(x, max);
export const KEYS: { [K in Ask["what"]]: readonly string[] } = {
  wantTerm: [], dive: [], diveLeave: [], diveStop: [], diveGo: [], diveFresh: [], diveRun: ["text"], diveShot: ["shot"], diveSound: ["sound", "part", "last", "data"],
  term: ["build", "cols", "rows"], termLeave: [], termType: ["build", "text", "enter", "key"], termKey: ["build", "press"], termSound: ["sound", "part", "last", "data"],
  deleteBot: ["bot"], team: ["prompt"], makeTeam: ["draft"], channels: [], channel: ["channel", "text"],
  accounts: [], usage: ["days"], plans: [], removePlan: ["plan"], savePlan: ["plan", "project", "name", "goal", "time", "lead"],
  saveRoutine: ["bot", "routine", "name", "instruction", "time"], removeRoutine: ["bot", "routine"],
  bots: [], models: [], routines: [], leave: [], builders: [], chat: ["bot", "before"], say: ["bot", "text", "key"], stop: ["bot"], fresh: ["bot"], answer: ["bot", "request", "answers"], approve: ["bot", "request", "yes"],
  create: ["name", "about", "model"], edit: ["bot", "name", "about", "model"], routine: ["bot", "routine", "set"], files: ["project", "path"], file: ["project", "path"],
};
/** Every field is checked and nothing else gets through; null when it is not a request of this kind. */
export function parseAsk(value: unknown): Ask | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>, what = m.what as Ask["what"];
  if (typeof what !== "string" || !Object.hasOwn(KEYS, what) || !Object.keys(m).every((k) => k === "what" || KEYS[what].includes(k))) return null;
  if (KEYS[what].includes("bot") && !(typeof m.bot === "string" && ID.test(m.bot))) return null;
  const id = (v: unknown) => typeof v === "string" && ID.test(v);
  const scheduled = (existing: unknown) => str(m.name, 60) && (!!existing && m.time === undefined || typeof m.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.time));
  const between = (v: unknown, [min, max]: readonly [number, number]) => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
  const sound = () => typeof m.sound === "string" && /^[\w-]{22}$/.test(m.sound) && between(m.part, [0, SOUND.parts - 1]) && typeof m.last === "boolean" &&
    typeof m.data === "string" && m.data.length <= SOUND.part && /^[A-Za-z0-9+/]*={0,2}$/.test(m.data);
  const fine = {
    term: () => (m.build === undefined || id(m.build)) && between(m.cols, TERM_SIZE.cols) && between(m.rows, TERM_SIZE.rows), termLeave: () => true,
    termType: () => id(m.build) && str(m.text, 12_000) && typeof m.enter === "boolean" && typeof m.key === "string" && /^[\w-]{22}$/.test(m.key),
    termKey: () => id(m.build) && (TERM_KEYS as readonly unknown[]).includes(m.press), termSound: sound,
    wantTerm: () => true, dive: () => true, diveLeave: () => true, diveStop: () => true, diveGo: () => true, diveFresh: () => true, diveRun: () => str(m.text, 4000),
    diveShot: () => Number.isSafeInteger(m.shot) && (m.shot as number) > 0,
    diveSound: sound,
    deleteBot: () => true, team: () => str(m.prompt, 4000), makeTeam: () => id(m.draft),
    channels: () => true, channel: () => id(m.channel) && optional(m.text, 4000),
    accounts: () => true, usage: () => m.days === 1 || m.days === 7 || m.days === 30,
    plans: () => true, removePlan: () => id(m.plan),
    savePlan: () => scheduled(m.plan) && (m.plan === undefined || id(m.plan)) && typeof m.project === "string" && PROJECT_ID.test(m.project) &&
      (m.plan ? optional(m.goal, 4000) : str(m.goal, 4000)) && (m.lead === "claude-code" || m.lead === "codex" || m.lead === "opencode" || m.lead === "antigravity"),
    saveRoutine: () => scheduled(m.routine) && (m.routine === undefined || id(m.routine)) && (m.routine ? optional(m.instruction, 4000) : str(m.instruction, 4000)),
    removeRoutine: () => id(m.routine),
    bots: () => true, models: () => true, routines: () => true, leave: () => true, builders: () => true, stop: () => true, fresh: () => true,
    chat: () => optional(m.before, 2000),
    say: () => str(m.text, 12_000) && typeof m.key === "string" && /^[\w-]{22}$/.test(m.key),
    answer: () => str(m.request, 200) && !!m.answers && typeof m.answers === "object" && !Array.isArray(m.answers) && Object.entries(m.answers).length <= 12 &&
      Object.entries(m.answers).every(([k, v]) => k.length <= 200 && Array.isArray(v) && v.length <= 12 && v.every((t) => str(t, 4000))),
    approve: () => str(m.request, 200) && typeof m.yes === "boolean",
    create: () => str(m.name, 60) && str(m.about, 4000) && optional(m.model, 200),
    edit: () => optional(m.name, 60) && optional(m.about, 4000) && optional(m.model, 200) && (m.name ?? m.about ?? m.model) !== undefined,
    routine: () => typeof m.routine === "string" && ID.test(m.routine) && (m.set === "on" || m.set === "off" || m.set === "run"),
    files: () => typeof m.project === "string" && PROJECT_ID.test(m.project) && typeof m.path === "string" && m.path.length <= 500,
    file: () => typeof m.project === "string" && PROJECT_ID.test(m.project) && str(m.path, 500),
  }[what]();
  return fine ? structuredClone(m) as Ask : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The difference between what a phone has and what there is now. Null when nothing changed. */
export function chatChange(had: Chat, now: Chat): ChatChange | null {
  const before = new Map(had.messages.map((m) => [m.id, m]));
  const messages: ChatMessage[] = [], added: { id: string; text: string }[] = [];
  for (const m of now.messages) {
    const old = before.get(m.id);
    if (old && same(old, m)) continue;
    if (old && m.text.length > old.text.length && m.text.startsWith(old.text) && same({ ...old, text: "" }, { ...m, text: "" })) added.push({ id: m.id, text: m.text.slice(old.text.length) });
    else messages.push(m);
  }
  const order = now.messages.map((m) => m.id), here = new Set(order);
  // A page normally moves on: as many new messages below as old ones that leave above. Anything else is a deletion or a gap.
  const lost = had.messages.filter((m) => !here.has(m.id)).length, fresh = now.messages.filter((m) => !before.has(m.id)).length;
  const base = { bot: now.bot, busy: now.busy, doing: now.doing, asks: now.asks, order };
  // Long messages make a page shorter: then only its beginning is gone, and there is more above it.
  const head = had.messages.findIndex((m) => here.has(m.id)), shorter = now.older !== null && head === lost;
  if ((lost > fresh && !shorter) || (had.messages.length > 0 && lost === had.messages.length)) return { ...base, fresh: { older: now.older }, messages: now.messages, added: [] };
  if (!messages.length && !added.length && had.busy === now.busy && had.doing === now.doing && same(had.asks, now.asks) && same(had.messages.map((m) => m.id), order)) return null;
  return { ...base, messages, added };
}
/** Puts a change into an open chat. Older pages that the person loaded stay. */
export function applyChange(chat: Chat, change: ChatChange): Chat {
  if (chat.bot !== change.bot) return chat;
  if (change.fresh) return { ...chat, busy: change.busy, doing: change.doing, asks: change.asks, messages: change.messages, older: change.fresh.older };
  const known = new Map(chat.messages.map((m) => [m.id, m]));
  for (const m of change.messages) known.set(m.id, m);
  for (const a of change.added) { const m = known.get(a.id); if (m) known.set(a.id, { ...m, text: m.text + a.text }); }
  const tail = new Set(change.order), first = chat.messages.findIndex((m) => tail.has(m.id));
  const earlier = first < 0 ? chat.messages : chat.messages.slice(0, first);
  return { ...chat, busy: change.busy, doing: change.doing, asks: change.asks, messages: [...earlier, ...change.order.flatMap((id) => known.get(id) ?? [])] };
}
