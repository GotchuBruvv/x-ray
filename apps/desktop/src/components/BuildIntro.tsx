import { useEffect, useRef, useState } from "react";
import { fit, paint, type SceneId } from "../lib/scenes";

const STEPS: [SceneId, string, string][] = [
  ["agent", "One list, several AIs", "You say what you want. The lead plans it, and Claude Code, Codex and Antigravity work off the same tasks at the same time."],
  ["graph", "You see every step", "Each file, program and website appears on the map while they work."],
  ["ide", "Read the code as it is written", "IDE mode shows the files in colour, with tabs and what changed in Git."],
  ["account", "The right account for each project", "Every project pushes and deploys with the accounts of its own browser profile."],
  ["project", "Several projects at once", "Start the next one while the first still builds."],
];
const STEP = 4.6, FADE = 0.35;

/** What Build does, as a short film. One clock moves the picture, the words and the bar. It stands still for people who want less motion. */
export function BuildIntro() {
  const canvas = useRef<HTMLCanvasElement>(null), bar = useRef<HTMLOListElement>(null), clock = useRef({ now: 0, passed: 0 });
  const [step, setStep] = useState(0), [playing, setPlaying] = useState(true);
  const still = document.documentElement.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const go = (to: number) => { clock.current = { now: to, passed: 0 }; setStep(to); };
  useEffect(() => {
    let raf = 0, last = performance.now();
    const draw = () => {
      const c = canvas.current; if (!c) return;
      const g = c.getContext("2d")!, at = fit(c), { now, passed } = clock.current;
      g.clearRect(0, 0, at.w, at.h); paint(g, STEPS[now][0], still ? 3 : passed, at);
      const out = still ? 1 : Math.min(1, passed / FADE, (STEP - passed) / FADE); // comes and goes in columns of pixels
      if (out < 1) for (let x = 0; x < at.w; x += 4) if (((x / 4) * 7) % 10 >= out * 10) g.clearRect(x, 0, 4, at.h);
      bar.current?.style.setProperty("--p", String(still ? 1 : Math.min(1, passed / STEP)));
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 40 || document.hidden) return;
      const c = clock.current; c.passed += Math.min(0.1, (t - last) / 1000); last = t;
      if (c.passed >= STEP) { if (playing) go((c.now + 1) % STEPS.length); else c.passed = 0; }
      draw();
    };
    draw();
    if (!still) raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, still, still ? step : 0]);
  return (
    <figure className="build-intro">
      <canvas ref={canvas} aria-hidden="true" />
      <figcaption key={step}><b>{STEPS[step][1]}</b><p className="muted">{STEPS[step][2]}</p></figcaption>
      <ol ref={bar}>{STEPS.map(([id, name], i) => <li key={id}><button type="button" aria-label={name} aria-current={i === step ? "step" : undefined} onClick={() => { setPlaying(false); go(i); }}><i /></button></li>)}</ol>
    </figure>
  );
}
