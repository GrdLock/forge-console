/**
 * Painted backdrops (session 15): a level's far, middle and near scenery, made by code from the
 * layers its background already names (hills, a city, a cave…) and painted in the game's medium.
 * Each layer repeats sideways with no seam. The further away, the nearer to the sky's own colour:
 * that keeps the hero and the dangers clear of what is behind them.
 */
import {
  blank,
  createPainter,
  fromHsl,
  hex,
  lightness,
  mix,
  over,
  render,
  rgb,
  saturate,
  toHsl,
  tone,
  type Art,
  type Picture,
} from "@forge/art-kit";
import type { BackgroundsFile } from "@forge/game-lib";
import type { StyleSettings } from "./core.ts";
import { wrap } from "./ground.ts";

type Background = BackgroundsFile[string];
export type BackLayer = Background["layers"][number];

/** Layer kinds the kit paints; the rest (rain, snow, haze, views from above) stay live. */
export const PAINTED_LAYERS: ReadonlySet<string> = new Set([
  "hills",
  "far-hills",
  "mountains",
  "trees",
  "far-trees",
  "clouds",
  "cloudbank",
  "stars",
  "sun",
  "lighthouse",
  "crystals",
  "wall",
  "girders",
  "pipes",
  "machines",
  "pillars",
  "cave",
  "city",
]);

/** The sky and one or more layers, each a picture. Units are 1/720 of the screen's height. */
export interface BackdropJob {
  readonly kind: "backdrop";
  readonly id: string;
  readonly sky: readonly [string, string];
  readonly layers: readonly BackLayer[];
  /** `sky`: the whole screen behind everything; `band`: scenery on clear. */
  readonly part: "sky" | "band";
  /** How far away the band is: 1 at the horizon, 0 right behind the play. */
  readonly far: number;
  readonly night: boolean;
  readonly scale: number;
  readonly seed: number;
  readonly style: StyleSettings;
}

export const BACK_W = 1600;
const H = 720;

export interface BackdropPicture {
  readonly picture: Picture;
  /** Top of the picture, as a share of the screen's height. */
  readonly top: number;
  readonly height: number;
}

type Put = (x: number, r: number, draw: (x: number) => void) => void;

export function paintBackdrop(job: BackdropJob): BackdropPicture {
  const sky = job.part === "sky";
  const margin = 90;
  const span = sky ? 1280 : BACK_W;
  // a band is only as tall as what stands in it
  const top = sky ? 0 : Math.max(0, Math.min(...job.layers.map(reach)) - 20);
  const height = H - top;
  const { art, finish } = createPainter({
    width: span + margin,
    height,
    scale: job.scale,
    seed: job.seed,
    fall: [0.2, 0.9],
  });
  const put: Put = (x, r, draw) => {
    for (const o of [0, span, -span]) if (x + o + r > 0 && x + o - r < span + margin) draw(x + o);
  };
  const air = (c: string, far: number) => airy(c, job.sky, far, job.night);
  if (sky) paintSky(art, job, put, span + margin);
  else
    job.layers.forEach((l, i) => {
      const far = Math.min(1, job.far + 0.12 * (job.layers.length - 1 - i));
      const base = (l.y ?? 0.9) * H - top;
      DRAW[l.kind]?.({
        art,
        put,
        base,
        span,
        w: span + margin,
        h: height,
        far,
        air,
        l,
        night: job.night,
        top,
      });
    });
  const painting = finish();
  let pic: Picture | undefined;
  for (const p of painting.parts) {
    const one = render(p.canvas, { ...job.style, seed: job.seed, clean: sky });
    if (!pic) pic = blank(one.w, one.h);
    over(pic, one, 0, 0);
  }
  return {
    picture: margin
      ? wrap(pic!, Math.round(margin * job.scale), 0, job.style.medium === "pixel" ? 1 : 0)
      : pic!,
    top: top / H,
    height: height / H,
  };
}

/** A colour as seen through the air: paler, greyer and nearer the sky the further it is. */
function airy(c: string, sky: readonly [string, string], far: number, night: boolean): string {
  const haze = mix(sky[0], sky[1], 0.65);
  let v = saturate(mix(c, haze, 0.12 + far * 0.4), 0.95 - far * 0.15);
  // blue trees under a green sky would meet in the middle as grey: they keep their own hue instead
  const [own, got] = [toHsl(rgb(c)), toHsl(rgb(v))];
  const least = own[1] * (0.6 - far * 0.2);
  if (got[1] < least) v = hex(fromHsl(own[0], least, got[2]));
  // a night scene never goes to black: shapes must still read against each other
  if (night && lightness(rgb(v)) < 0.09) v = tone(v, 0.1);
  return v;
}

/** The highest point a layer gets to, in screen units. */
function reach(l: BackLayer): number {
  const base = (l.y ?? 0.9) * H;
  switch (l.kind) {
    case "mountains":
      return base - 330;
    case "city":
    case "machines":
    case "lighthouse":
      return base - 360;
    case "trees":
      return base - 300;
    case "far-trees":
      return base - 190;
    case "hills":
      return base - 170;
    case "far-hills":
      return base - 120;
    case "crystals":
      return base - 220;
    default:
      return 0;
  }
}

function paintSky(art: Art, job: BackdropJob, put: Put, w: number): void {
  const [a, b] = job.sky;
  const all = art.shape(art.rect(-10, -10, w + 20, H + 20), {
    color: { from: a, to: b, at: [0, 0, 0, H * 0.9] },
    material: "plain",
    form: "flat",
    line: false,
    lift: 0,
  });
  // broad soft clouds of the sky's own colours; a pixel sky is clean bands
  for (let i = 0; i < (job.style.medium === "pixel" ? 0 : 16); i++) {
    const y = art.random() * H;
    const c = mix(a, b, y / H);
    const t = art.random();
    put(art.random() * 1280, 260, (x) =>
      art.airbrush(x, y, 70 + t * 110, {
        color: t > 0.45 ? tone(c, job.night ? 0.12 : 0.3) : tone(c, -0.12),
        on: all,
        alpha: 0.35,
        stretch: 2.4,
      }),
    );
  }
  for (const l of job.layers) {
    const base = (l.y ?? 0.3) * H;
    const air = (c: string, far: number) => airy(c, job.sky, far, job.night);
    DRAW[l.kind]?.({
      art,
      put,
      base,
      span: 1280,
      w,
      h: H,
      far: 0.8,
      air,
      l,
      night: job.night,
      top: 0,
    });
  }
}

interface Brush {
  readonly art: Art;
  readonly put: Put;
  readonly base: number;
  readonly span: number;
  readonly w: number;
  readonly h: number;
  readonly far: number;
  readonly air: (c: string, far: number) => string;
  readonly l: BackLayer;
  readonly night: boolean;
  readonly top: number;
}

const TAU = Math.PI * 2;
/** A line across the picture that meets itself at the ends. */
const ridge = (b: Brush, height: number, waves: readonly (readonly [number, number])[]) => {
  const phase = waves.map(() => b.art.random() * TAU);
  return (x: number) =>
    b.base -
    height -
    waves.reduce((n, [k, amp], i) => n + Math.sin((x / b.span) * TAU * k + phase[i]!) * amp, 0);
};
/** A clump of leaves: a round mass with a lumpy edge, never a smooth ball. */
const clump = (art: Art, x: number, y: number, rx: number, ry: number, seed: number) => {
  const n = Math.max(7, Math.min(22, Math.round((rx + ry) / 5)));
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 4; i++) {
    const t = (i / (n * 4)) * Math.PI * 2;
    const k =
      0.9 + Math.abs(Math.sin((t * n) / 2 + seed)) * 0.16 + Math.sin(t * 3 + seed * 7) * 0.05;
    pts.push([x + Math.cos(t) * rx * k, y + Math.sin(t) * ry * k]);
  }
  return art.poly(pts);
};

const land = (
  b: Brush,
  y: (x: number) => number,
  color: string,
  material: "leaf" | "ground" | "stone" | "snow",
) => {
  const pts: [number, number][] = [];
  for (let x = -12; x <= b.w + 12; x += 12) pts.push([x, y(x)]);
  const low = Math.min(...pts.map((p) => p[1]));
  const s = b.art.shape(b.art.poly([...pts, [b.w + 12, b.h + 20], [-12, b.h + 20]]), {
    color: {
      from: tone(color, 0.12),
      to: b.air(color, Math.min(1, b.far + 0.35)),
      at: [0, low, 0, b.h],
    },
    material,
    form: "bevel",
    bevel: 14,
    lift: 6,
  });
  return s;
};

function hills(b: Brush, height: number, tufts: boolean): void {
  const { art } = b;
  const color = b.air(b.l.color, b.far);
  const y = ridge(b, height, [
    [2, height * 0.36],
    [5, height * 0.18],
    [11, height * 0.05],
  ]);
  const s = land(b, y, color, "leaf");
  // folds of the land, in soft light and shade
  for (let i = 0; i < 12; i++) {
    const x = art.random() * b.span;
    const r = 40 + art.random() * 70;
    b.put(x, r * 2.4, (px) =>
      art.airbrush(px, y(x) + r * 0.9, r, {
        color: i % 2 ? tone(color, 0.22) : tone(color, -0.25),
        on: s,
        alpha: 0.45,
        stretch: 2.2,
        turn: -14,
      }),
    );
  }
  // trees and bushes along the ridge and in clumps down the slope
  const n = tufts ? 46 : 26;
  for (let i = 0; i < n; i++) {
    const x = art.random() * b.span;
    const down = art.random() ** 2 * height * 0.9;
    const r = (tufts ? 7 : 4) * (0.6 + art.random()) * (1 + down / 160);
    const c = tone(color, -0.1 - art.random() * 0.2);
    b.put(x, 30, (px) =>
      art.shape(
        art.join(
          clump(art, px, y(x) + down - r * 0.5, r, r * 0.9, i),
          clump(art, px + r * 0.8, y(x) + down - r * 0.2, r * 0.7, r * 0.6, i + 1),
        ),
        { color: c, material: "leaf", lift: 2, line: tufts },
      ),
    );
  }
}

const DRAW: Partial<Record<string, (b: Brush) => void>> = {
  hills: (b) => hills(b, 95, true),
  "far-hills": (b) => hills({ ...b, far: Math.min(1, b.far + 0.2) }, 70, false),

  mountains(b) {
    const { art } = b;
    const color = b.air(b.l.color, b.far);
    const snow = b.air("#f4f6fa", b.far * 0.8);
    const n = 7;
    for (const row of [1, 0])
      for (let i = 0; i < n; i++) {
        const x = ((i + (row ? 0.5 : 0) + art.random() * 0.3) / n) * b.span;
        const hh = (row ? 290 : 220) * (0.65 + art.random() * 0.4);
        const half = hh * (0.62 + art.random() * 0.25);
        const peak = b.base - hh;
        const jag = Array.from({ length: 5 }, () => art.random() - 0.5);
        const c = row ? mix(color, b.air(b.l.color, 1), 0.5) : color;
        b.put(x, half + 30, (px) => {
          const left: [number, number][] = [1, 0.75, 0.5, 0.25].map((t, k) => [
            px - half * t,
            peak + hh * t + jag[k]! * 26,
          ]);
          const right: [number, number][] = [0.25, 0.5, 0.75, 1].map((t, k) => [
            px + half * t,
            peak + hh * t - jag[k]! * 26,
          ]);
          const m = art.shape(
            art.poly([
              [left[0]![0], b.h + 10],
              ...left,
              [px, peak],
              ...right,
              [right[3]![0], b.h + 10],
            ]),
            {
              color: tone(c, 0.1),
              material: "stone",
              form: "flat",
              lift: 8,
            },
          );
          // the side away from the light, along a crooked spine
          const spine: [number, number][] = [
            [px, peak],
            [px + 12 + jag[1]! * 20, peak + hh * 0.28],
            [px - 8 + jag[2]! * 24, peak + hh * 0.55],
            [px + 18, peak + hh],
          ];
          art.patch(
            art.poly([
              ...spine,
              [px + 18, b.h + 10],
              [right[3]![0], b.h + 10],
              ...[...right].reverse(),
            ]),
            {
              color: tone(c, -0.24),
              on: m,
            },
          );
          for (let k = 0; k < 6; k++) {
            const t = 0.2 + art.random() * 0.7;
            const side = art.random() > 0.5 ? 1 : -1;
            art.stroke(
              [
                [px + side * half * t * 0.2, peak + hh * t * 0.7],
                [px + side * half * t * 0.6, peak + hh * t * 1.05],
              ],
              { color: tone(c, -0.35), width: [1, 3, 0.5], on: m, alpha: 0.6, line: false },
            );
          }
          if (hh > 180) {
            const s = 0.3;
            art.patch(
              art.poly([
                [px, peak - 2],
                [px + half * s, peak + hh * s],
                [px + half * s * 0.55, peak + hh * s * 0.85],
                [px + half * s * 0.2, peak + hh * s * 1.15],
                [px - half * s * 0.25, peak + hh * s * 0.85],
                [px - half * s * 0.6, peak + hh * s * 1.1],
                [px - half * s, peak + hh * s],
              ]),
              { color: snow, on: m },
            );
            art.patch(
              art.poly([
                ...spine.slice(0, 2),
                [px + half * s * 0.55, peak + hh * s * 0.85],
                [px + half * s, peak + hh * s],
              ]),
              {
                color: tone(snow, -0.2),
                on: m,
                alpha: 0.8,
              },
            );
          }
        });
      }
  },

  trees(b) {
    const { art } = b;
    const color = b.air(b.l.color, b.far);
    land(b, ridge(b, 8, [[3, 5]]), tone(color, -0.12), "ground");
    const n = 15;
    for (let i = 0; i < n; i++) {
      const x = ((i + art.random() * 0.8) / n) * b.span;
      const hh = 150 + art.random() * 120;
      const lean = (art.random() - 0.5) * 18;
      const c = art.vary(color, 0.12);
      const lumps = Array.from(
        { length: 9 },
        () => [art.random(), art.random(), art.random()] as const,
      );
      b.put(x, 110, (px) => {
        const bark = saturate(tone(c, -0.35), 0.6);
        art.shape(
          art.limb([
            [px, b.base + 10, 8],
            [px + lean * 0.4, b.base - hh * 0.35, 5.5],
            [px + lean, b.base - hh * 0.75, 3],
          ]),
          { color: bark, material: "bark", lift: 3 },
        );
        for (const s of [-1, 1])
          art.shape(
            art.limb([
              [px + lean * 0.5, b.base - hh * 0.42, 3.4],
              [px + s * 26, b.base - hh * 0.6, 1.6],
            ]),
            { color: bark, material: "bark", lift: 1 },
          );
        const dark = tone(c, -0.22);
        art.shape(clump(art, px + lean, b.base - hh * 0.68, 58, hh * 0.27, i), {
          color: dark,
          material: "leaf",
          form: "bevel",
          bevel: 16,
          lift: 6,
        });
        for (const [p, q, r] of lumps)
          art.shape(
            clump(
              art,
              px + lean + (p - 0.5) * 96,
              b.base - hh * 0.68 + (q - 0.55) * hh * 0.5,
              16 + r * 18,
              13 + r * 13,
              p * 9,
            ),
            {
              color: tone(c, (0.5 - q) * 0.4),
              material: "leaf",
              form: "bevel",
              bevel: 9,
              lift: 3,
              depth: 0.6,
              line: false,
            },
          );
      });
    }
  },

  "far-trees"(b) {
    const { art } = b;
    const color = b.air(b.l.color, Math.min(1, b.far + 0.15));
    const y = ridge(b, 26, [
      [2, 10],
      [7, 4],
    ]);
    for (const row of [1, 0]) {
      const c = row ? mix(color, b.air(b.l.color, 1), 0.45) : color;
      for (let i = 0; i < 46; i++) {
        const x = ((i + art.random()) / 46) * b.span;
        const hh = (row ? 120 : 90) * (0.55 + art.random() * 0.6);
        const half = hh * 0.2;
        b.put(x, 40, (px) => {
          const pts: [number, number][] = [[px, y(x) - hh]];
          for (let k = 1; k <= 4; k++) {
            const w = half * (k / 4) * 1.15;
            pts.push(
              [px + w, y(x) - hh + (hh * k) / 4],
              [px + w * 0.55, y(x) - hh + (hh * k) / 4 - 3],
            );
          }
          const back = pts.slice(1).map(([a, v]) => [2 * px - a, v] as [number, number]);
          art.shape(art.poly([...pts, ...back.reverse()]), {
            color: art.vary(c, 0.1),
            material: "leaf",
            form: "bevel",
            bevel: 5,
            lift: 2,
            line: !row,
          });
        });
      }
    }
    land(b, (x) => y(x) - 4, tone(color, -0.08), "leaf");
  },

  clouds(b) {
    const { art } = b;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x = ((i + art.random() * 0.7) / n) * b.span;
      const y = b.base * (0.35 + art.random() * 1.1);
      const s = 0.7 + art.random() * 0.8;
      const lumps = Array.from({ length: 6 }, () => [art.random(), art.random()] as const);
      const c = mix(b.l.color, b.air(b.l.color, 0.6), 0.15);
      b.put(x, 150 * s, (px) => {
        art.shape(
          art.join(
            art.ellipse(px, y + 12 * s, 92 * s, 17 * s),
            ...lumps.map(([p, q], k) =>
              art.ellipse(
                px + (k - 2.5) * 25 * s + p * 12 * s,
                y - q * 16 * s - (k === 2 || k === 3 ? 14 * s : 0),
                (24 + q * 14) * s,
                (20 + p * 12) * s,
              ),
            ),
          ),
          {
            color: { from: tone(c, 0.15), to: tone(c, -0.07), at: [0, y - 40 * s, 0, y + 28 * s] },
            material: "snow",
            depth: 0.3,
            lift: 0,
            // a cloud has no outline
            line: false,
            alpha: b.l.alpha ?? 1,
          },
        );
      });
    }
  },

  cloudbank(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far * 0.6);
    for (const row of [2, 1, 0])
      for (let i = 0; i < 12; i++) {
        const x = ((i + art.random()) / 12) * b.span;
        const y = b.base - 70 * row * 0.6 + art.random() * 20;
        const r = 52 + art.random() * 40;
        b.put(x, 110, (px) =>
          art.shape(art.ellipse(px, y, r * 1.3, r * 0.8), {
            color: tone(c, row * 0.1 - 0.05),
            material: "snow",
            depth: 0.5,
            lift: 5,
            line: false,
          }),
        );
      }
    art.shape(art.rect(-10, b.base + 10, b.w + 20, b.h), {
      color: tone(c, -0.05),
      material: "snow",
      form: "flat",
      line: false,
    });
  },

  stars(b) {
    const { art } = b;
    for (let i = 0; i < 120; i++) {
      const y = art.random() * b.h * (b.l.y ?? 0.5) * 1.6;
      const r = 0.8 + art.random() ** 3 * 2.4;
      b.put(art.random() * b.span, 12, (x) => {
        art.patch(art.ellipse(x, y, r * 0.8, r * 0.8), {
          color: b.l.color,
          alpha: 0.5 + art.random() * 0.5,
        });
        if (r > 2) art.glow(x, y, r * 4, { color: b.l.color, amount: 0.35 });
      });
    }
  },

  sun(b) {
    const { art } = b;
    const x = b.span * 0.8;
    const y = (b.l.y ?? 0.2) * H;
    art.glow(x, y, 210, { color: b.l.color, amount: b.night ? 0.3 : 0.5 });
    const disc = art.shape(art.ellipse(x, y, 46, 46), {
      color: tone(b.l.color, 0.25),
      material: b.night ? "stone" : "plain",
      form: "flat",
      lift: 0,
      line: false,
    });
    if (b.night)
      for (const [dx, dy, r] of [
        [-14, -10, 9],
        [12, 6, 12],
        [-6, 18, 6],
        [18, -18, 5],
      ] as const)
        art.patch(art.ellipse(x + dx, y + dy, r, r * 0.9), {
          color: tone(b.l.color, -0.12),
          on: disc,
          alpha: 0.7,
        });
    else art.glow(x, y, 52, { color: b.l.color, amount: 0.7 });
  },

  lighthouse(b) {
    const { art } = b;
    const x = b.span * 0.62;
    const c = b.air(b.l.color, b.far);
    const pale = b.air("#efe9dc", b.far);
    art.shape(
      art.blob([
        [x - 120, b.base + 30],
        [x - 70, b.base - 30],
        [x, b.base - 44],
        [x + 80, b.base - 24],
        [x + 130, b.base + 30],
      ]),
      { color: tone(c, -0.2), material: "stone" },
    );
    const t = art.shape(
      art.poly([
        [x - 26, b.base - 40],
        [x - 15, b.base - 240],
        [x + 15, b.base - 240],
        [x + 26, b.base - 40],
      ]),
      { color: pale, material: "plaster" },
    );
    for (const k of [0, 2])
      art.patch(art.rect(x - 40, b.base - 100 - k * 50, 80, 40), { color: c, on: t });
    art.shape(art.rect(x - 12, b.base - 270, 24, 30, 2), { color: "#ffe9a8", material: "glass" });
    art.glow(x, b.base - 256, 60, { color: "#ffdf8a", amount: 1.4 });
    art.shape(
      art.poly([
        [x - 20, b.base - 268],
        [x, b.base - 296],
        [x + 20, b.base - 268],
      ]),
      { color: c, material: "metal" },
    );
  },

  crystals(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    for (let i = 0; i < 22; i++) {
      const x = ((i + art.random()) / 22) * b.span;
      const hh = 50 + art.random() * 150;
      const w = 12 + art.random() * 18;
      const lean = (art.random() - 0.5) * 50;
      b.put(x, 60, (px) => {
        const y = b.base + 8;
        const s = art.shape(
          art.poly([
            [px - w, y],
            [px - w * 0.7 + lean, y - hh * 0.8],
            [px + lean, y - hh],
            [px + w * 0.8 + lean, y - hh * 0.72],
            [px + w, y],
          ]),
          { color: c, material: "ice", form: "flat", lift: 5 },
        );
        art.patch(
          art.poly([
            [px + w * 0.1, y],
            [px + lean, y - hh],
            [px + w * 0.8 + lean, y - hh * 0.72],
            [px + w, y],
          ]),
          { color: tone(c, -0.25), on: s },
        );
        art.glow(px + lean * 0.5, y - hh * 0.5, hh * 0.4, {
          color: b.l.color,
          on: s,
          amount: 0.35,
        });
      });
    }
    land(b, ridge(b, 6, [[4, 6]]), tone(c, -0.35), "stone");
  },

  wall(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    const s = art.shape(art.rect(-10, -10, b.w + 20, b.base + 10), {
      color: { from: tone(c, -0.2), to: tone(c, 0.08), at: [0, 0, 0, b.base] },
      material: "stone",
      form: "flat",
      line: false,
    });
    // big dressed blocks, a few missing their edges
    const [bw, bh] = [100, 48];
    for (let r = 0; r * bh < b.base; r++) {
      art.stroke(
        [
          [-10, b.base - r * bh],
          [b.w + 10, b.base - r * bh],
        ],
        { color: tone(c, -0.35), width: 2, form: "groove", on: s },
      );
      for (let k = 0; k < b.span / bw; k++) {
        const t = art.random();
        b.put(k * bw + (r % 2 ? bw / 2 : 0), 70, (x) => {
          art.stroke(
            [
              [x, b.base - r * bh],
              [x, b.base - (r + 1) * bh],
            ],
            { color: tone(c, -0.35), width: 2, form: "groove", on: s },
          );
          if (t > 0.6)
            art.airbrush(x + bw / 2, b.base - (r + 0.5) * bh, 34, {
              color: tone(c, t > 0.8 ? 0.16 : -0.22),
              on: s,
              alpha: 0.5,
            });
        });
      }
    }
    art.shape(art.rect(-10, b.base - 10, b.w + 20, 24), {
      color: tone(c, 0.05),
      material: "stone",
      form: "bevel",
      bevel: 4,
      lift: 5,
    });
    // a floor in front of it; a wall that ends high up is a ceiling's edge, with the view below it
    if (b.base > 0.6 * b.h && b.base < b.h)
      art.shape(art.rect(-10, b.base + 12, b.w + 20, b.h), {
        color: tone(c, -0.3),
        material: "ground",
        form: "flat",
        line: false,
      });
  },

  pillars(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    const n = 5;
    const gap = b.span / n;
    for (let i = 0; i < n; i++)
      b.put((i + 0.5) * gap, gap, (x) => {
        const y = b.base;
        // the arch to the next column
        art.shape(
          art.path(
            `M${x} -20 L${x + gap} -20 L${x + gap} 170 Q${x + gap - 14} 64 ${x + gap / 2} 58 Q${x + 14} 64 ${x} 170 Z`,
          ),
          { color: tone(c, -0.12), material: "stone", form: "bevel", bevel: 7, lift: 8 },
        );
        for (let k = 0; k < 9; k++) {
          const a = Math.PI * (0.08 + (k / 8) * 0.84);
          art.stroke(
            [
              [x + gap / 2 - Math.cos(a) * gap * 0.46, 165 - Math.sin(a) * 106],
              [x + gap / 2 - Math.cos(a) * gap * 0.53, 158 - Math.sin(a) * 138],
            ],
            { color: tone(c, -0.4), width: 1.6, form: "groove" },
          );
        }
        const col = art.shape(art.rect(x - 24, 150, 48, y - 150), {
          color: c,
          material: "stone",
          lift: 9,
        });
        for (const f of [-13, -4, 5, 14])
          art.stroke(
            [
              [x + f, 170],
              [x + f, y - 20],
            ],
            { color: tone(c, -0.3), width: 2.4, form: "groove", on: col },
          );
        art.shape(art.rect(x - 34, 134, 68, 24, 3), {
          color: tone(c, 0.08),
          material: "stone",
          form: "bevel",
          bevel: 4,
          lift: 5,
        });
        art.shape(art.rect(x - 32, y - 24, 64, 30, 3), {
          color: tone(c, 0.04),
          material: "stone",
          form: "bevel",
          bevel: 4,
          lift: 4,
        });
      });
    art.shape(art.rect(-10, b.base + 2, b.w + 20, b.h), {
      color: tone(c, -0.25),
      material: "stone",
      form: "flat",
      line: false,
    });
  },

  girders(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    const n = 6;
    const gap = b.span / n;
    for (let i = 0; i < n; i++)
      b.put(i * gap, gap, (x) => {
        art.shape(art.rect(x - 11, 0, 22, b.h + 10), {
          color: tone(c, -0.1),
          material: "rust",
          form: "bevel",
          bevel: 3,
          lift: 6,
        });
        for (const s of [0, 1])
          art.shape(
            art.limb([
              [x, b.base + (s ? 0 : 66), 4],
              [x + gap, b.base + (s ? 66 : 0), 4],
            ]),
            { color: tone(c, -0.18), material: "metal", lift: 3 },
          );
      });
    for (const dy of [0, 66]) {
      const s = art.shape(art.rect(-10, b.base + dy - 9, b.w + 20, 18), {
        color: c,
        material: "metal",
        form: "bevel",
        bevel: 4,
        lift: 6,
      });
      for (let k = 0; k < 40; k++)
        b.put((k / 40) * b.span + 8, 3, (x) =>
          art.patch(art.ellipse(x, b.base + dy, 2, 2), {
            color: tone(c, -0.3),
            form: "ridge",
            on: s,
          }),
        );
    }
  },

  pipes(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    for (let i = 0; i < 4; i++) {
      const y = 60 + i * 130 + art.random() * 40;
      const r = 10 + art.random() * 14;
      const tint = art.vary(c, 0.2);
      art.shape(art.rect(-20, y - r, b.w + 40, r * 2), {
        color: tint,
        material: i % 2 ? "rust" : "metal",
        lift: 8,
      });
      for (let k = 0; k < 6; k++)
        b.put(((k + art.random() * 0.5) / 6) * b.span, 60, (x) => {
          art.shape(art.rect(x - 7, y - r - 5, 14, r * 2 + 10, 3), {
            color: tone(tint, -0.12),
            material: "metal",
            form: "bevel",
            bevel: 3,
            lift: 4,
          });
          if (k % 3 === 0)
            art.shape(art.rect(x + 30 - r * 0.7, y, r * 1.4, b.h), {
              color: tone(tint, -0.06),
              material: "metal",
              lift: 6,
            });
        });
    }
  },

  machines(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    for (let i = 0; i < 9; i++) {
      const x = ((i + art.random() * 0.4) / 9) * b.span;
      const hh = 120 + art.random() * 190;
      const w = 46 + art.random() * 60;
      const t = art.random();
      const tint = art.vary(c, 0.14);
      b.put(x, w + 60, (px) => {
        const y = b.base;
        if (t < 0.35) {
          const s = art.shape(art.rect(px - w * 0.3, y - hh * 1.1, w * 0.6, hh * 1.1 + 10), {
            color: tint,
            material: "brick",
            lift: 7,
          });
          for (const k of [0.08, 0.2])
            art.patch(art.rect(px - w, y - hh * (1.1 - k), w * 2, 10), {
              color: b.air("#b84a3a", b.far),
              on: s,
            });
        } else if (t < 0.7) {
          art.shape(
            art.path(
              `M${px - w} ${y + 8} L${px - w} ${y - hh * 0.6} Q${px} ${y - hh * 0.85} ${px + w} ${y - hh * 0.6} L${px + w} ${y + 8} Z`,
            ),
            { color: tint, material: "metal", lift: 8 },
          );
          for (let k = 1; k < 4; k++)
            art.stroke(
              [
                [px - w, y - hh * 0.17 * k],
                [px, y - hh * 0.17 * k + 6],
                [px + w, y - hh * 0.17 * k],
              ],
              { color: tone(tint, -0.35), width: 2, form: "groove" },
            );
        } else {
          const s = art.shape(art.rect(px - w, y - hh * 0.7, w * 2, hh * 0.7 + 10), {
            color: tint,
            material: "rust",
            form: "bevel",
            bevel: 5,
            lift: 8,
          });
          // a saw-tooth roof and two rows of tall windows
          const teeth = Math.max(2, Math.round(w / 26));
          for (let k = 0; k < teeth; k++) {
            const x0 = px - w + (k * 2 * w) / teeth;
            const x1 = x0 + (2 * w) / teeth;
            art.shape(
              art.poly([
                [x0, y - hh * 0.7 + 2],
                [x0, y - hh * 0.7 - 24],
                [x1, y - hh * 0.7 + 2],
              ]),
              { color: tone(tint, -0.12), material: "metal", form: "flat", lift: 2 },
            );
          }
          for (let wx = px - w + 16; wx < px + w - 10; wx += 26)
            for (const [row, wy] of [y - hh * 0.5, y - hh * 0.22].entries()) {
              const on = (Math.round(wx * 7 + t * 90) + row) % 3 === 0 && (b.night || row === 0);
              art.patch(art.rect(wx - 6, wy - 14, 12, 26), {
                color: on ? "#f0b060" : tone(tint, -0.45),
                on: s,
                form: "groove",
              });
              if (on) art.glow(wx, wy, 18, { color: "#ffb45a", on: s, amount: 0.4 });
            }
        }
      });
    }
    art.shape(art.rect(-10, b.base, b.w + 20, b.h), {
      color: tone(c, -0.25),
      material: "ground",
      form: "flat",
      line: false,
    });
  },

  cave(b) {
    const { art } = b;
    const c = b.air(b.l.color, b.far);
    const wall = art.shape(art.rect(-10, -10, b.w + 20, b.h + 20), {
      color: { from: tone(c, -0.35), to: tone(c, 0.02), at: [0, 0, 0, b.base] },
      material: "stone",
      form: "flat",
      line: false,
    });
    for (let i = 0; i < 16; i++) {
      const r = 50 + art.random() * 80;
      const y = art.random() * b.h;
      const t = art.random();
      b.put(art.random() * b.span, r * 2, (x) =>
        art.airbrush(x, y, r, {
          color: tone(c, t > 0.5 ? 0.16 : -0.3),
          on: wall,
          alpha: 0.4,
          stretch: 1.6,
        }),
      );
    }
    for (let i = 0; i < 26; i++) {
      const x = ((i + art.random()) / 26) * b.span;
      const len = 50 + art.random() ** 2 * 210;
      const w = 12 + art.random() * 22;
      b.put(x, 50, (px) =>
        art.shape(
          art.limb([
            [px, -20, w],
            [px + 2, len * 0.5, w * 0.5],
            [px - 1, len, 1.5],
          ]),
          { color: art.vary(tone(c, -0.05), 0.1), material: "stone", lift: 9 },
        ),
      );
    }
    const y = ridge(b, 40, [
      [3, 16],
      [8, 10],
      [17, 5],
    ]);
    land(b, y, tone(c, -0.12), "stone");
    for (let i = 0; i < 12; i++) {
      const x = art.random() * b.span;
      const len = 30 + art.random() * 90;
      b.put(x, 40, (px) =>
        art.shape(
          art.limb([
            [px, y(x) + 12, 15],
            [px, y(x) - len * 0.5, 7],
            [px + 2, y(x) - len, 1.5],
          ]),
          { color: art.vary(c, 0.1), material: "stone", lift: 6 },
        ),
      );
    }
  },

  city(b) {
    const { art } = b;
    for (const row of [1, 0]) {
      const c = b.air(b.l.color, Math.min(1, b.far + row * 0.3));
      const n = row ? 15 : 11;
      for (let i = 0; i < n; i++) {
        const x = ((i + art.random() * 0.3) / n) * b.span;
        const w = (b.span / n) * (0.5 + art.random() * 0.22);
        const hh = (row ? 220 : 130) + art.random() * 130;
        const tint = art.vary(c, 0.12);
        const roof = art.random();
        const lit = Array.from({ length: 60 }, () => art.random());
        b.put(x, w + 20, (px) => {
          const y = b.base - hh;
          if (roof < 0.35)
            art.shape(
              art.poly([
                [px - w - 6, y + 2],
                [px, y - 42],
                [px + w + 6, y + 2],
              ]),
              { color: tone(tint, -0.22), material: "wood", form: "flat", lift: 3 },
            );
          else if (roof < 0.6) {
            art.shape(art.rect(px - w * 0.4, y - 34, w * 0.5, 40), {
              color: tone(tint, -0.1),
              material: "wood",
              lift: 3,
            });
            art.shape(
              art.poly([
                [px - w * 0.5, y - 32],
                [px - w * 0.15, y - 52],
                [px + w * 0.2, y - 32],
              ]),
              { color: tone(tint, -0.25), material: "metal", form: "flat" },
            );
          } else
            art.stroke(
              [
                [px + w * 0.3, y],
                [px + w * 0.3, y - 46],
              ],
              { color: tone(tint, -0.2), width: [2.5, 1] },
            );
          const s = art.shape(art.rect(px - w, y, w * 2, hh + 30), {
            color: { from: tone(tint, 0.06), to: tone(tint, -0.12), at: [0, y, 0, b.base] },
            material: row ? "plaster" : "brick",
            form: "bevel",
            bevel: 3,
            lift: 8,
          });
          art.shape(art.rect(px - w - 3, y - 4, w * 2 + 6, 9), {
            color: tone(tint, 0.1),
            material: "stone",
            form: "bevel",
            bevel: 2,
            lift: 2,
          });
          if (row) return;
          let k = 0;
          for (let wy = y + 22; wy < b.base - 22; wy += 34)
            for (let wx = px - w + 15; wx < px + w - 10; wx += 25) {
              const on = lit[k++ % lit.length]! < (b.night ? 0.42 : 0.1);
              art.patch(art.rect(wx - 6, wy - 9, 12, 18), {
                color: on ? "#ffd27a" : tone(tint, -0.45),
                on: s,
              });
              if (on) art.glow(wx, wy, 17, { color: "#ffb648", on: s, amount: 0.55 });
              art.stroke(
                [
                  [wx - 8, wy + 10],
                  [wx + 8, wy + 10],
                ],
                { color: tone(tint, 0.12), width: 2, form: "ridge", on: s },
              );
            }
        });
      }
    }
    art.shape(art.rect(-10, b.base, b.w + 20, b.h), {
      color: tone(b.air(b.l.color, b.far), -0.3),
      material: "ground",
      form: "flat",
      line: false,
    });
  },
};
