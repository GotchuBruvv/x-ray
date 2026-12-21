// Renders the X-RAY mark to build/icon.png (256x256, RGBA) with 4x4 supersampling. No dependencies.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const S = 256, SS = 4;
const px = new Float64Array(S * S * 4);
const lerp = (a, b, t) => a + (b - a) * t;
const blue = [122, 162, 255], violet = [155, 123, 255], ink = [232, 234, 240], green = [61, 255, 168], bg = [7, 8, 11];

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(x, y, ax, ay, bx, by) {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  let acc = [0, 0, 0, 0];
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
    const u = (x + (sx + 0.5) / SS) / S * 24, v = (y + (sy + 0.5) / SS) / S * 24; // 24-unit viewBox like the SVG
    let c = [0, 0, 0], a = 0;
    const d = sdRoundRect(u, v, 12, 12, 10.5, 10.5, 6);
    if (d < 0) { c = [...bg]; a = 1; }
    if (Math.abs(d) < 0.7) { const t = (u + v) / 48; c = blue.map((b, i) => lerp(b, violet[i], t)); a = 1; }
    if (d < 0) {
      const dx = Math.min(sdSegment(u, v, 7, 7, 17, 17), sdSegment(u, v, 17, 7, 7, 17));
      if (dx < 0.9) { c = [...ink]; a = 1; }
      const dg = Math.hypot(u - 12, v - 12);
      if (dg < 4.4 && dx >= 0.9) { const g = Math.max(0, 1 - dg / 4.4) * 0.55; c = c.map((k, i) => lerp(k, green[i], g)); }
      if (dg < 2.1) { c = [...green]; a = 1; }
    }
    acc = [acc[0] + c[0] * a, acc[1] + c[1] * a, acc[2] + c[2] * a, acc[3] + a];
  }
  const n = SS * SS, i = (y * S + x) * 4;
  const alpha = acc[3] / n;
  px[i] = alpha ? acc[0] / acc[3] : 0; px[i + 1] = alpha ? acc[1] / acc[3] : 0; px[i + 2] = alpha ? acc[2] / acc[3] : 0; px[i + 3] = alpha * 255;
}

const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; for (let x = 0; x < S * 4; x++) raw[y * (S * 4 + 1) + 1 + x] = Math.round(px[y * S * 4 + x]); }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
const out = fileURLToPath(new URL("../build/icon.png", import.meta.url));
mkdirSync(fileURLToPath(new URL("../build", import.meta.url)), { recursive: true });
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");
