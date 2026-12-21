import type { DatabaseSync } from "node:sqlite";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { agentNodeId, compareEvents, reduce, sessionStats, type GraphState } from "@xray/graph";
import { homedir } from "node:os";
import { redactHome, redactString, type XEvent } from "@xray/schema";
import { captureExists, queryCaptures, queryEvents, type StoredEvent } from "./db.ts";

export const MAX_LIMIT = 200;
export const DEFAULT_LIMIT = 50;
export const MAX_FILES_PER_SESSION = 100;
export const MAX_RESPONSE_BYTES = 64 * 1024;

export interface ToolContext {
  db: DatabaseSync;
  /** When set, every tool is restricted to this single session id (or agent node id). */
  onlySession: string | null;
  maxResponseBytes?: number;
}

export class ScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScopeError";
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

// ---------------------------------------------------------------- input schemas

export const ListCapturesInput = z.object({
  limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
}).strict();

export const ListSessionsInput = z.object({
  capture_id: z.string().min(1).max(128).optional(),
}).strict();

export const SessionActivityInput = z.object({
  session_id: z.string().min(1).max(256),
  limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
  capture_id: z.string().min(1).max(128).optional(),
}).strict();

export const FileHistoryInput = z.object({
  path_substring: z.string().min(1).max(512),
  limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
  capture_id: z.string().min(1).max(128).optional(),
}).strict();

export const OverlapsInput = z.object({
  capture_id: z.string().min(1).max(128).optional(),
}).strict();

export type ListCapturesArgs = z.input<typeof ListCapturesInput>;
export type ListSessionsArgs = z.input<typeof ListSessionsInput>;
export type SessionActivityArgs = z.input<typeof SessionActivityInput>;
export type FileHistoryArgs = z.input<typeof FileHistoryInput>;
export type OverlapsArgs = z.input<typeof OverlapsInput>;

// ---------------------------------------------------------------- helpers

function nodeMatchesTarget(target: string, nodeId: string, state: GraphState): boolean {
  if (nodeId === target) return true;
  const node = state.nodes.get(nodeId);
  return Boolean(node?.sessionId && node.sessionId === target);
}

function eventMatchesTarget(
  target: string,
  event: XEvent,
  resolvedNodeId: string,
  state: GraphState,
): { matched: boolean; attributedVia: "direct" | "process_tree" } {
  if (event.actor.session_id === target) {
    return { matched: true, attributedVia: "direct" };
  }
  if (resolvedNodeId === target) {
    return {
      matched: true,
      attributedVia: event.actor.session_id ? "direct" : "process_tree",
    };
  }
  if (nodeMatchesTarget(target, resolvedNodeId, state)) {
    return { matched: true, attributedVia: "process_tree" };
  }
  return { matched: false, attributedVia: "direct" };
}

function loadScopedEvents(ctx: ToolContext, captureId?: string): { stored: StoredEvent[]; state: GraphState } {
  if (captureId && !captureExists(ctx.db, captureId)) {
    throw new NotFoundError(`Capture not found: ${captureId}`);
  }
  const stored = queryEvents(ctx.db, { captureId });
  const events = stored.map((r) => r.event);
  const state = reduce(events);
  return { stored, state };
}

function assertCaptureAllowed(ctx: ToolContext, captureId: string | undefined, stored: StoredEvent[], state: GraphState) {
  if (!captureId || !ctx.onlySession) return;
  const hasScopedEvent = stored.some((row) =>
    eventMatchesTarget(ctx.onlySession!, row.event, agentNodeId(row.event, state), state).matched,
  );
  if (!hasScopedEvent) {
    // Same message as a missing capture, so a scoped agent cannot probe for other sessions' captures.
    throw new NotFoundError(`Capture not found: ${captureId}`);
  }
}

function normalizeForMatch(s: string): string {
  return s.replace(/\\/g, "/").toLowerCase();
}

function fitJsonArray<T, R>(
  items: T[],
  build: (slice: T[], truncated: boolean) => R,
  maxBytes: number,
  trimFrom: "end" | "start" = "end",
  alreadyTruncated = false,
): R {
  let slice = items;
  let truncated = alreadyTruncated;
  let payload = build(slice, truncated);
  while (slice.length > 0 && Buffer.byteLength(JSON.stringify(payload), "utf8") > maxBytes) {
    truncated = true;
    const nextLen = slice.length > 10 ? Math.floor(slice.length * 0.75) : slice.length - 1;
    slice = trimFrom === "end" ? slice.slice(0, nextLen) : slice.slice(slice.length - nextLen);
    payload = build(slice, truncated);
  }
  return payload;
}

// ---------------------------------------------------------------- exported tool handlers

export function listCaptures(ctx: ToolContext, rawArgs: ListCapturesArgs = {}) {
  const args = ListCapturesInput.parse(rawArgs);
  const limit = args.limit ?? DEFAULT_LIMIT;
  const maxBytes = ctx.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const allCaptures = queryCaptures(ctx.db, MAX_LIMIT * 5);

  let filtered = allCaptures;
  if (ctx.onlySession) {
    const { stored, state } = loadScopedEvents(ctx);
    const counts = new Map<string, number>();
    for (const row of stored) {
      if (!row.capture_id) continue;
      if (eventMatchesTarget(ctx.onlySession, row.event, agentNodeId(row.event, state), state).matched) {
        counts.set(row.capture_id, (counts.get(row.capture_id) ?? 0) + 1);
      }
    }
    filtered = allCaptures
      .filter((c) => (counts.get(c.id) ?? 0) > 0)
      .map((c) => ({ ...c, event_count: counts.get(c.id) ?? 0 }));
  }

  const total = filtered.length;
  const sliced = filtered.slice(0, limit);
  const alreadyTruncated = filtered.length > limit;

  return fitJsonArray(
    sliced,
    (captures, truncated) => ({
      captures,
      total,
      truncated,
      scoped_session: ctx.onlySession,
    }),
    maxBytes,
    "end",
    alreadyTruncated,
  );
}

export function listSessions(ctx: ToolContext, rawArgs: ListSessionsArgs = {}) {
  const args = ListSessionsInput.parse(rawArgs);
  const maxBytes = ctx.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const { stored, state } = loadScopedEvents(ctx, args.capture_id);
  assertCaptureAllowed(ctx, args.capture_id, stored, state);

  const stats = sessionStats(state);
  const scoped = ctx.onlySession
    ? stats.filter((st) => nodeMatchesTarget(ctx.onlySession!, st.id, state))
    : stats;

  const entries = scoped.map((st) => {
    const node = state.nodes.get(st.id);
    const filesTruncated = st.files.length > MAX_FILES_PER_SESSION;
    return {
      id: st.id,
      session_id: node?.sessionId ?? null,
      provider: node?.provider ?? null,
      label: st.label,
      model: node?.model ?? null,
      status: node?.status ?? null,
      elapsed_ms: st.elapsedMs,
      events: st.events,
      reads: st.reads,
      writes: st.writes,
      commands: st.commands,
      tool_errors: st.toolErrors,
      hosts: st.hosts,
      lines_added: st.linesKnown ? st.linesAdded : null,
      lines_removed: st.linesKnown ? st.linesRemoved : null,
      file_count: st.files.length,
      files: st.files.slice(0, MAX_FILES_PER_SESSION),
      files_truncated: filesTruncated,
    };
  });

  const total = entries.length;
  const capped = entries.slice(0, MAX_LIMIT);
  return fitJsonArray(
    capped,
    (sessions, truncated) => ({
      capture_id: args.capture_id ?? null,
      sessions,
      total,
      truncated,
      scoped_session: ctx.onlySession,
    }),
    maxBytes,
    "end",
    entries.length > MAX_LIMIT,
  );
}

export function sessionActivity(ctx: ToolContext, rawArgs: SessionActivityArgs) {
  const args = SessionActivityInput.parse(rawArgs);
  const limit = args.limit ?? DEFAULT_LIMIT;
  const maxBytes = ctx.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const { stored, state } = loadScopedEvents(ctx, args.capture_id);

  if (ctx.onlySession) {
    const requestedMatchesScope =
      args.session_id === ctx.onlySession ||
      [...state.nodes.values()].some(
        (n) =>
          (n.type === "agent" || n.type === "unattributed") &&
          nodeMatchesTarget(ctx.onlySession!, n.id, state) &&
          (n.id === args.session_id || n.sessionId === args.session_id),
      );
    if (!requestedMatchesScope) {
      throw new ScopeError(
        `Access denied: server is scoped to session "${ctx.onlySession}" and cannot query "${args.session_id}".`,
      );
    }
    assertCaptureAllowed(ctx, args.capture_id, stored, state);
  }

  const matched = stored
    .map((row) => ({ row, resolved: agentNodeId(row.event, state) }))
    .map(({ row, resolved }) => ({
      row,
      resolved,
      match: eventMatchesTarget(args.session_id, row.event, resolved, state),
    }))
    .filter((item) => item.match.matched)
    .sort((a, b) => compareEvents(a.row.event, b.row.event));

  const total = matched.length;
  const alreadyTruncated = total > limit;
  const tail = alreadyTruncated ? matched.slice(total - limit) : matched;

  const items = tail.map(({ row, match }) => {
    const e = row.event;
    return {
      event_id: e.event_id,
      capture_id: row.capture_id,
      kind: e.kind,
      occurred_at: e.occurred_at,
      resource_type: e.resource.type,
      resource_display: redactString(e.resource.display),
      status: e.operation.status,
      classification: e.evidence.classification,
      confidence: e.evidence.confidence,
      provider: e.actor.provider,
      session_id: e.actor.session_id,
      attributed_via: match.attributedVia,
    };
  });

  return fitJsonArray(
    items,
    (events, truncated) => ({
      session_id: args.session_id,
      capture_id: args.capture_id ?? null,
      events,
      total,
      truncated,
      order: "chronological_latest",
      scoped_session: ctx.onlySession,
    }),
    maxBytes,
    "start",
    alreadyTruncated,
  );
}

export function fileHistory(ctx: ToolContext, rawArgs: FileHistoryArgs) {
  const args = FileHistoryInput.parse(rawArgs);
  const limit = args.limit ?? DEFAULT_LIMIT;
  const maxBytes = ctx.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const needle = normalizeForMatch(args.path_substring);
  const { stored, state } = loadScopedEvents(ctx, args.capture_id);
  assertCaptureAllowed(ctx, args.capture_id, stored, state);

  const matched = stored
    .filter((row) => {
      const e = row.event;
      if (e.resource.type !== "file" && !e.kind.startsWith("file.")) return false;
      const disp = normalizeForMatch(e.resource.display);
      const id = normalizeForMatch(e.resource.id);
      if (!disp.includes(needle) && !id.includes(needle)) return false;
      if (ctx.onlySession) {
        return eventMatchesTarget(ctx.onlySession, e, agentNodeId(e, state), state).matched;
      }
      return true;
    })
    .sort((a, b) => compareEvents(a.event, b.event));

  const total = matched.length;
  const alreadyTruncated = total > limit;
  const tail = alreadyTruncated ? matched.slice(total - limit) : matched;

  const items = tail.map((row) => {
    const e = row.event;
    return {
      event_id: e.event_id,
      capture_id: row.capture_id,
      kind: e.kind,
      occurred_at: e.occurred_at,
      resource_display: redactString(e.resource.display),
      status: e.operation.status,
      classification: e.evidence.classification,
      confidence: e.evidence.confidence,
      provider: e.actor.provider,
      session_id: e.actor.session_id,
      lines_added: e.operation.lines_added ?? null,
      lines_removed: e.operation.lines_removed ?? null,
    };
  });

  return fitJsonArray(
    items,
    (events, truncated) => ({
      path_substring: redactString(args.path_substring),
      capture_id: args.capture_id ?? null,
      events,
      total,
      truncated,
      order: "chronological_latest",
      scoped_session: ctx.onlySession,
    }),
    maxBytes,
    "start",
    alreadyTruncated,
  );
}

export function overlaps(ctx: ToolContext, rawArgs: OverlapsArgs = {}) {
  const args = OverlapsInput.parse(rawArgs);
  const maxBytes = ctx.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const { stored, state } = loadScopedEvents(ctx, args.capture_id);
  assertCaptureAllowed(ctx, args.capture_id, stored, state);

  const conflicts = ctx.onlySession
    ? state.conflicts
        .filter((c) => c.agents.some((a) => nodeMatchesTarget(ctx.onlySession!, a, state)))
        .map((c) => ({
          file_id: redactHome(redactString(c.fileId), homedir()),
          label: redactString(c.label),
          agents: c.agents.map((a) => (nodeMatchesTarget(ctx.onlySession!, a, state) ? a : "[other-session]")),
          agent_count: c.agents.length,
          at: new Date(c.at).toISOString(),
          window_ms: c.windowMs,
        }))
    : state.conflicts.map((c) => ({
        file_id: redactHome(redactString(c.fileId), homedir()),
        label: redactString(c.label),
        agents: [...c.agents],
        agent_count: c.agents.length,
        at: new Date(c.at).toISOString(),
        window_ms: c.windowMs,
      }));

  const sorted = conflicts.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const total = sorted.length;
  const capped = sorted.slice(0, MAX_LIMIT);

  return fitJsonArray(
    capped,
    (items, truncated) => ({
      capture_id: args.capture_id ?? null,
      overlaps: items,
      total,
      truncated,
      scoped_session: ctx.onlySession,
    }),
    maxBytes,
    "end",
    sorted.length > MAX_LIMIT,
  );
}

export function createToolHandlers(ctx: ToolContext) {
  return {
    list_captures: (args?: ListCapturesArgs) => listCaptures(ctx, args),
    list_sessions: (args?: ListSessionsArgs) => listSessions(ctx, args),
    session_activity: (args: SessionActivityArgs) => sessionActivity(ctx, args),
    file_history: (args: FileHistoryArgs) => fileHistory(ctx, args),
    overlaps: (args?: OverlapsArgs) => overlaps(ctx, args),
  };
}

// ---------------------------------------------------------------- MCP registration

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function jsonText(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function errorText(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
  };
}

function wrap<TArgs>(fn: (args: TArgs) => unknown) {
  return async (args: TArgs) => {
    try {
      return jsonText(fn((args ?? {}) as TArgs));
    } catch (err) {
      return errorText(err);
    }
  };
}

export function registerTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "list_captures",
    {
      title: "List X-RAY Captures",
      description:
        "List recorded X-RAY captures with metadata and event counts (read-only). When scoped with --only-session, only captures containing that session are returned.",
      inputSchema: ListCapturesInput.shape,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    wrap((args: ListCapturesArgs) => listCaptures(ctx, args)),
  );

  server.registerTool(
    "list_sessions",
    {
      title: "List X-RAY Sessions",
      description:
        "List sessions derived from sessionStats of the reduced X-RAY activity graph (read-only). Optionally filter by capture_id.",
      inputSchema: ListSessionsInput.shape,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    wrap((args: ListSessionsArgs) => listSessions(ctx, args)),
  );

  server.registerTool(
    "session_activity",
    {
      title: "Session Activity",
      description:
        "Return recorded metadata events for one session (kind, time, resource display, status, evidence classification/confidence). Limit up to 200 (most recent events in chronological order).",
      inputSchema: SessionActivityInput.shape,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    wrap((args: SessionActivityArgs) => sessionActivity(ctx, args)),
  );

  server.registerTool(
    "file_history",
    {
      title: "File History",
      description:
        "Search recorded file metadata events matching path_substring (case-insensitive, normalized slashes). Limit up to 200 (most recent events in chronological order).",
      inputSchema: FileHistoryInput.shape,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    wrap((args: FileHistoryArgs) => fileHistory(ctx, args)),
  );

  server.registerTool(
    "overlaps",
    {
      title: "Write Overlaps",
      description:
        "Return concurrent write overlaps detected by the X-RAY graph reducer (read-only). In --only-session mode, only overlaps involving that session are returned and other agents are masked.",
      inputSchema: OverlapsInput.shape,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    wrap((args: OverlapsArgs) => overlaps(ctx, args)),
  );
}
