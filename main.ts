import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const mewW = 1024;
const mewH = 1024;
const mewBuf = new Float32Array(mewW * mewH * 3);

let mewSeed = 20261206;
function mewRnd(): number {
  mewSeed = (mewSeed * 1664525 + 1013904223) >>> 0;
  return mewSeed / 4294967296;
}

type MewCol = [number, number, number];
type MewFill = MewCol | ((lx: number, ly: number) => MewCol);

function mewMix(a: MewCol, b: MewCol, t: number): MewCol {
  const u = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}
function mewCov(dist: number, soft: number): number {
  return Math.min(1, Math.max(0, 0.5 - dist / Math.max(0.5, soft)));
}
function mewPut(x: number, y: number, c: MewCol, alpha: number): void {
  if (x < 0 || y < 0 || x >= mewW || y >= mewH || alpha <= 0) return;
  const i = (y * mewW + x) * 3;
  const a = Math.min(1, alpha);
  mewBuf[i] += (c[0] - mewBuf[i]) * a;
  mewBuf[i + 1] += (c[1] - mewBuf[i + 1]) * a;
  mewBuf[i + 2] += (c[2] - mewBuf[i + 2]) * a;
}
function mewFillAt(fill: MewFill, lx: number, ly: number): MewCol {
  return typeof fill === "function" ? (fill as (x: number, y: number) => MewCol)(lx, ly) : (fill as MewCol);
}

// Cat-local frame: head tilted a touch for charm.
const mewCx = 512;
const mewCy = 518;
const mewTilt = -0.12;
const mewCos = Math.cos(mewTilt);
const mewSin = Math.sin(mewTilt);
function mewToLocal(x: number, y: number): [number, number] {
  const dx = x - mewCx;
  const dy = y - mewCy;
  return [dx * mewCos + dy * mewSin, -dx * mewSin + dy * mewCos];
}
function mewToWorld(lx: number, ly: number): [number, number] {
  return [mewCx + lx * mewCos - ly * mewSin, mewCy + lx * mewSin + ly * mewCos];
}
function mewBoxC(cx: number, cy: number, rx: number, ry: number, pad: number): [number, number, number, number] {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [px, py] of [[cx - rx, cy - ry], [cx + rx, cy - ry], [cx - rx, cy + ry], [cx + rx, cy + ry]] as const) {
    const [wx, wy] = mewToWorld(px, py);
    x0 = Math.min(x0, wx); y0 = Math.min(y0, wy); x1 = Math.max(x1, wx); y1 = Math.max(y1, wy);
  }
  return [Math.max(0, Math.floor(x0 - pad)), Math.max(0, Math.floor(y0 - pad)), Math.min(mewW - 1, Math.ceil(x1 + pad)), Math.min(mewH - 1, Math.ceil(y1 + pad))];
}

function mewEllC(cx: number, cy: number, rx: number, ry: number, fill: MewFill, alpha: number, soft = 2.2): void {
  const [x0, y0, x1, y1] = mewBoxC(cx, cy, rx, ry, soft + 3);
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [lx, ly] = mewToLocal(x, y);
      const qx = (lx - cx) / rx;
      const qy = (ly - cy) / ry;
      const q = Math.sqrt(qx * qx + qy * qy);
      const cov = mewCov((q - 1) * m, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, lx, ly), alpha * cov);
    }
  }
}
function mewDiscW(cx: number, cy: number, r: number, fill: MewFill, alpha: number, soft = 2.2): void {
  const x0 = Math.max(0, Math.floor(cx - r - soft - 3));
  const x1 = Math.min(mewW - 1, Math.ceil(cx + r + soft + 3));
  const y0 = Math.max(0, Math.floor(cy - r - soft - 3));
  const y1 = Math.min(mewH - 1, Math.ceil(cy + r + soft + 3));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy) - r;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}
function mewSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}
function mewSegC(ax: number, ay: number, bx: number, by: number, w: number, fill: MewFill, alpha: number, soft = 2): void {
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2;
  const rr = Math.hypot(bx - ax, by - ay) / 2 + w;
  const [x0, y0, x1, y1] = mewBoxC(cx, cy, rr, rr, soft + 3);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [lx, ly] = mewToLocal(x, y);
      const d = mewSegDist(lx, ly, ax, ay, bx, by) - w / 2;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, lx, ly), alpha * cov);
    }
  }
}
function mewSegW(ax: number, ay: number, bx: number, by: number, w: number, fill: MewFill, alpha: number, soft = 2): void {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - w - soft - 3));
  const x1 = Math.min(mewW - 1, Math.ceil(Math.max(ax, bx) + w + soft + 3));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - w - soft - 3));
  const y1 = Math.min(mewH - 1, Math.ceil(Math.max(ay, by) + w + soft + 3));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = mewSegDist(x, y, ax, ay, bx, by) - w / 2;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}
function mewArcC(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, fill: MewFill, alpha: number, soft = 2): void {
  const [x0, y0, x1, y1] = mewBoxC(cx, cy, rx + w, ry + w, soft + 3);
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [lx, ly] = mewToLocal(x, y);
      const dx = lx - cx;
      const dy = ly - cy;
      const ang = Math.atan2(dy / ry, dx / rx);
      if (ang < a0 || ang > a1) continue;
      const q = Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
      const d = Math.abs((q - 1) * m) - w / 2;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, lx, ly), alpha * cov);
    }
  }
}
function mewArcW(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, fill: MewFill, alpha: number, soft = 2): void {
  const x0 = Math.max(0, Math.floor(cx - rx - w - soft - 3));
  const x1 = Math.min(mewW - 1, Math.ceil(cx + rx + w + soft + 3));
  const y0 = Math.max(0, Math.floor(cy - ry - w - soft - 3));
  const y1 = Math.min(mewH - 1, Math.ceil(cy + ry + w + soft + 3));
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const ang = Math.atan2(dy / ry, dx / rx);
      if (ang < a0 || ang > a1) continue;
      const q = Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
      const d = Math.abs((q - 1) * m) - w / 2;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}
function mewPolyC(pts: ReadonlyArray<readonly [number, number]>, fill: MewFill, alpha: number, soft = 3): void {
  let cx = 0, cy = 0, rr = 0;
  for (const [px, py] of pts) { cx += px; cy += py; }
  cx /= pts.length; cy /= pts.length;
  for (const [px, py] of pts) rr = Math.max(rr, Math.hypot(px - cx, py - cy));
  const [x0, y0, x1, y1] = mewBoxC(cx, cy, rr, rr, soft + 3);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [lx, ly] = mewToLocal(x, y);
      let inside = false;
      let dmin = 1e9;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        dmin = Math.min(dmin, mewSegDist(lx, ly, ax, ay, bx, by));
        if ((ay > ly) !== (by > ly) && lx < ((bx - ax) * (ly - ay)) / (by - ay) + ax) inside = !inside;
      }
      const cov = mewCov(inside ? -dmin : dmin, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, lx, ly), alpha * cov);
    }
  }
}
function mewPolyW(pts: ReadonlyArray<readonly [number, number]>, fill: MewFill, alpha: number, soft = 3): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [px, py] of pts) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
  x0 = Math.max(0, Math.floor(x0 - soft - 3)); y0 = Math.max(0, Math.floor(y0 - soft - 3));
  x1 = Math.min(mewW - 1, Math.ceil(x1 + soft + 3)); y1 = Math.min(mewH - 1, Math.ceil(y1 + soft + 3));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let inside = false;
      let dmin = 1e9;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        dmin = Math.min(dmin, mewSegDist(x, y, ax, ay, bx, by));
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      const cov = mewCov(inside ? -dmin : dmin, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}
function mewRoundRectW(cx: number, cy: number, w: number, h: number, r: number, fill: MewFill, alpha: number, soft = 2.5): void {
  const x0 = Math.max(0, Math.floor(cx - w / 2 - soft - 3));
  const x1 = Math.min(mewW - 1, Math.ceil(cx + w / 2 + soft + 3));
  const y0 = Math.max(0, Math.floor(cy - h / 2 - soft - 3));
  const y1 = Math.min(mewH - 1, Math.ceil(cy + h / 2 + soft + 3));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const qx = Math.abs(x - cx) - (w / 2 - r);
      const qy = Math.abs(y - cy) - (h / 2 - r);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      const cov = mewCov(d, soft);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}
function mewSparkW(cx: number, cy: number, r: number, fill: MewFill, alpha: number): void {
  const x0 = Math.max(0, Math.floor(cx - r - 4));
  const x1 = Math.min(mewW - 1, Math.ceil(cx + r + 4));
  const y0 = Math.max(0, Math.floor(cy - r - 4));
  const y1 = Math.min(mewH - 1, Math.ceil(cy + r + 4));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = (Math.abs(x - cx) / r) ** 0.55 + (Math.abs(y - cy) / r) ** 0.55;
      const cov = mewCov((t - 1) * r * 0.4, 3);
      if (cov > 0) mewPut(x, y, mewFillAt(fill, x, y), alpha * cov);
    }
  }
}

// Palette
const mewBgTop: MewCol = [255, 247, 232];
const mewBgEdge: MewCol = [240, 198, 146];
const mewFurLight: MewCol = [250, 232, 198];
const mewFurBase: MewCol = [238, 200, 140];
const mewFurShade: MewCol = [216, 164, 104];
const mewFurDark: MewCol = [205, 152, 88];
const mewStripe: MewCol = [198, 138, 72];
const mewCream: MewCol = [255, 251, 241];
const mewPink: MewCol = [248, 170, 186];
const mewPinkDeep: MewCol = [240, 143, 166];
const mewBrown: MewCol = [110, 72, 42];
const mewBlush: MewCol = [248, 162, 172];
const mewGold: MewCol = [255, 208, 116];

// Background: warm radial glow + soft bokeh.
for (let y = 0; y < mewH; y++) {
  for (let x = 0; x < mewW; x++) {
    const d = Math.hypot(x - 512, y - 440) / 760;
    const t = Math.min(1, d * d * 1.15);
    const c = mewMix(mewBgTop, mewBgEdge, t);
    const i = (y * mewW + x) * 3;
    mewBuf[i] = c[0]; mewBuf[i + 1] = c[1]; mewBuf[i + 2] = c[2];
  }
}
for (let k = 0; k < 16; k++) {
  const bx = 60 + mewRnd() * 904;
  const by = 50 + mewRnd() * 700;
  const br = 26 + mewRnd() * 74;
  mewDiscW(bx, by, br, mewCream, 0.05 + mewRnd() * 0.07, br * 0.9);
}
// Ground shadow.
mewEllC(0, 356, 320, 42, [196, 140, 84], 0.2, 70);

// Ears (behind the head).
mewPolyC([[-302, -168], [-252, -348], [-138, -228], [-172, -148]], mewFurShade, 1, 5);
mewPolyC([[302, -168], [252, -348], [138, -228], [172, -148]], mewFurShade, 1, 5);
mewPolyC([[-266, -202], [-242, -302], [-174, -222]], mewPink, 0.95, 5);
mewPolyC([[266, -202], [242, -302], [174, -222]], mewPink, 0.95, 5);

// Head with a warm light gradient.
const mewHeadFill = (lx: number, ly: number): MewCol => {
  const t = Math.min(1, Math.max(0, (ly + 305) / 610));
  let c = mewMix(mewFurLight, mewFurShade, t * 0.62);
  const glow = Math.max(0, 1 - Math.hypot(lx + 150, ly + 170) / 430);
  c = mewMix(c, mewCream, glow * 0.35);
  return c;
};
mewEllC(0, 0, 335, 305, mewHeadFill, 1, 2.5);
// Cheek fluff.
mewEllC(-262, 118, 118, 148, mewHeadFill, 1, 3);
mewEllC(262, 118, 118, 148, mewHeadFill, 1, 3);
mewArcC(0, 0, 333, 303, -Math.PI, Math.PI, 5, mewFurDark, 0.13, 3);
// Muzzle lightening.
mewEllC(0, 96, 128, 84, mewCream, 0.5, 26);

// Tabby forehead stripes.
for (const sx of [-92, -32, 32, 92]) {
  mewSegC(sx, -262, sx * 0.9, -214, 11, mewStripe, 0.7, 3);
  mewSegC(sx * 0.9, -214, sx * 0.78, -186, 8, mewStripe, 0.5, 3);
}
// Cheek stripes.
for (const s of [-1, 1]) {
  mewSegC(s * 252, 6, s * 196, 22, 10, mewStripe, 0.55, 3);
  mewSegC(s * 258, 58, s * 204, 66, 9, mewStripe, 0.45, 3);
}

// Eyes: huge, glossy, amber.
function mewEye(ex: number, ey: number): void {
  mewEllC(ex, ey + 8, 72, 68, [160, 110, 64], 0.22, 16);
  const iris = (lx: number, ly: number): MewCol => {
    const r = Math.min(1, Math.hypot(lx - ex, ly - ey) / 60);
    let c = mewMix([255, 218, 118], [233, 166, 62], Math.min(1, r * 1.4));
    c = mewMix(c, [140, 90, 32], Math.max(0, (r - 0.78) / 0.22) * 0.9);
    return c;
  };
  mewEllC(ex, ey, 60, 60, iris, 1, 2);
  mewEllC(ex, ey + 2, 19, 33, [38, 24, 16], 1, 2);
  mewEllC(ex - 18, ey - 20, 15, 15, [255, 255, 255], 0.98, 2);
  mewEllC(ex + 16, ey + 18, 7, 7, [255, 255, 255], 0.85, 2);
  mewArcC(ex, ey - 2, 63, 61, -Math.PI + 0.12, -0.12, 8, mewBrown, 0.95, 2);
  mewArcC(ex, ey + 4, 58, 56, 0.35, Math.PI - 0.35, 4, [170, 120, 70], 0.5, 2);
  const s = ex < 0 ? -1 : 1;
  mewSegC(ex + s * 52, ey - 38, ex + s * 72, ey - 52, 6, mewBrown, 0.9, 2);
  mewSegC(ex + s * 58, ey - 24, ex + s * 78, ey - 30, 5, mewBrown, 0.8, 2);
}
mewEye(-138, -42);
mewEye(138, -42);

// Nose and w-mouth.
mewEllC(0, 62, 27, 17, mewPinkDeep, 1, 2.5);
mewPolyC([[-24, 66], [24, 66], [0, 86]], mewPinkDeep, 1, 3);
mewEllC(-8, 56, 8, 5, [255, 220, 228], 0.9, 2);
mewSegC(0, 84, 0, 94, 5, mewBrown, 0.85, 2);
mewArcC(-25, 90, 25, 19, 0.08, Math.PI - 0.08, 6, mewBrown, 0.9, 2);
mewArcC(25, 90, 25, 19, 0.08, Math.PI - 0.08, 6, mewBrown, 0.9, 2);

// Blush and muzzle freckles.
mewEllC(-196, 84, 52, 30, mewBlush, 0.38, 20);
mewEllC(196, 84, 52, 30, mewBlush, 0.38, 20);
for (const s of [-1, 1]) {
  for (const [fx, fy] of [[58, 74], [76, 84], [62, 92]] as const) {
    mewEllC(s * fx, fy, 3.2, 3.2, mewBrown, 0.3, 1.5);
  }
}
// Whiskers.
for (const s of [-1, 1]) {
  mewSegC(s * 70, 66, s * 190, 44, 3.4, [255, 252, 246], 0.75, 1.6);
  mewSegC(s * 72, 82, s * 196, 84, 3.4, [255, 252, 246], 0.7, 1.6);
  mewSegC(s * 68, 98, s * 184, 122, 3.2, [255, 252, 246], 0.6, 1.6);
}

// Fur texture: strokes hugging the silhouette and a soft rim shade.
for (let k = 0; k < 300; k++) {
  const a = mewRnd() * Math.PI * 2;
  const px = Math.cos(a) * 335;
  const py = Math.sin(a) * 305;
  const len = 12 + mewRnd() * 16;
  const nx = Math.cos(a);
  const ny = Math.sin(a);
  const tx = -ny;
  const ty = nx;
  const tone = mewRnd();
  const col = tone < 0.5 ? mewFurBase : tone < 0.8 ? mewFurShade : mewFurLight;
  mewSegC(px - tx * len * 0.3 - nx * 2, py - ty * len * 0.3 - ny * 2, px + tx * len * 0.7 + nx * 4, py + ty * len * 0.7 + ny * 4, 3.2, col, 0.32, 2);
}
// Ear tufts.
for (const s of [-1, 1]) {
  mewSegC(s * 252, -344, s * 266, -366, 4, mewFurDark, 0.65, 2);
  mewSegC(s * 246, -342, s * 244, -362, 3.6, mewFurDark, 0.55, 2);
}

// Body, chest fluff and paws.
mewSegC(268, 296, 288, 206, 122, mewFurBase, 1, 3);
mewEllC(0, 356, 312, 162, (lx, ly) => mewMix(mewFurLight, mewFurBase, Math.min(1, Math.max(0, (ly - 240) / 260)) * 0.8), 1, 10);
mewEllC(0, 330, 170, 92, [253, 243, 224], 0.5, 34);
for (let k = 0; k < 90; k++) {
  const a = mewRnd() * Math.PI;
  const px = Math.cos(a) * 164;
  const py = 330 + Math.sin(a) * 86;
  mewSegC(px, py, px + Math.cos(a) * 9, py + Math.sin(a) * 9, 3.4, mewFurLight, 0.22, 2);
}
// Left paw peeking.
mewEllC(-272, 318, 86, 58, mewFurBase, 1, 3);
mewEllC(-272, 334, 23, 16, mewPink, 0.95, 2);
mewEllC(-300, 308, 10, 10, mewPink, 0.95, 2);
mewEllC(-272, 300, 10, 10, mewPink, 0.95, 2);
mewEllC(-244, 308, 10, 10, mewPink, 0.95, 2);
// Raised waving paw.
mewEllC(292, 168, 72, 80, mewFurBase, 1, 3);
mewArcC(292, 168, 70, 78, 0.2, Math.PI - 0.2, 5, mewFurDark, 0.18, 3);
mewEllC(292, 194, 29, 22, mewPink, 1, 2);
mewEllC(258, 132, 12.5, 12.5, mewPink, 1, 2);
mewEllC(292, 122, 12.5, 12.5, mewPink, 1, 2);
mewEllC(326, 132, 12.5, 12.5, mewPink, 1, 2);
mewSegC(275, 148, 275, 164, 4, mewBrown, 0.45, 2);
mewSegC(309, 148, 309, 164, 4, mewBrown, 0.45, 2);

// Sparkles and the little greeting bubble.
mewSparkW(168, 238, 24, mewGold, 0.9);
mewSparkW(872, 596, 18, mewGold, 0.85);
mewSparkW(120, 470, 14, mewGold, 0.7);
mewDiscW(216, 330, 5, mewGold, 0.8, 2);
mewDiscW(896, 330, 5, mewGold, 0.8, 2);
mewPolyW([[800, 398], [828, 478], [836, 402]], [255, 255, 255], 0.97, 3);
mewRoundRectW(828, 352, 196, 102, 38, [255, 255, 255], 0.97, 2.5);
const mewInk: MewCol = [107, 74, 47];
mewSegW(784, 332, 784, 376, 7, mewInk, 1, 2);
mewArcW(797, 358, 13, 14, -Math.PI, 0, 7, mewInk, 1, 2);
mewSegW(810, 358, 810, 376, 7, mewInk, 1, 2);
mewSegW(828, 346, 828, 376, 7, mewInk, 1, 2);
mewDiscW(828, 334, 4.4, mewInk, 1, 1.6);
mewSegW(850, 332, 850, 364, 7, mewInk, 1, 2);
mewDiscW(850, 376, 4.4, mewInk, 1, 1.6);

// Gentle vignette.
for (let y = 0; y < mewH; y++) {
  for (let x = 0; x < mewW; x++) {
    const d = Math.hypot(x - 512, y - 512) / 724;
    const f = 1 - 0.1 * Math.min(1, Math.max(0, (d - 0.55) / 0.5));
    const i = (y * mewW + x) * 3;
    mewBuf[i] *= f; mewBuf[i + 1] *= f; mewBuf[i + 2] *= f;
  }
}

// PNG encode (deterministic: fixed filter, fixed zlib level).
const mewCrcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  mewCrcTable[n] = c >>> 0;
}
function mewCrc(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = mewCrcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function mewChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, mewCrc(out.subarray(4, 8 + data.length)));
  return out;
}
const mewRaw = new Uint8Array(mewH * (1 + mewW * 3));
for (let y = 0; y < mewH; y++) {
  const row = y * (1 + mewW * 3);
  mewRaw[row] = 0;
  for (let x = 0; x < mewW; x++) {
    const i = (y * mewW + x) * 3;
    const o = row + 1 + x * 3;
    mewRaw[o] = Math.min(255, Math.max(0, Math.round(mewBuf[i])));
    mewRaw[o + 1] = Math.min(255, Math.max(0, Math.round(mewBuf[i + 1])));
    mewRaw[o + 2] = Math.min(255, Math.max(0, Math.round(mewBuf[i + 2])));
  }
}
const mewIhdr = new Uint8Array(13);
{
  const dv = new DataView(mewIhdr.buffer);
  dv.setUint32(0, mewW);
  dv.setUint32(4, mewH);
  mewIhdr[8] = 8;
  mewIhdr[9] = 2;
}
const mewPngParts = [
  new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  mewChunk("IHDR", mewIhdr),
  mewChunk("IDAT", deflateSync(mewRaw, { level: 9 })),
  mewChunk("IEND", new Uint8Array(0)),
];
const mewPngLen = mewPngParts.reduce((s, p) => s + p.length, 0);
const mewPng = new Uint8Array(mewPngLen);
{
  let off = 0;
  for (const p of mewPngParts) { mewPng.set(p, off); off += p.length; }
}
const mewOutDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(mewOutDir, { recursive: true });
writeFileSync(`${mewOutDir}/entry.png`, mewPng);
