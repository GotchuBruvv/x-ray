import { closeSync, constants, existsSync, rmSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

/** What the lead of a build says about its own work. It keeps this file up to date; X-RAY only reads it after creating it. */
export const STATES = ["todo", "doing", "done", "blocked"] as const;
export type ItemState = (typeof STATES)[number];
export interface Item { id: string; text: string; state: ItemState; who: string; note: string }
export interface Progress { now: string; /** "plan": the lead has a plan and waits for the person */ ask: "plan" | ""; /** what the next lead has to know */ notes: string; goals: Item[]; tasks: Item[]; at: number }

const DIR = ".xray", FILE = "progress.json", MAX = 1024 * 1024;
export const progressPath = (folder: string) => join(folder, DIR, FILE);
const line = (x: unknown, max: number) => typeof x === "string" ? x.replace(/[\0-\x1f\x7f]+/g, " ").trim().slice(0, max) : "";

/** Accepts anything an AI may have written: keeps what makes sense and drops the rest. */
export function parseProgress(raw: string, at = 0): Progress | null {
  let o: any;
  try { o = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { return null; } // half-written: the next look will have it
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const items = (list: unknown, letter: string): Item[] => {
    const seen = new Set<string>();
    return (Array.isArray(list) ? list : []).slice(0, 300).flatMap((x, i) => {
      const text = line(typeof x === "string" ? x : x?.text ?? x?.title, 400);
      if (!text) return [];
      let id = line(x?.id, 12);
      if (!id || seen.has(id)) id = `${letter}${i + 1}`;
      if (seen.has(id)) id = `${letter}${i + 1}-${seen.size}`;
      seen.add(id);
      return [{ id, text, state: STATES.includes(x?.state) ? x.state : "todo", who: line(x?.who, 60), note: line(x?.note, 400) }];
    });
  };
  return { now: line(o.now, 300), ask: o.ask === "plan" ? "plan" : "", notes: line(o.notes, 4000), goals: items(o.goals, "G"), tasks: items(o.tasks, "T"), at };
}

/** Always makes a new file and moves it into place, so a link that a project left here is replaced and never written through. */
function place(dir: string, name: string, text: string) {
  const next = join(dir, `.${randomBytes(9).toString("hex")}`);
  writeFileSync(next, text, { flag: "wx" });
  renameSync(next, join(dir, name));
}

/** Starts the file with the user's goals. The folder ignores itself, so none of this ends up in a commit. */
export function startProgress(folder: string, goals: string[], tasks: string[] = [], plan?: unknown, resume = false, earlier: Item[] = []): Progress {
  const dir = join(folder, DIR);
  mkdirSync(dir, { recursive: true });
  if (lstatSync(dir).isSymbolicLink()) throw new Error("The .xray folder in this project is a link. Remove it first.");
  place(dir, ".gitignore", "*\n");
  if (plan) place(dir, "build.json", JSON.stringify(plan, null, 2));
  if (!resume) for (const old of ["last-terminal.txt", "earlier.md"]) rmSync(join(dir, old), { force: true }); // from another build
  else if (existsSync(progressPath(folder)) && !readProgress(folder)) renameSync(progressPath(folder), join(dir, "progress-unreadable.json")); // kept for whoever wants to look
  const before = resume ? readProgress(folder) : null;
  const save = (p: Progress) => place(dir, FILE, JSON.stringify({ now: p.now, ask: "", notes: p.notes, goals: p.goals, tasks: p.tasks }, null, 2));
  if (before) {
    const p: Progress = { ...before, now: "Picking up where it stopped", ask: "", tasks: [...before.tasks, ...earlier.filter((e) => !before.tasks.some((t) => t.text === e.text))] };
    save(p);
    return p;
  }
  const p: Progress = { now: "Starting", ask: "", notes: "", goals: goals.map((text, i) => ({ id: `G${i + 1}`, text, state: "todo", who: "", note: "" })), tasks: [...tasks.map((text, i): Item => ({ id: `T${i + 1}`, text, state: "todo", who: "", note: "" })), ...earlier], at: Date.now() };
  save(p);
  return p;
}

export function readProgress(folder: string): Progress | null {
  let fd: number | undefined;
  try {
    const path = progressPath(folder);
    if (lstatSync(join(folder, DIR)).isSymbolicLink() || !lstatSync(path).isFile()) return null;
    fd = openSync(path, constants.O_RDONLY);
    const s = fstatSync(fd);
    return s.size > MAX ? null : parseProgress(readFileSync(fd, "utf8"), s.mtimeMs);
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

/** Leaves something for the agents beside the progress file: the end of the last terminal, earlier sessions, what is left of each limit. */
export function leaveNote(folder: string, name: "last-terminal.txt" | "earlier.md" | "limits.json", text: string) {
  const dir = join(folder, DIR);
  mkdirSync(dir, { recursive: true });
  if (lstatSync(dir).isSymbolicLink()) throw new Error("The .xray folder in this project is a link. Remove it first.");
  place(dir, ".gitignore", "*\n");
  rmSync(join(dir, name), { force: true }); // an old one must not stay when writing fails
  place(dir, name, text);
}

/** The plan of the last build in a folder, as it was written. The caller checks it like any other plan. */
export function lastPlan(folder: string): unknown {
  try {
    const path = join(folder, DIR, "build.json"), s = lstatSync(path);
    return lstatSync(join(folder, DIR)).isSymbolicLink() || !s.isFile() || s.size > MAX ? null : JSON.parse(readFileSync(path, "utf8"));
  } catch { return null; }
}

/** Reads the file once a second and reports when it changed. */
export function watchProgress(folder: string, onChange: (p: Progress) => void): () => void {
  let last = "";
  const look = () => {
    const p = readProgress(folder);
    if (!p) return;
    const now = JSON.stringify([p.now, p.ask, p.goals, p.tasks]);
    if (now !== last) { last = now; onChange(p); }
  };
  look();
  const t = setInterval(look, 1000);
  return () => clearInterval(t);
}

export const PROGRESS_RULES = [
  "PROGRESS",
  `Keep ${DIR}/${FILE} true to what is really happening. The person watches it, so update it when you finish planning, when a task starts, and when it ends. Write the whole file each time, as plain JSON:`,
  '{"now": "one short sentence about what is happening", "notes": "what another AI must know to carry on without you", "goals": [{"id": "G1", "text": "...", "state": "todo", "note": ""}], "tasks": [{"id": "T1", "text": "...", "state": "doing", "who": "Codex", "note": ""}]}',
  '- "ask" is "plan" only while you wait for the person to agree to your plan. Leave it out otherwise.',
  '- "state" is todo, doing, done or blocked. Use done only after you checked it. For blocked, say why in "note".',
  "- Keep \"notes\" ready for a sudden handover, because your limit can run out at any moment: decisions and why, branches and worktrees, what is half done and the next step. No passwords or keys.",
  "- Keep the goals the person wrote, with their ids and words. You may split the work into as many tasks as you need.",
  "- The person can add goals and tasks while you work. They arrive here as messages. Add each one to the file with the id it came with, then fit it into the plan.",
];
