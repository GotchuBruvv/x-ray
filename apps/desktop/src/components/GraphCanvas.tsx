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
  onSelect: (id: string | null, kind: "node" | "edge" | null) => void;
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
    case "process": { const s = r * 1.1; ctx.roundRect(x - s, y - s, s * 2, s * 2, 3); break; }
    case "tool": ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x + r * 1.3, y); ctx.lineTo(x, y + r * 1.3); ctx.lineTo(x - r * 1.3, y); ctx.closePath(); break;
    case "host": case "web": for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; const px = x + Math.cos(a) * r * 1.2, py = y + Math.sin(a) * r * 1.2; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); break;
    case "artifact": ctx.roundRect(x - r, y - r * 1.25, r * 2, r * 2.5, 2); break;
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
      const labelPrimary = light ? "#11141B" : "#E8EAF0";
      const labelNode = light ? "#11141B" : "#D5D9E3";
      const labelSub = light ? "#3A4050" : "#8A90A2";
      const labelFaint = light ? "#646B7D" : "#5B6173";
      const selStroke = light ? "#11141B" : "#FFFFFF";
      const dotStroke = light ? "#F6F7F9" : "#07080B";
      const labelErr = light ? "#C42343" : "#FF8DA1";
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
        const col = fn.type === "agent" ? agentColor(fn.id, fn.provider) : "#8A90A2";
        const dim = isEdgeFocused(e) ? 1 : 0.08;
        const recent = e.lastAt > tNow ? 0 : Math.min(1, Math.max(0, 1 - (tNow - e.lastAt) / 15000));
        const alpha = Math.min(A.a, B.a) * dim * ((light ? 0.5 : 0.22) + 0.5 * recent + (e.id === sel ? 0.4 : 0));
        const mx = (A.x + B.x) / 2;
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.bezierCurveTo(mx, A.y, mx, B.y, B.x, B.y);
        ctx.setLineDash(VERB_DASH[e.confidence] ?? []);
        ctx.strokeStyle = e.lastStatus === "error" ? withAlpha("#FF5C7A", alpha + 0.2) : withAlpha(col, alpha);
        ctx.lineWidth = (Math.min(3.2, 0.8 + Math.log2(1 + e.count) * 0.55)) / Math.sqrt(k);
        ctx.stroke();
        ctx.setLineDash([]);
        // edge verb label on focus
        if (focus && dim === 1 && k > 0.55) {
          ctx.font = `600 ${9 / Math.sqrt(k)}px JetBrains Mono, Consolas, monospace`;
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
          const col = pu.kind === "error" ? "#FF5C7A" : agentColor(fn.id, fn.provider);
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
          const g = ctx.createRadialGradient(a.x, a.y, n.r * 0.4, a.x, a.y, n.r * (live ? 2.6 : 1.8));
          g.addColorStop(0, withAlpha(col, 0.28 * alpha));
          g.addColorStop(1, withAlpha(col, 0));
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(a.x, a.y, n.r * 2.6, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(a.x, a.y, n.r, 0, Math.PI * 2);
          ctx.fillStyle = withAlpha("#0D0F14", alpha);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = withAlpha(col, alpha);
          if (n.type === "unattributed") ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          if (live && !rm) {
            const ph = (wall % 1600) / 1600;
            ctx.beginPath(); ctx.arc(a.x, a.y, n.r + 4 + ph * 10, 0, Math.PI * 2);
            ctx.strokeStyle = withAlpha(col, (1 - ph) * 0.5 * alpha); ctx.lineWidth = 1.2; ctx.stroke();
          }
          const logo = iconBitmap(nodeIcon(n));
          if (logo) {
            ctx.globalAlpha = alpha;
            ctx.drawImage(logo, a.x - n.r * 0.58, a.y - n.r * 0.58, n.r * 1.16, n.r * 1.16);
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = withAlpha(col, alpha);
            ctx.font = "700 13px Inter, Segoe UI, sans-serif";
            ctx.fillText("?", a.x - ctx.measureText("?").width / 2, a.y + 5);
          }
          ctx.font = "600 12.5px Inter, Segoe UI, sans-serif";
          ctx.fillStyle = withAlpha(labelPrimary, alpha);
          ctx.fillText(n.label, a.x - n.r - 8 - ctx.measureText(n.label).width, a.y - 2);
          ctx.font = "500 10.5px JetBrains Mono, Consolas, monospace";
          ctx.fillStyle = withAlpha(labelSub, alpha);
          const sub = n.sublabel ?? (n.model ? n.model : "model unknown");
          ctx.fillText(sub, a.x - n.r - 8 - ctx.measureText(sub).width, a.y + 12);
        } else {
          if (recent > 0.05 && !rm) {
            ctx.beginPath(); ctx.arc(a.x, a.y, n.r + 6 * recent + 2, 0, Math.PI * 2);
            ctx.fillStyle = withAlpha(col, 0.18 * recent * alpha); ctx.fill();
          }
          const icon = iconBitmap(nodeIcon(n));
          const s = icon ? ICON_HALF : n.r;
          if (icon) {
            // opaque tile hides edges behind the icon; outlined for failures and selection
            ctx.beginPath(); ctx.roundRect(a.x - s - 2, a.y - s - 2, s * 2 + 4, s * 2 + 4, 5);
            ctx.fillStyle = withAlpha("#0D0F14", alpha); ctx.fill();
            if (n.id === sel || n.status === "error") { ctx.lineWidth = n.id === sel ? 2 : 1.4; ctx.strokeStyle = withAlpha(n.id === sel ? selStroke : col, alpha); ctx.stroke(); }
            ctx.globalAlpha = alpha; ctx.drawImage(icon, a.x - s, a.y - s, s * 2, s * 2); ctx.globalAlpha = 1;
          } else {
            drawShape(ctx, n, a.x, a.y, n.r);
            ctx.fillStyle = withAlpha("#0D0F14", alpha); ctx.fill();
            ctx.lineWidth = n.id === sel ? 2.2 : 1.3; ctx.strokeStyle = withAlpha(n.id === sel ? selStroke : col, alpha); ctx.stroke();
          }
          if (n.type === "file" && Number(n.meta.writes ?? 0) > 0) {
            ctx.beginPath(); ctx.arc(a.x + s, a.y + s, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = withAlpha("#F5A35C", alpha); ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = withAlpha(dotStroke, alpha); ctx.stroke();
          }
          if (cf.has(n.id)) {
            ctx.beginPath(); ctx.arc(a.x, a.y, s + 6, 0, Math.PI * 2);
            ctx.setLineDash([3, 3]); ctx.strokeStyle = withAlpha("#FFC857", alpha); ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = withAlpha("#FFC857", alpha); ctx.font = "700 10px Inter, sans-serif"; ctx.fillText("⚠", a.x + s + 2, a.y - s - 1);
          }
          if (k > 0.42 || neighbors.has(n.id)) {
            ctx.font = `${n.type === "directory" ? 600 : 500} 11.5px Inter, Segoe UI, sans-serif`;
            ctx.fillStyle = withAlpha(n.status === "error" ? labelErr : labelNode, alpha * (n.type === "file" ? 0.92 : 1));
            const lab = n.type === "directory" ? `${n.label}  ${n.children}` : n.label;
            ctx.fillText(lab.length > 34 ? lab.slice(0, 32) + "…" : lab, a.x + s + 9, a.y + 4);
            if (n.sublabel && k > 0.9 && n.type !== "directory") {
              ctx.font = "500 9.5px JetBrains Mono, Consolas, monospace";
              ctx.fillStyle = withAlpha(labelFaint, alpha);
              ctx.fillText(n.sublabel.length > 40 ? "…" + n.sublabel.slice(-38) : n.sublabel, a.x + s + 9, a.y + 15);
            }
            // zoomed in: say what this destination or page is
            const about = n.type === "host" || n.type === "web" ? String(n.meta.about ?? "") : "";
            if (about && k > ABOUT_ZOOM) {
              const text = n.meta.owner ? `${n.meta.owner}: ${about}` : about;
              ctx.font = "500 9.5px Inter, Segoe UI, sans-serif";
              ctx.fillStyle = withAlpha("#A9B0C2", alpha);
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

  return (
    <>
      <canvas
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
          if (d && !d.moved && e.button === 0) { const h = hit(e.clientX, e.clientY); onSelect(h?.id ?? null, h?.kind ?? null); }
        }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
        onPointerLeave={() => { hover.current = null; setTip(null); }}
        onDoubleClick={(e) => { const h = hit(e.clientX, e.clientY); if (h && (h.id.startsWith("dir:") || h.id.startsWith("procs:") || h.id.startsWith("results:"))) onExpand?.(h.id); }}
      />
      {tip && (
        <div style={{ position: "absolute", left: tip.x, top: tip.y, zIndex: 5, pointerEvents: "none", background: "var(--surface-2)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "6px 9px", boxShadow: "0 8px 30px rgba(0,0,0,.4)", maxWidth: 360 }}>
          <div style={{ fontWeight: 600, fontSize: 12 }}>{tip.text}</div>
          <div className="mono muted" style={{ fontSize: 10.5 }}>{tip.sub}</div>
        </div>
      )}
    </>
  );
}

