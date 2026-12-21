import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, relative } from "node:path";
import { promisify } from "node:util";
import { isSensitivePath } from "@xray/schema";
import { parseDiff } from "../src/lib/diff.ts";

const MAX_BYTES = 512 * 1024;
const extensions = new Set(".ts .tsx .js .jsx .mjs .cjs .json .md .css .html .py .rs .go .java .cs .c .cpp .h .yml .yaml .toml .sql .sh .ps1 .txt".split(" "));
const execute = promisify(execFile);

export function eligiblePath(path: string) {
  return extensions.has(extname(path).toLowerCase()) && !isSensitivePath(path);
}

export function checkFile(path: string) {
  const stat = statSync(path);
  if (!eligiblePath(path) || !stat.isFile() || stat.size > MAX_BYTES) throw new Error("Unavailable file");
  return stat;
}

const samePath = (a: string, b: string) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

export async function readDiff(root: string, path: string) {
  const rel = relative(root, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Unavailable file");
  const before = checkFile(path);
  const git = async (...args: string[]) => {
    const { stdout } = await execute("git", ["-c", "core.fsmonitor=false", "-c", "core.pager=cat", "-C", root, "--literal-pathspecs", ...args, "--", rel], {
      windowsHide: true, timeout: 5000, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat" },
    });
    return stdout;
  };

  if (!await git("ls-files", "--others", "--exclude-standard", "-z")) {
    const patch = await git("diff", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", "HEAD");
    return parseDiff(path, patch);
  }

  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino || !samePath(realpathSync.native(path), path)) throw new Error("File changed");
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length <= MAX_BYTES) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_BYTES) throw new Error("File too large");
    const content = buffer.toString("utf8", 0, length);
    if (!content || content.includes("\0")) return parseDiff(path, "");
    const rows = content.replace(/\r?\n$/, "").split(/\r?\n/);
    return parseDiff(path, "@@ -0,0 +1," + rows.length + " @@\n+" + rows.join("\n+"));
  } finally {
    await file.close();
  }
}
