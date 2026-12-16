/**
 * Painted ground (session 15): a seamless texture for each kind of tile, the strip along its open
 * top, and the things a top-down tile can be (a tree, a bush, a boulder). Code only, from the
 * tile theme's own colours; what is solid and what isn't never changes.
 */
import {
  blank,
  createPainter,
  mix,
  over,
  rgb,
  render,
  rng,
  saturate,
  toHsl,
  tone,
  type Material,
  type Picture,
} from "@forge/art-kit";
import type { TileStyle } from "@forge/game-lib";
import type { StyleSettings } from "./core.ts";
import { materialOf } from "./looks.ts";

/** Tiles across one repeat of a texture, and drawing units in a tile. */
export const TEXTURE_TILES = 6;
const U = 24;

const BY_PATTERN: Partial<Record<NonNullable<TileStyle["pattern"]>, Material>> = {
  bricks: "brick",
  dots: "ground",
  crystals: "ice",
  waves: "water",
  stripes: "metal",
  clouds: "snow",
  roots: "ground",
  moss: "stone",
  shells: "sand",
  kelp: "leaf",
  flowers: "leaf",
  pebbles: "stone",
  frost: "ice",
  thatch: "bark",
};

export interface GroundJob {
  readonly kind: "ground";
  readonly id: string;
  readonly tile: TileStyle;
  /** What the place is, in words, and what the tile is used as. */
  readonly what: string;
  /** Its material when the kind of tile settles it (a wooden floor, whatever its pattern). */
  readonly material?: Material;
  readonly use: "block" | "plank" | "floor" | "cell";
  readonly scale: number;
  readonly seed: number;
  readonly style: StyleSettings;
}
export interface CapJob extends Omit<GroundJob, "kind"> {
  readonly kind: "cap";
}
export const SCENERY = ["tree", "bush", "boulder", "hedge"] as const;
export interface SceneryJob {
  readonly kind: "scenery";
  readonly id: string;
  readonly thing: (typeof SCENERY)[number];
  readonly tile: TileStyle;
  readonly scale: number;
  readonly seed: number;
  readonly style: StyleSettings;
}

export const groundMaterial = ({ tile, what, use, material }: GroundJob | CapJob): Material => {
  if (material) return material;
  const named = tile.pattern ? BY_PATTERN[tile.pattern] : undefined;
  if (named) return named;
  if (use === "plank") return "wood";
  const m = materialOf(what);
  if (m === "fur" || m === "cloth" || m === "glass" || m === "bone") return "stone";
  return m === "plain" ? (use === "cell" ? "plaster" : use === "floor" ? "ground" : "stone") : m;
};

/** Pixel art can't be blended: each of its pixels comes whole from one side or the other. */
function wrapPixels(p: Picture, bx: number, by: number, grid: number): Picture {
  const w = p.w - bx;
  const h = p.h - by;
  const out = blank(w, h);
  const pick = rng(7);
  const far = (v: number, b: number) => b > 0 && pick() > ((v + grid / 2) / b) * 1.5 - 0.25;
  for (let y = 0; y < h; y += grid)
    for (let x = 0; x < w; x += grid) {
      const sx = far(x, bx) ? x + w : x;
      const sy = far(y, by) ? y + h : y;
      for (let j = 0; j < grid && y + j < h; j++)
        for (let i = 0; i < grid && x + i < w; i++) {
          const from = ((sy + j) * p.w + sx + i) * 4;
          out.rgba.set(p.rgba.subarray(from, from + 4), ((y + j) * w + x + i) * 4);
        }
    }
  return out;
}
/** Picture pixels for one drawn pixel, in pixel art; 0 for the other media. */
const pixelGrid = (job: { readonly style: StyleSettings }): number =>
  job.style.medium === "pixel" ? Math.max(1, Math.round(job.style.pixel ?? 4)) : 0;

/**
 * Blends a picture's far edge into its near one, so it repeats with no seam. `bx` and `by` are the
 * pixels it was painted over size by.
 */
export function wrap(p: Picture, bx: number, by: number, grid = 0): Picture {
  if (grid) return wrapPixels(p, bx, by, grid);
  const w = p.w - bx;
  const h = p.h - by;
  const out = blank(w, h);
  const at = (x: number, y: number, c: number) => p.rgba[(y * p.w + x) * 4 + c]!;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const kx = x < bx ? (x + 0.5) / bx : 1;
      const ky = y < by ? (y + 0.5) / by : 1;
      const i = (y * w + x) * 4;
      const weights = [kx * ky, (1 - kx) * ky, kx * (1 - ky), (1 - kx) * (1 - ky)];
      const spots = [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
      ] as const;
      let a = 0;
      const v = [0, 0, 0];
      weights.forEach((k, n) => {
        if (k <= 0) return;
        const [sx, sy] = spots[n]!;
        const al = at(sx, sy, 3) * k;
        a += al;
        for (let c = 0; c < 3; c++) v[c]! += at(sx, sy, c) * al;
      });
      if (a <= 0) continue;
      for (let c = 0; c < 3; c++) out.rgba[i + c] = Math.round(v[c]! / a);
      out.rgba[i + 3] = Math.round(a);
    }
  return out;
}

/** The picture turned over its diagonal: grain that runs down a board now runs along it. */
function turned(p: Picture): Picture {
  const out = blank(p.h, p.w);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const i = (y * p.w + x) * 4;
      out.rgba.set(p.rgba.subarray(i, i + 4), (x * p.h + y) * 4);
    }
  return out;
}

/** Places whose stone was cut and laid by someone. */
const MASONRY =
  /castle|fort|temple|ruin|tower|dungeon|crypt|keep|church|cathedral|abbey|ossuary|catacomb|tomb|palace|monast|wall|bridge|harbou?r/i;

const flatten = (
  p: ReturnType<ReturnType<typeof createPainter>["finish"]>,
  o: StyleSettings,
  seed: number,
) => {
  let out: Picture | undefined;
  for (const part of p.parts) {
    const pic = render(part.canvas, { ...o, seed });
    if (!out) out = blank(pic.w, pic.h);
    over(out, pic, 0, 0);
  }
  return out!;
};

/** How far past its repeat a picture is painted, to join its ends: whole pixels in pixel art. */
const marginOf = (
  job: { readonly style: StyleSettings; readonly scale: number },
  units: number,
) => {
  const g = pixelGrid(job);
  return g ? (Math.ceil((units * job.scale) / g) * g) / job.scale : units;
};

export function paintGround(job: GroundJob): Picture {
  const span = TEXTURE_TILES * U;
  const margin = marginOf(job, U * 1.25);
  const size = span + margin;
  const { art, finish } = createPainter({
    width: size,
    height: size,
    scale: job.scale,
    seed: job.seed,
  });
  const { fill, edge } = job.tile;
  const accent = job.tile.accent ?? mix(fill, edge, 0.5);
  const material = groundMaterial(job);
  const all = art.shape(art.rect(-4, -4, size + 8, size + 8), {
    color: fill,
    material,
    form: "flat",
    lift: 0,
    line: false,
  });
  /** Things on it are drawn where they are and one repeat on, so they cross the seam whole. */
  const everywhere = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
    for (const ox of [0, -span, span])
      for (const oy of [0, -span, span])
        if (x + ox + r > 0 && x + ox - r < size && y + oy + r > 0 && y + oy - r < size)
          draw(x + ox, y + oy);
  };
  const some = (n: number, draw: (x: number, y: number, k: number) => void, r = 12) => {
    for (let i = 0; i < n; i++) {
      const [x, y, k] = [art.random() * span, art.random() * span, art.random()];
      everywhere(x, y, r, (a, b) => draw(a, b, k));
    }
  };
  // big soft patches of another tone: no floor is one flat colour
  // (pixel art is: a soft patch there is only noise)
  some(
    job.style.medium === "pixel" ? 0 : 9,
    (x, y, k) =>
      art.airbrush(x, y, 22 + k * 24, {
        color: k > 0.5 ? mix(fill, accent, 0.2) : tone(fill, -0.22),
        on: all,
        alpha: 0.4,
      }),
    50,
  );
  if (job.use === "cell") {
    // a board: calm, so the pieces on it stand out
    some(14, (x, y, k) =>
      art.stroke(
        [
          [x, y],
          [x + 8 + k * 12, y + (k - 0.5) * 4],
        ],
        {
          color: k > 0.5 ? tone(fill, 0.12) : tone(fill, -0.14),
          width: 0.8,
          alpha: 0.35,
          on: all,
          line: false,
        },
      ),
    );
  } else if (material === "ground" || material === "sand" || material === "snow") {
    some(material === "ground" ? 46 : 20, (x, y, k) => {
      const r = 0.8 + k * 2.6;
      art.shape(art.ellipse(x, y, r * 1.2, r, k * 180), {
        color: k > 0.8 ? mix(fill, accent, 0.6) : tone(fill, k * 0.3 - 0.12),
        material: "stone",
        lift: r * 0.3,
        line: false,
      });
    });
  } else if (material === "leaf") {
    some(120, (x, y, k) => {
      const c = k > 0.85 ? mix(fill, accent, 0.6) : tone(fill, (k - 0.35) * 0.5);
      art.stroke(
        [
          [x, y],
          [x + (k - 0.5) * 2, y - 3],
          [x + (k - 0.5) * 5, y - 5 - k * 2],
        ],
        { color: c, width: [1.4, 1, 0.2], on: all, line: false },
      );
    });
  } else if (material === "stone" && job.use === "block" && MASONRY.test(job.what)) {
    // dressed blocks in courses a tile high, each its own shade
    for (let r = 0; r < TEXTURE_TILES; r++) {
      everywhere(size / 2, r * U, size, (_x, y) =>
        art.stroke(
          [
            [-5, y],
            [size + 5, y],
          ],
          { color: edge, width: 1.5, form: "groove", on: all },
        ),
      );
      let x = (r % 2) * U * 0.7;
      const end = x + span;
      while (x < end - 1) {
        const left = end - x;
        const w = left < U * 2.2 ? left : U * (1 + art.random());
        const own = art.random() - 0.5;
        everywhere(x + w / 2, r * U + U / 2, w, (cx, cy) => {
          art.patch(art.rect(cx - w / 2 + 1, cy - U / 2 + 1, w - 2, U - 2, 2.5), {
            color: own > 0.3 ? mix(fill, accent, 0.3) : tone(fill, own * 0.35),
            on: all,
            alpha: 0.75,
          });
          art.stroke(
            [
              [cx - w / 2, cy - U / 2],
              [cx - w / 2, cy + U / 2],
            ],
            { color: edge, width: 1.4, form: "groove", on: all },
          );
        });
        x += w;
      }
    }
  } else if (material === "stone" || material === "plaster") {
    some(10, (x, y, k) => {
      const a = k * 6.28;
      art.stroke(
        [
          [x, y],
          [x + Math.cos(a) * 5, y + Math.sin(a) * 5],
          [x + Math.cos(a + 0.6) * 11, y + Math.sin(a + 0.6) * 10],
        ],
        { color: tone(edge, -0.1), width: [0.9, 0.6, 0.1], form: "groove", on: all },
      );
    });
  } else if (material === "metal" || material === "rust") {
    // plates with seams and rivets, on the tile grid so they meet
    for (let i = 0; i <= TEXTURE_TILES; i += 2)
      for (const way of [0, 1])
        everywhere(way ? i * U : size / 2, way ? size / 2 : i * U, size, (x, y) =>
          art.stroke(
            way
              ? [
                  [x, -5],
                  [x, size + 5],
                ]
              : [
                  [-5, y],
                  [size + 5, y],
                ],
            {
              color: edge,
              width: 1,
              form: "groove",
              on: all,
            },
          ),
        );
    for (let i = 0; i < TEXTURE_TILES; i += 2)
      for (let j = 0; j < TEXTURE_TILES; j++)
        everywhere(i * U + 3, j * U + 12, 2, (x, y) =>
          art.patch(art.ellipse(x, y, 1.1, 1.1), {
            color: tone(fill, 0.1),
            form: "ridge",
            on: all,
          }),
        );
    some(8, (x, y, k) =>
      art.airbrush(x, y, 5 + k * 8, { color: accent, on: all, alpha: 0.35, stretch: 0.5 }),
    );
  } else if (material === "wood" || material === "bark") {
    // drawn standing up and turned at the end, so the grain runs along the boards
    const boards = TEXTURE_TILES * 2;
    const wide = span / boards;
    for (let i = 0; i < boards; i++) {
      const own = art.random() - 0.5;
      everywhere((i + 0.5) * wide, size / 2, size, (x) => {
        art.patch(art.rect(x - wide / 2, -5, wide, size + 10), {
          color: tone(fill, own * 0.22),
          on: all,
          alpha: 0.5,
        });
        art.stroke(
          [
            [x - wide / 2, -5],
            [x - wide / 2, size + 5],
          ],
          { color: edge, width: 0.9, form: "groove", on: all },
        );
      });
    }
    some(9, (_x, y, k) => {
      const x = Math.floor(k * boards) * wide;
      art.stroke(
        [
          [x, y],
          [x + wide, y],
        ],
        { color: edge, width: 0.8, form: "groove", on: all },
      );
    });
  }
  const drawnPic = flatten(finish(), job.style, job.seed);
  const pic = material === "wood" || material === "bark" ? turned(drawnPic) : drawnPic;
  return margin
    ? wrap(pic, Math.round(margin * job.scale), Math.round(margin * job.scale), pixelGrid(job))
    : pic;
}

/** The strip along an open top: grass, snow, or the ground's own lit and worn edge. */
export function paintCap(job: CapJob): Picture {
  const span = TEXTURE_TILES * U;
  const margin = marginOf(job, U);
  const height = U * 0.85;
  const line = U * 0.25;
  const { art, finish } = createPainter({
    width: span + margin,
    height,
    scale: job.scale,
    seed: job.seed,
  });
  const top = job.tile.top ?? tone(job.tile.fill, 0.22);
  const ground = job.tile.top !== undefined;
  const words = job.what.toLowerCase();
  const snowy = /snow|ice|frost|winter/.test(words) || isPale(top);
  const green = isGreen(top);
  // how far down the strip reaches, the same at both ends
  const wave = (x: number) =>
    line +
    5 +
    Math.sin((x / span) * Math.PI * 2 * 5) * 1.4 +
    Math.sin((x / span) * Math.PI * 2 * 13 + 1) * 1.1;
  const low: [number, number][] = [];
  for (let x = span + margin + 4; x >= -4; x -= 4) low.push([x, wave(x)]);
  const lift = snowy ? 2.4 : 0.6;
  const high: [number, number][] = [];
  for (let x = -4; x <= span + margin + 4; x += 6)
    high.push([x, line - lift + Math.sin((x / span) * Math.PI * 2 * 7) * (snowy ? 1 : 0.5)]);
  const strip = art.shape(art.poly([...high, ...low]), {
    color: ground
      ? {
          from: tone(top, 0.12),
          to: snowy ? saturate(tone(top, -0.16), 0.4) : tone(top, -0.25),
          at: [0, line, 0, line + 7],
        }
      : top,
    material: snowy ? "snow" : green ? "leaf" : groundMaterial(job),
    form: "bevel",
    bevel: snowy ? 4 : 1.6,
    lift: 1.6,
  });
  if (green) {
    const blades = 150;
    for (let i = 0; i < blades; i++) {
      const x = (i / blades) * span + art.random();
      const k = art.random();
      const down = art.random() > 0.55;
      for (const o of [0, span, -span]) {
        const bx = x + o;
        if (bx < -3 || bx > span + margin + 3) continue;
        const y = down ? wave(x) - 1.5 : line + 2;
        const tip = down ? y + 2 + k * 2.5 : y - 4 - k * 4;
        art.stroke(
          [
            [bx, y],
            [bx + (k - 0.5) * 2, (y + tip) / 2],
            [bx + (k - 0.5) * 5, tip],
          ],
          {
            color: tone(top, (k - 0.5) * 0.5),
            width: [1.5, 1.1, 0.2],
            line: false,
          },
        );
      }
    }
  } else if (!snowy)
    for (const p of art.scatter(strip, 7))
      if (p[0] < span)
        art.patch(art.ellipse(p[0], p[1], 1, 0.7), { color: tone(top, -0.25), on: strip });
  const pic = flatten(finish(), job.style, job.seed);
  return margin ? wrap(pic, Math.round(margin * job.scale), 0, pixelGrid(job)) : pic;
}

const isGreen = (c: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  return g > r * 1.06 && g > b * 1.08;
};
const isPale = (c: string) => [1, 3, 5].every((i) => parseInt(c.slice(i, i + 2), 16) > 205);

/** A tree, bush, boulder or hedge for a top-down tile, standing on its bottom edge. */
export function paintScenery(job: SceneryJob): Picture {
  const tall = job.thing === "tree";
  const width = tall ? U * 1.7 : U * 1.1;
  const height = tall ? U * 2 : U * 1.1;
  const { art, finish } = createPainter({ width, height, scale: job.scale, seed: job.seed });
  const { fill, edge } = job.tile;
  const said = job.tile.accent ?? tone(fill, 0.25);
  // another colour altogether is its flowers or berries, not its leaves
  const apart = Math.abs(toHsl(rgb(said))[0] - toHsl(rgb(fill))[0]);
  const blooms = job.thing !== "boulder" && Math.min(apart, 1 - apart) > 0.12;
  const accent = blooms ? tone(fill, 0.25) : said;
  const cx = width / 2;
  art.airbrush(cx, height - 4, width * 0.42, { color: "#000000", alpha: 0.4, stretch: 1 });
  const leaves = (x: number, y: number, rx: number, ry: number, n: number) => {
    const back = art.shape(art.ellipse(x, y + 1.5, rx, ry), {
      color: tone(edge, -0.1),
      material: "leaf",
    });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + art.random();
      const d = Math.sqrt(art.random()) * 0.62;
      const r = rx * art.between(0.34, 0.5);
      art.shape(
        art.blob(
          Array.from({ length: 7 }, (_, k) => {
            const t = (k / 7) * 6.28;
            const q = r * art.between(0.82, 1.12);
            return [
              x + Math.cos(a) * d * rx + Math.cos(t) * q,
              y - 1 + Math.sin(a) * d * ry + Math.sin(t) * q * 0.85,
            ] as const;
          }),
        ),
        {
          color: art.vary(mix(fill, accent, art.random() * 0.4), 0.1),
          material: "leaf",
          lift: 1.4,
          depth: 0.8,
        },
      );
    }
    // loose leaves over the lumps and past the edge break up the round shapes
    for (let i = 0; i < n * 12; i++) {
      const a = art.random() * 6.28;
      const d = Math.sqrt(art.random()) * 1.04;
      const px = x + Math.cos(a) * d * rx;
      const py = y + Math.sin(a) * d * ry;
      const light = 0.22 - ((py - y) / ry) * 0.2 - ((px - x) / rx) * 0.12;
      art.shape(
        art.ellipse(px, py, art.between(0.8, 1.5), art.between(0.5, 0.8), art.random() * 180),
        {
          color: tone(mix(fill, accent, art.random() * 0.5), light * art.random() - 0.06),
          material: "leaf",
          lift: 0.5,
          line: false,
        },
      );
    }
    if (blooms)
      for (let i = 0; i < n + 2; i++) {
        const a = (i / (n + 2)) * 6.28 + art.random() * 0.5;
        const d = 0.35 + art.random() * 0.45;
        art.shape(art.ellipse(x + Math.cos(a) * d * rx, y + Math.sin(a) * d * ry, 1.7, 1.6), {
          color: art.vary(said, 0.08),
          lift: 0.8,
          line: false,
        });
      }
    return back;
  };
  if (job.thing === "boulder") {
    const pts = Array.from({ length: 9 }, (_, k) => {
      const t = (k / 9) * 6.28;
      const r = art.between(0.82, 1);
      return [
        cx + Math.cos(t) * width * 0.42 * r,
        height * 0.58 + Math.sin(t) * height * 0.36 * r,
      ] as const;
    });
    const rock = art.shape(art.blob(pts), { color: fill, material: "stone", depth: 0.9 });
    art.airbrush(cx - 3, height * 0.36, 6, { color: accent, on: rock, alpha: 0.5 });
    art.stroke(
      [
        [cx - 4, height * 0.4],
        [cx + 1, height * 0.6],
        [cx - 1, height * 0.85],
      ],
      {
        color: edge,
        width: [0.4, 1, 0.3],
        form: "groove",
        on: rock,
      },
    );
  } else if (job.thing === "hedge") {
    const base = art.shape(art.rect(1, height * 0.12, width - 2, height * 0.84, 4), {
      color: tone(edge, -0.1),
      material: "leaf",
      form: "bevel",
      bevel: 4,
    });
    for (const p of art.scatter(base, 4.2))
      art.shape(art.ellipse(p[0], p[1], 2.8, 2.2, art.random() * 180), {
        color: art.vary(mix(fill, accent, art.random() * 0.35), 0.12),
        material: "leaf",
        lift: 0.8,
        line: false,
      });
  } else if (job.thing === "bush") leaves(cx, height * 0.56, width * 0.42, height * 0.36, 7);
  else {
    art.shape(
      art.limb([
        [cx, height - 2, 3.4],
        [cx - 1, height * 0.7, 2.4],
        [cx, height * 0.5, 2],
      ]),
      {
        color: job.tile.front ?? saturate(tone(edge, -0.2), 0.6),
        material: "bark",
      },
    );
    leaves(cx, height * 0.4, width * 0.43, height * 0.34, 12);
  }
  return flatten(finish(), job.style, job.seed);
}
