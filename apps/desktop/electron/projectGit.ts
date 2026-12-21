import { execFile } from "node:child_process";
import { promisify } from "node:util";

type State = "M" | "U" | "ignored";
const run = promisify(execFile);

/** Porcelain -z puts the destination first, then the original name without a status. */
export function parseGitStatus(output: string, prefix = "") {
  const fields = output.split("\0");
  const states = new Map<string, State>();
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i], code = field.slice(0, 2);
    if (/[RC]/.test(code)) i++;
    if (field[2] !== " " || code.includes("D")) continue;
    const path = field.slice(3).replace(/\/$/, "");
    if (!path.startsWith(prefix) || path.length <= prefix.length) continue;
    const rel = path.slice(prefix.length);
    if (rel.length > 500 || rel.split("/").some(part => part === ".." || part === "." || !part)) continue;
    const state = code === "!!" ? "ignored" : code === "??" || code[0] === "A" ? "U" : "M";
    states.set(rel, state);
    if (state === "ignored") continue;
    for (let end = rel.indexOf("/"); end > 0; end = rel.indexOf("/", end + 1)) {
      const parent = rel.slice(0, end);
      if (!states.has(parent) || state === "M") states.set(parent, state);
    }
  }
  return [...states];
}

export async function projectGit(git: string, cwd: string) {
  const options = { cwd, windowsHide: true, shell: false, timeout: 3000, maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } };
  const args = ["-c", "core.fsmonitor=false"];
  const { stdout } = await run(git, [...args, "rev-parse", "--show-prefix"], options);
  const status = await run(git, [...args, "status", "--porcelain=v1", "-z", "--ignored=matching", "--untracked-files=all", "--ignore-submodules=all", "--", "."], options);
  return parseGitStatus(status.stdout, stdout.replace(/\r?\n$/, ""));
}
