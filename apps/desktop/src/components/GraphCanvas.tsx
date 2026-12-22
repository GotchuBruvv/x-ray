import { drawBot } from "./BotPicture";
import { useEffect, useRef, useState, useCallback } from "react";
import { providerLabel, type Projection, type LaidNode, type GEdge } from "@xray/graph";
import { nodeColor, withAlpha } from "../lib/colors";
import { fitCamera } from "../lib/playback";
import { nodeIcon } from "../lib/iconKey";
import { iconBitmap, onIconsChanged } from "../lib/icons";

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

const iconHalf = (k: number) => Math.min(15, Math.max(12, 8.5 / k));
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
  const sizeRef = useRef({ width: 0, height: 0 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; text: string; sub: string } | null>(null);
  const propsRef = useRef({ projection, pulses, selected, conflictFiles, reducedMotion, now });
  propsRef.current = { projection, pulses, selected, conflictFiles, reducedMotion, now };

  // Cached lookup maps rebuilt only when projection changes (not on every animation frame).
  const cacheRef = useRef<{
    proj: Projection | null;
    byId: Map<string, LaidNode>;
    edgeById: Map<string, GEdge>;
    focusKey: string;
    neighbors: Set<string>;
    light: boolean;
  }>({ proj: null, byId: new Map(), edgeById: new Map(), focusKey: "", neighbors: new Set(), light: false });

  const wakeRef = useRef<() => void>(() => {});
  const wake = useCallback(() => wakeRef.current(), []);

  const fit = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const { width, height } = sizeRef.current.width ? sizeRef.current : c.getBoundingClientRect();
    sizeRef.current = { width, height };
    const next = fitCamera(propsRef.current.projection.nodes, width, height);
    if (!next) return;
    cam.current = { ...next, userMoved: false };
    wake();
  }, [wake]);

  useEffect(() => { fit(); }, [fitSignal, fit]);

  useEffect(() => {
    const c = ref.current;
    const target = focusOn && propsRef.current.projection.nodes.find((n) => n.id === focusOn.id);
    if (!c || !target) return;
    const { width, height } = sizeRef.current.width ? sizeRef.current : c.getBoundingClientRect();
    sizeRef.current = { width, height };
    const k = 1.35;
    cam.current = { k, x: width * 0.45 - target.x * k, y: height / 2 - target.y * k, userMoved: true };
    wake();
  }, [focusOn, wake]);

  // Keep canvas size cached and react to theme/icon changes without polling layout every frame.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const measure = () => {
      const r = c.getBoundingClientRect();
      sizeRef.current = { width: r.width, height: r.height };
      if (!cam.current.userMoved) fit();
      wake();
    };
    measure();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(measure, 40);
    });
    ro.observe(c);
    const mo = new MutationObserver(() => { cacheRef.current.light = document.documentElement.dataset.theme === "light"; wake(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-contrast"] });
    const offIcons = onIconsChanged(() => wake());
    cacheRef.current.light = document.documentElement.dataset.theme === "light";
    return () => { clearTimeout(timer); ro.disconnect(); mo.disconnect(); offIcons(); };
  }, [fit, wake]);

  // Update animation targets when projection changes.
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
    wake();
  }, [projection, reducedMotion, fit, wake]);

  useEffect(() => { wake(); }, [pulses, selected, conflictFiles, reducedMotion, now, wake]);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0, bob = 0, seenNow = 0, movedAt = 0;
    let alive = true;

    let last = 0;
    const draw = (at: number) => {
      raf = 0;
      if (!alive) return;
      if (at - last < 30) { raf = requestAnimationFrame(draw); return; } // about 30 frames a second are enough here
      last = at;
      const { projection: p, pulses: ps, selected: sel, conflictFiles: cf, reducedMotion: rm, now: tNow } = propsRef.current;
      if (tNow !== seenNow) { seenNow = tNow; movedAt = Date.now(); }
      const running = !rm && !document.hidden && Date.now() - movedAt < 10_000; // a paused replay stands still
      const cache = cacheRef.current;
      if (cache.proj !== p) {
        cache.proj = p;
        cache.byId = new Map(p.nodes.map((n) => [n.id, n]));
        cache.edgeById = new Map(p.edges.map((e) => [e.id, e]));
        cache.focusKey = "";
      }
      const { byId, edgeById, light } = cache;
      const focus = sel ?? hover.current;
      const focusKey = `${focus ?? ""}|${p.edges.length}`;
      if (cache.focusKey !== focusKey) {
        cache.focusKey = focusKey;
        const neighbors = new Set<string>();
        if (focus) {
          neighbors.add(focus);
          for (const e of p.edges) {
            if (e.from === focus || e.to === focus || e.id === focus) {
              neighbors.add(e.from);
              neighbors.add(e.to);
            }
          }
        }
        cache.neighbors = neighbors;
      }
      const neighbors = cache.neighbors;

      const labelPrimary = light ? "#050505" : "#F2F2EE";
      const labelNode = light ? "#050505" : "#C9C9C5";
      const labelSub = light ? "#32322F" : "#9B9B96";
      const labelFaint = light ? "#575752" : "#7D7D78";
      const selStroke = light ? "#050505" : "#F2F2EE";
      const dotStroke = light ? "#F2F2EE" : "#050505";
      const labelErr = light ? "#B3261E" : "#FF9A8B";

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { width, height } = sizeRef.current;
      if (width <= 0 || height <= 0) return;
      const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
      if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const { x: cx, y: cy, k } = cam.current;
      ctx.translate(cx, cy);
      ctx.scale(k, k);

      // Visible world-space bounds for viewport culling (wide horizontal margin so long labels never pop out at high zoom).
      const padX = Math.max(460, 260 / Math.max(k, 0.2));
      const padY = Math.max(120, 120 / Math.max(k, 0.2));
      const minX = -cx / k - padX;
      const maxX = (width - cx) / k + padX;
      const minY = -cy / k - padY;
      const maxY = (height - cy) / k + padY;

      const ICON_HALF = iconHalf(k);
      ctx.imageSmoothingQuality = k < 0.65 ? "low" : "medium";

      const m = anim.current;
      const lerp = rm ? 1 : 0.18;
      let moving = false, working = false;
      for (const a of m.values()) {
        const dx = a.tx - a.x, dy = a.ty - a.y;
        if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
          a.x += dx * lerp;
          a.y += dy * lerp;
          moving = true;
        } else {
          a.x = a.tx;
          a.y = a.ty;
        }
        if (a.a < 1) {
          a.a = Math.min(1, a.a + (rm ? 1 : 0.08));
          if (a.a < 1) moving = true;
        }
      }

      const wall = performance.now();
      let livePulse = false;

      // Edges (viewport-culled)
      for (const e of p.edges) {
        const A = m.get(e.from), B = m.get(e.to);
        const fn = byId.get(e.from);
        if (!A || !B || !fn) continue;
        if (Math.max(A.x, B.x) < minX || Math.min(A.x, B.x) > maxX || Math.max(A.y, B.y) < minY || Math.min(A.y, B.y) > maxY) continue;
        const focusedEdge = !focus || e.id === focus || e.from === focus || e.to === focus;
        const col = fn.type === "agent" ? nodeColor(fn) : "#9B9B96";
        const dim = focusedEdge ? 1 : 0.08;
        const recent = e.lastAt > tNow ? 0 : Math.min(1, Math.max(0, 1 - (tNow - e.lastAt) / 15000));
        const alpha = Math.min(A.a, B.a) * dim * ((light ? 0.5 : 0.22) + 0.5 * recent + (e.id === sel ? 0.4 : 0));
        const mx = (A.x + B.x) / 2;
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.bezierCurveTo(mx, A.y, mx, B.y, B.x, B.y);
        ctx.setLineDash(VERB_DASH[e.confidence] ?? []);
        ctx.strokeStyle = e.lastStatus === "error" ? withAlpha("#FF6B57", alpha + 0.2) : withAlpha(col, alpha);
        ctx.lineWidth = Math.min(3.2, 0.8 + Math.log2(1 + e.count) * 0.55) / Math.sqrt(k);
        ctx.stroke();
        ctx.setLineDash([]);
        if (focus && focusedEdge && k > 0.55) {
          ctx.font = `600 ${9 / Math.sqrt(k)}px Geist Mono Variable, Consolas, monospace`;
          ctx.fillStyle = withAlpha(col, 0.85);
          const label = `${e.verb}${e.count > 1 ? " ×" + e.count : ""}`;
          ctx.fillText(label, mx - ctx.measureText(label).width / 2, (A.y + B.y) / 2 - 4);
        }
      }

      // Pulses (only active while < 900ms old)
      if (!rm && ps.length > 0) {
        for (const pu of ps) {
          const age = (wall - pu.born) / 900;
          if (age < 0 || age > 1) continue;
          livePulse = true;
          const e = edgeById.get(p.lineOf?.get(pu.edgeId) ?? pu.edgeId);
          if (!e) continue;
          const A = m.get(e.from), B = m.get(e.to);
          const fn = byId.get(e.from);
          if (!A || !B || !fn) continue;
          const t = 1 - Math.pow(1 - age, 3);
          const mx = (A.x + B.x) / 2;
          const bx = (u: number) => (1 - u) ** 3 * A.x + 3 * (1 - u) ** 2 * u * mx + 3 * (1 - u) * u * u * mx + u ** 3 * B.x;
          const by = (u: number) => (1 - u) ** 3 * A.y + 3 * (1 - u) ** 2 * u * A.y + 3 * (1 - u) * u * u * B.y + u ** 3 * B.y;
          const col = pu.kind === "error" ? "#FF6B57" : nodeColor(fn);
          for (let j = 0; j < 4; j++) {
            const u = Math.max(0, t - j * 0.03);
            ctx.beginPath();
            ctx.arc(bx(u), by(u), (3.0 - j * 0.55) / Math.sqrt(k), 0, Math.PI * 2);
            ctx.fillStyle = withAlpha(col, (1 - age) * (1 - j / 4));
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

      // Nodes (viewport-culled)
      for (const n of p.nodes) {
        const a = m.get(n.id);
        if (!a) continue;
        if (a.x < minX || a.x > maxX || a.y < minY || a.y > maxY) continue;
        const col = nodeColor(n);
        const dim = focus && !neighbors.has(n.id) ? 0.18 : 1;
        const alpha = a.a * dim;
        const recent = n.lastAt > tNow ? 0 : Math.min(1, Math.max(0, 1 - (tNow - n.lastAt) / 8000));
        const isAgent = n.type === "agent" || n.type === "unattributed";
        if (isAgent) {
          const live = n.status === "running" && recent > 0;
          const h = n.r * 0.94;
          ctx.beginPath(); ctx.rect(a.x - h, a.y - h, h * 2, h * 2);
          ctx.fillStyle = withAlpha("#0B0B0B", alpha);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = withAlpha(col, alpha);
          if (n.type === "unattributed") ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          if (live && !rm) {
            // a still ring: a moving one would redraw the whole map as long as an agent runs
            const ph = 0.35, o = h + 5; ctx.beginPath(); ctx.rect(a.x - o, a.y - o, o * 2, o * 2);
            ctx.strokeStyle = withAlpha(col, (1 - ph) * 0.5 * alpha); ctx.lineWidth = 1.2; ctx.stroke();
          }
          const logo = iconBitmap(nodeIcon(n));
          if (n.look) {
            const busy = running && n.status === "running" && n.lastAt <= tNow && tNow - n.lastAt < 60_000;
            working ||= busy;
            ctx.globalAlpha = alpha;
            drawBot(ctx, n.look, logo, a.x - h * 0.89, a.y - h * 0.89, h * 1.78, busy && (wall / 360 + n.look.phase * 2) % 2 >= 1);
            ctx.globalAlpha = 1;
          } else if (logo) {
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
            const o = ICON_HALF + 3 + 5 * recent; ctx.beginPath(); ctx.rect(a.x - o, a.y - o, o * 2, o * 2);
            ctx.strokeStyle = withAlpha(col, 0.7 * recent * alpha); ctx.lineWidth = 1; ctx.stroke();
          }
          const icon = iconBitmap(nodeIcon(n));
          const s = icon ? ICON_HALF : n.r;
          if (icon) {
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
            ctx.fillStyle = withAlpha("#FFB84D", alpha); ctx.font = "700 10px Geist Variable, sans-serif"; ctx.fillText("!", a.x + s + 3, a.y - s - 1);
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

      // Only continue scheduling frames while something is animating.
      window.clearTimeout(bob);
      if (moving || livePulse) raf = requestAnimationFrame(draw);
      else if (working) bob = window.setTimeout(() => wakeRef.current(), 180);
    };

    wakeRef.current = () => {
      if (alive && !raf) raf = requestAnimationFrame(draw);
    };
    const shown = () => wakeRef.current();
    document.addEventListener("visibilitychange", shown);
    wakeRef.current();
    return () => { document.removeEventListener("visibilitychange", shown); alive = false; window.clearTimeout(bob); if (raf) cancelAnimationFrame(raf); };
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
    let be: { e: GEdge; d: number } | null = null;
    for (const e of propsRef.current.projection.edges) {
      const A = anim.current.get(e.from), B = anim.current.get(e.to);
      if (!A || !B) continue;
      const mx = (A.x + B.x) / 2;
      for (let i = 1; i < 16; i++) {
        const u = i / 16;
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
    wake();
  };

  return (
    <>
      <canvas
        onContextMenu={(e) => { e.preventDefault(); pick(e); }}
        ref={ref}
        className={dragging ? "dragging" : ""}
        role="img"
        aria-label={`Activity graph with ${projection.nodes.length} nodes and ${projection.edges.length} relations. The Details panel beside it has the same activity as a list.`}
        onWheel={(e) => {
          const c = ref.current!.getBoundingClientRect();
          const mx = e.clientX - c.left, my = e.clientY - c.top;
          const f = Math.exp(-e.deltaY * 0.0012);
          const cm = cam.current;
          const nk = Math.min(3, Math.max(0.15, cm.k * f));
          cm.x = mx - ((mx - cm.x) / cm.k) * nk;
          cm.y = my - ((my - cm.y) / cm.k) * nk;
          cm.k = nk; cm.userMoved = true;
          wake();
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
            if (drag.current.moved) { cam.current.x = drag.current.cx + dx; cam.current.y = drag.current.cy + dy; cam.current.userMoved = true; wake(); }
            return;
          }
          const h = hit(e.clientX, e.clientY);
          const nextHover = h ? h.id : null;
          if (hover.current !== nextHover) { hover.current = nextHover; wake(); }
          if (h && ref.current) {
            const n = cacheRef.current.byId.get(h.id);
            const ed = cacheRef.current.edgeById.get(h.id);
            const r = ref.current.getBoundingClientRect();
            const rawX = e.clientX - r.left + 14;
            const rawY = e.clientY - r.top + 14;
            const tx = Math.max(8, Math.min(rawX, Math.max(8, r.width - 260)));
            const ty = Math.max(8, Math.min(rawY, Math.max(8, r.height - 64)));
            setTip({
              x: tx,
              y: ty,
              text: n ? n.label : ed ? `${ed.verb} ×${ed.count}` : "",
              sub: n ? `${n.meta.about ? (n.meta.owner ? n.meta.owner + ": " : "") + n.meta.about + " · " : ""}${n.look ? "bot" : n.type}${n.look && n.provider ? " · " + providerLabel(n.provider) : n.sublabel ? " · " + n.sublabel : ""} · ${n.count} events` : ed ? `${ed.confidence} · ${ed.classification}` : "",
            });
          } else setTip(null);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null; setDragging(false);
          if (d && !d.moved && e.button === 0) pick(e);
        }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
        onPointerLeave={() => { hover.current = null; setTip(null); wake(); }}
        onDoubleClick={(e) => { const h = hit(e.clientX, e.clientY); if (h && (/^(dir|procs|results|many):/.test(h.id))) onExpand?.(h.id); }}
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
