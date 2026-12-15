/** Whole-field tools: soft blurs, distance inside a mask, and the "inflate" that gives form. */
import type { Mask } from "./raster.ts";

/** Three box blurs, close to a Gaussian of radius `r` pixels. The edges repeat. Changes `a`. */
export function blur(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const radius = Math.max(0, Math.round(r * 0.6));
  if (radius === 0) return a;
  const b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxRows(a, b, w, h, radius);
    boxColumns(b, a, w, h, radius);
  }
  return a;
}
function boxRows(s: Float32Array, d: Float32Array, w: number, h: number, r: number) {
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = s[o]! * (r + 1);
    for (let i = 1; i <= r; i++) sum += s[o + Math.min(i, w - 1)]!;
    for (let x = 0; x < w; x++) {
      d[o + x] = sum * k;
      sum += s[o + Math.min(x + r + 1, w - 1)]! - s[o + Math.max(x - r, 0)]!;
    }
  }
}
function boxColumns(s: Float32Array, d: Float32Array, w: number, h: number, r: number) {
  const k = 1 / (2 * r + 1);
  const sum = new Float32Array(w);
  for (let x = 0; x < w; x++) sum[x] = s[x]! * (r + 1);
  for (let i = 1; i <= r; i++) {
    const o = Math.min(i, h - 1) * w;
    for (let x = 0; x < w; x++) sum[x]! += s[o + x]!;
  }
  for (let y = 0; y < h; y++) {
    const add = Math.min(y + r + 1, h - 1) * w;
    const sub = Math.max(y - r, 0) * w;
    const o = y * w;
    for (let x = 0; x < w; x++) {
      d[o + x] = sum[x]! * k;
      sum[x]! += s[add + x]! - s[sub + x]!;
    }
  }
}

/** Distance in pixels from each covered pixel to the mask's edge (chamfer). */
export function inside(m: Mask): Float32Array {
  const { w, h, data } = m;
  const d = new Float32Array(w * h);
  const D = Math.SQRT2;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]!);
  for (let i = 0; i < d.length; i++) d[i] = data[i]! >= 0.5 ? 1e6 : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i]!,
        at(x - 1, y) + 1,
        at(x, y - 1) + 1,
        at(x - 1, y - 1) + D,
        at(x + 1, y - 1) + D,
      );
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i]!,
        at(x + 1, y) + 1,
        at(x, y + 1) + 1,
        at(x + 1, y + 1) + D,
        at(x - 1, y + 1) + D,
      );
    }
  return d;
}

export interface Form {
  /** Surface direction at each pixel of the mask's box: x right, y down, z toward the eye. */
  readonly nx: Float32Array;
  readonly ny: Float32Array;
}

/**
 * Blows a flat outline up into a rounded form: solves "height of a soap film" inside the outline
 * on a small grid (a circle becomes exactly half a ball, a limb a tube) and reads the surface's
 * direction from it. `depth` under 1 flattens, over 1 swells.
 */
export function inflate(m: Mask, depth: number): Form {
  const { w, h, data } = m;
  const nx = new Float32Array(w * h);
  const ny = new Float32Array(w * h);
  if (w === 0 || h === 0) return { nx, ny };
  const cell = Math.max(1, Math.max(w, h) / 88);
  const gw = Math.ceil(w / cell) + 2;
  const gh = Math.ceil(h / cell) + 2;
  const on = new Float32Array(gw * gh);
  const count = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (Math.floor(y / cell) + 1) * gw + Math.floor(x / cell) + 1;
      on[i]! += data[y * w + x]!;
      count[i]! += 1;
    }
  for (let i = 0; i < on.length; i++) on[i] = count[i]! ? on[i]! / count[i]! : 0;
  const u = new Float32Array(gw * gh);
  const omega = 2 / (1 + Math.sin(Math.PI / Math.max(gw, gh)));
  for (let it = 0; it < 90; it++)
    for (let y = 1; y < gh - 1; y++)
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        if (on[i]! < 0.35) continue;
        const r = (u[i - 1]! + u[i + 1]! + u[i - gw]! + u[i + gw]! + 1) / 4;
        u[i] = Math.max(0, u[i]! + omega * (r - u[i]!));
      }
  const gx = new Float32Array(gw * gh);
  const gy = new Float32Array(gw * gh);
  for (let y = 1; y < gh - 1; y++)
    for (let x = 1; x < gw - 1; x++) {
      const i = y * gw + x;
      gx[i] = (u[i + 1]! - u[i - 1]!) / 2;
      gy[i] = (u[i + gw]! - u[i - gw]!) / 2;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (data[i]! <= 0) continue;
      const fx = (x + 0.5) / cell + 0.5;
      const fy = (y + 0.5) / cell + 0.5;
      const xi = Math.min(gw - 2, Math.floor(fx));
      const yi = Math.min(gh - 2, Math.floor(fy));
      const tx = fx - xi;
      const ty = fy - yi;
      const j = yi * gw + xi;
      const s = (g: Float32Array) =>
        (g[j]! * (1 - tx) + g[j + 1]! * tx) * (1 - ty) +
        (g[j + gw]! * (1 - tx) + g[j + gw + 1]! * tx) * ty;
      const a = -s(gx) * depth;
      const b = -s(gy) * depth;
      const c = Math.sqrt(Math.max(0.02, s(u)));
      const l = Math.sqrt(a * a + b * b + c * c);
      nx[i] = a / l;
      ny[i] = b / l;
    }
  return { nx, ny };
}

/** A flat top with a rounded border `width` pixels wide. */
export function bevel(m: Mask, width: number): Form {
  const { w, h } = m;
  const d = blur(inside(m), w, h, Math.max(0.8, width * 0.2));
  const nx = new Float32Array(w * h);
  const ny = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (m.data[i]! <= 0 || d[i]! > width) continue;
      const a = (x > 0 ? d[i - 1]! : 0) - (x < w - 1 ? d[i + 1]! : 0);
      const b = (y > 0 ? d[i - w]! : 0) - (y < h - 1 ? d[i + w]! : 0);
      const k = 1 - Math.max(0, d[i]!) / width;
      const l = Math.sqrt(a * a + b * b) || 1;
      const s = Math.sin(k * 1.15);
      nx[i] = (a / l) * s;
      ny[i] = (b / l) * s;
    }
  return { nx, ny };
}
