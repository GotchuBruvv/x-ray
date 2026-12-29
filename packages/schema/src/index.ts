import { z } from "zod";

const shapes = ["cercle", "galet", "squircle", "capsule", "triangle", "hexagone", "nuage", "carre", "losange", "pentagone", "fantome", "meduse", "poulpe"] as const;
const lookSchema = z.object({
  shape: z.enum(shapes),
  color: z.string().length(7).regex(/^#[0-9a-f]{6}$/i),
  expression: z.string().max(32).regex(/^[a-z]+$/),
  phase: z.number().min(0).max(1),
});
export type BotLook = z.infer<typeof lookSchema>;

export function botLook(id: string, value?: unknown): BotLook {
  const parsed = lookSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  let hash = 0;
  for (const ch of id) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  const colors = ["#ef8563", "#65c8ac", "#ac99ff", "#76baff", "#efbb58"];
  return { shape: shapes[hash % shapes.length], color: colors[hash % colors.length], expression: "attentif", phase: (hash % 997) / 997 };
}

export const SCHEMA_VERSION = 1 as const;

export const EVENT_KINDS = [
  "process.start", "process.exit",
  "file.open", "file.read", "file.write", "file.create", "file.rename", "file.delete",
  "network.connect", "network.close", "network.bytes",
  "tool.start", "tool.end", "tool.error",
  "session.start", "session.end",
  "plan.reported", "search.reported", "web.visit.reported", "web.result.reported", "artifact.reported", "context.reported", "usage.reported",
  "git.status", "git.diff_summary",
  "link.inferred", "resource.sample", "capture.gap", "adapter.status",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const PROVIDERS = [
  "claude-code", "codex", "antigravity", "gemini-cli", "opencode", "cursor", "copilot", "ollama", "lmstudio", "unknown",
] as const;
export type Provider = (typeof PROVIDERS)[number];

export const CLASSIFICATIONS = ["provider-reported", "os-observed", "browser-observed", "inferred", "unavailable", "fixture"] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];
export const CONFIDENCES = ["exact", "probable", "ambiguous", "unknown"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const RESOURCE_TYPES = [
  "file", "directory", "process", "host", "tool", "command", "session", "artifact", "repo", "metric", "none",
] as const;

const MAX_STR = 2048;
const str = z.string().max(MAX_STR);
const nstr = str.nullable();

export const ActorSchema = z.object({
  provider: z.enum(PROVIDERS).nullable(),
  session_id: nstr,
  agent_id: nstr,
  process_key: nstr,
  model: nstr,
});

export const EventSchema = z.object({
  schema_version: z.literal(SCHEMA_VERSION),
  event_id: str.min(1),
  source_event_id: str.min(1),
  captured_at: z.string().datetime({ offset: true }),
  occurred_at: z.string().datetime({ offset: true }),
  source: str.min(1),
  source_version: str,
  device_id: str,
  kind: z.enum(EVENT_KINDS),
  actor: ActorSchema,
  project_id: nstr,
  resource: z.object({ type: z.enum(RESOURCE_TYPES), id: str, display: str }),
  operation: z.object({
    status: z.enum(["attempted", "observed", "ok", "error", "reported"]),
    bytes: z.number().nonnegative().optional(),
    exit_code: z.number().int().optional(),
    duration_ms: z.number().nonnegative().optional(),
    detail: str.optional(),
    cpu_pct: z.number().nonnegative().optional(),
    working_set: z.number().nonnegative().optional(),
    lines_added: z.number().int().nonnegative().optional(),
    lines_removed: z.number().int().nonnegative().optional(),
  }),
  evidence: z.object({
    classification: z.enum(CLASSIFICATIONS),
    confidence: z.enum(CONFIDENCES),
    reason: str,
  }),
  privacy: z.object({ redacted: z.boolean(), content_retained: z.boolean() }),
  links: z
    .object({
      parent_process_key: nstr.optional(),
      tool_use_id: nstr.optional(),
      pid: z.number().int().nullable().optional(),
      ppid: z.number().int().nullable().optional(),
      image: nstr.optional(),
      remote_addr: nstr.optional(),
      remote_port: z.number().int().nullable().optional(),
      local_port: z.number().int().nullable().optional(),
      path_from: nstr.optional(),
      /** web references: page title, the search that returned it, and what the agent asked the page */
      title: nstr.optional(),
      query: nstr.optional(),
      asked: nstr.optional(),
      /** the name that the person gave to a bot of this app */
      bot_name: nstr.optional(),
      bot_look: lookSchema.optional(),
      bot_target: z.object({ look: lookSchema, provider: z.enum(PROVIDERS), model: z.string().max(100).nullable() }).optional(),
    })
    .partial()
    .optional(),
});

export type XEvent = z.infer<typeof EventSchema>;
export type Actor = z.infer<typeof ActorSchema>;

export const MAX_EVENT_BYTES = 16 * 1024;

export type ParseResult = { ok: true; event: XEvent } | { ok: false; error: string };

/** Parse one untrusted NDJSON line / object into a validated, redacted event. Never throws. */
export function parseEvent(input: unknown): ParseResult {
  let obj = input;
  if (typeof input === "string") {
    if (input.length > MAX_EVENT_BYTES) return { ok: false, error: "event exceeds size limit" };
    try {
      obj = JSON.parse(input);
    } catch {
      return { ok: false, error: "invalid JSON" };
    }
  }
  const r = EventSchema.safeParse(obj);
  if (!r.success) return { ok: false, error: r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  return { ok: true, event: redactEvent(r.data) };
}

// ---------------------------------------------------------------- redaction

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{12,}/g, "sk-[REDACTED]"],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,})/g, "gh_[REDACTED]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "github_pat_[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "AKIA[REDACTED]"],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, "xox-[REDACTED]"],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}/g, "[JWT REDACTED]"],
  [/(bearer\s+)[A-Za-z0-9._\-~+/=]{8,}/gi, "$1[REDACTED]"],
  [/(--?(?:token|password|passwd|secret|api[-_]?key|auth|key)[=\s])("[^"]*"|'[^']*'|\S+)/gi, "$1[REDACTED]"],
  [/\b([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|PWD)[A-Z0-9_]*=)\S+/g, "$1[REDACTED]"],
  [/([?&](?:q|query|search|token|key|api_key|access_token|code|sig|signature|password)=)[^&#\s]*/gi, "$1[REDACTED]"],
  [/(:\/\/)[^/\s:@]+:[^/\s@]+@/g, "$1[REDACTED]@"],
];

export function phoneText(s: string): string {
  return redactString(s).replace(/[\w.+-]+@[\w.-]*\w|(?:file:\/\/\/|[A-Za-z]:[\\/]|\\\\|~\/|(?<![\w/])\/)[^\s"\x27<>()[\]{},;]+/gi, "[private]");
}

export function redactString(s: string): string {
  let out = s;
  for (const [re, rep] of SECRET_PATTERNS) out = out.replace(re, rep);
  return out;
}

/** Replace the user's home directory prefix with ~ (case-insensitive on Windows paths). */
export function redactHome(s: string, home?: string): string {
  if (!home) return s;
  const norm = (x: string) => x.replace(/\\/g, "/");
  const h = norm(home).replace(/\/+$/, "");
  if (!h) return s;
  const re = new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return norm(s).replace(re, "~");
}

const SENSITIVE_PATH = /(^|[\\/])(\.env(\.[^\\/]*)?|\.ssh|id_rsa[^\\/]*|id_ed25519[^\\/]*|\.npmrc|\.netrc|\.pgpass|credentials(\.json)?|\.aws|\.azure|\.gnupg|[^\\/]*\.pem|[^\\/]*\.pfx|[^\\/]*\.key|\.git-credentials|Login Data|Cookies|\.docker[\\/]config\.json)([\\/]|$)/i;

export function isSensitivePath(p: string): boolean {
  return SENSITIVE_PATH.test(p);
}

export function redactEvent(e: XEvent): XEvent {
  const out: XEvent = structuredClone(e);
  if (out.operation.detail) out.operation.detail = redactString(out.operation.detail).slice(0, 512);
  out.resource.display = redactString(out.resource.display);
  out.resource.id = redactString(out.resource.id);
  if ((out.resource.type === "file" || out.resource.type === "directory") && isSensitivePath(out.resource.id)) {
    out.resource.display = "[sensitive file]";
    out.resource.id = "sensitive:" + hashString(out.resource.id);
    if (out.operation.detail) out.operation.detail = undefined;
  }
  if (out.links?.path_from) {
    const pf = redactString(out.links.path_from);
    out.links.path_from = isSensitivePath(pf) ? "sensitive:" + hashString(pf) : pf;
  }
  for (const k of ["title", "query", "asked"] as const) if (out.links?.[k]) out.links[k] = redactString(out.links[k]!).slice(0, 300);
  out.privacy = { ...out.privacy, redacted: true };
  return out;
}

export function hashString(s: string): string {
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ---------------------------------------------------------------- helpers

let counter = 0;
export function newEventId(prefix = "evt"): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}${counter.toString(36)}`;
}

export interface MakeEventInput {
  kind: EventKind;
  source: string;
  source_event_id?: string;
  occurred_at?: string;
  captured_at?: string;
  source_version?: string;
  device_id?: string;
  actor?: Partial<Actor>;
  project_id?: string | null;
  resource?: XEvent["resource"];
  operation?: XEvent["operation"];
  evidence: XEvent["evidence"];
  links?: XEvent["links"];
  content_retained?: boolean;
}

export function makeEvent(i: MakeEventInput): XEvent {
  const now = new Date().toISOString();
  const id = newEventId();
  return redactEvent({
    schema_version: SCHEMA_VERSION,
    event_id: id,
    source_event_id: i.source_event_id ?? `${i.source}:${id}`,
    captured_at: i.captured_at ?? now,
    occurred_at: i.occurred_at ?? i.captured_at ?? now,
    source: i.source,
    source_version: i.source_version ?? "1",
    device_id: i.device_id ?? "local",
    kind: i.kind,
    actor: { provider: null, session_id: null, agent_id: null, process_key: null, model: null, ...i.actor },
    project_id: i.project_id ?? null,
    resource: i.resource ?? { type: "none", id: "", display: "" },
    operation: i.operation ?? { status: "observed" },
    evidence: i.evidence,
    privacy: { redacted: true, content_retained: i.content_retained ?? false },
    links: i.links,
  });
}

export const PROVIDER_LABEL: Record<Provider, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
  "gemini-cli": "Gemini CLI",
  opencode: "OpenCode",
  cursor: "Cursor",
  copilot: "Copilot",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  unknown: "Unknown",
};

/** Known executable image names → provider. Lower-case image name without path. */
export const IMAGE_PROVIDER: Record<string, Provider> = {
  "claude.exe": "claude-code",
  claude: "claude-code",
  "codex.exe": "codex",
  codex: "codex",
  "agy.exe": "antigravity",
  agy: "antigravity",
  "antigravity.exe": "antigravity",
  "gemini.exe": "gemini-cli",
  "opencode.exe": "opencode",
  opencode: "opencode",
  "cursor.exe": "cursor",
  "ollama.exe": "ollama",
  "ollama app.exe": "ollama",
  "lm studio.exe": "lmstudio",
};

export function providerForImage(image: string | undefined | null): Provider | null {
  if (!image) return null;
  const base = image.replace(/^.*[\\/]/, "").toLowerCase();
  return IMAGE_PROVIDER[base] ?? (base.endsWith(".exe") ? null : IMAGE_PROVIDER[`${base}.exe`] ?? null); // macOS and Linux leave the .exe out
}

// ---------------------------------------------------------------- services behind OpenCode
/** How a service is written, for the short name that OpenCode uses in front of its models: "deepinfra/zai-org/GLM-5". */
const SERVICE: Record<string, string> = { deepinfra: "DeepInfra", commandcode: "Command Code", cerebras: "Cerebras", togetherai: "Together AI", "fireworks-ai": "Fireworks AI", "ollama-cloud": "Ollama Cloud", deepseek: "DeepSeek", openrouter: "OpenRouter", xai: "xAI Grok", google: "Google Gemini", moonshotai: "Moonshot Kimi", zai: "Z.AI", "zai-coding-plan": "Z.AI Coding Plan", minimax: "MiniMax", mistral: "Mistral", groq: "Groq", "github-copilot": "GitHub Copilot", openai: "OpenAI", anthropic: "Anthropic", nvidia: "Nvidia", huggingface: "Hugging Face", "opencode-go": "OpenCode Go" };
export const serviceName = (id: string) => Object.hasOwn(SERVICE, id) ? SERVICE[id]! : id.charAt(0).toUpperCase() + id.slice(1);
/** The service that a model of OpenCode comes from, or "" for OpenCode's own models and for every other app. */
export function serviceOf(agent: string, model = ""): string {
  const at = model.indexOf("/"), by = agent === "opencode" && at > 0 ? model.slice(0, at) : "";
  return by === "opencode" ? "" : by;
}
/** Every service with a model in the list: those that the person connected with a key or a plan of their own. */
export const servicesIn = (models: readonly { id: string }[] = []) => [...new Set(models.map((m) => serviceOf("opencode", m.id)).filter(Boolean))];
export const modelsOf = <T extends { id: string }>(service: string, models: readonly T[] = []) => models.filter((m) => serviceOf("opencode", m.id) === service);
/** At most so many models, and none of the services pushes another one out: OpenRouter alone has hundreds. */
export function shareOut<T extends { id: string }>(models: readonly T[], most: number): T[] {
  const lists = ["", ...servicesIn(models)].map((s) => modelsOf(s, models)), keep = new Set<T>();
  for (let i = 0; keep.size < Math.min(most, models.length); i++) for (const l of lists) if (i < l.length && keep.size < most) keep.add(l[i]!);
  return models.filter((m) => keep.has(m));
}
const GOOD = [/deepseek-v[\d.]+-pro$/i, /kimi-k[\d.]+$/i, /glm-[\d.]+$/i, /claude-sonnet-[\d-]+$/i, /gpt-[\d.]+(-sol|-codex)?$/i, /grok-[\d.]+$/i, /gemini-[\d.]+-pro/i, /qwen[\d.]+-max$/i, /minimax-m[\d.]+$/i, /(devstral|mistral-large)/i, /gpt-oss-120b$/i];
/** The model a service begins with, until the person takes another one: the newest of a kind that builds well and is not among the dearest. */
export function firstModel(service: string, models: readonly { id: string }[] = []): string {
  const all = modelsOf(service, models).map((m) => m.id);
  for (const kind of GOOD) { const found = all.filter((id) => kind.test(id)).sort((a, b) => b.split("/").at(-1)!.localeCompare(a.split("/").at(-1)!, "en", { numeric: true, sensitivity: "base" })); if (found[0]) return found[0]; }
  return all[0] ?? "";
}
