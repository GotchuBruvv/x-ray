import React, { memo, useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";
import Svg, { G, Rect } from "react-native-svg";
import type { PhoneBot } from "@xray/remote/protocol";

/** One rectangle of a bot, in blocks: x, y, width, height. The same bots as on the computer (openbot/packages/ui/src/block-bot.tsx). */
type Block = readonly [number, number, number, number];
interface Shape { body: readonly Block[]; legs: readonly [readonly Block[], readonly Block[]] }
const LEGS: Shape["legs"] = [[[4, 13, 2, 2], [9, 13, 1, 2]], [[6, 13, 1, 2], [10, 13, 2, 2]]];
const TWO: Shape["legs"] = [[[4, 13, 3, 2]], [[9, 13, 3, 2]]];
const BOX: Block = [3, 4, 10, 9], ARMS: readonly Block[] = [[1, 8, 2, 2], [13, 8, 2, 2]];
const SHAPES: Record<string, Shape> = {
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

/** One clock for every bot that walks, and none while nothing walks or nobody looks. */
const walkers = new Set<(n: number) => void>();
let clock: ReturnType<typeof setInterval> | undefined, beat = 0;
const calm = Platform.OS === "web" && globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
function setClock() {
  const run = walkers.size > 0 && AppState.currentState !== "background";
  if (run && !clock) clock = setInterval(() => { beat++; for (const w of walkers) w(beat); }, 300);
  else if (!run && clock) { clearInterval(clock); clock = undefined; }
}
AppState.addEventListener("change", setClock);
function useBeat(on: boolean) {
  const [n, set] = useState(0);
  useEffect(() => { if (!on || calm) return; walkers.add(set); setClock(); return () => { walkers.delete(set); setClock(); }; }, [on]);
  return on && !calm ? n : 0;
}

/** A colour made darker (below 1) or lighter (above 1). */
const shade = (hex: string, by: number) => "#" + [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) || 0; return Math.round(by <= 1 ? v * by : v + (255 - v) * (by - 1)).toString(16).padStart(2, "0"); }).join("");
const blocks = (list: readonly Block[], fill: string) => list.map(([x, y, width, height], i) => <Rect key={i} x={x} y={y} width={width} height={height} fill={fill} />);

export type Look = PhoneBot["look"];
/** The inside of a bot, in a square of 16 blocks; also used in the map. */
export const BotBody = memo(function BotBody({ look, busy = false }: { look: Look; busy?: boolean }) {
  const n = useBeat(busy), shape = SHAPES[look.shape] ?? SHAPES.cercle, color = /^#[0-9a-f]{6}$/i.test(look.color) ? look.color : "#a3a3a3";
  const main = shape.body[0], [x, y, w, h] = main;
  const pattern = useMemo(() => {
    let seed = Math.floor(look.phase * 9973) + 7;
    const next = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
    return Array.from({ length: 7 }, (): Block => [x + next(w - 1), y + 1 + next(h - 2), 1, 1]);
  }, [look.phase, look.shape]);
  const up = n % 2, face = n % 16 === 15 ? eyes(8, 1) : FACES[look.expression] ?? eyes(7, 2), leg = shade(color, 0.72);
  return <>
    <G y={busy && up ? -1 : 0}>{blocks(shape.legs[0], leg)}</G>
    <G y={busy && !up ? -1 : 0}>{blocks(shape.legs[1], leg)}</G>
    <G y={busy && up ? -1 : 0}>
      {blocks(shape.body, color)}{blocks(pattern, shade(color, 0.86))}
      {blocks([[x, y, w, 1]], shade(color, 1.28))}{blocks([[x + w - 1, y + 1, 1, h - 1], [x, y + h - 1, w - 1, 1]], shade(color, 0.7))}
      {blocks(face, "#050505")}{face[0][3] > 1 && blocks([[face[0][0], face[0][1], 1, 1], [face[1][0], face[1][1], 1, 1]], "#ffffff")}
    </G>
  </>;
});
export const Bot = memo(function Bot({ look, busy, size = 44 }: { look: Look; busy?: boolean; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 -1 16 17" accessible={false}><BotBody look={look} busy={busy} /></Svg>;
});
