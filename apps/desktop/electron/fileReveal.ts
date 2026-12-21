import { existsSync, realpathSync } from "node:fs";
import { withoutAsar } from "@xray/engine";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

const inside = (path: string, root: string) => {
  const rel = relative(root, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
};

/**
 * Where to point Windows Explorer for a recorded path. Only real locations inside a folder the user lets X-RAY watch
 * count, links included. When the file is gone, `exact` is false and `path` is the nearest folder that still exists.
 */
export function revealTarget(input: unknown, roots: string[]): { path: string; exact: boolean } | null {
  if (typeof input !== "string" || input.length > 4096 || /[\0-\x1f]/.test(input) || !isAbsolute(input)) return null;
  const wanted = resolve(input);
  return withoutAsar(() => find(wanted, roots));
}

function find(wanted: string, roots: string[]) {
  for (const configured of roots) {
    try {
      const root = realpathSync.native(configured);
      if (!inside(wanted, resolve(configured)) && !inside(wanted, root)) continue;
      let at = wanted;
      while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
      const real = realpathSync.native(at);
      if (inside(real, root)) return { path: real, exact: at === wanted };
    } catch { /* that folder is unavailable: try the next one */ }
  }
  return null;
}
