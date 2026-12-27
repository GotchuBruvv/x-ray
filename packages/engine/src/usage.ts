import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { AiProfile } from "./profiles.ts";

export interface ModelUsage {
  provider: "claude-code" | "codex" | "opencode";
  model: string;
  /** a second sign-in of that app */
  profile?: string;
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  requests: number;
  /** what it cost in dollars, when the app says so */
  cost?: number;
}
export interface UsageLimit { usedPercent: number; windowMinutes: number; resetsAt: number; seenAt: number }
export interface UsageReport {
  since: number;
  at: number;
  models: ModelUsage[];
  days: { day: string; provider: string; tokens: number }[];
  codexLimits: UsageLimit[];
  /** the same for each other profile of Codex, by its name */
  profileLimits: Record<string, UsageLimit[]>;
  notes: string[];
}

type Provider = ModelUsage["provider"];
type Counts = Omit<ModelUsage, "provider" | "model" | "profile" | "requests" | "cost">;
type Entry = Counts & { model: string; at: number };
type FileUsage = { entries: Map<string, Entry>; limits: UsageLimit[] };
const cache = new Map<string, FileUsage>();
const hash = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const total = (c: Counts) => c.input + c.cachedInput + c.cacheWrite + c.output;
const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
const modelName = (m: unknown) => typeof m === "string" && m ? m : "unknown";
const increase = (n: number, prev: number) => n < prev ? n : n - prev;

function localDay(at: number) {
  const d = new Date(at);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

// Bound buffering even if a record never terminates.
async function scan(path: string, consume: (line: string) => void) {
  const max = 32 * 1024 * 1024;
  let parts: Buffer[] = [], size = 0;
  for await (const chunk of createReadStream(path)) {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const part = chunk.subarray(start, end < 0 ? chunk.length : end);
      size += part.length;
      if (size <= max) parts.push(part);
      else parts = [];
      if (end < 0) break;
      if (parts.length) consume(parts.length === 1 ? part.toString() : Buffer.concat(parts).toString());
      parts = [];
      size = 0;
      start = end + 1;
    }
  }
  if (parts.length) consume(Buffer.concat(parts).toString());
}

async function parseFile(path: string, provider: Provider, since: number): Promise<FileUsage> {
  const entries = new Map<string, Entry>();
  let limits: UsageLimit[] = [], model = "unknown";
  let prev: Counts = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };
  await scan(path, line => {
    let row;
    try { row = JSON.parse(line); } catch { return; }
    const p = row?.payload;
    if (provider === "codex" && row?.type === "turn_context") {
      if (typeof p?.model === "string") model = modelName(p.model);
      return;
    }
    const at = typeof row?.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
    if (!Number.isFinite(at)) return;
    if (provider === "claude-code") {
      const m = row.message, u = m?.usage;
      if (at < since || row.type !== "assistant" || !u || typeof u !== "object" || m.model === "<synthetic>") return;
      const key = typeof m.id === "string" && m.id ? hash(m.id, typeof row.requestId === "string" ? row.requestId : "") : hash(path, entries.size, null);
      const output = count(u.output_tokens);
      if ((entries.get(key)?.output ?? -1) < output) entries.set(key, {
        at, model: modelName(m.model), input: count(u.input_tokens), cachedInput: count(u.cache_read_input_tokens),
        cacheWrite: count(u.cache_creation_input_tokens), output,
      });
      return;
    }
    if (row.type !== "event_msg" || p?.type !== "token_count") return;
    const rates = p.rate_limits;
    if (rates && at >= (limits[0]?.seenAt ?? -Infinity)) {
      const next: UsageLimit[] = [];
      for (const r of [rates.primary, rates.secondary]) {
        if (Number.isFinite(r?.used_percent) && Number.isFinite(r.window_minutes) && Number.isFinite(r.resets_at))
          next.push({ usedPercent: r.used_percent, windowMinutes: r.window_minutes, resetsAt: r.resets_at * 1000, seenAt: at });
      }
      if (next.length) limits = next;
    }
    const u = p.info?.total_token_usage;
    if (!u || !Number.isSafeInteger(u.input_tokens) && !Number.isSafeInteger(u.output_tokens)) return;
    const curr = { input: count(u.input_tokens), cachedInput: count(u.cached_input_tokens),
      cacheWrite: count(u.cache_write_input_tokens), output: count(u.output_tokens) };
    const cachedInput = increase(curr.cachedInput, prev.cachedInput);
    const entry = { at, model, input: Math.max(0, increase(curr.input, prev.input) - cachedInput), cachedInput,
      cacheWrite: increase(curr.cacheWrite, prev.cacheWrite), output: increase(curr.output, prev.output) };
    prev = curr;
    if (at >= since && total(entry)) entries.set(String(entries.size), entry);
  });
  return { entries, limits };
}

/** What `opencode stats --json --models --cost` says: tokens and cost of each model, whoever offers it. */
export function openCodeUsage(text: string): ModelUsage[] {
  let rows: unknown;
  try { rows = JSON.parse(text.slice(text.indexOf("{"))).models; } catch { return []; }
  const all = new Map<string, ModelUsage>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = r?.model?.id, by = r?.model?.providerID, t = r?.tokens;
    if (typeof id !== "string" || !t) continue;
    const model = typeof by === "string" && by !== "opencode" ? `${by}/${id}` : id, m = all.get(model) ?? { provider: "opencode" as const, model, input: 0, cachedInput: 0, cacheWrite: 0, output: 0, requests: 0, cost: 0 };
    m.input += count(t.input); m.output += count(t.output) + count(t.reasoning); m.cachedInput += count(t.cache?.read); m.cacheWrite += count(t.cache?.write); m.requests += count(r.steps);
    m.cost! += typeof r.cost === "number" && r.cost > 0 ? r.cost : 0;
    all.set(model, m);
  }
  return [...all.values()].filter((m) => total(m) > 0);
}

export async function readUsage(opts: { since: number; claudeDir?: string; codexDir?: string; now?: number; profiles?: AiProfile[] }): Promise<UsageReport> {
  const { since, now = Date.now() } = opts;
  const notes: string[] = [], models = new Map<string, ModelUsage>(), days = new Map<string, UsageReport["days"][number]>();
  /** by profile, "" for the usual one */
  const limits = new Map<string, UsageLimit[]>();
  /** one reply can stand in several logs, also in those of two profiles: it counts once, for the first */
  const claude = new Map<string, Entry & { profile: string }>();
  let unreadable = 0;

  function add(provider: Provider, e: Entry, profile: string) {
    const key = provider + "/" + profile + "/" + e.model;
    const m = models.get(key) ?? { provider, model: e.model, ...(profile ? { profile } : {}), input: 0, cachedInput: 0, cacheWrite: 0, output: 0, requests: 0 };
    m.input += e.input;
    m.cachedInput += e.cachedInput;
    m.cacheWrite += e.cacheWrite;
    m.output += e.output;
    m.requests++;
    models.set(key, m);
    const day = localDay(e.at), id = provider + day;
    const d = days.get(id) ?? { day, provider, tokens: 0 };
    d.tokens += total(e);
    days.set(id, d);
  }

  /** A Codex folder that was copied for a second profile brings its old sessions along: what stands in the same session of both counts once. */
  const counted = new Map<string, string>();
  const seenLimits = new Map<string, { at: number; by: string }>();
  /** An answer about limits that is not newer than the last one in the original session came with the copy. */
  const ownLimit = (path: string, at: number, profile: string) => { const old = seenLimits.get(basename(path)); if (old && old.by !== profile && at <= old.at) return false; seenLimits.set(basename(path), { at, by: profile }); return true; };
  const first = (path: string, what: string, profile: string) => { const key = `${basename(path)}|${what}`, by = counted.get(key) ?? profile; counted.set(key, by); return by === profile; };
  async function visit(path: string, provider: Provider, root = false, profile = ""): Promise<void> {
    try {
      const stat = await lstat(path);
      if (stat.isDirectory()) {
        for (const f of await readdir(path, { withFileTypes: true })) {
          if (f.isDirectory() || f.isFile() && f.name.endsWith(".jsonl")) await visit(join(path, f.name), provider, false, profile);
        }
        return;
      }
      if (!stat.isFile() || stat.mtimeMs < (provider === "codex" ? Math.min(since, now - 8 * 864e5) : since)) return;
      const key = hash(provider, path, stat.size, stat.mtimeMs, since);
      let file = cache.get(key);
      if (!file) {
        file = await parseFile(path, provider, since);
        if (cache.size >= 512) cache.delete(cache.keys().next().value!);
        cache.set(key, file);
      }
      if (file.limits.length && ownLimit(path, file.limits[0].seenAt, profile) && file.limits[0].seenAt >= (limits.get(profile)?.[0]?.seenAt ?? -Infinity))
        limits.set(profile, file.limits.map(l => ({ ...l })));
      for (const [id, e] of file.entries) {
        if (provider === "codex") { if (first(path, `${e.at} ${total(e)}`, profile)) add(provider, e, profile); }
        else if ((claude.get(id)?.output ?? -1) < e.output) claude.set(id, { ...e, profile: claude.get(id)?.profile ?? profile });
      }
    } catch (err) {
      if (root && (err as NodeJS.ErrnoException).code === "ENOENT") {
        if (!profile) notes.push(provider === "codex" ? "No Codex logs found" : "No Claude Code logs found");
      } else unreadable++;
    }
  }

  await visit(opts.claudeDir ?? join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects"), "claude-code", true);
  await visit(opts.codexDir ?? join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions"), "codex", true);
  for (const p of opts.profiles ?? []) if (p.agent !== "opencode") await visit(join(p.folder, p.agent === "codex" ? "sessions" : "projects"), p.agent, true, p.name);
  for (const { profile, ...e } of claude.values()) add("claude-code", e, profile);
  if (unreadable) notes.push("Unreadable log files: " + unreadable);
  return { since, at: now, models: [...models.values()].sort((a, b) => total(b) - total(a)),
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)), codexLimits: limits.get("") ?? [], profileLimits: Object.fromEntries([...limits].filter(([name]) => name)), notes };
}
