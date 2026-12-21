import { makeEvent, redactString, type MakeEventInput, type XEvent, type EventKind } from "@xray/schema";
import { isAbsolute, join } from "node:path";

// ============================================================ Claude Code hooks
// Docs: https://code.claude.com/docs/en/hooks — hook input arrives as JSON on stdin.
// We map only documented metadata fields. Raw prompts, tool outputs and transcripts are NOT retained.

export interface ClaudeHookPayload {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  transcript_path?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;
  tool_use_id?: string;
  model?: string | { id?: string; display_name?: string };
  source?: string;
  reason?: string;
  agent_id?: string;
  agent_type?: string;
  prompt?: string;
  error?: unknown;
  [k: string]: unknown;
}

const FILE_TOOLS: Record<string, EventKind> = { Read: "file.read", Write: "file.write", Edit: "file.write", MultiEdit: "file.write", NotebookEdit: "file.write", NotebookRead: "file.read" };

function strField(o: Record<string, unknown> | undefined, k: string): string | undefined {
  const v = o?.[k];
  return typeof v === "string" ? v : undefined;
}

function modelOf(p: ClaudeHookPayload): string | null {
  if (typeof p.model === "string") return p.model;
  if (p.model && typeof p.model === "object") return p.model.id ?? p.model.display_name ?? null;
  return null;
}

/** Map one Claude Code hook payload to zero or more normalized events. Never throws. */
export function parseClaudeHook(p: ClaudeHookPayload, opts: { device_id?: string; receivedAt?: string } = {}): XEvent[] {
  if (!p || typeof p !== "object" || typeof p.hook_event_name !== "string") return [];
  const at = opts.receivedAt ?? new Date().toISOString();
  const base = {
    source: "claude-code.hook",
    source_version: "hooks-v1",
    device_id: opts.device_id ?? "local",
    occurred_at: at,
    actor: { provider: "claude-code" as const, session_id: p.session_id ?? null, agent_id: p.agent_id ?? null, model: modelOf(p) },
    project_id: p.cwd ? p.cwd.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? null : null,
  };
  const ev = { classification: "provider-reported" as const, confidence: "exact" as const, reason: `Claude Code ${p.hook_event_name} hook` };
  const idSuffix = `${p.session_id ?? "nosession"}:${p.hook_event_name}:${p.tool_use_id ?? ""}:${at}`;
  const toolName = p.tool_name ?? "tool";
  const ti = (p.tool_input ?? {}) as Record<string, unknown>;
  const out: XEvent[] = [];
  const toolDetail = () => {
    if (toolName === "Bash") return redactString(String(ti.command ?? "")).slice(0, 200);
    if (FILE_TOOLS[toolName]) return `${toolName} ${shortPath(strField(ti, "file_path") ?? strField(ti, "notebook_path") ?? "", p.cwd)}`;
    if (toolName === "WebFetch") return `fetch ${redactString(String(ti.url ?? ""))}`;
    if (toolName === "WebSearch") return `search`;
    if (toolName === "Grep" || toolName === "Glob") return `${toolName} ${redactString(String(ti.pattern ?? "")).slice(0, 80)}`;
    if (toolName === "Task" || toolName === "Agent") return `subagent: ${String(ti.description ?? ti.subagent_type ?? "").slice(0, 80)}`;
    return toolName;
  };

  switch (p.hook_event_name) {
    case "SessionStart":
      out.push(makeEvent({ ...base, kind: "session.start", source_event_id: `cc:${idSuffix}`, resource: { type: "session", id: p.session_id ?? "", display: shortPath(p.cwd ?? "", undefined) }, operation: { status: "reported", detail: p.source ? `source: ${p.source}` : undefined }, evidence: ev }));
      break;
    case "SessionEnd":
    case "Stop":
      if (p.hook_event_name === "SessionEnd")
        out.push(makeEvent({ ...base, kind: "session.end", source_event_id: `cc:${idSuffix}`, resource: { type: "session", id: p.session_id ?? "", display: "" }, operation: { status: "reported", detail: p.reason ? `reason: ${p.reason}` : undefined }, evidence: ev }));
      break;
    case "UserPromptSubmit":
      // Prompt text intentionally not retained — only its length.
      out.push(makeEvent({ ...base, kind: "context.reported", source_event_id: `cc:${idSuffix}`, resource: { type: "artifact", id: "prompt", display: "Prompt submitted" }, operation: { status: "reported", detail: `prompt (${typeof p.prompt === "string" ? p.prompt.length : 0} chars, not stored)` }, evidence: ev }));
      break;
    case "PreToolUse":
      out.push(makeEvent({ ...base, kind: "tool.start", source_event_id: `cc:${idSuffix}`, resource: { type: "tool", id: toolName, display: toolName }, operation: { status: "reported", detail: toolDetail() }, evidence: ev, links: { tool_use_id: p.tool_use_id ?? null } }));
      break;
    case "PostToolUse":
    case "PostToolUseFailure": {
      const failed = p.hook_event_name === "PostToolUseFailure" || isErrorResponse(p.tool_response);
      out.push(makeEvent({ ...base, kind: failed ? "tool.error" : "tool.end", source_event_id: `cc:${idSuffix}`, resource: { type: "tool", id: toolName, display: toolName }, operation: { status: failed ? "error" : "ok", detail: toolDetail() }, evidence: ev, links: { tool_use_id: p.tool_use_id ?? null } }));
      if (!failed) {
        const fk = FILE_TOOLS[toolName];
        const fp = strField(ti, "file_path") ?? strField(ti, "notebook_path");
        if (fk && fp) {
          const abs = isAbsolute(fp) ? fp : p.cwd ? join(p.cwd, fp) : fp;
          const lines = toolName === "Write" ? { lines_added: countLines(strField(ti, "content")) } : toolName === "Edit" ? { lines_added: countLines(strField(ti, "new_string")), lines_removed: countLines(strField(ti, "old_string")) } : {};
          out.push(makeEvent({ ...base, kind: fk, source_event_id: `cc:${idSuffix}:file`, resource: { type: "file", id: abs, display: shortPath(abs, p.cwd) }, operation: { status: "reported", ...lines }, evidence: { ...ev, reason: `Claude Code ${toolName} tool reported this path` }, links: { tool_use_id: p.tool_use_id ?? null } }));
        }
        if (toolName === "WebFetch" && typeof ti.url === "string") {
          const u = safeUrl(ti.url);
          if (u) out.push(makeEvent({ ...base, kind: "web.visit.reported", source_event_id: `cc:${idSuffix}:web`, resource: { type: "host", id: u, display: u }, operation: { status: "reported" }, evidence: ev, links: { asked: strField(ti, "prompt")?.replace(/\s+/g, " ") ?? null } }));
        }
        if ((toolName === "Bash" || toolName === "PowerShell") && typeof ti.command === "string") out.push(...pageEvents(ti.command, (x) => ({ ...base, ...x, evidence: ev }), `cc:${idSuffix}`, "address in a shell command Claude Code reported running"));
        if (toolName === "WebSearch" && typeof ti.query === "string") {
          out.push(makeEvent({ ...base, kind: "search.reported", source_event_id: `cc:${idSuffix}:search`, resource: { type: "none", id: redactString(ti.query).slice(0, 200), display: redactString(ti.query).slice(0, 200) }, operation: { status: "reported" }, evidence: ev }));
          const groups = (p.tool_response as { results?: unknown } | undefined)?.results;
          const pages = (Array.isArray(groups) ? groups : []).flatMap((g) => (Array.isArray((g as { content?: unknown })?.content) ? (g as { content: unknown[] }).content : []));
          out.push(...searchResults(pages, ti.query, (x) => ({ ...base, ...x, evidence: ev }), `cc:${idSuffix}`));
        }
        if (toolName === "TodoWrite" && Array.isArray(ti.todos)) {
          const todos = (ti.todos as { content?: string; status?: string }[]).slice(0, 20).map((t, i) => `${t.status === "completed" ? "✓" : t.status === "in_progress" ? "▸" : "○"} ${i + 1}. ${redactString(String(t.content ?? "")).slice(0, 80)}`).join("\n");
          out.push(makeEvent({ ...base, kind: "plan.reported", source_event_id: `cc:${idSuffix}:plan`, resource: { type: "artifact", id: "plan", display: "Todo plan" }, operation: { status: "reported", detail: todos }, evidence: ev }));
        }
      }
      break;
    }
    case "SubagentStart":
    case "SubagentStop":
      out.push(makeEvent({ ...base, kind: p.hook_event_name === "SubagentStart" ? "tool.start" : "tool.end", source_event_id: `cc:${idSuffix}`, resource: { type: "tool", id: `subagent:${p.agent_type ?? p.agent_id ?? "agent"}`, display: `Subagent ${p.agent_type ?? ""}`.trim() }, operation: { status: "reported" }, evidence: ev }));
      break;
    default:
      return [];
  }
  return out;
}

function isErrorResponse(r: unknown): boolean {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  return o.is_error === true || o.success === false || (typeof o.error === "string" && o.error.length > 0);
}

function countLines(s?: string): number | undefined {
  if (s == null) return undefined;
  return s.length ? s.split(/\r?\n/).length : 0;
}

function safeUrl(u: string): string | null {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" && x.protocol !== "http:") return null;
    return `${x.protocol}//${x.host}${x.pathname}`.slice(0, 300); // query & fragment stripped
  } catch {
    return null;
  }
}

/** Pages a shell command asks for (curl, wget, Invoke-WebRequest...). The command proves the request, not what came back. */
export function commandPages(command: string): string[] {
  if (!/\b(curl(\.exe)?|wget(\.exe)?|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b/i.test(command)) return [];
  const found = (command.match(/https?:\/\/[^\s"'`<>|;)\\]+/gi) ?? []).map(safeUrl).filter((u): u is string => !!u && !/^https?:\/\/(localhost|127\.|\[::1\])/i.test(u));
  return [...new Set(found)].slice(0, 5);
}
const pageEvents = (command: string, wrap: (x: Pick<MakeEventInput, "kind" | "source_event_id" | "resource" | "operation">) => MakeEventInput, idBase: string, reason: string): XEvent[] =>
  commandPages(command).map((url, i) => makeEvent({ ...wrap({ kind: "web.visit.reported", source_event_id: `${idBase}:url:${i}`, resource: { type: "host", id: url, display: url }, operation: { status: "reported", detail: "Requested by a shell command" } }), evidence: { classification: "provider-reported", confidence: "probable", reason } }));

const MAX_RESULTS = 10;
/** Pages a search returned. "Returned" is not "opened": only web.visit.reported means the agent read the page. */
function searchResults(pages: unknown[], query: string, wrap: (x: Pick<MakeEventInput, "kind" | "source_event_id" | "resource" | "operation" | "links" | "content_retained">) => MakeEventInput, idBase: string): XEvent[] {
  const out: XEvent[] = [];
  const seen = new Set<string>();
  for (const item of pages) {
    const r = item as { url?: unknown; title?: unknown; snippet?: unknown } | null;
    const url = typeof r?.url === "string" ? safeUrl(r.url) : null;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const snippet = typeof r!.snippet === "string" ? r!.snippet.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    out.push(makeEvent(wrap({
      kind: "web.result.reported", source_event_id: `${idBase}:result:${out.length}`, resource: { type: "host", id: url, display: url },
      operation: { status: "reported", detail: snippet || undefined }, content_retained: !!snippet,
      links: { title: typeof r!.title === "string" ? r!.title : null, query: redactString(query).slice(0, 200) },
    })));
    if (out.length === MAX_RESULTS) break;
  }
  return out;
}

export function shortPath(p: string, cwd?: string): string {
  const n = p.replace(/\\/g, "/");
  if (cwd) {
    const c = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
    if (n.toLowerCase().startsWith(c.toLowerCase() + "/")) return n.slice(c.length + 1);
  }
  const parts = n.split("/").filter(Boolean);
  return parts.length > 3 ? "…/" + parts.slice(-3).join("/") : n;
}

// ============================================================ Codex `exec --json`
// Docs: non-interactive mode JSONL events (thread.started, turn.*, item.started/updated/completed).
// Verified against codex-cli 0.177.4 output. Agent message text and reasoning are NOT retained.

export interface CodexState { threadId: string | null; cwd: string; seq: number; model: string | null }

export function newCodexState(cwd: string, model: string | null = null): CodexState {
  return { threadId: null, cwd, seq: 0, model };
}

export function parseCodexLine(line: string, st: CodexState, opts: { device_id?: string; receivedAt?: string } = {}): XEvent[] {
  let o: Record<string, any>;
  try { o = JSON.parse(line); } catch { return []; }
  if (!o || typeof o.type !== "string") return [];
  const at = opts.receivedAt ?? new Date().toISOString();
  st.seq++;
  const base = {
    source: "codex.exec-json", source_version: "exec-json-v1", device_id: opts.device_id ?? "local", occurred_at: at,
    actor: { provider: "codex" as const, session_id: st.threadId, agent_id: null, model: st.model },
    project_id: st.cwd.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? null,
  };
  const ev = { classification: "provider-reported" as const, confidence: "exact" as const, reason: `codex exec --json ${o.type}` };
  const sid = (suffix: string) => `codex:${st.threadId ?? "pending"}:${st.seq}:${suffix}`;
  const out: XEvent[] = [];
  switch (o.type) {
    case "thread.started":
      st.threadId = typeof o.thread_id === "string" ? o.thread_id : null;
      base.actor.session_id = st.threadId;
      out.push(makeEvent({ ...base, kind: "session.start", source_event_id: sid("start"), resource: { type: "session", id: st.threadId ?? "", display: shortPath(st.cwd) }, operation: { status: "reported" }, evidence: ev }));
      break;
    case "turn.completed": {
      const u = o.usage ?? {};
      const fmt = (n: unknown) => (typeof n === "number" ? n.toLocaleString("en-US") : "?");
      out.push(makeEvent({ ...base, kind: "usage.reported", source_event_id: sid("usage"), resource: { type: "none", id: "usage", display: "usage" }, operation: { status: "reported", detail: `input ${fmt(u.input_tokens)} tok (cached ${fmt(u.cached_input_tokens)}) · output ${fmt(u.output_tokens)} tok (reported)` }, evidence: ev }));
      break;
    }
    case "turn.failed":
    case "error":
      out.push(makeEvent({ ...base, kind: "tool.error", source_event_id: sid("err"), resource: { type: "tool", id: "turn", display: "turn" }, operation: { status: "error", detail: redactString(String(o.error?.message ?? o.message ?? "error")).slice(0, 200) }, evidence: ev }));
      break;
    case "item.started":
    case "item.completed": {
      const it = o.item ?? {};
      const done = o.type === "item.completed";
      if (it.type === "command_execution") {
        const cmd = redactString(String(it.command ?? "")).replace(/\s+/g, " ").slice(0, 200);
        const failed = done && typeof it.exit_code === "number" && it.exit_code !== 0;
        out.push(makeEvent({ ...base, kind: !done ? "tool.start" : failed ? "tool.error" : "tool.end", source_event_id: sid(`${it.id}:${done ? "end" : "start"}`), resource: { type: "tool", id: "shell", display: "shell" }, operation: { status: !done ? "reported" : failed ? "error" : "ok", detail: cmd, exit_code: typeof it.exit_code === "number" ? it.exit_code : undefined }, evidence: ev, links: { tool_use_id: it.id ?? null } }));
        if (done && !failed) out.push(...pageEvents(String(it.command ?? ""), (x) => ({ ...base, ...x, evidence: ev }), sid(`${it.id}`), "address in a shell command Codex reported running"));
      } else if (it.type === "file_change" && done) {
        for (const ch of Array.isArray(it.changes) ? it.changes.slice(0, 200) : []) {
          const p = String(ch.path ?? "");
          if (!p) continue;
          const abs = isAbsolute(p) ? p : join(st.cwd, p);
          const kind: EventKind = ch.kind === "add" ? "file.create" : ch.kind === "delete" ? "file.delete" : "file.write";
          out.push(makeEvent({ ...base, kind, source_event_id: sid(`${it.id}:${p}`), resource: { type: "file", id: abs, display: shortPath(abs, st.cwd) }, operation: { status: "reported" }, evidence: { ...ev, reason: "codex file_change item" }, links: { tool_use_id: it.id ?? null } }));
        }
      } else if (it.type === "mcp_tool_call") {
        const name = `${it.server ?? "mcp"}.${it.tool ?? "tool"}`;
        out.push(makeEvent({ ...base, kind: !done ? "tool.start" : it.status === "failed" ? "tool.error" : "tool.end", source_event_id: sid(`${it.id}:${done}`), resource: { type: "tool", id: name, display: name }, operation: { status: !done ? "reported" : it.status === "failed" ? "error" : "ok" }, evidence: ev }));
      } else if (it.type === "web_search" && typeof it.query === "string") {
        const results = Array.isArray(it.results) ? it.results : [];
        if (done && it.action?.type === "open_page") {
          const url = safeUrl(String(it.action.url ?? it.query));
          const page = results.find((r: any) => typeof r?.title === "string");
          if (url) out.push(makeEvent({ ...base, kind: "web.visit.reported", source_event_id: sid(`${it.id}`), resource: { type: "host", id: url, display: url }, operation: { status: "reported" }, evidence: ev, links: { title: page?.title ?? null } }));
        } else if (done && it.query) out.push(...searchResults(results, it.query, (x) => ({ ...base, ...x, evidence: ev }), sid(`${it.id}`)));
        if (done && it.query && it.action?.type !== "open_page") out.push(makeEvent({ ...base, kind: "search.reported", source_event_id: sid(`${it.id}`), resource: { type: "none", id: redactString(it.query).slice(0, 200), display: redactString(it.query).slice(0, 200) }, operation: { status: "reported" }, evidence: ev }));
      } else if (it.type === "todo_list" && Array.isArray(it.items)) {
        const plan = it.items.slice(0, 20).map((x: any, i: number) => `${x.completed ? "✓" : "○"} ${i + 1}. ${redactString(String(x.text ?? "")).slice(0, 80)}`).join("\n");
        out.push(makeEvent({ ...base, kind: "plan.reported", source_event_id: sid(`${it.id}:${done}`), resource: { type: "artifact", id: "plan", display: "Todo plan" }, operation: { status: "reported", detail: plan }, evidence: ev }));
      }
      // agent_message / reasoning: intentionally ignored (no model text or private reasoning retained)
      break;
    }
  }
  return out;
}

// OpenCode run --format json (v1.19.6 cli/cmd/run.ts).
export function newOpenCodeState(cwd: string) {
  return { cwd, sessionId: null as string | null, running: new Set<string>() };
}

function openCodeTime(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15)
    return new Date(value).toISOString();
}

export function parseOpenCodeLine(line: string, st: ReturnType<typeof newOpenCodeState>, opts: { device_id?: string; receivedAt?: string } = {}): XEvent[] {
  let row: Record<string, any>;
  try { row = JSON.parse(line); } catch { return []; }
  const part = row?.part;
  const session = strField(row, "sessionID") ?? strField(part, "sessionID");
  if (!session || !part || typeof part !== "object" || Array.isArray(part)) return [];
  const id = redactString(session);
  const base = {
    source: "opencode.run-json", device_id: opts.device_id,
    occurred_at: openCodeTime(row.timestamp) ?? opts.receivedAt,
    actor: { provider: "opencode" as const, session_id: id },
    project_id: redactString(st.cwd.split(/[\\/]/).filter(Boolean).pop() ?? ""),
    evidence: { classification: "provider-reported" as const, confidence: "exact" as const, reason: "OpenCode run --format json" },
  };
  const out: XEvent[] = [];
  function startSession() {
    if (st.sessionId === id) return;
    st.sessionId = id;
    st.running.clear();
    out.push(makeEvent({ ...base, kind: "session.start", resource: { type: "session", id, display: shortPath(st.cwd) }, operation: { status: "reported" } }));
  }
  if (row.type === "step_start") {
    startSession();
  } else if (row.type === "step_finish") {
    const t = part.tokens;
    const detail = [["input", t?.input], ["output", t?.output], ["reasoning", t?.reasoning],
      ["cache read", t?.cache?.read], ["cache write", t?.cache?.write], ["total", t?.total]]
      .filter(([, n]) => Number.isSafeInteger(n) && n >= 0)
      .map(([label, n]) => label + " " + n + " tok").join(", ");
    if (!detail) return [];
    startSession();
    out.push(makeEvent({ ...base, kind: "usage.reported", resource: { type: "none", id: "usage", display: "usage" }, operation: { status: "reported", detail } }));
  } else if (row.type === "tool_use") {
    const name = strField(part, "tool");
    const call = strField(part, "callID") || strField(part, "id");
    const status = part.state?.status;
    if (!name || !call || !["running", "completed", "error"].includes(status)) return [];
    startSession();
    const key = redactString(call);
    const linked = { ...base, links: { tool_use_id: key } };
    const tool = { ...linked, resource: { type: "tool" as const, id: name, display: name } };
    // The CLI usually sends only the terminal snapshot, including state.time.start.
    const start = openCodeTime(part.state.time?.start);
    if (!st.running.has(key) && (start || status === "running")) {
      out.push(makeEvent({ ...tool, kind: "tool.start", occurred_at: start ?? base.occurred_at, operation: { status: "reported" } }));
      st.running.add(key);
    }
    if (status === "running") return out;
    st.running.delete(key);
    const failed = status === "error";
    out.push(makeEvent({ ...tool, kind: failed ? "tool.error" : "tool.end", occurred_at: openCodeTime(part.state.time?.end) ?? base.occurred_at, operation: { status: failed ? "error" : "ok" } }));
    const input = part.state.input;
    const path = strField(input, "path") ?? strField(input, "filePath"); // 2.x, 1.x
    if (!failed && path && (name === "edit" || name === "write")) {
      const abs = isAbsolute(path) ? path : join(st.cwd, path);
      out.push(makeEvent({ ...linked, kind: "file.write", resource: { type: "file", id: abs, display: shortPath(redactString(abs), st.cwd) }, operation: { status: "reported" } }));
    }
    const web = (kind: EventKind, value: string) => out.push(makeEvent({ ...linked, kind, resource: { type: kind === "search.reported" ? "none" : "host", id: value, display: value }, operation: { status: "reported" } }));
    const url = name === "webfetch" ? safeUrl(strField(input, "url") ?? "") : null;
    if (!failed && url) web("web.visit.reported", url);
    if (!failed && name === "websearch" && strField(input, "query")) web("search.reported", redactString(strField(input, "query")!).slice(0, 200));
    if (!failed && (name === "shell" || name === "bash")) out.push(...pageEvents(strField(input, "command") ?? "", (x) => ({ ...linked, ...x }), `opencode:${id}:${key}`, "address in a shell command OpenCode reported running"));
  }
  return out;
}
