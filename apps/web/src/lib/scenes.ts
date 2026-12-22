/**
 * Small pixel scenes, drawn on a grid of 200 by 120 cells that CSS scales up. Every scene is a pure function of the
 * seconds since it started, so whatever shows one decides the time, and the first page can keep all of it on one clock.
 */
export const W = 200, H = 120;
export type SceneId = 'agent' | 'bot' | 'graph' | 'ide' | 'modal' | 'account' | 'project';
type G = CanvasRenderingContext2D;

const INK = '#050505', BONE = '#f2f2ee', MID = '#9c9c98', DIM = '#4a4a48', LOW = '#242422';
export const TINT = { orange: '#f5a35c', blue: '#4aa3ff', violet: '#9b7bff', green: '#34d399', pink: '#f472d0', red: '#ff5a4a', yellow: '#f5b82e' };
const AGENT = [TINT.orange, TINT.blue, TINT.violet];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** How far `t` is between two moments, from 0 to 1. */
const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const box = (g: G, x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
const frame = (g: G, x: number, y: number, w: number, h: number, c: string, fill = INK) => { box(g, x, y, w, h, c); box(g, x + 1, y + 1, w - 2, h - 2, fill); };
function wire(g: G, x0: number, y0: number, x1: number, y1: number, k: number, c: string, dash = 0) {
  const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
  for (let i = 0; i <= steps * k; i++) if (!dash || i % (dash * 2) < dash) { const [x, y] = curve(x0, y0, x1, y1, i / steps); box(g, x, y, 1, 1, c); }
}
const curve = (x0: number, y0: number, x1: number, y1: number, k: number): [number, number] => [mix(x0, x1, k), mix(y0, y1, k * k * (3 - 2 * k))];
function pulse(g: G, x0: number, y0: number, x1: number, y1: number, k: number, c: string) { const [x, y] = curve(x0, y0, x1, y1, k); box(g, x - 1, y - 1, 3, 3, c); }

/* bots: the same idea as in the app, bone pixels, an edge in the bot's own colour and black eyes */
export type Shape = 'round' | 'square' | 'drop' | 'gem' | 'cloud';
const INSIDE: Record<Shape, (x: number, y: number) => boolean> = {
  round: (x, y) => x * x + y * y < 1,
  square: (x, y) => x ** 6 + y ** 6 < 0.8,
  drop: (x, y) => y < 0.86 && Math.abs(x) < 0.3 + 0.38 * (y + 1) && y > -0.95,
  gem: (x, y) => Math.abs(x) + Math.abs(y) < 1.12 && Math.abs(x) < 0.95 && Math.abs(y) < 0.95,
  cloud: (x, y) => x * x * 0.95 + y * y * 1.5 < 0.86 + 0.13 * Math.cos(5 * Math.atan2(y, x)),
};
const bodies = new Map<string, HTMLCanvasElement>();
function body(shape: Shape, color: string, r: number) {
  const key = `${shape}${color}${r}`, had = bodies.get(key);
  if (had) return had;
  const c = document.createElement('canvas'); c.width = c.height = 2 * r + 1;
  const g = c.getContext('2d')!, inside = (x: number, y: number) => INSIDE[shape]((x - r) / r, (y - r) / r), edge = Math.max(1, Math.round(r / 8));
  for (let y = 0; y <= 2 * r; y++) for (let x = 0; x <= 2 * r; x++) {
    if (!inside(x, y)) continue;
    const rim = !inside(x - edge, y) || !inside(x + edge, y) || !inside(x, y - edge) || !inside(x, y + edge);
    const light = 0.62 - ((x - r) * 0.22 + (y - r) * 0.42) / r + (BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 0.42;
    box(g, x, y, 1, 1, rim ? color : light > 0.72 ? BONE : light > 0.3 ? '#adada8' : '#686864');
  }
  bodies.set(key, c);
  return c;
}
/** `t` moves the eyes and closes them now and then. */
export function drawBot(g: G, x: number, y: number, r: number, shape: Shape, color: string, t: number, seed = 0) {
  g.drawImage(body(shape, color, r), Math.round(x - r), Math.round(y - r));
  const look = Math.round(Math.sin(t * 0.9 + seed * 2.1) * r * 0.16), shut = (t + seed * 1.3) % 3.1 < 0.13, w = Math.max(2, Math.round(r * 0.22)), h = shut ? 1 : Math.max(2, Math.round(r * 0.42));
  const top = Math.round(y - h / 2 + (shape === 'drop' ? r * 0.2 : 0));
  for (const side of [-1, 1]) box(g, x + side * r * 0.32 - w / 2 + look, top, w, h, INK);
}
export const CREW: [Shape, string][] = [['round', TINT.blue], ['gem', TINT.pink], ['square', TINT.violet], ['cloud', TINT.yellow], ['drop', TINT.green]];

const LINES = [22, 34, 16, 28, 38, 20, 30, 12, 26, 36, 18, 32];

function agent(g: G, t: number) {
  const done = Math.min(12, Math.floor(t / 0.3));
  for (let a = 0; a < 3; a++) {
    const x = 6 + a * 65;
    frame(g, x, 8, 58, 56, DIM); box(g, x, 8, 58, 7, AGENT[a]); box(g, x + 3, 10, 3, 3, INK);
    const typed = t * 2.6 + a * 0.7, first = Math.max(0, Math.floor(typed) - 5);
    for (let i = first; i <= Math.floor(typed); i++) {
      const y = 20 + (i - first) * 7, full = LINES[(i * 5 + a * 3) % 12], now = i === Math.floor(typed);
      box(g, x + 4, y, 3, 3, AGENT[a]); box(g, x + 10, y, now ? full * (typed % 1) : full, 3, now ? BONE : MID);
      if (now && t % 0.5 < 0.3) box(g, x + 12 + full * (typed % 1), y - 1, 3, 5, BONE);
    }
  }
  for (let i = 0; i < 12; i++) { // one list of tasks that all of them work off
    const x = 9 + i * 15.6, a = i % 3; frame(g, x, 96, 11, 11, i < done ? AGENT[a] : DIM, i < done ? AGENT[a] : INK);
    if (i < done) { box(g, x + 3, 101, 2, 3, INK); box(g, x + 5, 99, 3, 3, INK); }
    if (i === done) { const k = (t % 0.3) / 0.3; pulse(g, 35 + a * 65, 66, x + 5, 95, k, AGENT[a]); }
  }
}

function bot(g: G, t: number) {
  const spots = [[28, 74, 17], [64, 44, 15], [102, 72, 23], [142, 42, 15], [174, 76, 17]], speaker = [2, 0, 3, 1, 4][Math.floor(t / 0.85) % 5];
  for (let i = 0; i < 5; i++) if (i !== speaker) wire(g, spots[speaker][0], spots[speaker][1], spots[i][0], spots[i][1], 1, LOW, 2);
  for (let i = 0; i < 5; i++) if (i !== speaker) pulse(g, spots[speaker][0], spots[speaker][1], spots[i][0], spots[i][1], (t % 0.85) / 0.85, CREW[speaker][1]);
  spots.forEach(([x, y, r], i) => {
    const inn = part(t, i * 0.09, i * 0.09 + 0.25), hop = i === speaker ? Math.round(Math.abs(Math.sin((t % 0.85) * 7.4)) * 4) : 0;
    if (inn > 0) drawBot(g, x, y + (1 - inn) * 14 - hop + Math.round(Math.sin(t * 2 + i) * 1), r, CREW[i][0], CREW[i][1], t, i);
  });
  const [x, y, r] = spots[speaker], by = y - r - 17; frame(g, x - 12, by, 24, 11, BONE); box(g, x - 1, by + 11, 3, 3, BONE);
  for (let i = 0; i < 3; i++) box(g, x - 7 + i * 6, by + 4, 3, 3, (t * 5) % 3 > i ? BONE : DIM);
}

const NODES = [[74, 18], [82, 42], [70, 66], [80, 90], [74, 108], [150, 14], [162, 38], [148, 60], [164, 84], [152, 106]];
const EDGES = [[0, 0], [1, 1], [2, 3], [0, 1], [1, 2], [2, 4], [3, 5], [4, 6], [5, 8], [6, 7], [7, 9], [3, 6]];
function graph(g: G, t: number) {
  const from = (n: number): number[] => (n < 3 ? [24, 28 + n * 32] : NODES[n - 3]);
  EDGES.forEach(([a, b], i) => {
    const s = from(a), e = NODES[b], k = part(t, i * 0.19, i * 0.19 + 0.45), c = AGENT[i % 3];
    if (k <= 0) return;
    wire(g, s[0], s[1], e[0], e[1], k, k < 1 ? c : DIM);
    if (k === 1) pulse(g, s[0], s[1], e[0], e[1], (t * 0.7 + i * 0.17) % 1, c);
  });
  EDGES.forEach(([, b], i) => { if (t > i * 0.19 + 0.42) { const [x, y] = NODES[b], fresh = t < i * 0.19 + 0.8; frame(g, x - 9, y - 5, 19, 10, fresh ? BONE : MID, fresh ? BONE : INK); if (!fresh) box(g, x - 6, y - 1, 12, 2, MID); } });
  for (let a = 0; a < 3; a++) drawBot(g, 20, 28 + a * 32, 11, CREW[a === 0 ? 0 : a === 1 ? 2 : 1][0], AGENT[a], t, a);
}

const CODE: [number, number, string][][] = [
  [[0, 16, TINT.violet], [19, 26, BONE], [48, 10, MID]], [[0, 12, TINT.violet], [15, 22, TINT.blue], [40, 30, BONE]], [[6, 20, BONE], [29, 34, TINT.green]], [[6, 14, TINT.violet], [23, 28, TINT.yellow]],
  [[12, 30, BONE], [45, 18, TINT.blue]], [[12, 22, TINT.pink], [37, 38, TINT.green]], [[6, 8, MID]], [[6, 18, TINT.violet], [27, 24, BONE], [54, 16, TINT.yellow]], [[0, 6, MID]], [[0, 40, DIM]],
];
function ide(g: G, t: number) {
  frame(g, 4, 6, 192, 108, DIM); box(g, 5, 7, 190, 8, LOW); for (let i = 0; i < 3; i++) box(g, 9 + i * 6, 10, 3, 3, MID);
  box(g, 48, 15, 1, 98, DIM); box(g, 49, 25, 146, 1, DIM); box(g, 5, 107, 190, 6, LOW);
  const tab = Math.floor(t / 1.4) % 2;
  for (let i = 0; i < 2; i++) { box(g, 50 + i * 40, 16, 38, 9, i === tab ? INK : LOW); box(g, 55 + i * 40, 19, 22, 2, i === tab ? BONE : MID); if (i === tab) box(g, 50 + i * 40, 16, 38, 1, BONE); }
  for (let i = 0; i < 9; i++) { const deep = i % 4 === 0 ? 0 : 6, state = t > 0.5 + i * 0.28 ? [null, TINT.green, null, TINT.yellow][i % 4] : null; if (i === 1 + tab * 2) box(g, 5, 18 + i * 9, 43, 8, LOW); box(g, 9 + deep, 21 + i * 9, 3, 3, MID); box(g, 14 + deep, 21 + i * 9, 14 + ((i * 7) % 10), 2, state ?? MID); if (state) box(g, 42, 20 + i * 9, 3, 4, state); }
  let left = t * 150;
  CODE.forEach((line, i) => {
    if (left <= 0) return;
    const y = 30 + i * 7.6; box(g, 53, y, 3, 2, DIM); let end = 62;
    for (const [x, w, c] of line) { const n = Math.min(w, left); if (n <= 0) break; box(g, 62 + x, y, n, 3, c); end = 62 + x + n; left -= w; }
    if (left <= 0 || (i === CODE.length - 1 && t % 0.7 < 0.4)) box(g, end + 2, y - 1, 2, 5, BONE);
  });
}

function modal(g: G, t: number) {
  const x = [10, 74, 138];
  for (let i = 0; i < 3; i++) { const up = (1 - part(t, i * 0.12, i * 0.12 + 0.3)) * 10; frame(g, x[i], 6 + up, 52, 46, DIM); }
  for (let i = 0; i < 10; i++) { const h = 4 + Math.abs(Math.sin(t * 6 + i * 0.9) * Math.sin(t * 2.3 + i)) * 28; box(g, 16 + i * 4.2, 29 - h / 2, 2, h, i % 3 ? BONE : TINT.pink); }
  const shown = Math.floor(part(t, 0.3, 1.5) * 44); // a picture that comes in line by line
  for (let y = 0; y < shown; y++) for (let i = 0; i < 50; i += 1) { const hill = 26 + 9 * Math.sin(i * 0.17) + 5 * Math.sin(i * 0.41), sun = (i - 36) ** 2 + (y - 12) ** 2 < 34, light = y > hill ? 0.75 - (y - hill) * 0.02 : 0.1; if (sun || light * 16 > BAYER[(y % 4) * 4 + (i % 4)]) box(g, 75 + i, 7 + y, 1, 1, sun ? TINT.yellow : MID); }
  for (let i = 0; i < 6; i++) box(g, 144, 13 + i * 6, LINES[i] * part(t, 0.2 + i * 0.25, 0.45 + i * 0.25), 3, i ? MID : BONE);
  for (let i = 0; i < 3; i++) { wire(g, x[i] + 26, 53, 100, 80, 1, DIM, 2); pulse(g, x[i] + 26, 53, 100, 80, (t * 0.9 + i / 3) % 1, [TINT.pink, TINT.yellow, BONE][i]); }
  drawBot(g, 100, 94, 20, 'round', TINT.blue, t, 0);
}

function folder(g: G, x: number, y: number, c: string) { box(g, x, y, 14, 4, c); frame(g, x, y + 3, 34, 20, c); box(g, x + 5, y + 10, 20, 2, MID); box(g, x + 5, y + 15, 13, 2, DIM); }
function account(g: G, t: number) {
  const tint = [TINT.green, TINT.orange, TINT.violet], turn = Math.floor(t / 1.5), k = part(t % 1.5, 0, 0.4);
  for (let i = 0; i < 3; i++) {
    const y = 10 + i * 36, to = 10 + ((i + turn) % 3) * 36; // each project keeps an account of its own, all of them at once
    folder(g, 10, y, tint[(i + turn) % 3]);
    wire(g, 46, y + 12, 142, to + 12, k, tint[(i + turn) % 3]);
    if (k === 1) for (let n = 0; n < 2; n++) pulse(g, 46, y + 12, 142, to + 12, (t * 0.9 + n * 0.5 + i * 0.13) % 1, BONE);
    frame(g, 144, y, 46, 25, tint[i]); drawBot(g, 156, y + 12, 7, CREW[i][0], tint[i], t, i); box(g, 167, y + 7, 18, 3, BONE); box(g, 167, y + 13, 12, 2, MID); box(g, 167, y + 18, 15, 2, DIM);
  }
}

function project(g: G, t: number) {
  for (let i = 0; i < 4; i++) {
    const x = 6 + (i % 2) * 97, y = 6 + Math.floor(i / 2) * 56, k = part(t, i * 0.15, 2.3 + [0.2, 1, 0.6, 1.4][i]), full = k >= 1, c = CREW[i][1];
    frame(g, x, y, 91, 51, full ? c : DIM); box(g, x + 1, y + 1, 89, 7, LOW); box(g, x + 4, y + 3, 26, 3, c);
    drawBot(g, x + 16, y + 26 - (full ? Math.round(Math.abs(Math.sin(t * 7 + i)) * 3) : 0), 11, CREW[i][0], c, t, i);
    for (let l = 0; l < 3; l++) { const n = part(k, l * 0.3, l * 0.3 + 0.35); box(g, x + 34, y + 15 + l * 7, 3, 3, n >= 1 ? c : DIM); box(g, x + 41, y + 15 + l * 7, LINES[(i * 3 + l) % 12] * Math.max(0.15, n), 3, n >= 1 ? BONE : MID); }
    frame(g, x + 5, y + 41, 81, 6, DIM); box(g, x + 6, y + 42, 79 * k, 4, full ? c : BONE);
  }
}

export const SCENES: Record<SceneId, (g: G, t: number) => void> = { agent, bot, graph, ide, modal, account, project };

/** Fits the canvas to whole pixels and gives back where the 200 by 120 cells start. */
export function fit(c: HTMLCanvasElement) {
  const cell = Math.max(1, Math.floor(Math.min(c.clientWidth / W, c.clientHeight / H) * 4) / 4);
  const w = Math.max(1, Math.round(c.clientWidth / cell)), h = Math.max(1, Math.round(c.clientHeight / cell));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { x: Math.floor((w - W) / 2), y: Math.floor((h - H) / 2), w, h };
}
export function paint(g: G, id: SceneId, t: number, at: { x: number; y: number }) { g.save(); g.translate(at.x, at.y); SCENES[id](g, t); g.restore(); }
