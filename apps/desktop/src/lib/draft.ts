/** What stands in the form of a new build and was not started yet, one for each project folder. It stays when another page is opened and when X-RAY closes. */
const KEY = "build.drafts.v1", MOST = 60;
export interface Draft { folder: string; goal: string; goals: string[]; tasks: string[]; sessions: string[]; lead: object; workers: unknown[]; /** the project that this text came along from */ from?: string }
type Box = Pick<Storage, "getItem" | "setItem">;
interface Saved { last: string; by: [folder: string, draft: Draft][] }

const texts = (x: unknown): x is string[] => Array.isArray(x) && x.every((t) => typeof t === "string");
const whole = (d: unknown): d is Draft => { const x = d as Draft | null; return !!x && typeof x === "object" && typeof x.folder === "string" && typeof x.goal === "string" && texts(x.goals) && texts(x.tasks) && texts(x.sessions) && !!x.lead && typeof x.lead === "object" && Array.isArray(x.workers); };
function read(box: Box): Saved {
  try {
    const s = JSON.parse(box.getItem(KEY) ?? "null") as Saved | null;
    if (s && Array.isArray(s.by)) return { last: typeof s.last === "string" ? s.last : "", by: s.by.filter((x) => Array.isArray(x) && typeof x[0] === "string" && whole(x[1])) };
  } catch { /* an older or broken one counts as none */ }
  return { last: "", by: [] };
}
const write = (box: Box, s: Saved) => { try { box.setItem(KEY, JSON.stringify(s)); } catch { /* full or not allowed: it then lasts as long as the page */ } };

/** The draft of this folder, or without a folder the one that was changed last. */
export function readDraft(folder?: string, box: Box = localStorage): Draft | null {
  const s = read(box), key = folder ?? s.last;
  return s.by.find(([f]) => f === key)?.[1] ?? null;
}
export function keepDraft(draft: Draft, box: Box = localStorage): void {
  const kept = { ...draft, fullPermissions: undefined }; // that is only ever for the build it was chosen for
  write(box, { last: draft.folder, by: [[draft.folder, kept] as [string, Draft], ...read(box).by.filter(([f]) => f !== draft.folder)].slice(0, MOST) });
}
const words = (d: Pick<Draft, "goal" | "goals" | "tasks">) => JSON.stringify([d.goal, d.goals, d.tasks]);
/** Started or emptied. The same text goes too in the project that it came along from, so that it does not come back there. */
export function dropDraft(folder: string, box: Box = localStorage, sent?: Pick<Draft, "goal" | "goals" | "tasks">): void {
  const s = read(box), gone = s.by.find(([f]) => f === folder)?.[1], from = gone?.from;
  if (gone && sent && words(gone) !== words(sent)) return; // written since the start: that is not part of the build
  write(box, { last: s.last === folder ? "" : s.last, by: s.by.filter(([f, d]) => f !== folder && !(gone && f === from && words(d) === words(gone))) });
}
/** Another window took the draft away that this form still shows. */
export function draftGone(e: Pick<StorageEvent, "key" | "oldValue" | "newValue">, folder: string, shown: Pick<Draft, "goal" | "goals" | "tasks">): boolean {
  const at = (v: string | null) => readDraft(folder, { getItem: () => v, setItem: () => {} });
  if (e.key !== KEY || at(e.newValue)) return false;
  const old = at(e.oldValue);
  return !!old && words(old) === words(shown);
}
/** Somebody wrote something, so it is worth more than a few switches. */
export const hasText = (d: Pick<Draft, "goal" | "goals" | "tasks" | "sessions">) => !!d.goal.trim() || d.goals.some((x) => x.trim()) || d.tasks.some((x) => x.trim()) || d.sessions.length > 0;
