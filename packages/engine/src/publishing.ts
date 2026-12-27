import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

/** What a project has put online, and what is still to come. The AI that publishes keeps `.xray/publishing.json`; X-RAY only reads it. */
export const PUBLISH_STATES = ["posted", "scheduled", "later", "blocked", "skipped"] as const;
export type PublishState = (typeof PUBLISH_STATES)[number];
export interface Platform { id: string; name: string; account: string; url: string; note: string }
/** `at` is a day (2026-12-28) or a minute (2026-12-28 15:39), in the time of this computer; "" when nobody knows. */
export interface Post { state: PublishState; at: string; url: string; note: string }
export interface PublishItem { missing?: import("./films.ts").Film["missing"]; id: string; title: string; kind: string; group: string; file: string; note: string; on: Record<string, Post> }
export interface Publishing { note: string; platforms: Platform[]; items: PublishItem[]; at: number }

const DIR = ".xray", FILE = "publishing.json", MAX = 2 * 1024 * 1024, MOST = 2000;
export const publishingPath = (folder: string) => join(folder, DIR, FILE);
const line = (x: unknown, max: number) => typeof x === "string" ? x.replace(/[\0-\x1f\x7f]+/g, " ").trim().slice(0, max) : "";
/** Only a plain https address becomes a link. */
function link(x: unknown): string {
  if (typeof x !== "string" || x.length > 2000) return ""; // cut short it would lead somewhere else
  try { const u = new URL(x.trim()); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
}
/** A real day, with or without a minute. Anything else, also a time of another zone, counts as unknown. */
function when(x: unknown): string {
  const m = typeof x === "string" && /^(\d{4})-(\d\d)-(\d\d)(?:[ T]([01]\d|2[0-3]):([0-5]\d))?$/.exec(x.trim());
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? m[0].replace("T", " ") : "";
}
const obj = (x: unknown): Record<string, unknown> => x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [];

/** Accepts anything an AI may have written: keeps what makes sense and drops the rest. A state it does not know never counts as posted. */
export function parsePublishing(raw: string, at = 0): Publishing | null {
  let o: Record<string, unknown>;
  try { o = obj(JSON.parse(raw.replace(/^\uFEFF/, ""))); } catch { return null; }
  if (!Array.isArray(o.items) || !Array.isArray(o.platforms)) return null;
  const seen = new Set<string>(), ids = new Set<string>();
  const platforms = o.platforms.slice(0, 12).flatMap((x): Platform[] => {
    const p = obj(x), id = line(p.id, 30);
    if (!/^[a-z][a-z0-9-]*$/.test(id) || seen.has(id) || id in {}) return [];
    seen.add(id);
    return [{ id, name: line(p.name, 40) || id, account: line(p.account, 80), url: link(p.url), note: line(p.note, 400) }];
  });
  const items = o.items.slice(0, MOST).flatMap((x, i): PublishItem[] => {
    const it = obj(x), title = line(it.title, 300);
    if (!title) return [];
    let id = line(it.id, 160) || `item-${i + 1}`;
    for (let n = i + 1; ids.has(id); n++) id = `${line(it.id, 160)}-${n}`;
    ids.add(id);
    const given = obj(it.on), on: Record<string, Post> = {};
    for (const p of platforms) {
      if (!Object.hasOwn(given, p.id)) continue; // not meant for this platform
      const v = obj(given[p.id]), state = PUBLISH_STATES.find((s) => s === v.state) ?? "later";
      on[p.id] = { state, at: when(v.at), url: link(v.url), note: line(v.note, 400) };
    }
    return [{ id, title, kind: line(it.kind, 40), group: line(it.group, 80), file: line(it.file, 400), note: line(it.note, 400), on }];
  });
  return { note: [line(o.note, 600), o.items.length > MOST ? `Only the first ${MOST} of ${o.items.length} are shown and counted.` : ""].filter(Boolean).join(" "), platforms, items, at };
}

export function readPublishing(folder: string): Publishing | null {
  let fd: number | undefined;
  try {
    const path = publishingPath(folder);
    if (lstatSync(join(folder, DIR)).isSymbolicLink() || !lstatSync(path).isFile()) return null;
    fd = openSync(path, constants.O_RDONLY);
    const at = fstatSync(fd).mtimeMs, buf = Buffer.alloc(MAX + 1);
    let n = 0;
    for (let got = 1; got > 0 && n <= MAX; n += got) got = readSync(fd, buf, n, buf.length - n, null);
    return n > MAX ? null : parsePublishing(buf.toString("utf8", 0, n), at);
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}
