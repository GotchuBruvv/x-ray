import { useRef } from 'react';
import { useClock } from '../hooks/useClock';
import { drawBot, fit, paint, type SceneId, type Shape } from '../lib/scenes';

/** One scene that plays while it is in view. */
export function Scene({ id, loop = 4.2 }: { id: SceneId; loop?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useClock(canvas, (t) => { const c = canvas.current!, at = fit(c), g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); paint(g, id, t, at); }, 3, loop);
  return <canvas ref={canvas} className="scene" aria-hidden="true" />;
}

export function BotFace({ shape, color, seed = 0 }: { shape: Shape; color: string; seed?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useClock(canvas, (t) => { const c = canvas.current!, g = c.getContext('2d')!; g.clearRect(0, 0, 35, 35); drawBot(g, 17, 17, 16, shape, color, t, seed); }, 1);
  return <canvas ref={canvas} width="35" height="35" className="bot-face" aria-hidden="true" />;
}
