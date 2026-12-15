/**
 * Painting with strokes. A reference picture is painted from big brushes to small ones; a finer
 * brush only goes where the picture is still wrong, so large forms stay broad and eyes and edges
 * get care, as a painter works. Strokes follow the form.
 */
import { blur } from "../core/field.ts";
import { clamp, noise, rng, smooth } from "../core/noise.ts";
import type { Canvas } from "../paint/canvas.ts";
import { frame, type Frame } from "./light.ts";

export interface BrushOptions {
  /** Brush radii in pixels, biggest first. */
  readonly radii: readonly number[];
  readonly length: number;
  /** How wrong a place must be before a finer brush goes there, 0..1. */
  readonly tolerance: number;
  readonly opacity: number;
  /** How far apart the bristles show. */
  readonly bristle: number;
  /** Colour wander from stroke to stroke. */
  readonly jitter: number;
  /** Thick paint that catches the light. */
  readonly relief: number;
  readonly seed: number;
}

export function strokes(ref: Frame, c: Canvas, o: BrushOptions): Frame {
  const { w, h } = ref;
  const out = frame(w, h);
  out.a.set(ref.a);
  const height = new Float32Array(w * h);
  const r = rng(o.seed);
  // an underpainting, so no bare places show
  const under = soften(ref, c, Math.max(2, o.radii[0]! * 0.8));
  out.r.set(under.r);
  out.g.set(under.g);
  out.b.set(under.b);
  o.radii.forEach((radius, level) => {
    const look = soften(ref, c, radius * 0.45);
    const step = Math.max(1.5, radius * 0.95);
    const list: [number, number][] = [];
    for (let y = step / 2; y < h; y += step)
      for (let x = step / 2; x < w; x += step) {
        let worst = -1;
        let wx = 0;
        let wy = 0;
        let sum = 0;
        let n = 0;
        const q = Math.max(1, Math.floor(step / 3));
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++) {
            const px = Math.floor(x + k * q);
            const py = Math.floor(y + j * q);
            if (px < 0 || py < 0 || px >= w || py >= h) continue;
            const i = py * w + px;
            if (ref.a[i]! < 0.3) continue;
            const e =
              Math.abs(out.r[i]! - look.r[i]!) +
              Math.abs(out.g[i]! - look.g[i]!) +
              Math.abs(out.b[i]! - look.b[i]!);
            sum += e;
            n++;
            if (e > worst) {
              worst = e;
              [wx, wy] = [px, py];
            }
          }
        if (n && (level === 0 || sum / n > o.tolerance)) list.push([wx, wy]);
      }
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    for (const [x, y] of list) stroke(x, y, radius, look);
  });

  function stroke(x0: number, y0: number, radius: number, look: Frame) {
    const i0 = y0 * w + x0;
    const j = (r() - 0.5) * o.jitter;
    const warm = (r() - 0.5) * o.jitter * 0.6;
    const col = [
      clamp(look.r[i0]! + j + warm),
      clamp(look.g[i0]! + j),
      clamp(look.b[i0]! + j - warm),
    ];
    const path: [number, number][] = [[x0, y0]];
    let [x, y] = [x0, y0];
    let dir = 0;
    const steps = Math.max(2, Math.round(o.length * (0.6 + r() * 0.8)));
    for (let s = 0; s < steps; s++) {
      const i = Math.round(y) * w + Math.round(x);
      // along the form: across the way the surface turns
      let a = Math.atan2(c.nx[i]!, -c.ny[i]!);
      if (Math.abs(c.nx[i]!) + Math.abs(c.ny[i]!) < 0.08)
        a = noise(x * 0.012, y * 0.012, o.seed + 5) * Math.PI * 2;
      if (s > 0 && Math.cos(a - dir) < 0) a += Math.PI;
      if (s > 0) a = dir + clamp(wrapAngle(a - dir), -0.6, 0.6);
      else if (r() < 0.5) a += Math.PI;
      dir = a;
      const nx = x + Math.cos(a) * radius;
      const ny = y + Math.sin(a) * radius;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
      const q = Math.round(Math.min(h - 1, ny)) * w + Math.round(Math.min(w - 1, nx));
      if (ref.a[q]! < 0.3) break;
      const diff =
        Math.abs(look.r[q]! - col[0]!) +
        Math.abs(look.g[q]! - col[1]!) +
        Math.abs(look.b[q]! - col[2]!);
      if (s > 0 && diff > 0.22) break;
      [x, y] = [nx, ny];
      path.push([x, y]);
    }
    if (path.length === 1)
      path.push([x0 + Math.cos(dir) * radius * 0.4, y0 + Math.sin(dir) * radius * 0.4]);
    lay(path, radius, col as [number, number, number], r() * 1000);
  }

  function lay(
    path: readonly [number, number][],
    radius: number,
    col: readonly [number, number, number],
    seed: number,
  ) {
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    for (const [x, y] of path) {
      x0 = Math.min(x0, x - radius - 1);
      x1 = Math.max(x1, x + radius + 1);
      y0 = Math.min(y0, y - radius - 1);
      y1 = Math.max(y1, y + radius + 1);
    }
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(w - 1, Math.ceil(x1));
    y1 = Math.min(h - 1, Math.ceil(y1));
    const total = path.length - 1;
    const sd = Math.floor(seed);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (ref.a[i]! <= 0) continue;
        let best = 1e9;
        let along = 0;
        let side = 0;
        for (let s = 0; s < total; s++) {
          const [ax, ay] = path[s]!;
          const [bx, by] = path[s + 1]!;
          const dx = bx - ax;
          const dy = by - ay;
          const l2 = dx * dx + dy * dy || 1;
          const t = clamp(((x - ax) * dx + (y - ay) * dy) / l2);
          const ox = x - ax - dx * t;
          const oy = y - ay - dy * t;
          const d = ox * ox + oy * oy;
          if (d < best) {
            best = d;
            along = s + t;
            side = ox * -dy + oy * dx < 0 ? -Math.sqrt(d) : Math.sqrt(d);
          }
        }
        const d = Math.sqrt(best);
        if (d > radius) continue;
        const u = along / total;
        const hairs = noise((side / radius) * (2.5 + radius * 0.35), along * 0.35, sd);
        const dry = smooth(0.45, 1, u) * o.bristle;
        const body = smooth(radius, radius * 0.72, d);
        const k = body * o.opacity * clamp(1 - dry * smooth(0.65, 0.35, hairs) * 1.2);
        if (k <= 0.01) continue;
        const streak = (hairs - 0.5) * 0.1 * o.bristle;
        out.r[i]! += (clamp(col[0] + streak) - out.r[i]!) * k;
        out.g[i]! += (clamp(col[1] + streak) - out.g[i]!) * k;
        out.b[i]! += (clamp(col[2] + streak) - out.b[i]!) * k;
        height[i]! += (0.5 + hairs * 0.5 - height[i]!) * k;
      }
  }

  if (o.relief > 0)
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (out.a[i]! <= 0) continue;
        const lit =
          clamp(height[i]! - height[i - 1]! + height[i]! - height[i - w]!, -1, 1) * o.relief;
        out.r[i] = clamp(out.r[i]! + lit);
        out.g[i] = clamp(out.g[i]! + lit);
        out.b[i] = clamp(out.b[i]! + lit);
      }
  return out;
}

const wrapAngle = (a: number): number => {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
};

/** A blur that doesn't pull in the clear parts around the subject. */
export function soften(f: Frame, c: Canvas, radius: number): Frame {
  const { w, h } = f;
  const out = frame(w, h);
  const weight = blur(Float32Array.from(f.a), w, h, radius);
  for (const k of ["r", "g", "b"] as const) {
    const v = out[k];
    for (let i = 0; i < v.length; i++) v[i] = f[k][i]! * f.a[i]!;
    blur(v, w, h, radius);
    for (let i = 0; i < v.length; i++) v[i] = weight[i]! > 1e-4 ? v[i]! / weight[i]! : 0;
  }
  out.a.set(f.a);
  void c;
  return out;
}
