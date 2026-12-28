import { closeSync, lstatSync, openSync, readSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { contentSettings, type ContentSettings } from "./content.ts";
import type { Publishing } from "./publishing.ts";

const parts = { script: "script.txt", thumbnail: "thumbnail-A.jpg", texts: "title-and-description.txt", captions: "captions-en.srt" };
export interface Film {
  kind: string; name: string; file: string; title: string; missing: (keyof typeof parts)[]; at: number;
}

function readable(name: string) {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function directories(path: string) {
  try {
    if (lstatSync(path).isDirectory()) return readdirSync(path, { withFileTypes: true })
      .filter(d => d.isDirectory() && !/^[._]/.test(d.name)).map(d => d.name);
  } catch { /* inaccessible folder */ }
  return [];
}
function title(path: string) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || !stat.size) return "";
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.allocUnsafe(Math.min(stat.size, 65536));
      const lines = buf.toString("utf8", 0, readSync(fd, buf)).split(/\r?\n/);
      const i = lines.findIndex(line => /^TITLE:?$/i.test(line.trim()));
      return i < 0 ? "" : lines.slice(i + 1).find(line => line.trim())?.trim() || "";
    } finally { closeSync(fd); }
  } catch { return ""; }
}

export function listFilms(folder: string, known?: ContentSettings): Film[] {
  const films: Film[] = [];
  try {
    if (!lstatSync(folder).isDirectory()) return films;
    const base = (known ?? contentSettings(folder)).films, root = join(folder, base);
    for (const kind of directories(root).slice(0, 30)) {
      for (const name of directories(join(root, kind))) {
        try {
          const path = join(root, kind, name);
          if (!lstatSync(path).isDirectory()) continue;
          const files = new Set(readdirSync(path, { withFileTypes: true }).filter(f => f.isFile()).map(f => f.name));
          const video = [...files].find(f => /\.mp4$/i.test(f));
          if (!video) continue;
          const stat = lstatSync(join(path, video));
          if (!stat.isFile()) continue;
          const missing = (Object.keys(parts) as Film["missing"]).filter(k => !files.has(parts[k]));
          films.push({ kind, name, file: [base, kind, name, video].join("/"), at: stat.mtimeMs, missing,
            title: (!missing.includes("texts") && title(join(path, parts.texts))) || readable(name) });
          if (films.length === 2000) return films;
        } catch { /* a film may be moving into place */ }
      }
    }
  } catch { /* missing project */ }
  return films;
}

/** The picture beside a film of the list. The name comes from a page or from a file an AI wrote, so only a film's own folder counts, and no link on the way. */
export function filmPicture(folder: string, file: string, known?: ContentSettings): string | null {
  const [base, kind, name, video, more] = file.split(/[\\/]/);
  if (more !== undefined || !video || base !== (known ?? contentSettings(folder)).films || [kind, name].some(part => !part || /^\.|[:\0]/.test(part))) return null;
  for (const at of [name, "_" + name]) try { // a film that is held back has the line in front
    let path = folder;
    for (const part of [base, kind, at]) { path = join(path, part); if (!lstatSync(path).isDirectory()) throw new Error("no folder"); }
    const picture = join(path, parts.thumbnail), stat = lstatSync(picture);
    if (stat.isFile() && stat.size > 0 && stat.size <= 10 * 1024 * 1024) return picture;
  } catch { /* not there */ }
  return null;
}

/** Width and height of a JPEG from its head, without decoding it; null when it is none. */
export function jpegSize(path: string): { width: number; height: number } | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const b = Buffer.alloc(9), at = (place: number) => readSync(fd!, b, 0, 9, place) === 9;
    if (!at(0) || b.readUInt16BE(0) !== 0xffd8) return null;
    for (let i = 2, steps = 0; steps < 2000 && at(i) && b[0] === 0xff; steps++) { // from one part to the next, however long they are
      const mark = b[1]!;
      if (mark === 0xff) { i++; continue; } // filler
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { height: b.readUInt16BE(5), width: b.readUInt16BE(7) };
      i += 2 + b.readUInt16BE(2);
    }
  } catch { /* not readable */ } finally { if (fd !== undefined) closeSync(fd); }
  return null;
}

const key = (file: string) => file.replaceAll("\\", "/").toLowerCase();
function details({ kind, missing }: Film) {
  const label = kind === "shorts" ? "Short" : kind === "videos-16x9" ? "Video 16:9" : kind === "behind-tech" ? "Behind Tech" : readable(kind);
  return { kind: label, missing };
}

export function withFilms(board: Publishing | null, films: Film[]): Publishing {
  const base = board ?? { note: "", at: 0, items: [], platforms: ["YouTube", "Instagram", "X", "Reddit"]
    .map(name => ({ name, id: name.toLowerCase(), account: "", url: "", note: "" })) };
  const byFile = new Map(films.map(f => [key(f.file), f]));
  const items = base.items.map(item => {
    const film = byFile.get(key(item.file));
    return film ? { ...item, ...details(film) } : item;
  });
  const known = new Set(items.map(item => key(item.file)));
  let at = base.at;
  for (const film of films) {
    at = Math.max(at, film.at);
    if (!known.has(key(film.file))) items.push({ id: "film:" + film.file, title: film.title, ...details(film), group: "", file: film.file, note: "", on: {} });
  }
  return { ...base, items, at };
}
