/**
 * Fewer colours for a smaller file (session 15): up to 256, chosen from the picture itself by
 * cutting its colours in halves, with a light ordered dither so soft tones don't band.
 */
import type { Picture } from "./media.ts";

interface Box {
  readonly bins: number[];
  readonly weight: number;
  readonly axis: number;
  readonly spread: number;
}

const BITS = 5;
const SIZE = 1 << BITS;
const binOf = (r: number, g: number, b: number, a: number): number =>
  ((a >> 3) << 15) | ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

export function fewerColours(p: Picture, colours = 256): Picture {
  const n = p.w * p.h;
  if (within(p, colours - 1)) return p;
  const count = new Float64Array(SIZE ** 4);
  const sums = new Float64Array(SIZE ** 4 * 4);
  const seen: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = p.rgba[i * 4 + 3]!;
    if (!a) continue;
    const k = binOf(p.rgba[i * 4]!, p.rgba[i * 4 + 1]!, p.rgba[i * 4 + 2]!, a);
    if (!count[k]) seen.push(k);
    count[k]!++;
    for (let c = 0; c < 4; c++) sums[k * 4 + c]! += p.rgba[i * 4 + c]!;
  }
  const mean = (k: number, c: number) => sums[k * 4 + c]! / count[k]!;
  const box = (bins: number[]): Box => {
    let [axis, spread, weight] = [0, -1, 0];
    for (let c = 0; c < 4; c++) {
      let [lo, hi] = [255, 0];
      for (const k of bins) {
        const v = mean(k, c);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      // green shows most, then red
      const s = (hi - lo) * [1, 1.2, 0.8, 1][c]!;
      if (s > spread) [axis, spread] = [c, s];
    }
    for (const k of bins) weight += count[k]!;
    return { bins, weight, axis, spread };
  };
  const boxes: Box[] = seen.length ? [box(seen)] : [];
  while (boxes.length < colours - 1) {
    let at = -1;
    let most = 0;
    boxes.forEach((b, i) => {
      const s = b.bins.length > 1 ? b.spread * b.weight ** 0.35 : 0;
      if (s > most) [at, most] = [i, s];
    });
    if (at < 0) break;
    const b = boxes[at]!;
    const sorted = [...b.bins].sort((x, y) => mean(x, b.axis) - mean(y, b.axis) || x - y);
    let half = 0;
    let cut = 1;
    for (; cut < sorted.length - 1; cut++) {
      half += count[sorted[cut - 1]!]!;
      if (half >= b.weight / 2) break;
    }
    boxes.splice(at, 1, box(sorted.slice(0, cut)), box(sorted.slice(cut)));
  }
  const table = boxes.map((b) => {
    const v = [0, 0, 0, 0];
    for (const k of b.bins) for (let c = 0; c < 4; c++) v[c]! += sums[k * 4 + c]!;
    return v.map((x) => Math.round(x / b.weight));
  });
  const near = new Map<number, number>();
  const nearest = (r: number, g: number, b: number, a: number): number => {
    const k = binOf(r, g, b, a);
    const hit = near.get(k);
    if (hit !== undefined) return hit;
    let [best, least] = [0, Infinity];
    table.forEach((t, i) => {
      const d =
        (t[0]! - r) ** 2 + 1.4 * (t[1]! - g) ** 2 + 0.8 * (t[2]! - b) ** 2 + 2 * (t[3]! - a) ** 2;
      if (d < least) [best, least] = [i, d];
    });
    near.set(k, best);
    return best;
  };
  const rgba = new Uint8Array(n * 4);
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const i = (y * p.w + x) * 4;
      const a = p.rgba[i + 3]!;
      if (!a) continue;
      const d = BAYER[(y & 3) * 4 + (x & 3)]!;
      const t =
        table[
          nearest(clamp(p.rgba[i]! + d), clamp(p.rgba[i + 1]! + d), clamp(p.rgba[i + 2]! + d), a)
        ]!;
      rgba[i] = t[0]!;
      rgba[i + 1] = t[1]!;
      rgba[i + 2] = t[2]!;
      rgba[i + 3] = t[3]!;
    }
  return { w: p.w, h: p.h, rgba };
}
/** Whether a picture has so few colours already (pixel art): then it is left alone. */
function within(p: Picture, most: number): boolean {
  const seen = new Set<number>();
  for (let i = 0; i < p.rgba.length; i += 4) {
    if (!p.rgba[i + 3]) continue;
    const [r, g, b, a] = p.rgba.subarray(i, i + 4);
    seen.add(((r! << 24) | (g! << 16) | (b! << 8) | a!) >>> 0);
    if (seen.size > most) return false;
  }
  return true;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v - 7.5) * 0.5);
