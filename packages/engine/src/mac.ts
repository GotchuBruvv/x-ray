import { execFile } from "node:child_process";
import type { ProcessAction, Snapshot } from "./monitor.ts";

/** What macOS itself can tell an ordinary user, through the small tools it comes with. Nothing is installed. */
export interface MacProcess { pid: number; parent: number; start: number; cpu: number; mem: number; paused: boolean; path: string; name: string }
export interface MacConnection { pid: number; address: string; port: number; local: number }

const run = (file: string, args: string[]) => new Promise<string>((done) =>
  execFile(file, args, { timeout: 15_000, maxBuffer: 32 << 20, env: { ...process.env, LC_ALL: "C" } }, (_e, out) => done(String(out ?? "")))); // lsof exits with 1 when it may not see everything

/** CPU time as ps writes it: [days-][hours:]minutes:seconds.hundredths */
export function cpuSeconds(t: string): number {
  const [days, rest] = t.includes("-") ? t.split("-") : ["0", t];
  return Number(days) * 86400 + rest.split(":").reduce((n, x) => n * 60 + Number(x), 0);
}

/** Claude Code starts from a file named after its version, so its folder says what it is. */
const nameOf = (path: string) => /\/claude\/versions\/[^/]+$/.test(path) ? "claude" : path.split("/").at(-1)!;

export function parsePs(out: string): MacProcess[] {
  return out.split("\n").flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(\S+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.+?)\s*$/.exec(l);
    if (!m) return [];
    const path = m[7].replace(/^-/, ""); // a login shell is written with a dash
    return [{ pid: Number(m[1]), parent: Number(m[2]), paused: m[3].startsWith("T"), mem: Number(m[4]) * 1024, cpu: cpuSeconds(m[5]), start: Date.parse(m[6]), path, name: nameOf(path) }];
  });
}

export function parseLsof(out: string): MacConnection[] {
  const list: MacConnection[] = [];
  let pid = 0;
  for (const l of out.split("\n")) {
    if (l[0] === "p") pid = Number(l.slice(1));
    const m = l[0] === "n" && /^n.*:(\d+)->\[?([^\]]+?)\]?:(\d+)$/.exec(l);
    if (m) list.push({ pid, local: Number(m[1]), address: m[2].replace(/%\w+$/, "").replace(/^::ffff:(?=\d+\.)/i, ""), port: Number(m[3]) });
  }
  return list;
}

export const macProcesses = async () => parsePs(await run("/bin/ps", ["-axww", "-o", "pid=,ppid=,state=,rss=,time=,lstart=,comm="]));
export const macConnections = async () => parseLsof(await run("/usr/sbin/lsof", ["-nP", "-iTCP", "-sTCP:ESTABLISHED", "-Fpn"]));

/** The app a program belongs to: the outermost .app folder, so that all helpers of a browser count as the browser. */
export function macApp(path: string): { path: string; title: string } {
  const app = /^(.*?\/([^/]+)\.app)(?:\/|$)/.exec(path);
  return app ? { path: app[1], title: app[2] } : { path, title: "" };
}

/** Makes the same lines as the Windows helper, so that everything after this point is shared. */
export class MacSnapshots {
  private last = new Map<string, number>();
  private told = new Set<string>();
  private at = 0;
  private net = { in: -1, out: 0 };
  private round = 0;

  async take(): Promise<Snapshot> {
    const slow = this.round++ % 5 === 0;
    const [procs, conns, vm, size, net, services] = await Promise.all([
      macProcesses(), macConnections(), run("/usr/bin/vm_stat", []), run("/usr/sbin/sysctl", ["-n", "hw.memsize", "hw.ncpu"]), run("/usr/sbin/netstat", ["-ibn"]), slow ? run("/bin/launchctl", ["list"]) : null,
    ]);
    const now = Date.now(), span = this.at ? Math.max(0.05, (now - this.at) / 1000) : 1, [memTotal, cores] = size.trim().split(/\s+/).map(Number);
    this.at = now;
    const before = this.last, next = new Map<string, number>(), info: Snapshot["info"] = [];
    let busy = 0;
    const rows = procs.map((p): Snapshot["procs"][number] => {
      const key = `${p.pid}|${p.start}`, was = before.get(key);
      next.set(key, p.cpu);
      const cpu = was === undefined ? 0 : Math.max(0, ((p.cpu - was) / span / cores) * 100);
      busy += cpu;
      if (!this.told.has(key)) { const a = macApp(p.path); info.push([p.pid, a.path, a.title]); }
      return [p.pid, p.parent, p.name, p.start, Math.round(cpu * 10) / 10, p.mem, 0, 0, p.paused ? 1 : 0];
    });
    this.last = next; this.told = new Set(next.keys());
    const page = Number(/page size of (\d+)/.exec(vm)?.[1] ?? 4096), pages = (n: string) => Number(new RegExp(`${n}:\\s+(\\d+)`).exec(vm)?.[1] ?? 0);
    const used = (pages("Pages active") + pages("Pages wired down") + pages("Pages occupied by compressor")) * page;
    const total = parseNetstat(net), first = this.net.in < 0;
    const netIn = first ? 0 : Math.max(0, (total.in - this.net.in) / span), netOut = first ? 0 : Math.max(0, (total.out - this.net.out) / span);
    this.net = total;
    const seen = new Set<string>();
    return {
      span, t: now, cores, cpu: Math.min(100, Math.round(busy * 10) / 10), memUsed: used, memTotal, netIn, netOut, procs: rows, info, names: [],
      conns: conns.filter((c) => { const k = `${c.pid}|${c.address}|${c.port}`; return !seen.has(k) && !!seen.add(k); }).map((c) => [c.pid, "tcp", c.address, c.port, "open", 0, 0]),
      ...(services ? { services: parseLaunchctl(services) } : {}),
    };
  }
}

/** Bytes in and out over all real network interfaces since the computer started. */
export function parseNetstat(out: string): { in: number; out: number } {
  const total = { in: 0, out: 0 };
  for (const l of out.split("\n")) {
    const f = l.trim().split(/\s+/);
    if (!/^en\d+$/.test(f[0]) || !f[2]?.startsWith("<Link")) continue;
    const n = f.slice(-7).map(Number); // packets, errors, bytes in, packets, errors, bytes out, collisions
    if (n.every(Number.isFinite)) { total.in += n[2]; total.out += n[5]; }
  }
  return total;
}

export function parseLaunchctl(out: string): NonNullable<Snapshot["services"]> {
  return out.split("\n").slice(1).flatMap((l) => {
    const [pid, , label] = l.split("\t");
    return label && !label.startsWith("application.") ? [[label, label, pid === "-" ? "Stopped" : "Running", pid === "-" ? 0 : Number(pid), "Manual"] as [string, string, string, number, string]] : [];
  });
}

const NEVER = new Set(["kernel_task", "launchd", "WindowServer", "loginwindow", "Finder", "Dock", "SystemUIServer", "ControlCenter", "coreaudiod", "opendirectoryd", "securityd", "trustd", "tccd", "cfprefsd", "UserEventAgent", "distnoted"]);

/** Stop, pause or slow one program and what it started. Same rules as on Windows: when unsure, do nothing. */
export async function macAct(what: ProcessAction, pid: number, started: number, keep = process.pid): Promise<"ok" | "partly" | "denied" | "refused" | "gone"> {
  const all = new Map((await macProcesses()).map((p) => [p.pid, p])), root = all.get(pid);
  if (!root || root.start !== started) return "gone";
  if (pid <= 1 || NEVER.has(root.name)) return "refused";
  const mine = new Set<number>(), home = macApp(all.get(keep)?.path ?? "").path;
  for (let p = all.get(keep); p && p.pid > 1 && !mine.has(p.pid); p = all.get(p.parent)) mine.add(p.pid);
  for (const p of all.values()) if (home && p.parent === keep && macApp(p.path).path === home) mine.add(p.pid);
  const tree = [root];
  for (let i = 0; i < tree.length; i++) for (const p of all.values()) if (p.parent === tree[i].pid && p.start >= tree[i].start && !tree.includes(p)) tree.push(p);
  if (tree.some((p) => mine.has(p.pid))) return "refused";
  let ok = 0, failed = 0;
  if (what === "slow" || what === "normal") {
    const nice = await new Promise<boolean>((done) => execFile("/usr/bin/renice", [what === "slow" ? "15" : "0", "-p", ...tree.map((p) => String(p.pid))], (e) => done(!e)));
    return nice ? "ok" : "denied"; // macOS lets only an administrator speed a program up again
  }
  for (const p of what === "resume" ? tree.reverse() : tree) {
    if (NEVER.has(p.name)) continue;
    try { process.kill(p.pid, what === "stop" ? "SIGKILL" : what === "pause" ? "SIGSTOP" : "SIGCONT"); ok++; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ESRCH") failed++; }
  }
  return !ok ? "denied" : failed ? "partly" : "ok";
}
