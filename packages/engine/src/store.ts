import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { XEvent } from "@xray/schema";

export const DB_VERSION = 1;

export interface CaptureRow { id: string; started_at: string; ended_at: string | null; label: string; mode: string; event_count: number }

/** Append-only local event store (metadata only). WAL, prepared statements, versioned migrations. */
export class EventStore {
  db: DatabaseSync;
  private insert;
  private captureId: string | null = null;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;");
    this.migrate();
    this.insert = this.db.prepare(
      `INSERT OR IGNORE INTO events (event_id, source_event_id, capture_id, occurred_at, captured_at, kind, source, provider, session_id, project_id, json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
  }

  private migrate() {
    this.db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
    const row = this.db.prepare("SELECT value FROM meta WHERE key='db_version'").get() as { value: string } | undefined;
    const v = row ? Number(row.value) : 0;
    if (v < 1) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS captures (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, label TEXT NOT NULL, mode TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id TEXT NOT NULL UNIQUE,
          source_event_id TEXT NOT NULL UNIQUE,
          capture_id TEXT,
          occurred_at TEXT NOT NULL,
          captured_at TEXT NOT NULL,
          kind TEXT NOT NULL,
          source TEXT NOT NULL,
          provider TEXT,
          session_id TEXT,
          project_id TEXT,
          json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_events_time ON events(occurred_at);
        CREATE INDEX IF NOT EXISTS ix_events_capture ON events(capture_id, occurred_at);
        CREATE INDEX IF NOT EXISTS ix_events_session ON events(provider, session_id);
      `);
      this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('db_version', ?)").run(String(DB_VERSION));
    }
  }

  get version(): number {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='db_version'").get() as { value: string };
    return Number(row.value);
  }

  startCapture(label: string, mode: string): string {
    const id = `cap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.db.prepare("INSERT INTO captures (id, started_at, label, mode) VALUES (?,?,?,?)").run(id, new Date().toISOString(), label, mode);
    this.captureId = id;
    return id;
  }

  endCapture() {
    if (!this.captureId) return;
    this.db.prepare("UPDATE captures SET ended_at=? WHERE id=?").run(new Date().toISOString(), this.captureId);
    this.captureId = null;
  }

  /** Mark captures that were never ended (crash/shutdown) as ended at their last event. Returns their ids. */
  recoverUnclosed(): string[] {
    const rows = this.db.prepare("SELECT id FROM captures WHERE ended_at IS NULL").all() as { id: string }[];
    for (const r of rows) {
      const last = this.db.prepare("SELECT MAX(occurred_at) AS t FROM events WHERE capture_id=?").get(r.id) as { t: string | null };
      this.db.prepare("UPDATE captures SET ended_at=? WHERE id=?").run(last.t ?? new Date().toISOString(), r.id);
    }
    return rows.map((r) => r.id);
  }

  get activeCapture() { return this.captureId; }

  /** Insert a batch in one transaction. Returns number of newly stored events (duplicates ignored). */
  append(events: XEvent[], captureId = this.captureId): number {
    let n = 0;
    this.db.exec("BEGIN");
    try {
      for (const e of events) {
        const r = this.insert.run(e.event_id, e.source_event_id, captureId, e.occurred_at, e.captured_at, e.kind, e.source, e.actor.provider, e.actor.session_id, e.project_id, JSON.stringify(e));
        n += Number(r.changes);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return n;
  }

  captures(): CaptureRow[] {
    return this.db.prepare(
      `SELECT c.id, c.started_at, c.ended_at, c.label, c.mode, (SELECT COUNT(*) FROM events e WHERE e.capture_id=c.id) AS event_count
       FROM captures c ORDER BY c.started_at DESC`,
    ).all() as unknown as CaptureRow[];
  }

  eventsForCapture(captureId: string, limit = 200_000): XEvent[] {
    const rows = this.db.prepare("SELECT json FROM events WHERE capture_id=? ORDER BY occurred_at, seq LIMIT ?").all(captureId, limit) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json));
  }

  eventsBetween(fromIso: string, toIso: string, limit = 200_000): XEvent[] {
    const rows = this.db.prepare("SELECT json FROM events WHERE occurred_at>=? AND occurred_at<=? ORDER BY occurred_at, seq LIMIT ?").all(fromIso, toIso, limit) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json));
  }

  count(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n);
  }

  /** Retention: delete events saved more than maxAgeDays ago, then the first saved until under maxBytes (approx by json length).
   *  It goes by when an event was saved, because an import can describe work that is much older. */
  applyRetention(maxAgeDays = 7, maxBytes = 500 * 1024 * 1024): number {
    const cutoff = new Date(Date.now() - maxAgeDays * 86400_000).toISOString();
    let removed = Number(this.db.prepare("DELETE FROM events WHERE captured_at < ?").run(cutoff).changes);
    const size = Number((this.db.prepare("SELECT COALESCE(SUM(LENGTH(json)),0) AS s FROM events").get() as { s: number }).s);
    if (size > maxBytes) {
      const excess = size - maxBytes;
      const rows = this.db.prepare("SELECT seq, LENGTH(json) AS l FROM events ORDER BY seq").iterate() as Iterable<{ seq: number; l: number }>;
      let acc = 0, lastSeq = -1;
      for (const r of rows) { acc += r.l; lastSeq = r.seq; if (acc >= excess) break; }
      if (lastSeq >= 0) removed += Number(this.db.prepare("DELETE FROM events WHERE seq <= ?").run(lastSeq).changes);
    }
    return removed;
  }

  deleteCapture(id: string): number {
    const n = Number(this.db.prepare("DELETE FROM events WHERE capture_id=?").run(id).changes);
    this.db.prepare("DELETE FROM captures WHERE id=?").run(id);
    return n;
  }

  purgeAll(): void {
    this.db.exec("DELETE FROM events; DELETE FROM captures;");
  }

  close() { this.db.close(); }
}
