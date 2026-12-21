import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { makeEvent, redactHome, type XEvent, type Provider } from "@xray/schema";

export type AdapterState = "not_installed" | "detected" | "connected" | "limited" | "permission_required" | "disabled" | "error";

export interface IntegrationCard {
  provider: Provider | "generic";
  name: string;
  state: AdapterState;
  executable: string | null;
  version: string | null;
  integration: string;
  capabilities: string[];
  dataSource: string;
  note: string;
}

function run(cmd: string, args: string[], timeout = 4000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, shell: false }, (err, stdout) => resolve(err ? null : String(stdout).trim()));
  });
}

async function which(name: string): Promise<string | null> {
  const r = await run(process.platform === "win32" ? "where.exe" : "which", [name]);
  return r ? r.split(/\r?\n/)[0] : null;
}

/** Discover installed AI clients. Installed ≠ subscribed; running ≠ working. Never reads credentials. */
export async function discoverIntegrations(opts: { claudeHookInstalled?: boolean; bridgeRunning?: boolean } = {}): Promise<IntegrationCard[]> {
  const home = homedir();
  const cards: IntegrationCard[] = [];
  const claude = await which("claude");
  const claudeV = claude ? await run(claude, ["--version"]) : null;
  cards.push({
    provider: "claude-code", name: "Claude Code", executable: claude ? redactHome(claude, home) : null, version: claudeV,
    state: !claude ? "not_installed" : opts.claudeHookInstalled && opts.bridgeRunning ? "connected" : "detected",
    integration: "Lifecycle hooks (opt-in) → loopback bridge", dataSource: "provider-reported + OS-observed",
    capabilities: ["sessions", "tool calls", "reported file reads/writes", "todo plans", "web fetch/search (reported)", "subagents"],
    note: opts.claudeHookInstalled ? "Hook installed for selected project(s)." : "Install the hook from Integrations → Preview setup. Without it: OS-level only.",
  });
  const codex = await which("codex");
  const codexV = codex ? await run(codex, ["--version"]) : null;
  cards.push({
    provider: "codex", name: "Codex CLI", executable: codex ? redactHome(codex, home) : null, version: codexV,
    state: !codex ? "not_installed" : opts.bridgeRunning ? "limited" : "detected",
    integration: "`xray-codex` wrapper around `codex exec --json`", dataSource: "provider-reported (wrapped runs) + OS-observed",
    capabilities: ["sessions (thread id)", "shell commands + exit codes", "file changes", "MCP tool calls", "web searches", "token usage (reported)"],
    note: "Interactive Codex TUI/app sessions expose no supported event stream: OS-level attribution only.",
  });
  const agy = await which("agy");
  const agyV = agy ? await run(agy, ["--version"]) : null;
  cards.push({
    provider: "antigravity", name: "Google Antigravity", executable: agy ? redactHome(agy, home) : null, version: agyV,
    state: agy ? "limited" : "not_installed", integration: "OS-level process tree · explicit artifact import", dataSource: "OS-observed + provider-reported imports",
    capabilities: ["process tree", "TCP connections (sampled)", "workspace file changes (unattributed unless correlated)"],
    note: "Select exported plans, task lists, walkthroughs or code diffs to import them.",
  });
  const openCode = await which("opencode");
  cards.push({
    provider: "opencode", name: "OpenCode", executable: openCode ? redactHome(openCode, home) : null, version: null,
    state: !openCode ? "not_installed" : opts.bridgeRunning ? "limited" : "detected",
    integration: "opencode run --format json wrapper", dataSource: "provider-reported + OS-observed",
    capabilities: ["sessions", "tool results and errors", "edit/write paths", "reported token usage", "process tree", "TCP connections (sampled)"],
    note: "Use adapters/opencode/xray-opencode.mjs run with the bridge running. Tool starts may arrive at completion. Checked against the 1.19 and 2.4 source, not yet with a live session. Interactive sessions are OS-level only.",
  });
  for (const [prov, name, bin] of [["gemini-cli", "Gemini CLI", "gemini"], ["ollama", "Ollama", "ollama"]] as const) {
    const p = await which(bin);
    cards.push({ provider: prov, name, executable: p ? redactHome(p, home) : null, version: null, state: p ? "limited" : "not_installed", integration: "OS-level process tree", dataSource: "OS-observed", capabilities: ["process tree", "TCP connections (sampled)"], note: "Adapter SDK manifest only; no provider events yet." });
  }
  const cursor = [join(home, "AppData/Local/Programs/cursor/Cursor.exe")].find(existsSync);
  cards.push({ provider: "cursor", name: "Cursor", executable: cursor ? redactHome(cursor, home) : null, version: null, state: cursor ? "limited" : "not_installed", integration: "OS-level process tree", dataSource: "OS-observed", capabilities: ["process tree", "TCP connections (sampled)"], note: "" });
  return cards;
}

// ============================================================ Claude Code hook setup (preview / install / remove)

export const HOOK_EVENTS = ["SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SubagentStop"] as const;
const MARKER = "xray-hook";

/** `node`: how to start Node, as it is typed in a shell; the plain name unless the caller knows the full path. */
export function hookCommand(hookScript: string, node = "node"): string {
  // this string is run by a shell: refuse anything that could end the quotes or expand inside them
  if (/["`$%!\r\n\0]/.test(hookScript)) throw new Error("hook script path contains characters that are unsafe in a shell command");
  if (node !== "node" && !/^"[^"`$%!\r\n\0]+"$/.test(node)) throw new Error("the path of Node contains characters that are unsafe in a shell command");
  return `${node} "${hookScript.replace(/\\/g, "/")}"`;
}

/** Returns the settings JSON that would result from installing, without writing anything. */
export function previewClaudeHook(settingsPath: string, hookScript: string, node?: string): { before: string; after: string; alreadyInstalled: boolean } {
  const before = existsSync(settingsPath) ? readFileSync(settingsPath, "utf8") : "{}";
  let obj: any;
  try { obj = JSON.parse(before); } catch { throw new Error("existing settings file is not valid JSON; refusing to modify"); }
  const alreadyInstalled = JSON.stringify(obj.hooks ?? {}).includes(MARKER);
  if (!alreadyInstalled) {
    obj.hooks = obj.hooks ?? {};
    for (const ev of HOOK_EVENTS) {
      const entry = { ...(ev === "PreToolUse" || ev === "PostToolUse" ? { matcher: "*" } : {}), hooks: [{ type: "command", command: hookCommand(hookScript, node), timeout: 5 }] };
      obj.hooks[ev] = [...(Array.isArray(obj.hooks[ev]) ? obj.hooks[ev] : []), entry]; // append, never overwrite existing hooks
    }
  }
  return { before, after: JSON.stringify(obj, null, 2) + "\n", alreadyInstalled };
}

export function installClaudeHook(settingsPath: string, hookScript: string): { backup: string | null } {
  const { after, alreadyInstalled } = previewClaudeHook(settingsPath, hookScript);
  if (alreadyInstalled) return { backup: null };
  mkdirSync(dirname(settingsPath), { recursive: true });
  let backup: string | null = null;
  if (existsSync(settingsPath)) { backup = `${settingsPath}.xray-backup-${Date.now()}`; copyFileSync(settingsPath, backup); }
  writeFileSync(settingsPath, after);
  return { backup };
}

/** Removes only X-RAY's hook entries; leaves all other hooks untouched. */
export function removeClaudeHook(settingsPath: string): boolean {
  if (!existsSync(settingsPath)) return false;
  const obj = JSON.parse(readFileSync(settingsPath, "utf8"));
  if (!obj.hooks) return false;
  let changed = false;
  for (const ev of Object.keys(obj.hooks)) {
    const arr = obj.hooks[ev];
    if (!Array.isArray(arr)) continue;
    const kept = arr.filter((h: any) => !JSON.stringify(h).includes(MARKER));
    if (kept.length !== arr.length) changed = true;
    if (kept.length) obj.hooks[ev] = kept; else delete obj.hooks[ev];
  }
  if (!Object.keys(obj.hooks).length) delete obj.hooks;
  if (changed) writeFileSync(settingsPath, JSON.stringify(obj, null, 2) + "\n");
  return changed;
}

export function isClaudeHookInstalled(settingsPath: string): boolean {
  try { return readFileSync(settingsPath, "utf8").includes(MARKER); } catch { return false; }
}

// ============================================================ Git (read-only)

export async function gitDiffSummary(repo: string, device = "local"): Promise<XEvent | null> {
  const inside = await run("git", ["-c", "core.fsmonitor=false", "-C", repo, "rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") return null;
  const head = await run("git", ["-c", "core.fsmonitor=false", "-C", repo, "rev-parse", "--short", "HEAD"]);
  const numstat = (await run("git", ["-c", "core.fsmonitor=false", "-C", repo, "diff", "--numstat", "HEAD"], 8000)) ?? "";
  const untracked = (await run("git", ["-c", "core.fsmonitor=false", "-C", repo, "ls-files", "--others", "--exclude-standard"], 8000)) ?? "";
  let add = 0, del = 0, files = 0;
  for (const l of numstat.split(/\r?\n/)) {
    const m = l.match(/^(\d+|-)\t(\d+|-)\t/);
    if (!m) continue;
    files++;
    if (m[1] !== "-") add += Number(m[1]);
    if (m[2] !== "-") del += Number(m[2]);
  }
  const u = untracked ? untracked.split(/\r?\n/).filter(Boolean).length : 0;
  const name = repo.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? repo;
  return makeEvent({
    kind: "git.diff_summary", source: "git", source_version: "git-cli", device_id: device,
    source_event_id: `git:${name}:${head}:${add}:${del}:${files}:${u}`,
    project_id: name, resource: { type: "repo", id: name, display: name },
    operation: { status: "observed", lines_added: add, lines_removed: del, detail: `HEAD ${head ?? "?"} · ${files} tracked file(s) changed, ${u} untracked (uncommitted, net — not per-agent)` },
    evidence: { classification: "os-observed", confidence: "exact", reason: "read-only `git diff --numstat HEAD` on authorized repository" },
  });
}

export const defaultAppDataDir = () => join(process.env.APPDATA ?? join(homedir(), ".config"), "X-RAY", "data");
