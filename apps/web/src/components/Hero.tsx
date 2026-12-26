import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { fit, paint, type SceneId } from '../lib/scenes';
import { Wordmark } from './marks';

const VIEWS: { id: SceneId; word: string; text: string }[] = [
  { id: 'agent', word: 'agent', text: 'Claude Code, Codex and Antigravity work off one list of tasks, side by side.' },
  { id: 'bot', word: 'bot', text: 'A team of bots with their own names, models and memory. One prompt creates it.' },
  { id: 'graph', word: 'graph', text: 'The files, programs and websites your agents touch, drawn live.' },
  { id: 'ide', word: 'IDE', text: 'Read the code while it changes, in colour, with tabs and the state in Git.' },
  { id: 'modal', word: 'modal', text: 'Speak, type, or add pictures and files.' },
  { id: 'account', word: 'account', text: 'Each project works with its own accounts and browser profile.' },
  { id: 'project', word: 'project', text: 'Several projects build at the same time.' },
];
/** One clock for everything here: the beam crosses in SWEEP, and word, picture and letters change exactly where it is. */
const STEP = 4.2, SWEEP = 1.1, BAND = 0.07;
const smooth = (k: number) => k * k * (3 - 2 * k);

export function Hero() {
  const reduced = useReducedMotion();
  const root = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), mark = useRef<SVGSVGElement>(null), beam = useRef<HTMLDivElement>(null);
  const oldWord = useRef<HTMLSpanElement>(null), newWord = useRef<HTMLSpanElement>(null), steps = useRef<HTMLOListElement>(null);
  const [view, setView] = useState({ now: 0, before: 0 }), [playing, setPlaying] = useState(true);
  const clock = useRef({ passed: SWEEP, now: 0, before: 0, until: SWEEP }); // the first word is there at once

  const go = useCallback((to: number) => {
    const c = clock.current;
    c.before = c.now; c.now = to; c.passed = 0;
    flushSync(() => setView({ now: to, before: c.before }));
  }, []);

  useEffect(() => {
    const el = root.current!, cv = canvas.current!, g = cv.getContext('2d')!;
    let raf = 0, last = 0, visible = true;
    const draw = () => {
      const { passed, now, before } = clock.current, sweep = reduced ? 1 : Math.min(1, passed / SWEEP), hero = el.getBoundingClientRect(), band = hero.width * BAND;
      const left = sweep < 1 ? smooth(sweep) * (hero.width + 2 * band) - 2 * band : hero.width + 10, middle = left + band;
      beam.current!.style.transform = `translateX(${left}px)`;
      const w = newWord.current!.getBoundingClientRect(), cut = middle - (w.left - hero.left);
      newWord.current!.style.clipPath = sweep < 1 ? `inset(-10% calc(100% - ${cut}px) -10% -5%)` : 'none';
      oldWord.current!.style.clipPath = `inset(-10% -100% -10% ${sweep < 1 ? cut : 9999}px)`;
      const c = cv.getBoundingClientRect(), at = fit(cv), cell = c.width / at.w, x = Math.round((middle - (c.left - hero.left)) / cell), half = Math.round(band / cell);
      const t = reduced ? 3 : passed;
      g.clearRect(0, 0, at.w, at.h);
      const side = (from: number, to: number, scene: number, time: number) => { if (to <= from) return; g.save(); g.beginPath(); g.rect(from, 0, to - from, at.h); g.clip(); paint(g, VIEWS[scene].id, time, at); g.restore(); };
      side(0, Math.min(at.w, sweep < 1 ? x : at.w), now, t);
      if (sweep < 1) {
        side(Math.max(0, x), at.w, before, STEP + t);
        g.globalCompositeOperation = 'difference'; g.fillStyle = '#f2f2ee'; g.fillRect(x - half, 0, half * 2, at.h); g.globalCompositeOperation = 'source-over'; // a plate, seen against the light
      }
      const m = mark.current!.getBoundingClientRect(), scale = 1600 / m.width;
      mark.current!.querySelectorAll('[data-scan]').forEach((r) => { r.setAttribute('x', String((left - (m.left - hero.left)) * scale)); r.setAttribute('width', String(2 * band * scale)); });
      steps.current!.style.setProperty('--p', String(reduced ? 1 : Math.min(1, passed / STEP)));
    };
    const loop = (time: number) => {
      raf = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
      if (time - last < 30) return;
      const c = clock.current;
      if (playing || c.passed < c.until) c.passed += Math.min(0.1, (time - last) / 1000);
      last = time;
      if (playing && c.passed >= STEP) go((c.now + 1) % VIEWS.length);
      draw();
    };
    const wake = () => { if (!reduced && visible && !document.hidden && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }); io.observe(el);
    const ro = new ResizeObserver(draw); ro.observe(cv);
    document.addEventListener('visibilitychange', wake);
    draw(); void document.fonts?.ready.then(draw); wake();
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', wake); };
  }, [reduced, playing, go, reduced ? view.now : 0]);

  const now = VIEWS[view.now];
  return (
    <section className="hero dots" ref={root} id="top">
      <div className="beam" ref={beam} aria-hidden="true"><span>X-RAY</span></div>
      <div className="hero-main">
        <div className="hero-text">
          <a className="hero-dive" href="#dive"><b>OpenDive inside</b><span>The best Skydive alternative</span></a>
          <h1 className="hero-title">
            <span className="sr">Multi-{VIEWS.map((v) => v.word).join(', multi-')}. Autonomous.</span>
            <span aria-hidden="true">Multi-</span>
            <span className="swap" aria-hidden="true"><span className="outline" ref={oldWord}>{VIEWS[view.before].word}</span><span className="outline" ref={newWord}>{now.word}</span></span>
            <span aria-hidden="true">Autonomous</span>
          </h1>
          <p className="hero-lead">The state-of-the-art harness for efficient coding and automation. Your AIs build together on your computer, each project with its own accounts. No X-RAY account, no tracking.</p>
          <div className="row">
            <a className="btn solid" href="#download">Download<i aria-hidden="true">↓</i></a>
            <a className="btn" href="#new">What’s new</a>
          </div>
        </div>
        <figure className="frame hero-show">
          <canvas ref={canvas} aria-hidden="true" />
          <figcaption><b>Multi-{now.word}</b><span>{now.text}</span></figcaption>
          <div className="hero-steps">
            <ol ref={steps}>{VIEWS.map((v, i) => <li key={v.id}><button type="button" aria-current={i === view.now ? 'true' : undefined} onClick={() => { setPlaying(false); clock.current.until = STEP; go(i); }}>{v.word}</button></li>)}</ol>
            {!reduced && <button type="button" className="hero-play" onClick={() => { clock.current.until = SWEEP; setPlaying((p) => !p); }}>{playing ? 'Pause' : 'Play'}</button>}
          </div>
        </figure>
      </div>
      <Wordmark scanRef={mark} />
      <dl className="strip">
        <div><dt>Works with</dt><dd>Claude Code · Codex · Antigravity</dd></div>
        <div><dt>Runs on</dt><dd>Windows · Mac</dd></div>
        <div><dt>Price</dt><dd>Free for noncommercial use</dd></div>
      </dl>
    </section>
  );
}
