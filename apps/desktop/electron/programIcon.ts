import { app } from "electron";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";

const cache = new Map<string, Promise<string | null>>();

/** The icon Windows shows for an installed program, found by image name on PATH. Nothing is stored or sent. */
export function programIcon(input: unknown): Promise<string | null> {
  if (process.platform !== "win32" || typeof input !== "string" || !/^[\w][\w .+-]{0,80}\.exe$/i.test(input)) return Promise.resolve(null);
  const name = input.toLowerCase();
  if (cache.size > 500) cache.clear();
  let hit = cache.get(name);
  if (!hit) {
    hit = new Promise<string | null>((resolve) => {
      const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
      execFile(join(system, "where.exe"), [`$PATH:${name}`], { windowsHide: true, timeout: 4000, cwd: homedir() }, (err, out) => {
        const path = err ? "" : String(out).split(/\r?\n/)[0].trim();
        if (!path) return resolve(null);
        app.getFileIcon(path, { size: "normal" }).then((i) => resolve(i.isEmpty() ? null : i.toDataURL()), () => resolve(null));
      });
    });
    cache.set(name, hit);
  }
  return hit;
}
