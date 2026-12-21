import { redactString, hashString, type XEvent } from "@xray/schema";
import { reduce, sessionStats, buildLanes } from "@xray/graph";

export interface ExportOptions { publicDemo?: boolean }

/** Public-demo sanitization: strips identifiers, full paths, hostnames, session ids and free text. */
export function sanitizeForExport(events: XEvent[], opts: ExportOptions = {}): XEvent[] {
  const alias = new Map<string, string>();
  const al = (prefix: string, v: string | null | undefined) => {
    if (!v) return v ?? null;
    const k = `${prefix}:${v}`;
    if (!alias.has(k)) alias.set(k, `${prefix}-${alias.size + 1}`);
    return alias.get(k)!;
  };
  return events.map((e) => {
    const c: XEvent = structuredClone(e);
    c.operation.detail = c.operation.detail ? redactString(c.operation.detail) : undefined;
    if (opts.publicDemo) {
      c.device_id = "device";
      c.actor.session_id = al("session", c.actor.session_id);
      c.actor.process_key = al("proc", c.actor.process_key);
      c.project_id = al("project", c.project_id);
      if (c.resource.type === "file" || c.resource.type === "directory") {
        const base = c.resource.display.replace(/\\/g, "/").split("/").pop() ?? "file";
        const ext = base.includes(".") ? base.slice(base.lastIndexOf(".")) : "";
        c.resource = { type: c.resource.type, id: `file-${hashString(c.resource.id).slice(0, 8)}`, display: `file-${hashString(c.resource.id).slice(0, 4)}${ext}` };
      } else if (c.resource.type === "host") {
        c.resource = { type: "host", id: al("host", c.resource.id)!, display: al("host", c.resource.id)! };
      } else if (c.resource.type !== "tool") {
        const a = al(c.resource.type, c.resource.id) ?? "";
        c.resource = { ...c.resource, id: a, display: c.resource.type === "session" ? "" : c.resource.type === "none" || c.resource.type === "metric" ? c.resource.type : a };
      }
      c.operation.detail = undefined;
      if (c.links) c.links = { pid: undefined, image: c.links.image };
    }
    return c;
  });
}

export function exportJson(events: XEvent[], opts: ExportOptions = {}): string {
  return JSON.stringify({ format: "xray-capture", format_version: 1, exported_at: new Date().toISOString(), public_demo: !!opts.publicDemo, events: sanitizeForExport(events, opts) }, null, 2);
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Standalone HTML report (no external resources, no scripts). */
export function exportHtml(events: XEvent[], opts: ExportOptions = {}): string {
  const ev = sanitizeForExport(events, opts);
  const s = reduce(ev);
  const stats = sessionStats(s);
  const lanes = buildLanes(ev);
  const start = ev.length ? Date.parse(ev[0].occurred_at) : 0;
  const end = ev.length ? Date.parse(ev[ev.length - 1].occurred_at) : 1;
  const span = Math.max(1, end - start);
  const fixture = ev.some((e) => e.evidence.classification === "fixture");
  const laneSvg = lanes.map((l, i) => `<g transform="translate(0,${i * 28})"><text x="0" y="16" fill="#9b9b96" font-size="11">${esc(l.label)}</text>${l.segments.map((sg) => `<rect x="${180 + ((sg.start - start) / span) * 760}" y="6" width="${Math.max(2, ((sg.end - sg.start) / span) * 760)}" height="14" fill="${sg.status === "error" ? "#ff6b57" : "#f2f2ee"}" opacity=".8"/>`).join("")}</g>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>X-RAY activity report</title>
<style>body{margin:0;background:#050505;color:#f2f2ee;font:14px/1.5 "Geist","Segoe UI",system-ui,sans-serif;padding:40px}h1{font:300 56px/.95 "Big Shoulders","Bahnschrift Condensed","Arial Narrow",sans-serif;text-transform:uppercase;margin:0 0 4px}.m{color:#9b9b96}.b{display:inline-block;padding:2px 8px;border:1px solid #ffb84d;color:#ffb84d;font-size:12px}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{border-bottom:1px solid #f2f2ee24;padding:8px;text-align:left;font-variant-numeric:tabular-nums}th{color:#9b9b96;font-weight:500}.card{border:1px solid #f2f2ee24;padding:20px;margin:20px 0;background:#050505}code{font-family:"Geist Mono",ui-monospace,monospace;font-size:12px}</style></head><body>
<h1>X-RAY activity report</h1><div class="m">${esc(new Date(start).toISOString())} → ${esc(new Date(end).toISOString())} · ${ev.length} events · ${opts.publicDemo ? "public-demo sanitized" : "redacted"}</div>
${fixture ? '<p><span class="b">DEMO DATA — synthetic fixture, not real telemetry</span></p>' : ""}
<div class="card"><h3>Sessions</h3><table><tr><th>Session</th><th>Events</th><th>Reads</th><th>Writes</th><th>Commands</th><th>Tool errors</th><th>Hosts</th><th>+/− lines (where diffs known)</th></tr>
${stats.map((x) => `<tr><td>${esc(x.label)}</td><td>${x.events}</td><td>${x.reads}</td><td>${x.writes}</td><td>${x.commands}</td><td>${x.toolErrors}</td><td>${x.hosts}</td><td>${x.linesKnown ? `+${x.linesAdded} / −${x.linesRemoved}` : "not reported"}</td></tr>`).join("")}</table></div>
<div class="card"><h3>Parallel lanes</h3><svg width="960" height="${lanes.length * 28 + 10}" font-family="Segoe UI,system-ui">${laneSvg}</svg></div>
<div class="card"><h3>Potential write overlaps</h3>${s.conflicts.length ? s.conflicts.map((c) => `<div><code>${esc(c.label)}</code> — ${c.agents.map(esc).join(" & ")} wrote within ${c.windowMs / 60000} min (overlap, not a confirmed merge conflict)</div>`).join("") : '<div class="m">none observed</div>'}</div>
<div class="card"><h3>Capture gaps</h3>${s.gaps.length ? s.gaps.map((g) => `<div>${esc(new Date(g.at).toISOString())} — ${esc(g.reason)}</div>`).join("") : '<div class="m">none recorded</div>'}</div>
<p class="m">Generated by X-RAY. Contains metadata only: no prompts, file contents, model output or reasoning.</p></body></html>`;
}
