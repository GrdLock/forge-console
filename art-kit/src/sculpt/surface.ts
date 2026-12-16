/**
 * Paints a sculpture's texture: what colour each place is in the game's medium. Everything is
 * worked out from the place itself (its colour, what it is made of, how deep in a fold it lies),
 * never from where it is in the texture.
 */
import { type Rgb, fromHsl, lightness, mixRgb, rgb, toHsl } from "../core/color.ts";
import { cells, clamp, fbm, noise, smooth } from "../core/noise.ts";
import { texture } from "../paint/materials.ts";
import type { Picture } from "../render/media.ts";
import type { Face, SculptStyle } from "./build.ts";
import type { Mark, Sculpture } from "./sculptor.ts";
import { field, nearest } from "./skin.ts";
import { type V3, between, dot, unit } from "./vec.ts";

export interface Patch {
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

export function paintFaces(
  faces: readonly Face[],
  patches: readonly Patch[],
  s: Sculpture,
  style: SculptStyle,
  tall: number,
  foot: number,
  side: number,
): Picture {
  const out = new Uint8ClampedArray(side * side * 4);
  const pixel = style.medium === "pixel" ? tall / 40 : 0;
  const plain = style.medium === "lowpoly" || style.medium === "flat";
  const place = { s, style, tall, foot };
  faces.forEach((f, i) => {
    const at = patches[i]!;
    const n = at.s;
    const marks = s.marks.length > 0 && !f.hard;
    const step = plain && !marks ? n : 1;
    for (let y = 0; y < n; y += step)
      for (let x = 0; x < n; x += step) {
        const u = step === n ? 0.5 : x / (n - 1);
        const v = step === n ? 0.5 : y / (n - 1);
        const on = (c: readonly V3[]): V3 =>
          between(between(c[0]!, c[1]!, u), between(c[3]!, c[2]!, u), v);
        let p = on(f.p);
        if (pixel) {
          const grid = (a: number) => (Math.floor(a / pixel) + 0.5) * pixel;
          p = [grid(p[0]), grid(p[1]), grid(p[2])];
        }
        const c = colourAt(f, p, unit(on(f.n)), place);
        for (let dy = 0; dy < step; dy++)
          for (let dx = 0; dx < step; dx++) {
            const o = ((at.y + y + dy) * side + at.x + x + dx) * 4;
            for (let k = 0; k < 3; k++) out[o + k] = Math.round(clamp(c[k]!) * 255);
            out[o + 3] = 255;
          }
      }
  });
  return { w: side, h: side, rgba: out as unknown as Picture["rgba"] };
}

/** Painted light comes mostly from above, as a game may see any side of it. */
const SUN = unit([0.3, 0.9, 0.12]);
/** What takes the player's colour is painted in light greys; the game multiplies it. */
const GREY: Rgb = [0.82, 0.82, 0.82];
const own = (c: string): Rgb => (c.startsWith("tint") ? GREY : rgb(c));
const times = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

interface Whole {
  readonly s: Sculpture;
  readonly style: SculptStyle;
  readonly tall: number;
  readonly foot: number;
}

function colourAt(f: Face, p: V3, n: V3, { s, style, tall, foot }: Whole): Rgb {
  const q = style.seed;
  const W = 90 / tall;
  const wobble = (noise(p[0] * W + 7, (p[1] + p[2]) * W, q) - 0.5) * 0.012 * tall;
  const mass = f.hard ?? nearest(s.masses, [p[0] + wobble, p[1] + wobble, p[2]]);
  let base = own(mass.color);
  for (const m of s.marks) if (!f.hard || m.all) base = marked(base, m, p, wobble);
  if (f.group === "glow" || style.medium === "flat") return base;

  // dark in folds, under the belly and near the ground
  let open = 1;
  if (s.masses.length) {
    const reach = (h: number) =>
      clamp(field(s.masses, p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h) / h);
    open = 0.5 * reach(tall * 0.035) + 0.5 * reach(tall * 0.1);
    if (f.hard) open = Math.max(open, 0.35);
  }
  const low = smooth(0, 0.16, (p[1] - foot) / tall);
  const deep = (0.5 + 0.5 * open) * (0.9 + 0.1 * n[1]) * (0.86 + 0.14 * low);
  const sun = dot(n, SUN);
  const day = clamp(0.5 + 0.5 * sun);

  // two ways along the surface, for grain and strokes
  const [ax, ay, az] = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  const K = 46 / tall;
  const [U, V] =
    ay > ax && ay > az
      ? [p[0] * K, p[2] * K]
      : ax > az
        ? [p[1] * K, p[2] * K]
        : [p[0] * K, p[1] * K];
  const toned = (k: number, warm: number): Rgb => [
    base[0] * k * (1 + warm * 0.06),
    base[1] * k * (1 + warm * 0.015),
    base[2] * k * (1 - warm * 0.06),
  ];
  switch (style.medium) {
    case "lowpoly":
      return times(base, (0.94 + 0.12 * noise(U * 0.4, V * 0.4, q)) * (0.7 + 0.3 * deep));
    case "papercut":
      return times(base, (0.95 + 0.1 * fbm(U * 1.4, V * 1.4, q, 3)) * (0.75 + 0.25 * deep));
    case "cel":
      return sun < -0.12 || open < 0.45
        ? mixRgb(times(base, 0.66), [0.16, 0.12, 0.32], 0.12)
        : base;
    case "ink": {
      const l = lightness(base);
      const hatch = noise(U * 0.5, V * 3.2, q) > 0.36 + sun * 0.5;
      const k =
        sun < -0.55 || open < 0.35
          ? 0.14
          : hatch && sun < 0
            ? 0.32
            : 0.8 + 0.35 * fbm(U * 0.3, V * 0.3, q, 3);
      return times(mixRgb(base, [l, l, l], 0.45), k);
    }
    case "gouache":
    case "oil":
    case "watercolour": {
      const strong = style.medium === "oil" ? 1.35 : style.medium === "gouache" ? 1 : 0.6;
      const [, , id] = cells(U * 0.62 + noise(U * 0.2, V * 0.2, q) * 2, V * 0.22, q);
      const bristle = noise(U * 2.6, V * 0.5, q + 3) - 0.5;
      const wash = fbm(U * 0.12, V * 0.12, q + 9, 3) - 0.5;
      const stroke = 1 + (id - 0.5) * 0.2 * strong + bristle * 0.09 * strong + wash * 0.3;
      const c = toned(
        (0.78 + 0.3 * day) * (0.55 + 0.45 * deep) * stroke,
        (day - 0.5) * 2 + (id - 0.5) * 1.4,
      );
      return style.medium === "watercolour" ? mixRgb(c, [1, 0.985, 0.95], 0.18) : c;
    }
    case "pencil": {
      const line = noise(U * 0.7 + V * 1.1, (V - U) * 4.2, q) - 0.5;
      const k = clamp(0.35 + 0.6 * day + line * 0.7 + (deep - 0.8));
      return mixRgb(times(base, 0.72), mixRgb(base, [0.98, 0.96, 0.9], 0.45), k);
    }
    case "pixel": {
      const grain = noise(p[0] * K * 2, (p[1] + p[2]) * K * 2, q);
      const c = times(base, (0.86 + 0.2 * grain) * (0.6 + 0.4 * deep));
      const step = (v: number) => Math.round(v * 9) / 9;
      return [step(c[0]), step(c[1]), step(c[2])];
    }
    case "neon":
      return times(base, 0.5 + 0.3 * deep);
    default: {
      // realistic and gritty: what it is made of, deep folds, worn and dirty places
      const [t, h] = texture(mass.material, U, V, q);
      const blotch = fbm(U * 0.09, V * 0.09, q + 21, 4) - 0.5;
      const k = (1 + t * 1.1 + (h - 0.5) * 0.22 + blotch * 0.22) * (0.42 + 0.58 * deep);
      let c = toned(k, blotch * 1.6);
      if (mass.material === "fur") {
        const bend = noise(U * 0.3, V * 0.3, q) * 1.5;
        c = times(c, 0.82 + 0.36 * noise(U * 3.4, V * 0.55 + bend, q + 5));
      }
      if (mass.material === "skin")
        c = mixRgb(c, [c[0] * 1.06, c[1] * 0.86, c[2] * 0.8], 0.5 * (1 - open) + 0.15);
      if (style.medium === "gritty") {
        const spots = fbm(U * 0.22, V * 0.22, q + 31, 5) + (1 - low) * 0.3 + (1 - open) * 0.22;
        const [hh, ss, ll] = toHsl([clamp(c[0]), clamp(c[1]), clamp(c[2])]);
        c = mixRgb(
          fromHsl(hh, ss * 0.7, ll * 0.92),
          [0.12, 0.1, 0.085],
          smooth(0.42, 0.75, spots) * 0.62,
        );
      }
      return c;
    }
  }
}

function marked(base: Rgb, m: Mark, p: V3, wobble: number): Rgb {
  const d = Math.hypot(
    (p[0] - m.at[0]) / Math.max(1e-3, m.r[0]),
    (p[1] - m.at[1] + wobble) / Math.max(1e-3, m.r[1]),
    (p[2] - m.at[2]) / Math.max(1e-3, m.r[2]),
  );
  if (d > 1 + m.soft) return base;
  const k = m.soft > 0.001 ? 1 - smooth(1 - m.soft, 1 + m.soft, d) : d < 1 ? 1 : 0;
  return mixRgb(base, own(m.color), k);
}
