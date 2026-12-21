import { useMemo, useRef, useState } from "react";
import type { PcView } from "@xray/engine";
import type { GEdge, LaidNode, NodeType, Projection } from "@xray/graph";
import { SYSTEM } from "../lib/os";
import { GraphCanvas } from "./GraphCanvas";
import { size } from "./WholePc";

type Show = "internet" | "services" | "all";
const NO_PULSES: never[] = [], NO_FILES = new Set<string>();

/** Services on the left, the programs that run them in the middle, and the sites those programs talk to on the right. */
export function layPc(v: PcView, show: Show, find = "", max = 70): Projection {
  const q = find.trim().toLowerCase(), hit = (...t: (string | null)[]) => !q || t.some((x) => x?.toLowerCase().includes(q));
  const sites = new Map<string, { label: string; owner: string | null; about: string | null; apps: Map<string, { bytes: number; open: boolean; at: number }>; bytes: number }>();
  if (show !== "services") for (const s of v.sites) {
    if (s.local) continue;
    const id = s.name ?? s.address, x = sites.get(id) ?? { label: s.name ?? (s.address.includes(":") ? `[${s.address}]` : s.address), owner: s.owner, about: s.about, apps: new Map(), bytes: 0 };
    const a = x.apps.get(s.app) ?? { bytes: 0, open: false, at: 0 };
    a.bytes += s.in + s.out; a.open ||= s.open; a.at = Math.max(a.at, s.lastAt);
    x.apps.set(s.app, a); x.bytes += s.in + s.out; sites.set(id, x);
  }
  const online = new Set([...sites.values()].flatMap((s) => [...s.apps.keys()]));
  const related = (a: PcView["apps"][number]) => hit(a.title, a.program, ...a.services) || [...sites.values()].some((s) => s.apps.has(a.key) && hit(s.label, s.owner));
  const weight = (a: PcView["apps"][number]) => a.cpu * 5 + a.mem / 2e8 + (a.netIn + a.netOut) / 1e4 + (online.has(a.key) ? 20 : 0) + (a.provider ? 40 : 0);
  const fits = v.apps.filter((a) => (show === "internet" ? online.has(a.key) : show === "services" ? a.services.length > 0 : true) && related(a));
  // The busiest are chosen, but shown by name, so nothing jumps around while the numbers change.
  const apps = fits.sort((a, b) => weight(b) - weight(a)).slice(0, max).sort((a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  const shown = new Set(apps.map((a) => a.key));
  const services = show === "internet" ? [] : apps.flatMap((a) => [...new Set(a.services)].filter((s) => hit(s, a.title)).map((s) => ({ s, app: a.key })));
  const places = [...sites].filter(([, s]) => [...s.apps.keys()].some((k) => shown.has(k))).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, max).sort((a, b) => a[1].label.localeCompare(b[1].label));

  const rows = Math.max(apps.length, services.length, places.length, 1), step = 40, height = rows * step;
  const nodes: LaidNode[] = [], edges: GEdge[] = [];
  const put = (id: string, type: NodeType, label: string, column: number, i: number, count: number, x: Partial<LaidNode>) => nodes.push({
    id, type, label, provider: null, firstAt: v.since, lastAt: 0, count: 1, meta: {}, r: 11, column, x: [0, services.length ? 430 : 0, services.length ? 860 : 430][column], y: ((i + 0.5) * height) / count, ...x });
  const link = (from: string, to: string, verb: GEdge["verb"], x: Partial<GEdge> = {}) => edges.push({ id: `${from}|${verb}|${to}`, from, to, verb, count: 1, firstAt: v.since, lastAt: 0, lastStatus: "observed", confidence: "exact", classification: "os-observed", evidence: [], ...x });
  services.forEach(({ s, app }, i) => { put(`svc:${app}|${s}`, "tool", s, 0, i, services.length, { sublabel: `${SYSTEM} service` }); link(`svc:${app}|${s}`, `app:${app}`, "OBSERVED_IN"); });
  apps.forEach((a, i) => put(`app:${a.key}`, "process", a.processes.length > 1 ? `${a.title} ×${a.processes.length}` : a.title, 1, i, apps.length, {
    provider: a.provider as LaidNode["provider"], lastAt: a.cpu >= 1 || a.netIn + a.netOut > 1000 ? v.at : 0, sublabel: `${a.cpu.toFixed(1)}% · ${size(a.mem)}${a.totalIn + a.totalOut ? ` · ${size(a.totalIn + a.totalOut)}` : ""}`, meta: { image: a.program } }));
  places.forEach(([id, s], i) => {
    put(`site:${id}`, "host", s.label, 2, i, places.length, { sublabel: s.bytes ? size(s.bytes) : undefined, meta: { owner: s.owner, about: s.about } });
    for (const [key, a] of s.apps) if (shown.has(key)) link(`app:${key}`, `site:${id}`, "CONNECTS_TO", { lastAt: a.open ? v.at : a.at, confidence: a.open ? "exact" : "ambiguous", count: Math.max(1, Math.round(a.bytes / 50_000)) });
  });
  return { nodes, edges, hidden: fits.length - apps.length, width: 1200, height };
}

export function PcMap({ v, find, onOpen }: { v: PcView; find: string; onOpen: (app: string) => void }) {
  const [show, setShow] = useState<Show>("internet");
  const [sel, setSel] = useState<string | null>(null);
  const [fit, setFit] = useState(0);
  const p = useMemo(() => layPc(v, show, find), [v.at, v, show, find]);
  const last = useRef(show); // a different map deserves a fresh view
  if (last.current !== show) { last.current = show; queueMicrotask(() => setFit((n) => n + 1)); }
  const app = sel?.startsWith("app:") ? v.apps.find((a) => `app:${a.key}` === sel) : null;
  return (
    <div className="pc-map">
      <div className="graph-wrap">
        <div className="grid-bg" />
        <div className="pane-head"><span className="mono faint">{p.nodes.length} shown{p.hidden ? ` · ${p.hidden} quieter programs left out` : ""}</span></div>
        <div className="graph-tools">
          <div className="seg" role="group" aria-label="What the map shows">{([["internet", "Internet"], ["services", "Services"], ["all", "Everything"]] as const).map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => { setShow(k); setSel(null); }}>{l}</button>)}</div>
          <button className="btn small" onClick={() => setFit((n) => n + 1)}>Fit</button>
        </div>
        {p.nodes.length ? <GraphCanvas projection={p} pulses={NO_PULSES} selected={sel} onSelect={(id) => setSel(id)} conflictFiles={NO_FILES} reducedMotion now={v.at} fitSignal={fit} /> : <div className="empty"><div><h3>Nothing here</h3><p>{find ? "Nothing matches what you are looking for." : "No program is connected to the internet right now."}</p></div></div>}
        {app && <div className="node-menu pc-pick"><b>{app.title}</b><button className="btn small" onClick={() => onOpen(app.key)}>Details, stop or pause</button></div>}
      </div>
    </div>
  );
}
