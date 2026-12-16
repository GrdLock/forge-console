/**
 * The media: the same drawing as ink, gouache, watercolour, oil, pencil, cel, papercut, flat,
 * neon, realistic, gritty or pixels. Each is a real way of working, not a filter: ink spots its
 * blacks and hatches, watercolour pools at its edges, cel has a hard shadow shape.
 */
import { lightness, rgb, toHsl, fromHsl, toLinear, toSrgb, type Rgb } from "../core/color.ts";
import { blur } from "../core/field.ts";
import { clamp, fbm, hash, lerp, noise, smooth } from "../core/noise.ts";
import type { Canvas } from "../paint/canvas.ts";
import { strokes, soften } from "./brush.ts";
import { DAY, frame, realistic, tones, type Frame, type Light } from "./light.ts";

export const MEDIA = [
  "flat",
  "cel",
  "papercut",
  "ink",
  "watercolour",
  "gouache",
  "oil",
  "pencil",
  "pixel",
  "realistic",
  "gritty",
  "neon",
] as const;
export type Medium = (typeof MEDIA)[number];

export interface RenderOptions {
  readonly medium: Medium;
  readonly light?: Light;
  readonly seed: number;
  /** A line's normal width, pixels. */
  readonly line: number;
  readonly ink?: string;
  /** Pixel art: the colours to use, and pixels of the picture for one drawn pixel. */
  readonly palette?: readonly string[];
  readonly pixel?: number;
  readonly paper?: string;
  /**
   * 0 to 1: scenery and ground hold back, so what matters stands out on them. Ink and pencil keep
   * the thing's own light and dark and draw few strokes.
   */
  readonly calm?: number;
  /** Nothing to get dirty (air, a sky): the gritty medium leaves it unsoiled. */
  readonly clean?: boolean;
  /** No line round the whole: it is laid side by side with more of itself. */
  readonly open?: boolean;
}

/** 8-bit sRGB with straight alpha. */
export interface Picture {
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8Array;
}

export function render(c: Canvas, o: RenderOptions): Picture {
  return toPicture(paint(c, o));
}

export function paint(c: Canvas, o: RenderOptions): Frame {
  const light = o.light ?? DAY;
  const L = Math.max(0.8, o.line);
  switch (o.medium) {
    case "realistic":
      return realistic(c, light, { wear: 0, seed: o.seed, texture: 1 });
    case "gritty": {
      const f = realistic(c, light, {
        wear: o.clean ? 0 : 1,
        seed: o.seed,
        texture: 1.35,
      });
      return grade(f, 0.78, 1.12);
    }
    case "oil": {
      const ref = grade(realistic(c, light, { wear: 0, seed: o.seed, texture: 0.35 }), 1.12, 1.06);
      return rough(
        strokes(ref, c, {
          radii: [L * 5, L * 2.6, L * 1.3, Math.max(1, L * 0.65)],
          length: 5,
          tolerance: 0.07,
          opacity: 0.94,
          bristle: 1,
          jitter: 0.07,
          relief: 0.16,
          seed: o.seed,
        }),
        c,
        L * 0.5,
        o.seed,
      );
    }
    case "gouache":
      return rough(
        strokes(limited(c, light, o.seed), c, {
          radii: [L * 4.5, L * 2.2, L * 1.1, Math.max(0.9, L * 0.55)],
          length: 4,
          tolerance: 0.065,
          opacity: 0.97,
          bristle: 0.6,
          jitter: 0.045,
          relief: 0,
          seed: o.seed,
        }),
        c,
        L * 0.6,
        o.seed,
      );
    case "watercolour":
      return watercolour(c, light, o, L);
    case "ink":
      return inkwash(c, light, o, L);
    case "pencil":
      return pencil(c, light, o, L);
    case "cel":
      return cel(c, light, o, L);
    case "papercut":
      return papercut(c, o, L);
    case "neon":
      return neon(c, light, o, L);
    case "pixel":
      return pixel(c, light, o);
    case "flat":
      return flat(c, light);
  }
}

export function toPicture(f: Frame): Picture {
  const rgba = new Uint8Array(f.w * f.h * 4);
  for (let i = 0; i < f.a.length; i++) {
    const a = Math.round(clamp(f.a[i]!) * 255);
    if (a === 0) continue;
    rgba[i * 4] = Math.round(clamp(f.r[i]!) * 255);
    rgba[i * 4 + 1] = Math.round(clamp(f.g[i]!) * 255);
    rgba[i * 4 + 2] = Math.round(clamp(f.b[i]!) * 255);
    rgba[i * 4 + 3] = a;
  }
  return { w: f.w, h: f.h, rgba };
}

const albedo = (c: Canvas, i: number, k: number): Rgb => {
  const t = 1 + c.tex[i]! * k;
  return [toSrgb(clamp(c.r[i]! * t)), toSrgb(clamp(c.g[i]! * t)), toSrgb(clamp(c.b[i]! * t))];
};
const glowOn = (c: Canvas, i: number, v: Rgb, k = 1): Rgb => {
  const e = c.er[i]! + c.eg[i]! + c.eb[i]!;
  if (e <= 0.001) return v;
  return [
    toSrgb(clamp(toLinear(v[0]) + c.er[i]! * k)),
    toSrgb(clamp(toLinear(v[1]) + c.eg[i]! * k)),
    toSrgb(clamp(toLinear(v[2]) + c.eb[i]! * k)),
  ];
};
/** Warmer and lighter in the light, cooler and richer in the shade: how painters shift colour. */
function shift(c: Rgb, light: number, strength: number, sun: Rgb, sky: Rgb): Rgb {
  const [h, full, l] = toHsl(c);
  // a near-white has hardly any colour of its own, whatever its hue says: its shade stays quiet.
  // A dark colour does have one (a night purple, a pine green), and keeps it
  const quiet = smooth(0, 0.3, Math.max(...c) - Math.min(...c));
  const s = full * lerp(1, quiet, smooth(0.5, 0.8, l));
  if (light >= 0) {
    const t = light * strength;
    // light on a dark thing lifts it a little, not halfway to grey
    const lift = 0.3 + 0.7 * smooth(0, 0.45, l);
    const v = fromHsl(h, s * (1 - t * 0.12), l + (1 - l) * t * 0.62 * lift);
    return [
      clamp(v[0] * lerp(1, sun[0], t)),
      clamp(v[1] * lerp(1, sun[1], t)),
      clamp(v[2] * lerp(1, sun[2], t)),
    ];
  }
  const t = -light * strength;
  const v = fromHsl(h, clamp(s * (1 + t * 0.12)), l * (1 - t * 0.68));
  const cool = t * 0.5;
  return [
    clamp(v[0] * lerp(1, sky[0] * 0.95, cool)),
    clamp(v[1] * lerp(1, sky[1] * 0.97, cool)),
    clamp(v[2] * lerp(1, sky[2] * 1.12, cool) + cool * 0.025),
  ];
}

function each(c: Canvas, put: (i: number, x: number, y: number) => void): void {
  for (let y = 0; y < c.h; y++)
    for (let x = 0; x < c.w; x++) {
      const i = y * c.w + x;
      if (c.a[i]! > 0) put(i, x, y);
    }
}
const set = (f: Frame, i: number, v: Rgb, a: number) => {
  f.r[i] = v[0];
  f.g[i] = v[1];
  f.b[i] = v[2];
  f.a[i] = a;
};

function grade(f: Frame, sat: number, con: number): Frame {
  for (let i = 0; i < f.a.length; i++) {
    if (f.a[i]! <= 0) continue;
    const y = f.r[i]! * 0.3 + f.g[i]! * 0.59 + f.b[i]! * 0.11;
    for (const k of ["r", "g", "b"] as const)
      f[k][i] = clamp((y + (f[k][i]! - y) * sat - 0.45) * con + 0.45);
  }
  return f;
}

/** Four or five flat tones with a little wander, the base of opaque paint. */
function limited(c: Canvas, light: Light, seed: number): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0.25);
  blur(t, c.w, c.h, 1.2);
  each(c, (i, x, y) => {
    const n = (noise((x / c.scale) * 0.22, (y / c.scale) * 0.22, seed + 3) - 0.5) * 0.14;
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!) + n);
    const tone =
      lerp(-0.95, -0.5, smooth(0.2, 0.26, v)) +
      0.45 * smooth(0.4, 0.46, v) +
      0.3 * smooth(0.6, 0.67, v) +
      0.42 * smooth(0.83, 0.9, v);
    set(f, i, glowOn(c, i, shift(albedo(c, i, 0.8), tone, 0.92, light.sun, light.sky)), c.a[i]!);
  });
  return f;
}

/** Wears the outline a little, so the edge is a brush's and not a machine's. */
function rough(f: Frame, c: Canvas, amount: number, seed: number): Frame {
  if (amount < 0.3) return f;
  const soft = blur(Float32Array.from(f.a), f.w, f.h, Math.max(1.7, amount * 1.6));
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++) {
      const i = y * f.w + x;
      if (f.a[i]! <= 0) continue;
      const n = fbm(x / (amount * 5), y / (amount * 5), seed + 71, 3);
      f.a[i] = Math.min(f.a[i]!, smooth(0.3, 0.46, soft[i]! + (n - 0.5) * 0.28));
    }
  void c;
  return f;
}

interface Lines {
  /** Distance in pixels to the nearest outline, and to the nearest line between shapes. */
  readonly outer: Float32Array;
  readonly inner: Float32Array;
}
/** Where lines go: the silhouette, and where one thing meets another. */
function linesOf(c: Canvas, open = false): Lines {
  const { w, h } = c;
  const outer = new Float32Array(w * h).fill(1e6);
  const inner = new Float32Array(w * h).fill(1e6);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = c.a[i]!;
      const near = [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        y > 0 ? i - w : -1,
        y < h - 1 ? i + w : -1,
      ];
      if (a >= 0.5) {
        if (!open && near.some((j) => j < 0 || c.a[j]! < 0.5)) outer[i] = clamp(a - 0.5, 0, 0.5);
        const id = c.id[i]!;
        if (near.some((j) => j >= 0 && c.a[j]! >= 0.5 && c.id[j]! < id)) inner[i] = 0.4;
      }
    }
  spread(outer, w, h);
  spread(inner, w, h);
  return { outer, inner };
}
function spread(d: Float32Array, w: number, h: number): void {
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (x > 0) v = Math.min(v, d[i - 1]! + 1);
      if (y > 0) v = Math.min(v, d[i - w]! + 1);
      if (x > 0 && y > 0) v = Math.min(v, d[i - w - 1]! + D);
      if (x < w - 1 && y > 0) v = Math.min(v, d[i - w + 1]! + D);
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + 1);
      if (y < h - 1) v = Math.min(v, d[i + w]! + 1);
      if (x < w - 1 && y < h - 1) v = Math.min(v, d[i + w + 1]! + D);
      if (x > 0 && y < h - 1) v = Math.min(v, d[i + w - 1]! + D);
      d[i] = v;
    }
}
/** How much of a pen line is here: `width` pixels wide, soft at its edge. */
const pen = (d: number, width: number): number => clamp(width - d + 0.5);

function inkwash(c: Canvas, light: Light, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0.8);
  blur(t, c.w, c.h, 1);
  const lines = linesOf(c, o.open);
  const calm = o.calm ?? 0;
  const ink = rgb(o.ink ?? "#16131a");
  const paper = rgb(o.paper ?? "#f1e9d8");
  each(c, (i, x, y) => {
    const px = x / L;
    const py = y / L;
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const alb = albedo(c, i, 1.2);
    const dark = lightness(alb);
    const [, sat] = toHsl(alb);
    const wash = fbm(px * 0.045, py * 0.045, o.seed, 4);
    const grain = noise(px * 1.1, py * 1.1, o.seed + 2);
    // a wash of the thing's own colour over paper: strong colours stay, greys become ink
    const strength = clamp(
      0.28 + smooth(0.12, 0.4, sat) * 0.42 + (1 - dark) * 0.6 + (0.5 - wash) * 0.45,
      0.1,
      0.98,
    );
    const keep = smooth(0.12, 0.4, sat);
    const wet: Rgb = [
      lerp(ink[0], alb[0], 0.25 + keep * 0.75),
      lerp(ink[1], alb[1], 0.25 + keep * 0.75),
      lerp(ink[2], alb[2], 0.25 + keep * 0.75),
    ];
    let shade = strength * (1 - smooth(0.62, 0.95, v) * 0.55) + smooth(0.5, 0.18, v) * 0.3;
    shade = clamp(shade + (grain - 0.5) * 0.08);
    let r = lerp(paper[0], wet[0], shade);
    let g = lerp(paper[1], wet[1], shade);
    let b = lerp(paper[2], wet[2], shade);
    // a few planes of shade, each with its own hatching, then solid black
    const wobble = (fbm(px * 0.06, py * 0.06, o.seed + 5, 3) - 0.5) * 9;
    const gap = 3.4;
    const hatch = (turn: number) => {
      const u = (px * Math.cos(turn) + py * Math.sin(turn) + wobble) / gap;
      const d = Math.abs(u - Math.round(u)) * gap;
      const along = -px * Math.sin(turn) + py * Math.cos(turn);
      return { d, broken: noise(along * 0.09, Math.round(u) * 3.7, o.seed + 8) };
    };
    let black = 0;
    if (v < 0.5) {
      const q = hatch(-0.9);
      black = Math.max(
        black,
        clamp((smooth(0.5, 0.22, v) * 1.0 + 0.15 - q.d) * L * 0.9) * smooth(0.22, 0.4, q.broken),
      );
    }
    if (v < 0.3) {
      const q = hatch(0.55);
      black = Math.max(
        black,
        clamp((smooth(0.3, 0.14, v) * 0.9 - q.d) * L) * smooth(0.25, 0.4, q.broken),
      );
    }
    const dry = noise(px * 0.9 + py * 0.15, py * 0.11, o.seed + 12);
    const spot = smooth(0.24, 0.13, v + (dry - 0.5) * 0.12) * smooth(0.75, 0.45, dark);
    const solid = smooth(0.2, 0.1, dark) * smooth(0.85, 0.6, v + (dry - 0.5) * 0.3);
    black = Math.max(black, spot, solid, c.mark[i]! * smooth(0.55, 0.3, dark)) * (1 - calm);
    const press = 0.55 + noise(px * 0.07, py * 0.07, o.seed + 15) * 0.9 + smooth(0.6, 0.2, v) * 0.7;
    const lift = smooth(
      0.12,
      0.28,
      noise(px * 0.11 + 40, py * 0.11, o.seed + 19) + smooth(0.75, 0.4, v) * 0.3,
    );
    black = Math.max(black, pen(lines.outer[i]!, L * 1.15 * press) * (1 - calm * 0.3));
    black = Math.max(black, pen(lines.inner[i]!, L * 0.7 * press) * lift);
    black = clamp(black) * (0.9 + grain * 0.1);
    if (calm > 0) {
      const own = 0.8 + v * 0.35 + (0.5 - wash) * 0.3;
      r = lerp(r, clamp(alb[0] * own), calm);
      g = lerp(g, clamp(alb[1] * own), calm);
      b = lerp(b, clamp(alb[2] * own), calm);
    }
    r = lerp(r, ink[0], black);
    g = lerp(g, ink[1], black);
    b = lerp(b, ink[2], black);
    set(f, i, glowOn(c, i, [r, g, b], 0.8), c.a[i]!);
  });
  return f;
}

function watercolour(c: Canvas, light: Light, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const { w, h } = c;
  const t = tones(c, light, 0.3);
  blur(t, w, h, 2);
  const paper = rgb(o.paper ?? "#fbf6ea");
  // colour wanders a little over its borders while it is wet
  const at = (x: number, y: number): number => {
    const s = L * 0.9;
    const dx = (fbm(x / (L * 7), y / (L * 7), o.seed + 1, 3) - 0.5) * s * 4;
    const dy = (fbm(x / (L * 7) + 50, y / (L * 7), o.seed + 2, 3) - 0.5) * s * 4;
    const q = clamp(Math.round(y + dy), 0, h - 1) * w + clamp(Math.round(x + dx), 0, w - 1);
    return c.a[q]! > 0.5 ? q : y * w + x;
  };
  const lines = linesOf(c, o.open);
  const density = new Float32Array(w * h);
  each(c, (i, x, y) => {
    const q = at(x, y);
    const v = clamp(t[q]! / Math.max(0.35, c.a[q]!));
    const alb = albedo(c, q, 0.7);
    const big = fbm(x / (L * 22), y / (L * 22), o.seed + 5, 4);
    const tooth = noise(x / (L * 0.75), y / (L * 0.75), o.seed + 6);
    const pool =
      smooth(L * 1.7, L * 0.3, lines.outer[i]!) * 0.5 +
      smooth(L * 1.3, L * 0.2, lines.inner[i]!) * 0.35;
    const step =
      0.5 +
      smooth(0.66, 0.6, v) * 0.34 +
      smooth(0.42, 0.36, v) * 0.4 +
      smooth(0.22, 0.17, v) * 0.35;
    const lit = smooth(0.8, 0.92, v) * 0.42;
    const d = clamp(
      (step - lit) * (0.72 + (big - 0.5) * 1.1) + pool * 0.6 + (tooth - 0.5) * 0.12,
      0.03,
      1.9,
    );
    density[i] = d;
    // pigment: light passes through it twice, so more of it is darker and richer
    const tone = (p: number, a: number, cool: number) => {
      const absorb = -Math.log(clamp(a * cool, 0.03, 0.985));
      return p * Math.exp(-absorb * d * 1.35);
    };
    const shade = smooth(0.5, 0.25, v);
    const col: Rgb = [
      tone(paper[0], alb[0], 1 - shade * 0.12),
      tone(paper[1], alb[1], 1 - shade * 0.06),
      tone(paper[2], alb[2], 1),
    ];
    const mark = c.mark[i]! * 0.35;
    const line =
      pen(lines.outer[i]!, L * 0.45) *
      0.4 *
      smooth(0.3, 0.5, noise(x / (L * 9), y / (L * 9), o.seed + 9));
    const k = 1 - Math.max(mark * (1 - lightness(alb)), line);
    set(f, i, glowOn(c, i, [col[0] * k, col[1] * k, col[2] * k], 0.6), c.a[i]!);
  });
  return rough(f, c, L * 0.8, o.seed);
}

function pencil(c: Canvas, light: Light, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0.8);
  const lines = linesOf(c, o.open);
  const paper = rgb(o.paper ?? "#f6f1e6");
  const lead = rgb(o.ink ?? "#3a3540");
  const calm = (o.calm ?? 0) * 0.8;
  each(c, (i, x, y) => {
    const px = x / L;
    const py = y / L;
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const alb = albedo(c, i, 1);
    const dark = lightness(alb);
    const tooth = noise(px * 1.5, py * 1.5, o.seed) * 0.6 + noise(px * 3, py * 3, o.seed + 1) * 0.4;
    const curve = (fbm(px * 0.04, py * 0.04, o.seed + 3, 3) - 0.5) * 14;
    const layer = (turn: number, gap: number, k: number) => {
      const u = (px * Math.cos(turn) + py * Math.sin(turn) + curve) / gap;
      const d = Math.abs(u - Math.round(u)) * 2;
      const own = hash(
        Math.round(u),
        Math.floor((-px * Math.sin(turn) + py * Math.cos(turn)) / 22),
        k,
      );
      return clamp(1.15 - d * (0.9 + own * 0.6));
    };
    const want = clamp(0.28 + (1 - v) * 0.9 + (1 - dark) * 0.35);
    let k = layer(-0.75, 1.7, o.seed + 4) * smooth(0.05, 0.5, want);
    k = Math.max(k, layer(0.35, 1.9, o.seed + 5) * smooth(0.45, 0.8, want));
    k = Math.max(k, layer(1.3, 1.6, o.seed + 6) * smooth(0.75, 1.05, want));
    k = clamp(k * 0.75 + want * 0.35) * smooth(0.1, 0.75, tooth + want * 0.45);
    const deep = smooth(0.42, 0.15, v);
    const col: Rgb = [
      lerp(alb[0], lead[0], deep * 0.55),
      lerp(alb[1], lead[1], deep * 0.55),
      lerp(alb[2], lead[2], deep * 0.5),
    ];
    const press = 0.5 + noise(px * 0.08, py * 0.08, o.seed + 8) * 0.8;
    const ln =
      Math.max(
        pen(lines.outer[i]!, L * 0.85 * press),
        pen(lines.inner[i]!, L * 0.6 * press) * 0.85,
        c.mark[i]! * smooth(0.6, 0.3, dark),
      ) * smooth(0.02, 0.5, tooth + 0.25);
    set(
      f,
      i,
      glowOn(
        c,
        i,
        [
          lerp(lerp(lerp(paper[0], col[0], k), alb[0], calm), lead[0], ln * 0.85),
          lerp(lerp(lerp(paper[1], col[1], k), alb[1], calm), lead[1], ln * 0.85),
          lerp(lerp(lerp(paper[2], col[2], k), alb[2], calm), lead[2], ln * 0.85),
        ],
        0.6,
      ),
      c.a[i]!,
    );
  });
  return f;
}

function cel(c: Canvas, light: Light, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0.15);
  blur(t, c.w, c.h, 2);
  const lines = linesOf(c, o.open);
  const ink = rgb(o.ink ?? "#241a2e");
  each(c, (i) => {
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const aa = 0.035;
    const tone =
      -0.62 * smooth(0.45 + aa, 0.45 - aa, v) -
      0.3 * smooth(0.24 + aa, 0.24 - aa, v) +
      0.3 * smooth(0.9 - aa, 0.9 + aa, v);
    const alb = albedo(c, i, 0);
    const col = shift(alb, tone, 0.8, light.sun, light.sky);
    // the line takes a little of the colour it goes round
    const k = Math.max(pen(lines.outer[i]!, L), pen(lines.inner[i]!, L * 0.65));
    const own: Rgb = [
      lerp(ink[0], alb[0] * 0.35, 0.5),
      lerp(ink[1], alb[1] * 0.3, 0.5),
      lerp(ink[2], alb[2] * 0.4, 0.5),
    ];
    set(
      f,
      i,
      glowOn(c, i, [lerp(col[0], own[0], k), lerp(col[1], own[1], k), lerp(col[2], own[2], k)]),
      c.a[i]!,
    );
  });
  return f;
}

function papercut(c: Canvas, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const lines = linesOf(c, o.open);
  each(c, (i, x, y) => {
    const alb = albedo(c, i, 0);
    const id = c.id[i]!;
    const own = (hash(id, 3, o.seed) - 0.5) * 0.07;
    const fibre = noise(x / (L * 0.5), y / (L * 2.2), o.seed + id) - 0.5;
    const flecks = noise(x / (L * 1.4), y / (L * 1.4), o.seed + 5) - 0.5;
    const edge = Math.min(lines.outer[i]!, lines.inner[i]!);
    // a sheet's cut edge catches the light at the top left and turns away at the bottom right
    const j = i + Math.round(L * 1.2) * (c.w + 1);
    const other = j < c.a.length && c.a[j]! > 0.5 ? c.id[j]! !== id : true;
    const lit = smooth(L * 1.3, L * 0.5, edge) * (other ? -0.1 : 0.13);
    const k = (0.45 + 0.55 * c.open[i]!) * (1 + own + fibre * 0.07 + flecks * 0.05) + lit;
    set(f, i, glowOn(c, i, [clamp(alb[0] * k), clamp(alb[1] * k), clamp(alb[2] * k)]), c.a[i]!);
  });
  return f;
}

function flat(c: Canvas, light: Light): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0);
  each(c, (i) => {
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const tone = (v - 0.62) * 0.55 - (1 - c.open[i]!) * 0.15;
    set(f, i, glowOn(c, i, shift(albedo(c, i, 0), tone, 0.8, light.sun, light.sky)), c.a[i]!);
  });
  return f;
}

function neon(c: Canvas, light: Light, o: RenderOptions, L: number): Frame {
  const f = frame(c.w, c.h);
  const t = tones(c, light, 0);
  const lines = linesOf(c, o.open);
  each(c, (i) => {
    const alb = albedo(c, i, 0);
    const [hh, s] = toHsl(alb);
    const hot = fromHsl(hh, clamp(s * 1.5 + 0.1), 0.6);
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const body = 0.09 + v * 0.16;
    const d = Math.min(lines.outer[i]!, lines.inner[i]! * 1.3);
    const tube = pen(d - L * 0.8, L * 0.8) * pen(L * 0.2 - d + L * 0.6, 1.4);
    const halo = Math.exp(-d / (L * 3.2)) * 0.75;
    const mark = c.mark[i]! * 0.9;
    const k = Math.max(tube, mark);
    set(
      f,
      i,
      glowOn(c, i, [
        clamp(lerp(hot[0] * (body + halo * 0.5), lerp(hot[0], 1, 0.45), k)),
        clamp(lerp(hot[1] * (body + halo * 0.5), lerp(hot[1], 1, 0.45), k)),
        clamp(lerp(hot[2] * (body + halo * 0.5), lerp(hot[2], 1, 0.45), k)),
      ]),
      c.a[i]!,
    );
  });
  void o;
  return f;
}

/** Real pixels: a small picture in few colours with a dark outline, each pixel drawn big. */
function pixel(c: Canvas, light: Light, o: RenderOptions): Frame {
  const size = Math.max(1, Math.round(o.pixel ?? 4));
  const ref = frame(c.w, c.h);
  const t = tones(c, light, 0.2);
  // places and ground hold back: flat colour in few shades, no grain and no dots
  const calm = clamp(o.calm ?? 0);
  const l = light.from;
  const facing = clamp((l[2] / (Math.hypot(...l) || 1)) * 0.62 + 0.42);
  each(c, (i) => {
    const v = clamp(t[i]! / Math.max(0.35, c.a[i]!));
    const tone = (v - lerp(0.58, facing, calm)) * 1.5;
    set(
      ref,
      i,
      glowOn(
        c,
        i,
        shift(albedo(c, i, calm > 0 ? 0 : 0.5), clamp(tone, -1, 1), 0.75, light.sun, light.sky),
      ),
      c.a[i]!,
    );
  });
  const w = Math.max(1, Math.floor(c.w / size));
  const h = Math.max(1, Math.floor(c.h / size));
  const small: (Rgb | undefined)[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let [r, g, b, a, n] = [0, 0, 0, 0, 0];
      for (let j = 0; j < size; j++)
        for (let k = 0; k < size; k++) {
          const i = (y * size + j) * c.w + x * size + k;
          const v = ref.a[i]!;
          // the middle of the cell counts more, so thin details survive
          const m = v * (j > 0 && k > 0 && j < size - 1 && k < size - 1 ? 2 : 1);
          r += ref.r[i]! * m;
          g += ref.g[i]! * m;
          b += ref.b[i]! * m;
          n += m;
          a += v;
        }
      small.push(a / (size * size) > 0.45 ? [r / n, g / n, b / n] : undefined);
    }
  const colours = reduce(small, o.palette ?? [], Math.round(22 - calm * 12));
  const ink = rgb(o.ink ?? "#1b1426");
  const f = frame(c.w, c.h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = small[y * w + x];
      if (!v) continue;
      const open =
        x === 0 ||
        y === 0 ||
        x === w - 1 ||
        y === h - 1 ||
        !small[y * w + x - 1] ||
        !small[y * w + x + 1] ||
        !small[(y - 1) * w + x] ||
        !small[(y + 1) * w + x];
      const dither = ((x + y) % 2 ? 0.5 : -0.5) * 0.028 * (calm > 0 ? 0 : 1);
      const q = nearest([v[0] + dither, v[1] + dither, v[2] + dither], colours);
      const col: Rgb = open
        ? [
            lerp(lerp(ink[0], q[0] * 0.35, 0.45), q[0] * 0.8, calm),
            lerp(lerp(ink[1], q[1] * 0.35, 0.45), q[1] * 0.8, calm),
            lerp(lerp(ink[2], q[2] * 0.4, 0.45), q[2] * 0.85, calm),
          ]
        : q;
      for (let j = 0; j < size; j++)
        for (let k = 0; k < size; k++) set(f, (y * size + j) * c.w + x * size + k, col, 1);
    }
  return f;
}
const near = (a: Rgb, b: Rgb): number =>
  2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
function nearest(c: Rgb, list: readonly Rgb[]): Rgb {
  let best = list[0]!;
  let d = Infinity;
  for (const v of list) {
    const e = near(c, v);
    if (e < d) {
      d = e;
      best = v;
    }
  }
  return best;
}
/** The few colours that say the picture best, pulled a little toward the game's palette. */
export function reduce(
  pixels: readonly (Rgb | undefined)[],
  palette: readonly string[],
  count: number,
): Rgb[] {
  const all = pixels.filter((p): p is Rgb => p !== undefined);
  if (all.length === 0) return [[0, 0, 0]];
  let boxes: Rgb[][] = [all];
  while (boxes.length < count) {
    let at = -1;
    let most = 0;
    let axis = 0;
    boxes.forEach((b, i) => {
      for (let k = 0; k < 3; k++) {
        let [lo, hi] = [1, 0];
        for (const p of b) {
          lo = Math.min(lo, p[k]!);
          hi = Math.max(hi, p[k]!);
        }
        const size = (hi - lo) * Math.sqrt(b.length);
        if (b.length > 1 && size > most) [most, at, axis] = [size, i, k];
      }
    });
    if (at < 0) break;
    const b = [...boxes[at]!].sort((p, q) => p[axis]! - q[axis]!);
    const mid = b.length >> 1;
    boxes = [...boxes.slice(0, at), b.slice(0, mid), b.slice(mid), ...boxes.slice(at + 1)];
  }
  const wanted = palette.map(rgb);
  const out = boxes.map((b): Rgb => {
    const m: Rgb = [
      b.reduce((n, p) => n + p[0], 0) / b.length,
      b.reduce((n, p) => n + p[1], 0) / b.length,
      b.reduce((n, p) => n + p[2], 0) / b.length,
    ];
    if (!wanted.length) return m;
    const q = nearest(m, wanted);
    const k = near(m, q) < 0.03 ? 0.6 : 0;
    return [lerp(m[0], q[0], k), lerp(m[1], q[1], k), lerp(m[2], q[2], k)];
  });
  // two shades nobody can tell apart are one: a patch of the other would be a hidden mark
  const kept: Rgb[] = [];
  for (const c of out)
    if (!kept.some((v) => v.every((x, i) => Math.abs(x - c[i]!) < SAME))) kept.push(c);
  return kept;
}
/** Steps smaller than this between two colours of a pixel picture don't show. */
const SAME = 8 / 255;

export { soften };
