import { drawBot } from "./BotPicture";
import { useEffect, useRef, useState } from "react";
import type { Lane } from "@xray/graph";
import { agentColor, withAlpha } from "../lib/colors";
import { iconBitmap, onIconsChanged } from "../lib/icons";
import { scrubTimeFromX, segmentTolerance } from "../lib/playback";
import { ResizeHandle } from "./ResizeHandle";

export const SPEEDS = [1, 2, 3, 4, 5, 10, 20];

interface Props {
  lanes: Lane[];
  start: number;
  end: number;
  playhead: number;
  live: boolean;
  playing: boolean;
  speed: number;
  canLive: boolean;
  onSeek: (t: number) => void;
  onPlay: () => void;
  onSpeed: (s: number) => void;
  onJumpLive: () => void;
  onStep: (dir: -1 | 1) => void;
  onSelectEvent: (eventId: string) => void;
  gaps: { at: number; dur: number }[];
  panelHeight?: number;
  onResizeHeight?: (h: number) => void;
}

const fmt = (t: number) => {
  if (!t) return "--:--:--.---";
  const d = new Date(t);
  return d.toLocaleTimeString([], { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
};

const KIND_COLOR = (kind: string, status: string, base: string) =>
  status === "error" ? "#FF6B57" : kind.startsWith("file.write") || kind === "file.create" || kind === "file.delete" || kind === "file.rename" ? base : kind.startsWith("network") ? withAlpha(base, 0.6) : kind.startsWith("tool") || kind.startsWith("process") ? withAlpha(base, 0.75) : withAlpha(base, 0.42);

export function Timeline(p: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const LANE_H = 22, LABEL_W = 168, PAD_R = 14, TOP = 18;
  const height = TOP + Math.max(1, p.lanes.length) * LANE_H + 8;
  const pr = useRef(p);
  pr.current = p;
  const [drawTick, setDrawTick] = useState(0);

  useEffect(() => onIconsChanged(() => setDrawTick((t) => t + 1)), []);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ro = new ResizeObserver(() => setDrawTick((t) => t + 1));
    ro.observe(c);
    const mo = new MutationObserver(() => setDrawTick((t) => t + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-contrast"] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);

  // Everything except the playhead is drawn once per change, as a "played" and a "not yet replayed" layer.
  const layers = useRef<{ played: HTMLCanvasElement; future: HTMLCanvasElement } | null>(null);
  const layerKey = useRef<unknown[]>([]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const screen = c.getContext("2d");
    if (!screen) return;
    const dpr = window.devicePixelRatio || 1;
    const { width } = c.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const light = document.documentElement.dataset.theme === "light";
    const highContrast = document.documentElement.dataset.contrast === "high";
    const tickLine = light ? (highContrast ? "rgba(5,5,5,0.22)" : "rgba(5,5,5,0.08)") : (highContrast ? "rgba(242,242,238,0.22)" : "rgba(242,242,238,0.05)");
    const tickText = light ? (highContrast ? "#050505" : "#575752") : (highContrast ? "#CFCFCA" : "#7D7D78");
    const laneStripe = light ? "rgba(5,5,5,0.025)" : "rgba(242,242,238,0.012)";
    const laneText = light ? "#050505" : "#C9C9C5";
    const rail = light ? (highContrast ? "rgba(5,5,5,0.28)" : "rgba(5,5,5,0.10)") : (highContrast ? "rgba(242,242,238,0.24)" : "rgba(242,242,238,0.06)");
    const ghost = light ? "rgba(5,5,5,0.10)" : "rgba(242,242,238,0.06)";
    const liveHead = light ? "#050505" : "#F2F2EE";
    const head = light ? "#050505" : "#F2F2EE";
    const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const { lanes, start, end, playhead, gaps } = p;
    const span = Math.max(1, end - start);
    const W = Math.max(1, width - LABEL_W - PAD_R);
    const X = (t: number) => LABEL_W + ((t - start) / span) * W;
    const paint = (future: boolean) => {
    const layer = document.createElement("canvas");
    layer.width = pw; layer.height = ph;
    const ctx = layer.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // ticks
    ctx.font = "500 9.5px Geist Mono Variable, Consolas, monospace";
    const step = [1e3, 5e3, 1e4, 3e4, 6e4, 3e5, 6e5, 1.8e6, 3.6e6, 2.16e7].find((s) => span / s < 10) ?? 8.64e7;
    for (let t = Math.ceil(start / step) * step; t <= end; t += step) {
      const x = X(t);
      ctx.fillStyle = tickLine; ctx.fillRect(x, TOP - 4, 1, height);
      ctx.fillStyle = tickText; ctx.fillText(new Date(t).toLocaleTimeString([], { hour12: false }), x + 3, 11);
    }
    // gaps
    for (const g of gaps) {
      const x0 = X(g.at - g.dur), x1 = Math.max(x0 + 3, X(g.at));
      ctx.fillStyle = "rgba(255,184,77,0.10)"; ctx.fillRect(x0, TOP - 4, x1 - x0, height);
      ctx.fillStyle = "rgba(255,184,77,0.7)"; ctx.fillRect(x0, TOP - 4, 1, height);
    }
    lanes.forEach((l, i) => {
      const y = TOP + i * LANE_H;
      const base = l.id === "__gaps" ? "#FFB84D" : l.look?.color ?? agentColor(l.id, l.provider);
      ctx.fillStyle = i % 2 ? laneStripe : "transparent";
      ctx.fillRect(0, y, width, LANE_H);
      ctx.fillStyle = base; ctx.beginPath(); ctx.rect(5, y + 5, 3, LANE_H - 10); ctx.fill();
      const logo = l.provider && l.provider !== "unknown" ? iconBitmap(`brand/${l.provider}`) : undefined;
      if (l.look) drawBot(ctx, l.look, logo, 9, y + 2, 18);
      else if (logo) {
        if (light) { ctx.fillStyle = "#0B0B0B"; ctx.beginPath(); ctx.rect(10.5, y + 3.5, 15, 15); ctx.fill(); }
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(logo, 12, y + 5, 12, 12);
      }
      ctx.font = "550 11.5px Geist Variable, Segoe UI, sans-serif"; ctx.fillStyle = laneText;
      const label = l.label.length > 22 ? l.label.slice(0, 21) + "…" : l.label;
      ctx.fillText(label, 28, y + 15);
      ctx.fillStyle = rail; ctx.fillRect(LABEL_W, y + LANE_H / 2, W, 1);
      const drawn = new Set<string>();
      for (const s of l.segments) {
        const x = X(s.start), w = Math.max(2, X(s.end) - x);
        const fill = future ? ghost : KIND_COLOR(s.kind, s.status, base);
        // marks of one colour that land on the same half pixel look identical: draw one
        const spot = `${Math.round(x * 2)}|${Math.round(w * 2)}|${fill}`;
        if (drawn.has(spot)) continue;
        drawn.add(spot);
        ctx.fillStyle = fill;
        ctx.beginPath(); ctx.rect(x, y + 5, w, LANE_H - 10); ctx.fill();
      }
    });
    return layer;
    };
    const key = [lanes, start, end, pw, ph, light, highContrast, drawTick, gaps.length];
    if (!layers.current || key.some((v, i) => v !== layerKey.current[i])) { layers.current = { played: paint(false), future: paint(true) }; layerKey.current = key; }
    const px = X(playhead);
    const cut = p.live ? pw : Math.min(pw, Math.round((px + 1) * dpr));
    screen.setTransform(1, 0, 0, 1, 0, 0);
    screen.clearRect(0, 0, pw, ph);
    if (cut > 0) screen.drawImage(layers.current.played, 0, 0, cut, ph, 0, 0, cut, ph);
    if (cut < pw) screen.drawImage(layers.current.future, cut, 0, pw - cut, ph, cut, 0, pw - cut, ph);
    screen.setTransform(dpr, 0, 0, dpr, 0, 0);
    screen.fillStyle = p.live ? liveHead : head;
    screen.fillRect(px - 0.75, TOP - 6, 1.5, height);
    screen.beginPath(); screen.moveTo(px - 5, TOP - 10); screen.lineTo(px + 5, TOP - 10); screen.lineTo(px, TOP - 4); screen.closePath(); screen.fill();
  }, [p, height, drawTick]);

  const toTime = (clientX: number) => {
    const c = ref.current;
    if (!c) return p.start;
    const r = c.getBoundingClientRect();
    return scrubTimeFromX(clientX, r.left, r.width, LABEL_W, PAD_R, p.start, p.end);
  };
  const scrubbing = useRef<{ startX: number; moved: boolean } | null>(null);

  return (
    <div className={"timeline" + (p.onResizeHeight ? " with-resize" : "")}>
      {p.onResizeHeight && (
        <ResizeHandle
          direction="horizontal"
          label="Timeline height"
          value={p.panelHeight ?? 190}
          min={92}
          max={420}
          invert
          onChange={p.onResizeHeight}
        />
      )}
      <div className="transport" role="toolbar" aria-label="Replay controls">
        <button className="icon-btn" aria-label="Step back one event" onClick={() => p.onStep(-1)} title="Previous event (←)">
          <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 1v10M11 1L4 6l7 5z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" /></svg>
        </button>
        <button className="icon-btn play" aria-label={p.playing ? "Pause replay" : "Play replay"} onClick={p.onPlay} title="Play / pause (Space)">
          {p.playing ? <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="1" width="3" height="10" rx="1" fill="currentColor" /><rect x="7" y="1" width="3" height="10" rx="1" fill="currentColor" /></svg>
            : <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor" /></svg>}
        </button>
        <button className="icon-btn" aria-label="Step forward one event" onClick={() => p.onStep(1)} title="Next event (→)">
          <svg width="12" height="12" viewBox="0 0 12 12"><path d="M10 1v10M1 1l7 5-7 5z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" /></svg>
        </button>
        <div className="speeds" role="group" aria-label="Replay speed">
          {SPEEDS.map((s) => <button key={s} aria-pressed={p.speed === s} onClick={() => p.onSpeed(s)}>{s}x</button>)}
        </div>
        <span className="time" aria-live="off">{fmt(p.playhead)}</span>
        <span className="muted mono" style={{ fontSize: 10.5 }}>{p.end > p.start ? `span ${Math.round((p.end - p.start) / 1000)}s` : ""}</span>
        <div className="spacer" />
        {p.gaps.length > 0 && <span className="badge limited" title="Periods where capture was interrupted or events were dropped">{p.gaps.length} gap{p.gaps.length > 1 ? "s" : ""}</span>}
        {p.canLive && (
          <button className={"btn small " + (p.live ? "jump-live" : "")} onClick={p.onJumpLive} aria-pressed={p.live}>
            <span className={"dot " + (p.live ? "live" : "")} /> {p.live ? "Live" : "Jump to live"}
          </button>
        )}
      </div>
      <div className="lanes-scroll" style={p.panelHeight ? { maxHeight: p.panelHeight, height: Math.min(height, p.panelHeight) } : undefined}>
      <canvas
        ref={ref}
        className="lanes-canvas"
        style={{ height }}
        role="slider"
        aria-label="Timeline scrubber"
        aria-valuemin={p.start}
        aria-valuemax={p.end}
        aria-valuenow={p.playhead}
        aria-valuetext={fmt(p.playhead)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); p.onStep(-1); }
          else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); p.onStep(1); }
          else if (e.key === "Home") { e.preventDefault(); e.stopPropagation(); p.onSeek(p.start); }
          else if (e.key === "End") { e.preventDefault(); e.stopPropagation(); p.onSeek(p.end); }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          scrubbing.current = { startX: e.clientX, moved: false };
          try { (e.target as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
          p.onSeek(toTime(e.clientX));
        }}
        onPointerMove={(e) => {
          if (!scrubbing.current) return;
          if (Math.abs(e.clientX - scrubbing.current.startX) > 3) scrubbing.current.moved = true;
          p.onSeek(toTime(e.clientX));
        }}
        onPointerUp={(e) => {
          const s = scrubbing.current;
          scrubbing.current = null;
          if (!s || s.moved || !ref.current) return;
          // click on a segment (not lane label or end of drag) selects its event
          const r = ref.current.getBoundingClientRect();
          if (e.clientX < r.left + LABEL_W) return;
          const lane = pr.current.lanes[Math.floor((e.clientY - r.top - TOP) / LANE_H)];
          if (!lane) return;
          const t = toTime(e.clientX);
          const tol = segmentTolerance(r.width, LABEL_W, PAD_R, p.start, p.end, 4);
          const seg = lane.segments.find((sg) => t >= sg.start - tol && t <= sg.end + tol);
          if (seg) p.onSelectEvent(seg.eventId);
        }}
        onPointerCancel={() => { scrubbing.current = null; }}
      />
      </div>
    </div>
  );
}
