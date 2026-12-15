/**
 * Coverage of outlines on the pixel grid, with exact edges: each edge adds its signed area to
 * the pixels it crosses, and a running sum along the row turns that into coverage.
 */
import type { Ring } from "./path.ts";

/** A part of the picture: `data` covers x0..x0+w by y0..y0+h. */
export interface Mask {
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
  readonly data: Float32Array;
}

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function boundsOf(rings: readonly Ring[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings)
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]!);
      x1 = Math.max(x1, r[i]!);
      y0 = Math.min(y0, r[i + 1]!);
      y1 = Math.max(y1, r[i + 1]!);
    }
  return { x0, y0, x1, y1 };
}

const EMPTY: Mask = { x0: 0, y0: 0, w: 0, h: 0, data: new Float32Array(0) };

/**
 * Fills rings (in pixels). `union` fills each ring on its own and keeps the most covered, which
 * suits overlapping pieces; otherwise rings inside rings cut holes (even-odd by direction).
 */
export function fillRings(
  rings: readonly Ring[],
  width: number,
  height: number,
  union = false,
): Mask {
  const b = boundsOf(rings);
  if (!(b.x1 > b.x0)) return EMPTY;
  const x0 = Math.max(0, Math.floor(b.x0) - 1);
  const y0 = Math.max(0, Math.floor(b.y0) - 1);
  const x1 = Math.min(width, Math.ceil(b.x1) + 1);
  const y1 = Math.min(height, Math.ceil(b.y1) + 1);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return EMPTY;
  const out = new Float32Array(w * h);
  if (union) {
    for (const r of rings) {
      const rb = boundsOf([r]);
      const ax = Math.max(x0, Math.floor(rb.x0) - 1);
      const ay = Math.max(y0, Math.floor(rb.y0) - 1);
      const aw = Math.min(x1, Math.ceil(rb.x1) + 1) - ax;
      const ah = Math.min(y1, Math.ceil(rb.y1) + 1) - ay;
      if (aw <= 0 || ah <= 0) continue;
      const one = new Float32Array(aw * ah);
      areas([r], ax, ay, aw, ah, one);
      for (let y = 0; y < ah; y++)
        for (let x = 0; x < aw; x++) {
          const i = (y + ay - y0) * w + x + ax - x0;
          const v = one[y * aw + x]!;
          if (v > out[i]!) out[i] = v;
        }
    }
  } else areas(rings, x0, y0, w, h, out);
  return { x0, y0, w, h, data: out };
}

function areas(
  rings: readonly Ring[],
  ox: number,
  oy: number,
  w: number,
  h: number,
  out: Float32Array,
): void {
  const acc = new Float32Array(w * h + 2);
  for (const r of rings) {
    const n = r.length;
    for (let i = 0; i < n; i += 2) {
      edge(acc, w, h, r[i]! - ox, r[i + 1]! - oy, r[(i + 2) % n]! - ox, r[(i + 3) % n]! - oy);
    }
  }
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) {
      sum += acc[y * w + x]!;
      const v = Math.abs(sum);
      out[y * w + x] = v > 1 ? 1 : v < 0.002 ? 0 : v;
    }
  }
}

function edge(
  acc: Float32Array,
  w: number,
  h: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): void {
  if (ay === by) return;
  const dir = ay < by ? 1 : -1;
  if (dir < 0) [ax, ay, bx, by] = [bx, by, ax, ay];
  const slope = (bx - ax) / (by - ay);
  let x = ax;
  if (ay < 0) {
    x -= ay * slope;
    ay = 0;
  }
  const last = Math.min(h, Math.ceil(by));
  for (let y = Math.floor(ay); y < last; y++) {
    const row = y * w;
    const dy = Math.min(y + 1, by) - Math.max(y, ay);
    if (dy <= 0) continue;
    const next = x + slope * dy;
    const d = dy * dir;
    let [l, r] = x < next ? [x, next] : [next, x];
    x = next;
    l = Math.max(0, Math.min(w, l));
    r = Math.max(0, Math.min(w, r));
    const li = Math.floor(l);
    const ri = Math.ceil(r);
    if (li >= w) continue;
    if (ri <= li + 1) {
      const mid = (l + r) / 2 - li;
      acc[row + li]! += d * (1 - mid);
      if (li + 1 < w) acc[row + li + 1]! += d * mid;
    } else {
      const s = 1 / (r - l);
      const f = l - li;
      const first = 0.5 * s * (1 - f) * (1 - f);
      acc[row + li]! += d * first;
      const g = r - ri + 1;
      const am = 0.5 * s * g * g;
      if (ri === li + 2) {
        acc[row + li + 1]! += d * (1 - first - am);
      } else {
        const a1 = s * (1.5 - f);
        acc[row + li + 1]! += d * (a1 - first);
        for (let k = li + 2; k < ri - 1; k++) acc[row + k]! += d * s;
        const a2 = a1 + (ri - li - 3) * s;
        acc[row + ri - 1]! += d * (1 - a2 - am);
      }
      if (ri < w) acc[row + ri]! += d * am;
    }
  }
}

/** The covered part of `a` that is also covered by `b`. */
export function intersect(a: Mask, b: Mask): Mask {
  const out = new Float32Array(a.data.length);
  for (let y = 0; y < a.h; y++) {
    const by = y + a.y0 - b.y0;
    if (by < 0 || by >= b.h) continue;
    for (let x = 0; x < a.w; x++) {
      const bx = x + a.x0 - b.x0;
      if (bx < 0 || bx >= b.w) continue;
      out[y * a.w + x] = a.data[y * a.w + x]! * b.data[by * b.w + bx]!;
    }
  }
  return { ...a, data: out };
}
