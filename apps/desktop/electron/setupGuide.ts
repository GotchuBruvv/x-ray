import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { homedir } from "node:os";
import { SERVICES, type Service } from "@xray/engine";
import { findProgram, listModels } from "./terminals.ts";

const pages: Record<Service, string> = {
  github: "https://github.com/login",
  vercel: "https://vercel.com/login",
  supabase: "https://supabase.com/dashboard/sign-in",
  cloudflare: "https://dash.cloudflare.com/login",
  hostinger: "https://auth.hostinger.com/login",
};

export function setupRequest(input: unknown) {
  const { agent, model, services } = (input ?? {}) as Record<string, unknown>;
  if ((agent !== "claude-code" && agent !== "codex") || typeof model !== "string" ||
      (model && !/^[a-zA-Z0-9][\w./:-]{0,119}$/.test(model)) ||
      !Array.isArray(services) || !services.length || services.length > SERVICES.length ||
      new Set(services).size !== services.length || !services.every(s => SERVICES.includes(s))) {
    throw new Error("Choose a supported model and service.");
  }
  return { agent, model, services: services as Service[] };
}

// Only a permutation of the requested services can leave the model boundary.
export function orderedServices(reply: string, services: Service[]) {
  const order = reply.trim().toLowerCase().split(/[\s,]+/);
  if (order.length !== services.length || !services.every(s => order.includes(s))) {
    throw new Error("The guide could not prepare a checklist. Retry or choose a service directly.");
  }
  return order as Service[];
}

async function plan(input: unknown, dir: string, signal: AbortSignal) {
  const { agent, model, services } = setupRequest(input);
  if (model && !(await listModels(agent, homedir())).some(m => m.id === model)) throw new Error("Model unavailable.");
  const claude = agent === "claude-code";
  const cli = findProgram(claude ? "claude" : "codex");
  if (!cli) throw new Error("Install or sign in to the selected assistant.");
  const prompt = "Order these services for developer onboarding, source control before dependent deployments. Reply ONLY with the supplied IDs separated by commas, once each. No tools. " + services.join(",");
  const args = claude ? ["-p", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", ""]
    : ["exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "-c", "features.shell_tool=false"];
  if (model) args.push("--model", model);
  signal.throwIfAborted();
  return new Promise<Service[]>((resolve, reject) => {
    const child = spawn(cli.file, [...cli.before, ...args, prompt], {
      cwd: dir, windowsHide: true, signal, timeout: 90000, stdio: ["ignore", "pipe", "ignore"],
    });
    const fail = () => reject(new Error("Guide unavailable. Check sign-in or choose a service directly."));
    let reply = "";
    child.stdout.setEncoding("utf8").on("data", chunk => {
      if (reply.length <= 1024) reply += chunk;
      if (reply.length > 1024) child.kill();
    });
    child.on("error", fail);
    child.on("close", code => {
      if (code !== 0) return fail();
      try { resolve(orderedServices(reply, services)); } catch (e) { reject(e); }
    });
  });
}

// Fixed destinations only. Drop page content at the transport boundary.
async function open(command: string, dir: string, service: unknown, signal: AbortSignal) {
  if (!command || typeof service !== "string" || !SERVICES.includes(service as Service)) throw new Error("Enable Hutch and choose a service.");
  const proc = spawn(command, [], { windowsHide: true, signal, stdio: ["pipe","pipe","ignore"],
    env: { ...process.env, HUTCH_BASE_DIR: join(dir, "hutch-profiles") } });
  const stopped = new Promise<void>(resolve => proc.once("close", () => resolve()));
  const lines = createInterface({ input: proc.stdout });
  let id = 0;
  let pending: ((ok: boolean) => void) | undefined;
  let closed = false;
  const end = () => { closed = true; pending?.(false); };
  proc.on("error", end);
  proc.stdin.on("error", end);
  proc.on("close", end);
  lines.on("line", line => {
    try {
      const msg = JSON.parse(line);
      if (msg.id === id) pending?.(!!msg.result && !msg.result.isError);
    } catch { /* ignore non-protocol lines */ }
  });
  const send = (data: object) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const request = (method: string, params: object, ms = 30000) => new Promise<boolean>((resolve, reject) => {
    const timer = setTimeout(() => { pending = undefined; reject(new Error("Hutch timed out.")); }, ms);
    pending = ok => { clearTimeout(timer); pending = undefined; resolve(ok); };
    if (closed || signal.aborted) return pending(false);
    try { send({ id: ++id, method, params }); } catch { pending?.(false); }
  });
  const call = (name: string, args: object, timeout?: number) => request("tools/call", { name, arguments: args }, timeout);
  try {
    if (!await request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "X-RAY", version: "1" } })) throw new Error("Hutch did not start.");
    send({ method: "notifications/initialized" });
    const session = "x-ray";
    if (!await call("hutch_sessions", { action: "create", name: session, headless: false, auto_clear: false })) throw new Error("Could not start the x-ray session. Close other Hutch tasks and retry.");
    if (!await call("hutch_navigate", { action: "goto", session, url: pages[service as Service] }, 90000)) throw new Error("Could not open provider.");
    if (!await call("hutch_handoff", { session, reason: "Complete sign-in yourself, then resume Hutch.", timeout: 300 }, 310000)) throw new Error("Sign-in was not confirmed. Recheck connections or retry.");
  } finally {
    lines.close();
    proc.stdin.end();
    proc.stdout.resume();
    const timer = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
    }, 2000);
    let deadline: NodeJS.Timeout | undefined;
    const limit = new Promise<void>(resolve => {
      deadline = setTimeout(() => { proc.stdout.destroy(); resolve(); }, 3000);
    });
    try { await Promise.race([stopped, limit]); }
    finally { clearTimeout(timer); clearTimeout(deadline); }
  }
}

export function setupGuide(dir: string, command: () => string) {
  let finished = Promise.resolve();
  let active: AbortController | undefined;
  return async (action: unknown, input: unknown) => {
    if (action === "cancel") { active?.abort(); await finished; return []; }
    if (active) throw new Error("A setup task is already running.");
    active = new AbortController();
    let finish!: () => void;
    finished = new Promise<void>(resolve => { finish = resolve; });
    try {
      if (action === "plan") return await plan(input, dir, active.signal);
      if (action !== "open") throw new Error("Unknown setup action.");
      await open(command(), dir, input, active.signal);
      return [];
    } finally { active = undefined; finish(); }
  };
}
