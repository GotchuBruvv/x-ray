import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";

export interface Browser { call(name: string, args: object, ms?: number): Promise<string>; /** Ends the connection, and the browser of a session as well when it is named. Works after a cancel too. */ close(session?: string): Promise<void> }

/** A connection to Hutch over its own protocol. Answers come back as text; an error becomes an exception. */
export async function openHutch(command: string, baseDir: string, signal: AbortSignal): Promise<Browser> {
  signal.throwIfAborted();
  const proc = spawn(command, [], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, HUTCH_BASE_DIR: baseDir } });
  const stopped = new Promise<void>(resolve => { proc.once("close", () => resolve()); proc.once("error", () => resolve()); });
  const waiting = new Map<number, (m: { result?: any; error?: unknown } | null) => void>();
  let id = 0, closed = false;
  const end = () => { closed = true; for (const done of waiting.values()) done(null); waiting.clear(); };
  proc.on("error", end); proc.on("close", end); proc.stdin.on("error", end);
  createInterface({ input: proc.stdout }).on("line", line => {
    try { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch { /* not part of the protocol */ }
  });
  const request = (method: string, params: object, ms: number, always = false) => new Promise<any>((resolve, reject) => {
    if (closed || (signal.aborted && !always)) return reject(new Error("Hutch stopped."));
    const mine = ++id;
    const finish = (fn: () => void) => { clearTimeout(timer); waiting.delete(mine); signal.removeEventListener("abort", stop); fn(); };
    const stop = () => finish(() => reject(new Error("Cancelled.")));
    const timer = setTimeout(() => finish(() => reject(new Error("Hutch did not answer in time."))), ms);
    if (!always) signal.addEventListener("abort", stop, { once: true });
    waiting.set(mine, m => finish(() => m?.result ? resolve(m.result) : reject(new Error("Hutch stopped."))));
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mine, method, params }) + "\n");
  });
  const close = async (session?: string) => {
    // A browser that was only just starting may not be known yet, so ask a second time.
    if (session) for (let i = 0; i < 2 && !closed; i++) {
      const done = await request("tools/call", { name: "hutch_sessions", arguments: { action: "close", name: session } }, 12000, true).then(r => !r.isError, () => false);
      if (done) break;
      await new Promise(r => setTimeout(r, 1500));
    }
    proc.stdin.end();
    const timer = setTimeout(() => {
      // On Windows only the whole tree also ends the Chrome that Hutch started.
      if (process.platform === "win32" && proc.pid) spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
      else proc.kill("SIGKILL");
    }, 2500);
    await Promise.race([stopped, new Promise(r => setTimeout(r, 4000))]);
    clearTimeout(timer);
  };
  try {
    await request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "X-RAY", version: "1" } }, 30000);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  } catch (e) { await close(); throw e; }
  return {
    async call(name, args, ms = 45000) {
      const result = await request("tools/call", { name, arguments: args }, ms);
      const text = (result.content ?? []).map((c: { text?: string }) => c.text ?? "").join("\n");
      if (result.isError || /^error:/.test(text)) throw new Error("Hutch could not do that step.");
      return text;
    },
    close,
  };
}
