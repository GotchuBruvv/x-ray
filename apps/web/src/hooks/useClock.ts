import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from './useReducedMotion';

/**
 * Seconds since the element came into view, at most 30 times a second and only while it can be seen. With `loop` it
 * starts again. People who want less motion get one still moment.
 */
export function useClock(target: React.RefObject<Element | null>, onTick: (seconds: number) => void, still: number, loop?: number) {
  const reduced = useReducedMotion(), tick = useRef(onTick);
  tick.current = onTick;
  useEffect(() => {
    if (reduced) { tick.current(still); return; }
    let raf = 0, last = 0, passed = 0, seen = false;
    const run = (now: number) => {
      raf = seen && !document.hidden ? requestAnimationFrame(run) : 0;
      if (now - last < 30) return;
      passed += Math.min(0.1, (now - last) / 1000); last = now;
      if (loop && passed > loop) passed = 0;
      tick.current(passed);
    };
    const wake = () => { if (seen && !document.hidden && !raf) { last = performance.now(); raf = requestAnimationFrame(run); } };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }, { threshold: 0.15 });
    io.observe(target.current!); document.addEventListener('visibilitychange', wake);
    tick.current(0);
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', wake); };
  }, [reduced, still, loop, target]);
}

/** Becomes true once, when the element comes into view. */
export function useSeen(target: React.RefObject<Element | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: '0px 0px -12% 0px' });
    io.observe(target.current!);
    return () => io.disconnect();
  }, [target]);
  return seen;
}
