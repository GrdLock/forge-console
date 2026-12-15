/**
 * Lights a drawing: how bright each pixel is, and its colour in a realistic light. The media
 * start from this and simplify it in their own ways.
 */
import { toSrgb, type Rgb } from "../core/color.ts";
import { clamp, fbm, hash, noise, smooth } from "../core/noise.ts";
import { surfaceAt, type Canvas } from "../paint/canvas.ts";
import { MATERIALS } from "../paint/materials.ts";

export interface Light {
  /** Where the light comes from: x right, y down, z toward the eye. */
  readonly from: readonly [number, number, number];
  readonly sun: Rgb;
  readonly sky: Rgb;
  readonly bounce: Rgb;
  /** 1 is a plain day; a night is lower and bluer. */
  readonly exposure: number;
}
export const DAY: Light = {
  from: [-0.5, -0.62, 0.6],
  sun: [1, 0.94, 0.82],
  sky: [0.72, 0.85, 1.08],
  bounce: [1, 0.86, 0.66],
  exposure: 1,
};

/** The picture being made: sRGB 0..1 floats and coverage. */
export interface Frame {
  readonly w: number;
  readonly h: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly a: Float32Array;
}
export const frame = (w: number, h: number): Frame => ({
  w,
  h,
  r: new Float32Array(w * h),
  g: new Float32Array(w * h),
  b: new Float32Array(w * h),
  a: new Float32Array(w * h),
});

/**
 * How lit each pixel is from 0 (deep shade) to 1 (full light), with shadows, and only a little of
 * the fine bumps: what media with few tones work from.
 */
export function tones(c: Canvas, light: Light, bumps: number): Float32Array {
  const out = new Float32Array(c.w * c.h);
  const [lx, ly, lz] = unit(light.from);
  for (let i = 0; i < out.length; i++) {
    if (c.a[i]! <= 0) continue;
    const nx = c.nx[i]! + c.bx[i]! * bumps;
    const ny = c.ny[i]! + c.by[i]! * bumps;
    const nz = Math.sqrt(Math.max(0.05, 1 - c.nx[i]! ** 2 - c.ny[i]! ** 2));
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const d = (nx * lx + ny * ly + nz * lz) / l;
    out[i] = clamp((d * 0.62 + 0.42) * (0.35 + 0.65 * c.open[i]!));
  }
  return out;
}

const unit = (v: readonly [number, number, number]): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** Film-like: bright light rolls off instead of clipping. */
const film = (v: number): number => {
  const x = Math.max(0, v);
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
};

const METAL = MATERIALS.indexOf("metal");

export interface RealOptions {
  /** 0 clean, 1 grimy and worn. */
  readonly wear: number;
  readonly seed: number;
  /** Strength of fine texture. */
  readonly texture: number;
}

/** A realistic light: sun with a soft terminator, sky, bounce from the ground, highlights, rim. */
export function realistic(c: Canvas, light: Light, o: RealOptions): Frame {
  const { w, h, scale } = c;
  const f = frame(w, h);
  const [lx, ly, lz] = unit(light.from);
  const half = unit([lx, ly, lz + 1]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = c.a[i]!;
      if (a <= 0) continue;
      const s = surfaceAt(c.mat[i]!);
      const ux = x / scale;
      const uy = y / scale;
      const gx = c.nx[i]!;
      const gy = c.ny[i]!;
      const gz = Math.sqrt(Math.max(0.04, 1 - gx * gx - gy * gy));
      let nx = gx + c.bx[i]! * o.texture;
      let ny = gy + c.by[i]! * o.texture;
      let nz = gz;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const open = c.open[i]!;
      const d = nx * lx + ny * ly + nz * lz;
      const wrap = s.soft * 0.35;
      const sun = Math.pow(clamp((d + wrap) / (1 + wrap)), 1.15) * smooth(0.25, 1, open) * 3.1;
      const up = 0.5 - ny * 0.5;
      // the form's own outer edge is darker against what is behind it
      const edge = smooth(0, 0.6, gz);
      const amb = (0.35 + 0.65 * open) * (0.55 + 0.45 * edge);
      let grime = 0;
      let bare = 0;
      if (o.wear > 0) {
        const n = fbm(ux * 0.13, uy * 0.13, o.seed + 31, 5);
        const low = smooth(0.2, 1, uy / (h / scale));
        const streak = fbm(ux * 0.5, uy * 0.05, o.seed + 37, 3);
        grime =
          clamp(
            smooth(0.47, 0.74, n) * 0.75 + (1 - open) * 0.5 + low * smooth(0.5, 0.8, streak) * 0.5,
          ) * o.wear;
        const rim = smooth(0.62, 0.3, gz);
        bare = rim * smooth(0.52, 0.66, noise(ux * 1.1, uy * 1.1, o.seed + 41)) * o.wear * 0.8;
      }
      const tex = 1 + c.tex[i]! * (0.9 + o.wear * 0.5) * o.texture;
      const alb = [c.r[i]! * tex, c.g[i]! * tex, c.b[i]! * tex];
      if (o.wear > 0) {
        const mean = (alb[0]! + alb[1]! + alb[2]!) / 3;
        for (let k = 0; k < 3; k++) {
          let v = alb[k]! + (mean - alb[k]!) * 0.3 * o.wear;
          v = v + (GRIME[k]! - v) * grime * 0.75;
          alb[k] = v + (0.34 - v) * bare * (c.mat[i] === METAL ? 1 : 0.5);
        }
      }
      const spec =
        Math.pow(clamp(nx * half[0] + ny * half[1] + nz * half[2]), s.gloss) *
        s.shine *
        (1 - grime * 0.8) *
        smooth(0.4, 1, open);
      const fres = Math.pow(1 - nz, 3);
      // what a shiny thing mirrors: sky above, a hard horizon, ground below
      let mr = 0;
      let mg = 0;
      let mb = 0;
      if (s.mirror > 0) {
        const ry = 2 * nz * ny;
        const wob = (fbm(ux * 0.2, uy * 0.2, o.seed + 3, 3) - 0.5) * 0.25;
        // a flat plate facing the eye has no horizon in it, only a soft sheen
        const flat = smooth(0.4, 0.05, Math.abs(gy)) * 0.8;
        const t = smooth(-0.12 - flat, 0.1 + flat, -ry + wob);
        const high = clamp(-ry);
        mr = 0.1 + t * (0.5 + high * 0.7);
        mg = 0.1 + t * (0.56 + high * 0.75);
        mb = 0.1 + t * (0.62 + high * 0.85);
      }
      const metal = c.mat[i] === METAL ? 1 : 0;
      const m = s.mirror * (metal ? 0.85 : 0.25 + fres * 0.75) * (1 - grime);
      const term = s.soft * Math.exp(-(((d - 0.05) / 0.22) ** 2)) * 0.22 * open;
      for (let k = 0; k < 3; k++) {
        const base = alb[k]!;
        const lit =
          sun * light.sun[k]! +
          amb * (0.62 * up * light.sky[k]! + 0.26 * (1 - up) * light.bounce[k]!) +
          0.06;
        let v = base * lit * (1 - m);
        v += term * base * (k === 0 ? 1.6 : k === 1 ? 0.7 : 0.4);
        v += spec * 2.2 * light.sun[k]! * (metal ? 0.4 + base : 1);
        v +=
          (k === 0 ? mr : k === 1 ? mg : mb) *
          m *
          (metal ? 0.25 + base * 1.4 : 1) *
          (0.5 + 0.5 * open);
        v += fres * 0.22 * light.sky[k]! * open * (0.3 + base);
        v += (k === 0 ? c.er[i]! : k === 1 ? c.eg[i]! : c.eb[i]!) * 1.6;
        const out = toSrgb(film(v * 0.62 * light.exposure));
        const grain = (hash(x, y, o.seed + 9) - 0.5) * 0.018;
        (k === 0 ? f.r : k === 1 ? f.g : f.b)[i] = clamp(out + grain);
      }
      f.a[i] = a;
    }
  return f;
}
const GRIME = [0.045, 0.032, 0.02];
