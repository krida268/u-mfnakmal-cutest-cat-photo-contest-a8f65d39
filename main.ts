import { mkdirSync as mkDirCat, writeFileSync as wrPngCat } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

let seed = 987654321;
function rnd(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
  ];
}
function setPx(x: number, y: number, c: RGB, a = 1): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  const ia = 1 - a;
  px[i] = Math.round(px[i] * ia + c[0] * a);
  px[i + 1] = Math.round(px[i + 1] * ia + c[1] * a);
  px[i + 2] = Math.round(px[i + 2] * ia + c[2] * a);
}
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, feather = 2): void {
  const rm = (rx + ry) / 2;
  const f = Math.max(feather / rm, 0.002);
  const x0 = Math.max(0, Math.floor(cx - rx - feather * 2));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + feather * 2));
  const y0 = Math.max(0, Math.floor(cy - ry - feather * 2));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + feather * 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      const cov = 1 - smooth(1 - f, 1 + f, d);
      if (cov > 0.003) setPx(x, y, c, a * cov);
    }
  }
}
function circle(cx: number, cy: number, r: number, c: RGB, a = 1, feather = 2): void {
  ellipse(cx, cy, r, r, c, a, feather);
}
function rect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1, feather = 2): void {
  const xa = Math.max(0, Math.floor(x0 - feather * 2));
  const xb = Math.min(W - 1, Math.ceil(x1 + feather * 2));
  const ya = Math.max(0, Math.floor(y0 - feather * 2));
  const yb = Math.min(H - 1, Math.ceil(y1 + feather * 2));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const dx = Math.max(x0 - x, x - x1);
      const dy = Math.max(y0 - y, y - y1);
      const d = Math.max(dx, dy);
      const cov = clamp(0.5 - d / feather);
      if (cov > 0.003) setPx(x, y, c, a * cov);
    }
  }
}
function distSeg(pxx: number, pyy: number, x0: number, y0: number, x1: number, y1: number): number {
  const vx = x1 - x0;
  const vy = y1 - y0;
  const wx = pxx - x0;
  const wy = pyy - y0;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : clamp((wx * vx + wy * vy) / len2);
  const dx = wx - vx * t;
  const dy = wy - vy * t;
  return Math.sqrt(dx * dx + dy * dy);
}
function line(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const pad = w / 2 + 3;
  const xa = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
  const xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + pad));
  const ya = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
  const yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + pad));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = distSeg(x, y, x0, y0, x1, y1);
      const cov = 1 - smooth(w / 2, w / 2 + 1.6, d);
      if (cov > 0.003) setPx(x, y, c, a * cov);
    }
  }
}
function quad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void {
  const n = 28;
  let lx = x0;
  let ly = y0;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const x = u * u * x0 + 2 * u * t * x1 + t * t * x2;
    const y = u * u * y0 + 2 * u * t * y1 + t * t * y2;
    line(lx, ly, x, y, w, c, a);
    lx = x;
    ly = y;
  }
}
function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB, a = 1): void {
  const xa = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 3));
  const xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2) + 3));
  const ya = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 3));
  const yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2) + 3));
  const s = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (cx - bx) * (ay - by) - (ax - bx) * (cy - by);
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d1 = s(x, y, x0, y0, x1, y1);
      const d2 = s(x, y, x1, y1, x2, y2);
      const d3 = s(x, y, x2, y2, x0, y0);
      const inside = !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
      const ed = Math.min(distSeg(x, y, x0, y0, x1, y1), distSeg(x, y, x1, y1, x2, y2), distSeg(x, y, x2, y2, x0, y0));
      const cov = clamp(0.5 + (inside ? ed : -ed) / 2.2);
      if (cov > 0.003) setPx(x, y, c, a * cov);
    }
  }
}
function ellipseStroke(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
  const n = 42;
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  let lx = 0;
  let ly = 0;
  for (let i = 0; i <= n; i++) {
    const t = a0 + (a1 - a0) * (i / n);
    const ex = Math.cos(t) * rx;
    const ey = Math.sin(t) * ry;
    const x = cx + ex * cr - ey * sr;
    const y = cy + ex * sr + ey * cr;
    if (i > 0) line(lx, ly, x, y, w, c, a);
    lx = x;
    ly = y;
  }
}
function furEdge(cx: number, cy: number, rx: number, ry: number, count: number, colors: RGB[], aMin: number, aMax: number, lenMin: number, lenMax: number, t0 = 0, t1 = Math.PI * 2): void {
  for (let i = 0; i < count; i++) {
    const t = t0 + rnd() * (t1 - t0);
    const ex = Math.cos(t) * rx;
    const ey = Math.sin(t) * ry;
    const x = cx + ex;
    const y = cy + ey;
    let dx = ex / rx;
    let dy = ey / ry;
    const m = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= m;
    dy /= m;
    const jit = (rnd() - 0.5) * 0.7;
    const ca = Math.cos(jit);
    const sa = Math.sin(jit);
    const ux = dx * ca - dy * sa;
    const uy = dx * sa + dy * ca;
    const len = lenMin + rnd() * (lenMax - lenMin);
    const c = colors[Math.floor(rnd() * colors.length)];
    line(x - ux * len * 0.35, y - uy * len * 0.35, x + ux * len * 0.75, y + uy * len * 0.75, 1.8 + rnd() * 2.2, c, aMin + rnd() * (aMax - aMin));
  }
}
function furInner(cx: number, cy: number, rx: number, ry: number, count: number, colors: RGB[], a: number): void {
  for (let i = 0; i < count; i++) {
    const t = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * 0.92;
    const x = cx + Math.cos(t) * rx * rr;
    const y = cy + Math.sin(t) * ry * rr;
    const len = 10 + rnd() * 22;
    const ang = Math.PI / 2 + (rnd() - 0.5) * 0.9;
    const c = colors[Math.floor(rnd() * colors.length)];
    line(x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 1.6 + rnd() * 1.6, c, a * (0.5 + rnd() * 0.5));
  }
}

// ---------- background: warm room ----------
const bgTop: RGB = [96, 66, 46];
const bgMid: RGB = [158, 110, 72];
const bgLow: RGB = [196, 150, 104];
for (let y = 0; y < H; y++) {
  const t = y / H;
  const c = t < 0.55 ? mix(bgTop, bgMid, t / 0.55) : mix(bgMid, bgLow, (t - 0.55) / 0.45);
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
  }
}
// window glow + window on the right
ellipse(880, 300, 330, 330, [255, 214, 150], 0.30, 160);
rect(716, 64, 1006, 520, [255, 231, 184], 0.92, 6);
rect(716, 64, 1006, 520, [255, 246, 214], 0.35, 40);
line(861, 64, 861, 520, 9, [146, 102, 66], 0.7);
line(716, 292, 1006, 292, 9, [146, 102, 66], 0.7);
ellipse(790, 180, 70, 110, [255, 250, 230], 0.35, 40);
ellipse(930, 400, 60, 100, [255, 244, 210], 0.3, 40);
rect(700, 48, 1022, 536, [120, 82, 52], 0.0, 2);
line(716, 64, 1006, 64, 10, [146, 102, 66], 0.8);
line(716, 520, 1006, 520, 10, [146, 102, 66], 0.8);
// bokeh
for (let i = 0; i < 16; i++) {
  const bx = 40 + rnd() * 620;
  const by = 40 + rnd() * 420;
  const br = 16 + rnd() * 54;
  circle(bx, by, br, rnd() > 0.5 ? [255, 208, 134] : [255, 238, 196], 0.08 + rnd() * 0.13, br * 0.9);
}
// sofa hint behind cat
ellipse(250, 660, 330, 190, [214, 190, 160], 0.55, 60);
ellipse(790, 680, 300, 180, [220, 196, 166], 0.45, 60);

// ---------- blanket ----------
rect(-10, 712, 1034, 1034, [240, 228, 206], 1, 4);
for (let b = 0; b < 7; b++) {
  const yy = 740 + b * 44;
  const cc: RGB = b % 2 === 0 ? [228, 212, 186] : [250, 242, 226];
  for (let x = -10; x < 1034; x += 14) {
    const y1 = yy + Math.sin(x / 90 + b) * 7;
    const y2 = yy + Math.sin((x + 14) / 90 + b) * 7;
    line(x, y1, x + 14, y2, 13, cc, 0.5);
  }
}
for (let r = 0; r < 9; r++) {
  for (let x = 10; x < 1020; x += 34) {
    const yy = 736 + r * 34;
    line(x, yy, x + 16, yy + 10, 2.4, [206, 188, 158], 0.2);
  }
}
ellipse(512, 912, 380, 66, [120, 88, 58], 0.20, 40);

// ---------- tail ----------
quad(250, 820, 120, 780, 150, 640, 54, [150, 152, 158], 0.95);
quad(250, 820, 120, 780, 150, 640, 30, [172, 174, 180], 0.9);
for (let i = 0; i < 5; i++) {
  const t = 0.3 + i * 0.15;
  const u = 1 - t;
  const x = u * u * 250 + 2 * u * t * 120 + t * t * 150;
  const y = u * u * 820 + 2 * u * t * 780 + t * t * 640;
  line(x - 20, y + 4, x + 20, y - 8, 9, [105, 108, 116], 0.4);
}

// ---------- body ----------
ellipse(512, 770, 305, 245, [166, 168, 174], 1, 3);
ellipse(512, 800, 175, 185, [246, 244, 238], 1, 6);
furInner(512, 770, 290, 230, 260, [[140, 142, 150], [190, 192, 198], [225, 226, 230]], 0.16);
furEdge(512, 770, 300, 240, 170, [[150, 152, 159], [185, 187, 193], [215, 216, 221]], 0.25, 0.6, 12, 30, Math.PI * 0.05, Math.PI * 0.95);

// ---------- ears ----------
tri(264, 324, 346, 92, 456, 288, [148, 150, 157], 1);
tri(568, 288, 678, 92, 760, 324, [148, 150, 157], 1);
tri(304, 292, 356, 146, 418, 274, [244, 172, 184], 0.97);
tri(606, 274, 668, 146, 720, 292, [244, 172, 184], 0.97);
for (let i = 0; i < 14; i++) {
  const lx = 300 + rnd() * 110;
  line(lx, 300 - rnd() * 40, lx + (rnd() - 0.5) * 26, 250 - rnd() * 70, 2.4, [220, 220, 225], 0.5);
  const rx2 = 614 + rnd() * 110;
  line(rx2, 300 - rnd() * 40, rx2 + (rnd() - 0.5) * 26, 250 - rnd() * 70, 2.4, [220, 220, 225], 0.5);
}

// ---------- head ----------
ellipse(512, 472, 312, 278, [176, 178, 184], 1, 3);
ellipse(512, 330, 250, 150, [188, 190, 196], 0.55, 60);
ellipse(512, 572, 196, 132, [250, 248, 242], 1, 8);
ellipse(512, 640, 120, 66, [252, 250, 246], 0.9, 10);
// tabby stripes: forehead + cheeks
for (let i = -2; i <= 2; i++) {
  const sx = 512 + i * 46;
  const top = 258 + Math.abs(i) * 14;
  const bot = 326 - Math.abs(i) * 10;
  quad(sx, top, sx + i * 8, (top + bot) / 2, sx + i * 13, bot, 9, [104, 107, 115], 0.38);
}
// cheek fluff tufts + chin shadow
tri(236, 520, 176, 596, 252, 640, [176, 178, 184], 0.95);
tri(788, 520, 848, 596, 772, 640, [176, 178, 184], 0.95);
ellipse(512, 706, 210, 44, [120, 118, 124], 0.18, 30);
quad(300, 430, 250, 452, 222, 486, 10, [104, 107, 115], 0.4);
quad(310, 492, 262, 510, 240, 538, 9, [104, 107, 115], 0.35);
quad(724, 430, 774, 452, 802, 486, 10, [104, 107, 115], 0.4);
quad(714, 492, 762, 510, 784, 538, 9, [104, 107, 115], 0.35);
furInner(512, 472, 300, 266, 420, [[146, 148, 156], [196, 198, 204], [232, 233, 237]], 0.13);
furEdge(512, 472, 308, 274, 190, [[152, 154, 161], [190, 192, 198], [224, 225, 230]], 0.2, 0.48, 7, 20);
// golden rim light from window (right + top-right arc)
furEdge(512, 472, 312, 278, 90, [[255, 208, 132], [255, 228, 170]], 0.22, 0.48, 8, 20, -Math.PI * 0.55, Math.PI * 0.25);
furEdge(512, 770, 305, 245, 55, [[255, 208, 132]], 0.2, 0.4, 8, 18, -Math.PI * 0.4, Math.PI * 0.2);

// ---------- eyes ----------
function eye(cx: number, cy: number): void {
  ellipse(cx, cy, 62, 70, [38, 36, 40], 1, 2);
  ellipse(cx, cy, 56, 64, [66, 138, 158], 1, 2);
  ellipse(cx, cy + 4, 44, 52, [96, 176, 190], 1, 3);
  ellipse(cx, cy + 8, 30, 38, [142, 208, 212], 0.95, 3);
  ellipse(cx, cy + 4, 19, 30, [16, 18, 22], 1, 2);
  circle(cx - 17, cy - 20, 12, [255, 255, 255], 0.97, 2);
  circle(cx + 13, cy + 15, 6, [255, 255, 255], 0.85, 2);
  quad(cx - 58, cy - 34, cx, cy - 74, cx + 58, cy - 34, 7, [52, 50, 56], 0.8);
}
eye(402, 472);
eye(622, 472);
// blush
ellipse(330, 560, 52, 30, [246, 170, 170], 0.16, 24);
ellipse(694, 560, 52, 30, [246, 170, 170], 0.16, 24);

// ---------- nose + mouth + whiskers ----------
ellipse(512, 548, 26, 17, [238, 138, 150], 1, 2);
ellipse(512, 542, 14, 7, [250, 180, 188], 0.9, 2);
line(512, 562, 512, 580, 4, [120, 90, 96], 0.8);
quad(512, 580, 492, 596, 470, 588, 4.5, [120, 90, 96], 0.8);
quad(512, 580, 532, 596, 554, 588, 4.5, [120, 90, 96], 0.8);
for (let i = 0; i < 4; i++) {
  const wy = 536 + i * 16;
  quad(448, wy, 350, wy - 8 + i * 4, 252, wy - 18 + i * 12, 4.6, [255, 255, 255], 0.85);
  quad(576, wy, 674, wy - 8 + i * 4, 772, wy - 18 + i * 12, 4.6, [255, 255, 255], 0.85);
}

// ---------- yarn ball (in front) ----------
ellipse(512, 958, 170, 34, [120, 88, 58], 0.25, 26);
circle(512, 848, 130, [198, 38, 44], 1, 3);
ellipse(512, 890, 118, 84, [160, 24, 34], 0.55, 30);
ellipse(468, 792, 62, 42, [232, 84, 84], 0.5, 26);
const yarnCols: RGB[] = [[168, 26, 36], [222, 66, 66], [246, 124, 112], [188, 34, 42]];
ellipseStroke(512, 848, 128, 128, 0, 0, Math.PI * 2, 6, [150, 22, 32], 0.9);
for (let i = 0; i < 44; i++) {
  const rot = rnd() * Math.PI;
  const rrx = 28 + rnd() * 96;
  const rry = 18 + rnd() * 74;
  const a0 = rnd() * Math.PI * 2;
  ellipseStroke(512, 848, rrx, rry, rot, a0, a0 + 2.2 + rnd() * 2.6, 5 + rnd() * 4, yarnCols[Math.floor(rnd() * yarnCols.length)], 0.88);
}
ellipse(466, 790, 44, 28, [252, 150, 138], 0.35, 18);
// loose strands on blanket
quad(420, 930, 300, 970, 180, 940, 7, [205, 44, 50], 0.95);
quad(600, 936, 720, 976, 850, 946, 7, [205, 44, 50], 0.95);
quad(560, 760, 630, 724, 692, 688, 6, [215, 52, 56], 0.95);

// ---------- paws ----------
ellipse(322, 892, 98, 56, [240, 238, 232], 1, 4);
for (let i = -1; i <= 1; i++) {
  line(322 + i * 34, 862, 322 + i * 34, 892, 4, [150, 140, 140], 0.6);
}
// raised right paw holding the strand
ellipse(706, 668, 66, 96, [196, 198, 204], 1, 4);
ellipse(706, 636, 58, 62, [246, 244, 238], 1, 4);
ellipse(706, 650, 19, 14, [244, 164, 176], 0.95, 3);
circle(678, 618, 8, [244, 164, 176], 0.95, 2);
circle(699, 609, 8, [244, 164, 176], 0.95, 2);
circle(720, 609, 8, [244, 164, 176], 0.95, 2);
circle(739, 618, 8, [244, 164, 176], 0.95, 2);
furEdge(706, 650, 60, 78, 60, [[205, 207, 213], [232, 233, 237]], 0.3, 0.6, 8, 20);

// ---------- warm light + vignette ----------
ellipse(900, 260, 420, 420, [255, 216, 150], 0.13, 200);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = (x - 512) / 512;
    const dy = (y - 512) / 512;
    const d = Math.sqrt(dx * dx + dy * dy);
    const f = 1 - 0.20 * smooth(0.55, 1.25, d);
    const i = (y * W + x) * 3;
    px[i] = Math.round(px[i] * f);
    px[i + 1] = Math.round(px[i + 1] * f);
    px[i + 2] = Math.round(px[i + 2] * f);
  }
}

// ---------- PNG encode (RGB, deterministic) ----------
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcBuf = new Uint8Array(4 + data.length);
  crcBuf.set(out.subarray(4, 8), 0);
  crcBuf.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcBuf));
  return out;
}
const ihdr = new Uint8Array(13);
{
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8;
  ihdr[9] = 2;
}
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  raw.set(px.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
}
const idat = deflateSync(raw, { level: 9 });
const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
let total = 0;
for (const p of parts) total += p.length;
const png = new Uint8Array(total);
let off = 0;
for (const p of parts) {
  png.set(p, off);
  off += p.length;
}
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkDirCat(outDir, { recursive: true });
wrPngCat(outDir + "/entry.png", png);

