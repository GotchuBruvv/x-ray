import { api } from "./api";

const raw = import.meta.glob("../icons/*/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const INK = "#E8EAF0"; // single-colour logos use currentColor; icons are always drawn on the dark tile

const urls = new Map<string, string>();
for (const [path, svg] of Object.entries(raw)) {
  const key = path.replace("../icons/", "").replace(".svg", "");
  const sized = svg.replace(/<svg[^>]*>/, (tag) => tag.replace(/\s(width|height)="[^"]*"/g, "").replace("<svg", '<svg width="64" height="64"')).replaceAll("currentColor", INK);
  urls.set(key, `data:image/svg+xml,${encodeURIComponent(sized)}`);
}

const listeners = new Set<() => void>();
const keyListeners = new Map<string, Set<() => void>>();
export const onIconsChanged = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn); };
/** Subscribe only to a specific icon key (used by DOM <Icon> so unrelated icon loads do not redraw every tile). */
export function onIconChanged(key: string, fn: () => void): () => void {
  let set = keyListeners.get(key);
  if (!set) { set = new Set(); keyListeners.set(key, set); }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) keyListeners.delete(key);
  };
}

const asked = new Set<string>();
/** URL for an icon key. "win/*" falls back to a generic app icon until (and unless) Windows returns the program's own icon. */
export function iconUrl(key: string | null): string | null {
  if (!key) return null;
  const url = urls.get(key);
  if (url) return url;
  if (!key.startsWith("win/")) return null;
  if (!asked.has(key)) {
    asked.add(key);
    void api.programIcon(key.slice(4)).then((u) => {
      if (u) {
        urls.set(key, u);
        listeners.forEach((f) => f());
        const kset = keyListeners.get(key);
        if (kset) {
          keyListeners.delete(key);
          kset.forEach((f) => f());
        }
      } else {
        keyListeners.delete(key);
      }
    }).catch(() => { keyListeners.delete(key); });
  }
  return urls.get("glyph/app-window") ?? null;
}

const bitmaps = new Map<string, HTMLCanvasElement | null>();
/** Pre-rasterized icon for canvas drawing (SVG is decoded once, not every frame). Undefined while loading. */
export function iconBitmap(key: string | null): HTMLCanvasElement | undefined {
  const url = iconUrl(key);
  if (!url) return undefined;
  const cached = bitmaps.get(url);
  if (cached !== undefined) return cached ?? undefined;
  bitmaps.set(url, null);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, 64, 64);
    bitmaps.set(url, c);
    listeners.forEach((f) => f());
  };
  img.src = url;
  return undefined;
}
