import { useEffect, useRef, useState, useCallback } from "react";
import type { Projection, LaidNode, GEdge } from "@xray/graph";
import { nodeColor, agentColor, withAlpha } from "../lib/colors";
import { fitCamera } from "../lib/playback";
import { nodeIcon } from "../lib/iconKey";
import { iconBitmap } from "../lib/icons";

export interface Pulse { edgeId: string; born: number; kind: "read" | "write" | "exec" | "net" | "error" | "other" }

interface Props {
  projection: Projection;
  pulses: Pulse[];
  selected: string | null;
  /** `at` is where the user clicked, inside the canvas */
  onSelect: (id: string | null, kind: "node" | "edge" | null, at: { x: number; y: number }) => void;
  onExpand?: (id: string) => void;
  conflictFiles: Set<string>;
  reducedMotion: boolean;
  now: number; // current playhead time (ms epoch) for recency glow
  fitSignal: number;
  /** zoom to this node; `n` changes on every request so the same node can be focused again */
  focusOn?: { id: string; n: number } | null;
}

interface Anim { x: number; y: number; a: number; tx: number; ty: number }

/** Half the drawn size of process, tool, file and host icons in graph units. Grows when zoomed out so icons stay
 *  readable, but never past the row spacing. */
const iconHalf = (k: number) => Math.min(15, Math.max(12, 8.5 / k));

/** zoom level at which destinations and pages show their description */
const ABOUT_ZOOM = 0.95;
function wrapText(text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if (line && line.length + w.length + 1 > width) { lines.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  lines.push(line);
  if (lines.length > max) { lines.length = max; lines[max - 1] = lines[max - 1].slice(0, width - 1) + "…"; }
  return lines;
}

const VERB_DASH: Record<string, number[]> = { probable: [5, 4], ambiguous: [2, 4], unknown: [1, 5], exact: [] };

function drawShape(ctx: CanvasRenderingContext2D, n: LaidNode, x: number, y: number, r: number) {
  ctx.beginPath();
  switch (n.type) {
    case "process": { const s = r * 1.1; ctx.rect(x - s, y - s, s * 2, s * 2); break; }
    case "tool": ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x + r * 1.3, y); ctx.lineTo(x, y + r * 1.3); ctx.lineTo(x - r * 1.3, y); ctx.closePath(); break;
    case "host": case "web": for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; const px = x + Math.cos(a) * r * 1.2, py = y + Math.sin(a) * r * 1.2; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); break;
    case "artifact": ctx.rect(x - r, y - r * 1.25, r * 2, r * 2.5); break;
    case "repo": ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.1, y + r); ctx.lineTo(x - r * 1.1, y + r); ctx.closePath(); break;
    default: ctx.arc(x, y, r, 0, Math.PI * 2);
  }
}

export function GraphCanvas({ projection, pulses, selected, onSelect, onExpand, conflictFiles, reducedMotion, now, fitSignal, focusOn }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const anim = useRef(new Map<string, Anim>());
  const cam = useRef({ x: 0, y: 0, k: 1, userMoved: false });
  const hover = useRef<string | null>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string; sub: string } | null>(null);
  const propsRef = useRef({ projection, pulses, selected, conflictFiles, reducedMotion, now });
  propsRef.current = { projection, pulses, selected, conflictFiles, reducedMotion, now };

  const fit = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const { width, height } = c.getBoundingClientRect();
    const next = fitCamera(propsRef.current.projection.nodes, width, height);
    if (!next) return;
    cam.current = { ...next, userMoved: false };
  }, []);

  useEffect(() => { fit(); }, [fitSignal, fit]);

  useEffect(() => {
    const c = ref.current;
    const target = focusOn && propsRef.current.projection.nodes.find((n) => n.id === focusOn.id);
    if (!c || !target) return;
    const { width, height } = c.getBoundingClientRect();
    const k = 1.35;
    cam.current = { k, x: width * 0.45 - target.x * k, y: height / 2 - target.y * k, userMoved: true };
  }, [focusOn]);

  // keep the graph fitted when the window or pane is resized, unless the user has panned or zoomed
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ro = new ResizeObserver(() => { if (!cam.current.userMoved) fit(); });
    ro.observe(c);
    return () => ro.disconnect();
  }, [fit]);

  // update animation targets when projection changes
  useEffect(() => {
    const m = anim.current;
    const ids = new Set(projection.nodes.map((n) => n.id));
    for (const n of projection.nodes) {
      const a = m.get(n.id);
      if (a) { a.tx = n.x; a.ty = n.y; }
      else m.set(n.id, { x: n.x, y: n.y, a: reducedMotion ? 1 : 0, tx: n.x, ty: n.y });
    }
    for (const k of [...m.keys()]) if (!ids.has(k)) m.delete(k);
    if (!cam.current.userMoved) fit();
  }, [projection, reducedMotion, fit]);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { projection: p, pulses: ps, selected: sel, conflictFiles: cf, reducedMotion: rm, now: tNow } = propsRef.current;
      const light = document.documentElement.dataset.theme === "light";
      const labelPrimary = light ? "#050505" : "#F2F2EE";
      const labelNode = light ? "#050505" : "#C9C9C5";
      const labelSub = light ? "#32322F" : "#9B9B96";
      const labelFaint = light ? "#575752" : "#7D7D78";
      const selStroke = light ? "#050505" : "#F2F2EE";
      const dotStroke = light ? "#F2F2EE" : "#050505";
      const labelErr = light ? "#B3261E" : "#FF9A8B";
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = c.getBoundingClientRect();
      if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const { x: cx, y: cy, k } = cam.current;
      ctx.translate(cx, cy);
      ctx.scale(k, k);
      const ICON_HALF = iconHalf(k);
      ctx.imageSmoothingQuality = "high";
      const m = anim.current;
      const lerp = rm ? 1 : 0.16;
      for (const a of m.values()) { a.x += (a.tx - a.x) * lerp; a.y += (a.ty - a.y) * lerp; a.a = Math.min(1, a.a + (rm ? 1 : 0.06)); }
      const byId = new Map(p.nodes.map((n) => [n.id, n]));
      const focus = sel ?? hover.current;
      const neighbors = new Set<string>();
      if (focus) {
        neighbors.add(focus);
        for (const e of p.edges) { if (e.from === focus || e.to === focus || e.id === focus) { neighbors.add(e.from); neighbors.add(e.to); } }
      }
      const wall = performance.now();

      // edges
      const isEdgeFocused = (e: GEdge) => !focus || e.id === focus || e.from === focus || e.to === focus;
      for (const e of p.edges) {
        const A = m.get(e.from), B = m.get(e.to);
        const fn = byId.get(e.from);
        if (!A || !B || !fn) continue;
        const col = fn.type === "agent" ? agentColor(fn.id, fn.provider) : "#9B9B96";
        const dim = isEdgeFocused(e) ? 1 : 0.08;
        const recent = e.lastAt > tNow ? 0 : Math.min(1, Math.max(0, 1 - (tNow - e.lastAt) / 15000));
        const alpha = Math.min(A.a, B.a) * dim * ((light ? 0.5 : 0.22) + 0.5 * recent + (e.id === sel ? 0.4 : 0));
        const mx = (A.x + B.x) / 2;
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.bezierCurveTo(mx, A.y, mx, B.y, B.x, B.y);
        ctx.setLineDash(VERB_DASH[e.confidence] ?? []);
        ctx.strokeStyle = e.lastStatus === "error" ? withAlpha("#FF6B57", alpha + 0.2) : withAlpha(col, alpha);
        ctx.lineWidth = (Math.min(3.2, 0.8 + Math.log2(1 + e.count) * 0.55)) / Math.sqrt(k);
        ctx.stroke();
        ctx.setLineDash([]);
        // edge verb label on focus
        if (focus && dim === 1 && k > 0.55) {
          ctx.font = `600 ${9 / Math.sqrt(k)}px Geist Mono Variable, Consolas, monospace`;
          ctx.fillStyle = withAlpha(col, 0.85);
          const label = `${e.verb}${e.count > 1 ? " ×" + e.count : ""}`;
          ctx.fillText(label, mx - ctx.measureText(label).width / 2, (A.y + B.y) / 2 - 4);
        }
      }

      // pulses: only for recorded events (provided by parent), travel along edge
      if (!rm && ps.length > 0) {
        const edgeById = new Map(p.edges.map((e) => [e.id, e]));
        for (const pu of ps) {
          const age = (wall - pu.born) / 900;
          if (age < 0 || age > 1) continue;
          const e = edgeById.get(pu.edgeId);
          if (!e) continue;
          const A = m.get(e.from), B = m.get(e.to);
          const fn = byId.get(e.from);
          if (!A || !B || !fn) continue;
          const t = 1 - Math.pow(1 - age, 3);
          const mx = (A.x + B.x) / 2;
          const bx = (u: number) => (1 - u) ** 3 * A.x + 3 * (1 - u) ** 2 * u * mx + 3 * (1 - u) * u * u * mx + u ** 3 * B.x;
          const by = (u: number) => (1 - u) ** 3 * A.y + 3 * (1 - u) ** 2 * u * A.y + 3 * (1 - u) * u * u * B.y + u ** 3 * B.y;
          const col = pu.kind === "error" ? "#FF6B57" : agentColor(fn.id, fn.provider);
          for (let j = 0; j < 6; j++) {
            const u = Math.max(0, t - j * 0.025);
            ctx.beginPath();
            ctx.arc(bx(u), by(u), (3.2 - j * 0.45) / Math.sqrt(k), 0, Math.PI * 2);
            ctx.fillStyle = withAlpha(col, (1 - age) * (1 - j / 6));
            ctx.fill();
          }
          if (age > 0.85) {
            ctx.beginPath();
            ctx.arc(B.x, B.y, 6 + (age - 0.85) * 120, 0, Math.PI * 2);
            ctx.strokeStyle = withAlpha(col, (1 - age) * 3);
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }
      }

      // nodes
      for (const n of p.nodes) {
        const a = m.get(n.id);
        if (!a) continue;
        const col = nodeColor(n);
        const dim = focus && !neighbors.has(n.id) ? 0.18 : 1;
        const alpha = a.a * dim;
        const recent = n.lastAt > tNow ? 0 : Math.min(1, Math.max(0, 1 - (tNow - n.lastAt) / 8000));
        const isAgent = n.type === "agent" || n.type === "unattributed";
        if (isAgent) {
          const live = n.status === "running" && recent > 0;
          const h = n.r * 0.94; // agents are framed squares, like every other box in X-RAY
          ctx.beginPath(); ctx.rect(a.x - h, a.y - h, h * 2, h * 2);
          ctx.fillStyle = withAlpha("#0B0B0B", alpha);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = withAlpha(col, alpha);
          if (n.type === "unattributed") ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          if (live && !rm) {
            const ph = (wall % 1600) / 1600;
            const o = h + 3 + ph * 9; ctx.beginPath(); ctx.rect(a.x - o, a.y - o, o * 2, o * 2);
            ctx.strokeStyle = withAlpha(col, (1 - ph) * 0.5 * alpha); ctx.lineWidth = 1.2; ctx.stroke();
          }
          const logo = iconBitmap(nodeIcon(n));
          if (logo) {
            ctx.globalAlpha = alpha;
            ctx.drawImage(logo, a.x - n.r * 0.58, a.y - n.r * 0.58, n.r * 1.16, n.r * 1.16);
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = withAlpha(col, alpha);
            ctx.font = "700 13px Geist Variable, Segoe UI, sans-serif";
            ctx.fillText("?", a.x - ctx.measureText("?").width / 2, a.y + 5);
          }
          ctx.font = "600 12.5px Geist Variable, Segoe UI, sans-serif";
          ctx.fillStyle = withAlpha(labelPrimary, alpha);
          ctx.fillText(n.label, a.x - n.r - 8 - ctx.measureText(n.label).width, a.y - 2);
          ctx.font = "500 10.5px Geist Mono Variable, Consolas, monospace";
          ctx.fillStyle = withAlpha(labelSub, alpha);
          const sub = n.sublabel ?? (n.model ? n.model : "model unknown");
          ctx.fillText(sub, a.x - n.r - 8 - ctx.measureText(sub).width, a.y + 12);
        } else {
          if (recent > 0.05 && !rm) {
            const o = iconHalf(k) + 3 + 5 * recent; ctx.beginPath(); ctx.rect(a.x - o, a.y - o, o * 2, o * 2);
            ctx.strokeStyle = withAlpha(col, 0.7 * recent * alpha); ctx.lineWidth = 1; ctx.stroke();
          }
          const icon = iconBitmap(nodeIcon(n));
          const s = icon ? ICON_HALF : n.r;
          if (icon) {
            // opaque tile hides edges behind the icon; outlined for failures and selection
            ctx.beginPath(); ctx.rect(a.x - s - 2, a.y - s - 2, s * 2 + 4, s * 2 + 4);
            ctx.fillStyle = withAlpha("#0B0B0B", alpha); ctx.fill();
            if (n.id === sel || n.status === "error") { ctx.lineWidth = n.id === sel ? 2 : 1.4; ctx.strokeStyle = withAlpha(n.id === sel ? selStroke : col, alpha); ctx.stroke(); }
            ctx.globalAlpha = alpha; ctx.drawImage(icon, a.x - s, a.y - s, s * 2, s * 2); ctx.globalAlpha = 1;
          } else {
            drawShape(ctx, n, a.x, a.y, n.r);
            ctx.fillStyle = withAlpha("#0B0B0B", alpha); ctx.fill();
            ctx.lineWidth = n.id === sel ? 2.2 : 1.3; ctx.strokeStyle = withAlpha(n.id === sel ? selStroke : col, alpha); ctx.stroke();
          }
          if (n.type === "file" && Number(n.meta.writes ?? 0) > 0) {
            ctx.beginPath(); ctx.rect(a.x + s - 3, a.y + s - 3, 6, 6);
            ctx.fillStyle = withAlpha("#F2F2EE", alpha); ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = withAlpha(dotStroke, alpha); ctx.stroke();
          }
          if (cf.has(n.id)) {
            ctx.beginPath(); ctx.rect(a.x - s - 6, a.y - s - 6, s * 2 + 12, s * 2 + 12);
            ctx.setLineDash([3, 3]); ctx.strokeStyle = withAlpha("#FFB84D", alpha); ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = withAlpha("#FFB84D", alpha); ctx.font = "700 10px Geist Variable, sans-serif"; ctx.fillText("⚠", a.x + s + 2, a.y - s - 1);
          }
          if (k > 0.42 || neighbors.has(n.id)) {
            ctx.font = `${n.type === "directory" ? 600 : 500} 11.5px Geist Variable, Segoe UI, sans-serif`;
            ctx.fillStyle = withAlpha(n.status === "error" ? labelErr : labelNode, alpha * (n.type === "file" ? 0.92 : 1));
            const lab = n.type === "directory" ? `${n.label}  ${n.children}` : n.label, shown = lab.length > 34 ? lab.slice(0, 32) + "…" : lab;
            ctx.fillText(shown, a.x + s + 9, a.y + 4);
            if (n.type === "host" && n.meta.owner) {
              const w = ctx.measureText(shown + " ").width;
              ctx.fillStyle = withAlpha(labelSub, alpha);
              ctx.fillText(`(${n.meta.owner})`, a.x + s + 9 + w, a.y + 4);
            }
            if (n.sublabel && k > 0.9 && n.type !== "directory") {
              ctx.font = "500 9.5px Geist Mono Variable, Consolas, monospace";
              ctx.fillStyle = withAlpha(labelFaint, alpha);
              ctx.fillText(n.sublabel.length > 40 ? "…" + n.sublabel.slice(-38) : n.sublabel, a.x + s + 9, a.y + 15);
            }
            // zoomed in: say what this destination or page is
            const about = n.type === "host" || n.type === "web" ? String(n.meta.about ?? "") : "";
            if (about && k > ABOUT_ZOOM) {
              const text = n.type === "host" ? about : n.meta.owner ? `${n.meta.owner}: ${about}` : about;
              ctx.font = "500 9.5px Geist Variable, Segoe UI, sans-serif";
              ctx.fillStyle = withAlpha("#9B9B96", alpha);
              wrapText(text, 62, n.sublabel ? 1 : 2).forEach((l, i) => ctx.fillText(l, a.x + ICON_HALF + 9, a.y + (n.sublabel ? 26 : 15) + i * 11));
            }
          }
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const hit = (clientX: number, clientY: number): { id: string; kind: "node" | "edge" } | null => {
    const c = ref.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const { x: cx, y: cy, k } = cam.current;
    if (k <= 0) return null;
    const wx = (clientX - r.left - cx) / k, wy = (clientY - r.top - cy) / k;
    let best: { id: string; d: number } | null = null;
    for (const n of propsRef.current.projection.nodes) {
      const a = anim.current.get(n.id);
      if (!a) continue;
      const d = Math.hypot(a.x - wx, a.y - wy);
      const shapeScale = n.type === "tool" ? 1.3 : n.type === "host" || n.type === "web" || n.type === "repo" ? 1.2 : n.type === "process" ? 1.1 : 1;
      const drawn = nodeIcon(n) ? iconHalf(k) + 2 : n.r * shapeScale;
      const rr = Math.max(n.r * shapeScale, drawn) + 6 / k;
      if (d < rr && (!best || d < best.d)) best = { id: n.id, d };
    }
    if (best) return { id: best.id, kind: "node" };
    // edges: sample bezier
    let be: { e: GEdge; d: number } | null = null;
    for (const e of propsRef.current.projection.edges) {
      const A = anim.current.get(e.from), B = anim.current.get(e.to);
      if (!A || !B) continue;
      const mx = (A.x + B.x) / 2;
      for (let i = 1; i < 20; i++) {
        const u = i / 20;
        const x = (1 - u) ** 3 * A.x + 3 * (1 - u) ** 2 * u * mx + 3 * (1 - u) * u * u * mx + u ** 3 * B.x;
        const y = (1 - u) ** 3 * A.y + 3 * (1 - u) ** 2 * u * A.y + 3 * (1 - u) * u * u * B.y + u ** 3 * B.y;
        const d = Math.hypot(x - wx, y - wy);
        if (d < 5 / k && (!be || d < be.d)) be = { e, d };
      }
    }
    return be ? { id: be.e.id, kind: "edge" } : null;
  };

  const pick = (e: React.MouseEvent) => {
    const h = hit(e.clientX, e.clientY), r = ref.current!.getBoundingClientRect();
    setTip(null);
    onSelect(h?.id ?? null, h?.kind ?? null, { x: e.clientX - r.left, y: e.clientY - r.top });
  };

  return (
    <>
      <canvas
        onContextMenu={(e) => { e.preventDefault(); pick(e); }}
        ref={ref}
        className={dragging ? "dragging" : ""}
        role="img"
        aria-label={`Activity graph with ${projection.nodes.length} nodes and ${projection.edges.length} relations. Use the Files, Network and Inspector views for an accessible list.`}
        onWheel={(e) => {
          const c = ref.current!.getBoundingClientRect();
          const mx = e.clientX - c.left, my = e.clientY - c.top;
          const f = Math.exp(-e.deltaY * 0.0012);
          const cm = cam.current;
          const nk = Math.min(3, Math.max(0.15, cm.k * f));
          cm.x = mx - ((mx - cm.x) / cm.k) * nk;
          cm.y = my - ((my - cm.y) / cm.k) * nk;
          cm.k = nk; cm.userMoved = true;
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          drag.current = { x: e.clientX, y: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
          try { (e.target as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) { drag.current.moved = true; setDragging(true); }
            if (drag.current.moved) { cam.current.x = drag.current.cx + dx; cam.current.y = drag.current.cy + dy; cam.current.userMoved = true; }
            return;
          }
          const h = hit(e.clientX, e.clientY);
          hover.current = h ? h.id : null;
          if (h && ref.current) {
            const n = propsRef.current.projection.nodes.find((x) => x.id === h.id);
            const ed = propsRef.current.projection.edges.find((x) => x.id === h.id);
            const r = ref.current.getBoundingClientRect();
            const rawX = e.clientX - r.left + 14;
            const rawY = e.clientY - r.top + 14;
            const tx = Math.max(8, Math.min(rawX, Math.max(8, r.width - 260)));
            const ty = Math.max(8, Math.min(rawY, Math.max(8, r.height - 64)));
            setTip({
              x: tx,
              y: ty,
              text: n ? n.label : ed ? `${ed.verb} ×${ed.count}` : "",
              sub: n ? `${n.meta.about ? (n.meta.owner ? n.meta.owner + ": " : "") + n.meta.about + " · " : ""}${n.type}${n.sublabel ? " · " + n.sublabel : ""} · ${n.count} events` : ed ? `${ed.confidence} · ${ed.classification}` : "",
            });
          } else setTip(null);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null; setDragging(false);
          if (d && !d.moved && e.button === 0) pick(e);
        }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
        onPointerLeave={() => { hover.current = null; setTip(null); }}
        onDoubleClick={(e) => { const h = hit(e.clientX, e.clientY); if (h && (h.id.startsWith("dir:") || h.id.startsWith("procs:") || h.id.startsWith("results:"))) onExpand?.(h.id); }}
      />
      {tip && (
        <div style={{ position: "absolute", left: tip.x, top: tip.y, zIndex: 5, pointerEvents: "none", background: "var(--surface-2)", border: "1px solid var(--line-2)", padding: "6px 9px", maxWidth: 360 }}>
          <div style={{ fontWeight: 600, fontSize: 12 }}>{tip.text}</div>
          <div className="mono muted" style={{ fontSize: 10.5 }}>{tip.sub}</div>
        </div>
      )}
    </>
  );
}

