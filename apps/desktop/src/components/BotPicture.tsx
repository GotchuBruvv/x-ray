import { useEffect, useRef } from "react";
import type { BotLook } from "@xray/schema";
import type { GNode } from "@xray/graph";
import { iconBitmap, onIconsChanged } from "../lib/icons";

/** The 16 by 16 sprites from openbot/packages/ui/src/block-bot.tsx, in x, y, width, height blocks. */
type Block = readonly [number, number, number, number];
interface Shape { body: readonly Block[]; legs: readonly [readonly Block[], readonly Block[]] }
const LEGS: Shape["legs"] = [[[4, 13, 2, 2], [9, 13, 1, 2]], [[6, 13, 1, 2], [10, 13, 2, 2]]];
const TWO: Shape["legs"] = [[[4, 13, 3, 2]], [[9, 13, 3, 2]]];
const BOX: Block = [3, 4, 10, 9], ARMS: readonly Block[] = [[1, 8, 2, 2], [13, 8, 2, 2]];
const SHAPES: Record<BotLook["shape"], Shape> = {
  cercle: { body: [BOX, ...ARMS], legs: LEGS }, galet: { body: [[2, 6, 12, 7], [0, 8, 2, 2], [14, 8, 2, 2]], legs: LEGS },
  squircle: { body: [BOX, [3, 2, 3, 2], [10, 2, 3, 2]], legs: TWO }, capsule: { body: [[4, 2, 8, 11], [2, 8, 2, 3], [12, 8, 2, 3]], legs: TWO },
  triangle: { body: [BOX, [5, 2, 6, 2], [7, 0, 2, 2]], legs: TWO }, hexagone: { body: [BOX, [7, 2, 2, 2], [6, 0, 4, 2], ...ARMS], legs: LEGS },
  nuage: { body: [BOX, [2, 6, 12, 5], [4, 2, 3, 2], [8, 1, 4, 3]], legs: LEGS }, carre: { body: [[2, 3, 12, 10]], legs: TWO },
  losange: { body: [BOX, [2, 1, 2, 4], [12, 1, 2, 4]], legs: LEGS }, pentagone: { body: [BOX, [2, 3, 12, 2], [5, 1, 6, 2]], legs: TWO },
  fantome: { body: [[3, 3, 10, 10], [4, 2, 8, 1]], legs: [[[3, 13, 2, 2], [11, 13, 2, 2]], [[7, 13, 2, 2]]] },
  meduse: { body: [[2, 4, 12, 7], [4, 2, 8, 2]], legs: [[[3, 11, 2, 4], [9, 11, 1, 3]], [[6, 11, 1, 3], [11, 11, 2, 4]]] },
  poulpe: { body: [[3, 3, 10, 9]], legs: [[[1, 11, 2, 4], [9, 12, 2, 3]], [[5, 12, 2, 3], [13, 11, 2, 4]]] },
};
const eyes = (y: number, h: number, shift = 0): Block[] => [[5 + shift, y, 2, h], [9 + shift, y, 2, h]];
const FACES: Record<string, Block[]> = {
  attentif: eyes(7, 2, 1), curieux: [[5, 6, 2, 3], [9, 7, 2, 2]], confus: [[5, 6, 2, 3], [9, 7, 2, 2]], mefiant: [[5, 6, 2, 3], [9, 7, 2, 2]],
  surpris: [...eyes(6, 3), [7, 10, 2, 2]], effraye: [...eyes(6, 3), [7, 10, 2, 2]], heureux: [...eyes(7, 1), [6, 9, 4, 2]], hilare: [...eyes(7, 1), [6, 9, 4, 2]],
  excite: [...eyes(6, 2), [6, 9, 4, 2]], fier: eyes(8, 1), blase: eyes(8, 1), somnolent: eyes(8, 1), colere: [...eyes(7, 2), [6, 11, 4, 1]],
  triste: [...eyes(8, 2, -1), [7, 11, 2, 1]], timide: [...eyes(8, 2, -1), [7, 11, 2, 1]],
};

/** A colour made darker (below 1) or lighter (above 1). */
const shade = (hex: string, by: number) => "#" + [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) || 0; return Math.round(by <= 1 ? v * by : v + (255 - v) * (by - 1)).toString(16).padStart(2, "0"); }).join("");

export function drawBot(ctx: CanvasRenderingContext2D, look: BotLook, logo: HTMLCanvasElement | undefined, left: number, top: number, size: number, up = false) {
  const shape = Object.hasOwn(SHAPES, look.shape) ? SHAPES[look.shape] : SHAPES.cercle, color = look.color;
  const [x, y, w, h] = shape.body[0];
  const face = Object.hasOwn(FACES, look.expression) ? FACES[look.expression] : eyes(7, 2);
  ctx.save();
  ctx.translate(left, top);
  ctx.scale(size / 16, size / 16);
  const blocks = (list: readonly Block[], fill: string) => {
    ctx.fillStyle = fill;
    for (const rect of list) ctx.fillRect(...rect);
  };
  ctx.save();
  if (up) ctx.translate(0, -1);
  for (const legs of shape.legs) blocks(legs, shade(color, 0.72));
  blocks(shape.body, color);
  let seed = Math.floor(look.phase * 9973) + 7;
  const next = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
  blocks(Array.from({ length: 7 }, (): Block => [x + next(w - 1), y + 1 + next(h - 2), 1, 1]), shade(color, 0.86));
  blocks([[x, y, w, 1]], shade(color, 1.28));
  blocks([[x + w - 1, y + 1, 1, h - 1], [x, y + h - 1, w - 1, 1]], shade(color, 0.7));
  blocks(face, "#050505");
  if (face[0][3] > 1) blocks([[face[0][0], face[0][1], 1, 1], [face[1][0], face[1][1], 1, 1]], "#ffffff");
  ctx.restore();
  if (logo) {
    ctx.fillStyle = "#0b0b0b";
    ctx.fillRect(10, 10, 6, 6);
    ctx.drawImage(logo, 10.5, 10.5, 5, 5);
  }
  ctx.restore();
}

export function BotPicture({ node: { look, provider }, size }: { node: GNode; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !look) return;
    const paint = () => {
      ctx.clearRect(0, 0, 64, 64);
      drawBot(ctx, look, iconBitmap(provider && provider !== "unknown" ? "brand/" + provider : null), 0, 0, 64);
    };
    paint();
    return onIconsChanged(paint);
  }, [look, provider]);
  return <canvas aria-hidden="true" ref={ref} width={64} height={64} style={{ width: size, height: size, flex: "none" }} />;
}
