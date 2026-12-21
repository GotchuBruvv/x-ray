import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import type { XEvent } from "@xray/schema";

export interface CaptureRecord {
  id: string;
  started_at: string;
  ended_at: string | null;
  label: string;
  mode: string;
  event_count: number;
}

export interface StoredEvent {
  capture_id: string | null;
  event: XEvent;
}

/** Max events loaded into memory for a single graph reduction query. */
export const MAX_SCAN_EVENTS = 200_000;

/** Default SQLite database path matching the X-RAY desktop app layout. */
export function defaultDbPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    const appData = env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return join(appData, "X-RAY", "data", "xray.sqlite");
  }
  if (platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "X-RAY", "data", "xray.sqlite");
  }
  const configHome = env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return join(configHome, "X-RAY", "data", "xray.sqlite");
}

/**
 * Open the X-RAY SQLite database strictly read-only.
 * Never creates missing files, never alters journal mode, and never writes.
 */
export function openReadOnlyDb(dbPath: string): DatabaseSync {
  return new DatabaseSync(dbPath, { readOnly: true });
}

export function queryCaptures(db: DatabaseSync, limit = 200): CaptureRecord[] {
  const rows = db
    .prepare(
      `SELECT c.id, c.started_at, c.ended_at, c.label, c.mode,
              (SELECT COUNT(*) FROM events e WHERE e.capture_id = c.id) AS event_count
       FROM captures c
       ORDER BY c.started_at DESC
       LIMIT ?`,
    )
    .all(limit) as unknown as CaptureRecord[];
  return rows.map((r) => ({
    id: r.id,
    started_at: r.started_at,
    ended_at: r.ended_at,
    label: r.label,
    mode: r.mode,
    event_count: Number(r.event_count),
  }));
}

export function queryEvents(
  db: DatabaseSync,
  opts: { captureId?: string; limit?: number } = {},
): StoredEvent[] {
  const cap = Math.min(Math.max(1, opts.limit ?? MAX_SCAN_EVENTS), MAX_SCAN_EVENTS);
  const rows = opts.captureId
    ? (db
        .prepare(
          `SELECT capture_id, json FROM events
           WHERE capture_id = ?
           ORDER BY occurred_at DESC, seq DESC
           LIMIT ?`,
        )
        .all(opts.captureId, cap) as { capture_id: string | null; json: string }[])
    : (db
        .prepare(
          `SELECT capture_id, json FROM events
           ORDER BY occurred_at DESC, seq DESC
           LIMIT ?`,
        )
        .all(cap) as { capture_id: string | null; json: string }[]);

  // Newest first in SQL so that hitting the cap drops the oldest events, then back to chronological order.
  const out: StoredEvent[] = [];
  for (const row of rows.reverse()) {
    try {
      out.push({ capture_id: row.capture_id, event: JSON.parse(row.json) as XEvent });
    } catch {
      // Skip corrupt rows rather than failing the whole read-only query.
    }
  }
  return out;
}

export function captureExists(db: DatabaseSync, captureId: string): boolean {
  const row = db.prepare("SELECT 1 AS ok FROM captures WHERE id = ? LIMIT 1").get(captureId) as { ok: number } | undefined;
  return Boolean(row);
}
