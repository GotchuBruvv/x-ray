import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { createRecorder } from '../lib/recorder';
import { Wordmark } from './marks';

/** half-width of the scan window, as a share of the hero width */
const BAND = 0.07;

export function Hero() {
  const reduced = useReducedMotion();
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const word = useRef<SVGSVGElement>(null);
  const beam = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current!, cv = canvas.current!;
    const scene = createRecorder(cv);
    let raf = 0, visible = true, last = 0, x = 0.7, tilt = 0;
    const pointer = { x: 0, y: 0, until: 0 };

    const draw = (t: number) => {
      const box = el.getBoundingClientRect(), c = cv.getBoundingClientRect();
      const held = t < pointer.until;
      const goal = reduced ? 0.7 : held ? pointer.x : 0.54 + 0.4 * Math.sin(t * 0.00032 + 0.4);
      x = reduced ? goal : x + (goal - x) * 0.09;
      tilt += ((held ? pointer.y - 0.5 : 0) - tilt) * 0.05;
      const px = x * box.width;
      beam.current!.style.transform = `translateX(${px - BAND * box.width}px)`;
      const w = word.current!.getBoundingClientRect();
      const s = 1600 / w.width, sx = (px - BAND * box.width - (w.left - box.left)) * s;
      word.current!.querySelectorAll('[data-scan]').forEach((r) => { r.setAttribute('x', String(sx)); r.setAttribute('width', String(2 * BAND * box.width * s)); });
      scene?.draw({ time: reduced ? 2 : t / 1000, scan: (px - (c.left - box.left)) / c.width, band: (BAND * box.width) / c.width, tilt });
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || t - last < 30) return; // about 30 fps: enough for a dithered image, and easy on laptops
      last = t;
      draw(t);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const b = el.getBoundingClientRect();
      pointer.x = (e.clientX - b.left) / b.width; pointer.y = (e.clientY - b.top) / b.height; pointer.until = performance.now() + 2500;
    };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const ro = new ResizeObserver(() => { scene?.resize(); if (reduced) draw(0); });
    ro.observe(cv);
    el.addEventListener('pointermove', move);
    if (reduced) draw(0); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); el.removeEventListener('pointermove', move); scene?.dispose(); };
  }, [reduced]);

  return (
    <section className="hero dots" ref={root} id="top">
      <dl className="strip">
        <div><dt>X-RAY</dt><dd>The multimodal, multi-agent, multi-bot harness for coding and automation</dd></div>
        <div><dt>Works with</dt><dd>Claude Code · Codex · Antigravity</dd></div>
        <div><dt>Runs on</dt><dd>Windows · Mac (earlier version)</dd></div>
        <div><dt>Price</dt><dd>Free for noncommercial use</dd></div>
      </dl>
      <canvas ref={canvas} className="recorder" aria-hidden="true" />
      <div className="beam" ref={beam} aria-hidden="true"><span>X-RAY</span></div>
      <h1 className="hero-title">
        <span>Every AI</span>
        <span className="outline">one goal</span>
        <span>one screen</span>
      </h1>
      <div className="card hero-card">
        <p>A team of bots on your computer. Claude Code, Codex and Antigravity build your project together, and when one runs out, the next carries on. X-RAY shows you everything they touch.</p>
        <div className="row">
          <a className="btn solid" href="#download">Download<i aria-hidden="true">↓</i></a>
          <a className="btn" href="#bots">Meet the bots</a>
        </div>
      </div>
      <Wordmark scanRef={word} />
      <div className="hero-foot"><span>Plan, build, check, hand over</span><span>Scroll ↓</span></div>
    </section>
  );
}
