import { execFile } from "node:child_process";
import { homedir } from "node:os";
import type { Builder } from "@xray/engine";
import { newerVersion } from "../src/lib/version.ts";
import { findProgram } from "./terminals.ts";

/** The AI apps that can build, and the services that OpenCode can add. X-RAY only starts their own commands: keys and sign-ins stay with them. */
interface App { id: Builder; name: string; program: string; pack: string | null; signIn: string[]; update: string[]; about: string }
export const APPS: App[] = [
  { id: "claude-code", name: "Claude Code", program: "claude", pack: "@anthropic-ai/claude-code", signIn: ["auth", "login"], update: ["update"], about: "With a Claude plan or an Anthropic key" },
  { id: "codex", name: "Codex", program: "codex", pack: "@openai/codex", signIn: ["login"], update: ["update"], about: "With a ChatGPT plan or an OpenAI key" },
  { id: "antigravity", name: "Antigravity", program: "agy", pack: null, signIn: ["login"], update: ["update"], about: "With a Google account" },
  { id: "opencode", name: "OpenCode", program: "opencode", pack: "@opencode/cli", signIn: ["auth", "login"], update: ["upgrade"], about: "Free models at once, and more than 20 services with your own key" },
];
/** Names that `opencode auth login` knows, each tried on 2026-12-22. */
export const SERVICES: [id: string, name: string, about: string][] = [
  ["deepseek", "DeepSeek", "API key"], ["openrouter", "OpenRouter", "One key for hundreds of models"], ["deepinfra", "DeepInfra", "One key for many open models"], ["commandcode", "Command Code", "One key for many models. Not with the Go plan"], ["xai", "xAI Grok", "SuperGrok plan or API key"], ["google", "Google Gemini", "API key"],
  ["moonshotai", "Moonshot Kimi", "API key"], ["zai", "Z.AI GLM", "API key"], ["zai-coding-plan", "Z.AI Coding Plan", "Coding plan key"], ["minimax", "MiniMax", "API key"],
  ["mistral", "Mistral", "API key"], ["groq", "Groq", "API key"], ["github-copilot", "GitHub Copilot", "Copilot plan"], ["openai", "OpenAI", "ChatGPT plan or API key"],
  ["anthropic", "Anthropic", "API key"], ["cerebras", "Cerebras", "API key"], ["togetherai", "Together AI", "API key"], ["fireworks-ai", "Fireworks AI", "API key"],
  ["nvidia", "Nvidia", "API key"], ["huggingface", "Hugging Face", "API key"], ["ollama-cloud", "Ollama Cloud", "API key"],
];

export interface AiApp { id: Builder; name: string; about: string; found: boolean; version: string; latest: string; canInstall: boolean }
export interface AiApps { apps: AiApp[]; services: { id: string; name: string; about: string }[]; updating: boolean }

const run = (program: string, args: string[], timeout: number): Promise<{ ok: boolean; out: string }> => new Promise((done) => {
  const p = findProgram(program);
  if (!p) return done({ ok: false, out: "" });
  const c = execFile(p.file, [...p.before, ...args], { windowsHide: true, timeout, cwd: homedir(), maxBuffer: 1 << 20 }, (e, out, err) => done({ ok: !e, out: `${out ?? ""}${err ?? ""}` }));
  c.stdin?.on("error", () => {}); c.stdin?.end();
});
const number = (text: string) => /\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(text)?.[0] ?? "";

let latest: { at: number; of: Record<string, string> } = { at: 0, of: {} };
async function newest(): Promise<Record<string, string>> {
  if (Date.now() - latest.at < 3600_000) return latest.of;
  const of = { ...latest.of };
  await Promise.all(APPS.map(async (a) => {
    if (!a.pack) return;
    try { const r = await fetch(`https://registry.npmjs.org/${a.pack.replace("/", "%2f")}/latest`, { signal: AbortSignal.timeout(8000) }); const v = (await r.json() as { version?: unknown }).version; if (typeof v === "string") of[a.id] = number(v); } catch { /* offline: the last answer stays */ }
  }));
  latest = { at: Object.keys(of).length ? Date.now() : 0, of };
  return of;
}

let updating: Promise<string[]> | null = null, versions: string[] = APPS.map(() => "");
/** `quick` answers at once with what is known; reading every version starts four programs and takes seconds. */
export async function aiApps(quick = false): Promise<AiApps> {
  if (!quick) await Promise.all([newest(), Promise.all(APPS.map(async (a) => number((await run(a.program, ["--version"], 10_000)).out))).then((v) => { versions = v; })]);
  const of = latest.of;
  return { updating: !!updating, services: SERVICES.map(([id, name, about]) => ({ id, name, about })), apps: APPS.map((a, i) => ({ id: a.id, name: a.name, about: a.about, found: !!findProgram(a.program), version: versions[i], latest: of[a.id] ?? "", canInstall: !!a.pack })) };
}

/** Brings the installed AI apps to their newest version with their own update command. Returns the names of those that changed. */
export function updateAiApps(only?: Builder, /** asked before each app */ may: () => boolean = () => true): Promise<string[]> {
  return updating ??= (async () => {
    const changed: string[] = [], of = await newest();
    for (const a of APPS) {
      if (!may()) break;
      if (only && a.id !== only || !findProgram(a.program)) continue;
      const before = number((await run(a.program, ["--version"], 10_000)).out);
      if (!only && of[a.id] && before && !newerVersion(of[a.id], before)) continue;
      if (!may()) break;
      await run(a.program, a.update, 5 * 60_000);
      if (number((await run(a.program, ["--version"], 10_000)).out) !== before) changed.push(a.name);
    }
    return changed;
  })().finally(() => { updating = null; });
}

export interface Installing { id: string; name: string; state: "waiting" | "working" | "done" | "failed"; note: string }
let installing: Installing[] = [], chain: Promise<unknown> = Promise.resolve();
export const installs = () => installing.map((x) => ({ ...x }));
/** Installs apps one after the other with npm, from their makers' own packages. Goes on when the page is left. */
export function installAiApps(ids: unknown, change: () => void): Installing[] {
  const wanted = Array.isArray(ids) ? APPS.filter((a) => a.pack && ids.includes(a.id) && !findProgram(a.program) && !installing.some((x) => x.id === a.id && x.state !== "failed" && x.state !== "done")) : [];
  installing = [...installing.filter((x) => !wanted.some((a) => a.id === x.id)), ...wanted.map((a) => ({ id: a.id, name: a.name, state: "waiting" as const, note: "" }))];
  for (const a of wanted) chain = chain.then(async () => {
    const set = (state: Installing["state"], note = "") => { installing = installing.map((x) => x.id === a.id ? { ...x, state, note } : x); change(); };
    set("working");
    if (!findProgram("npm")) return set("failed", "This needs Node.js. Install it from nodejs.org, then try again.");
    const r = await run("npm", ["install", "--global", `${a.pack}@latest`], 10 * 60_000);
    if (findProgram(a.program)) set("done"); else set("failed", /EACCES|EPERM/.test(r.out) ? `${process.platform === "darwin" ? "macOS" : "Windows"} did not allow it. Try again, or install it from its own site.` : "It could not be installed. Check the internet connection and try again.");
  }).catch(() => {});
  return installs();
}

/** Resolves when no app is being replaced any more. Nothing may start before that. */
export const aiUpdateEnds = async () => { if (updating) await Promise.race([updating.catch(() => {}), new Promise((_r, no) => setTimeout(() => no(new Error("Your AI apps are being updated. Try again in a few minutes.")), 120_000))]); };

/** What a terminal has to run so that the person can install an app, sign in, or add a service. Only known names get here. */
export function connectCommand(what: unknown, id: unknown): { title: string; file: string; args: string[] } {
  const app = APPS.find((a) => a.id === id), start = (program: string) => { const p = findProgram(program); if (!p) throw new Error(`Install ${APPS.find((a) => a.program === program)?.name ?? "Node.js"} first.`); return p; };
  if (what === "install" && app?.pack) { const p = start("npm"); return { title: `Install ${app.name}`, file: p.file, args: [...p.before, "install", "--global", `${app.pack}@latest`] }; }
  if (what === "signin" && app) { const p = start(app.program); return { title: `Sign in to ${app.name}`, file: p.file, args: [...p.before, ...app.signIn] }; }
  const service = SERVICES.find(([s]) => s === id);
  if (what === "service" && service) { const p = start("opencode"); return { title: `Add ${service[1]}`, file: p.file, args: [...p.before, "auth", "login", service[0]] }; }
  throw new Error("Choose something from the list.");
}
