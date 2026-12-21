import { hashString, redactEvent, redactString, type XEvent } from "@xray/schema";

export const IMPORT_EXTENSIONS = ["md", "markdown", "txt", "diff", "patch", "json"];
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_FILES = 50;
export type ImportProvider = "antigravity" | "claude-code" | "codex" | "unknown";
export interface ArtifactFile { path: string; size: number; mtimeMs: number; text: string }

function checklist(text: string) {
  const items: string[] = [];
  for (const [, done, label] of text.matchAll(/^[ \t]*-[ \t]+\[([ xX])\][ \t]+(.+)$/gm)) {
    items.push((done === " " ? "○ " : "✓ ") + redactString(label.trim()));
    if (items.length === 20) break;
  }
  return items.join("\n");
}

function diffStats(text: string) {
  const files: { path: string; lines_added: number; lines_removed: number }[] = [];
  let file: typeof files[number] | undefined;
  let oldLeft = 0, newLeft = 0;
  for (const line of text.split(/\r?\n/)) {
    const hunk = line.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
    if (hunk) {
      oldLeft = Number(hunk[1] ?? 1);
      newLeft = Number(hunk[2] ?? 1);
    } else if (line.startsWith("diff --git ")) {
      file = undefined;
      oldLeft = newLeft = 0;
    } else if (oldLeft || newLeft) {
      // Header-like lines inside hunks are still additions/removals.
      if (line[0] === "+" && newLeft) {
        newLeft--;
        if (file) file.lines_added++;
      } else if (line[0] === "-" && oldLeft) {
        oldLeft--;
        if (file) file.lines_removed++;
      } else if (line[0] === " " && oldLeft && newLeft) {
        oldLeft--;
        newLeft--;
      }
    } else if (line.startsWith("+++ ")) {
      const path = line.match(/^\+\+\+ b\/([^\t]+)/)?.[1];
      file = path ? { path: redactString(path), lines_added: 0, lines_removed: 0 } : undefined;
      if (file) files.push(file);
    }
  }
  return files;
}

export function importArtifacts(files: ArtifactFile[], opts: { provider: ImportProvider; sessionLabel?: string }): XEvent[] {
  const events: XEvent[] = [];
  for (const file of files.slice(0, MAX_IMPORT_FILES)) {
    const { size, text, mtimeMs } = file;
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_IMPORT_BYTES || Buffer.byteLength(text) > MAX_IMPORT_BYTES) continue;
    const date = new Date(mtimeMs);
    if (!Number.isFinite(date.getTime())) continue;
    const parts = file.path.split(/[\\/]/);
    const basename = parts.pop()!;
    const ext = basename.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
    if (!ext || !IMPORT_EXTENSIONS.includes(ext)) continue;

    const name = redactString(basename).slice(0, 255);
    const diff = ext === "diff" || ext === "patch";
    const document = !diff && ext !== "json";
    const heading = document ? text.match(/^[ \t]*#{1,6}[ \t]+(.+)$/m)?.[1].trim() : undefined;
    const title = heading ? redactString(heading).slice(0, 200) : name;
    const plan = document && /(?:^|[^a-z])(?:plans?|tasks?|todos?|tasklist)(?:[^a-z]|$)/i.test(name + " " + title);
    const provider = opts.provider;
    const session_id = "import:" + provider + ":" + redactString(opts.sessionLabel || parts.pop() || "unknown").slice(0, 255);
    const at = date.toISOString();
    const key = hashString(JSON.stringify([session_id, name, at, size]));
    function emit(kind: XEvent["kind"], resource: XEvent["resource"], operation: XEvent["operation"]) {
      const id = key + "_" + events.length;
      events.push(redactEvent({
        schema_version: 1, event_id: "evt_" + id, source_event_id: "import:" + id,
        source: "import", source_version: "1", device_id: "local", occurred_at: at, captured_at: at,
        actor: { provider, session_id, agent_id: null, model: null, process_key: null },
        project_id: null, kind, resource, operation,
        evidence: { classification: "provider-reported", confidence: "probable",
          reason: redactString("user-imported " + provider + " artifact " + name + "; content not retained beyond title/checklist/diff stats") },
        privacy: { redacted: true, content_retained: false },
      }));
    }
    emit(plan ? "plan.reported" : "artifact.reported", { type: "artifact", id: name, display: title },
      { status: "reported", detail: plan ? checklist(text) : undefined });
    if (diff) for (const { path, ...stats } of diffStats(text)) {
      if (path.length <= 2041) emit("file.write", { type: "file", id: path, display: path }, { status: "reported", ...stats });
    }
  }
  return events;
}
