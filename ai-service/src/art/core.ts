/**
 * Paints pictures from an artist's code (session 15). Runs in the painter child, never in the AI
 * service itself: the code gets `art` from the kit and nothing else, and what comes out is made
 * and encoded by the kit.
 */
import {
  blank,
  createPainter,
  crop,
  encodePng,
  fewerColours,
  over,
  render,
  trim,
  type Deflate,
  type Light,
  type Material,
  type Medium,
  type Painting,
  type Picture,
  rgb,
} from "@forge/art-kit";
import type { Look } from "@forge/game-lib";
import { paintBackdrop, type BackdropJob } from "./backdrop.ts";
import {
  paintCap,
  paintGround,
  paintScenery,
  type CapJob,
  type GroundJob,
  type SceneryJob,
} from "./ground.ts";
import { paintLookParts } from "./looks.ts";
import { type SculptJob, paintSculpture } from "./sculpt.ts";

export interface StyleSettings {
  readonly medium: Medium;
  readonly light?: Light;
  /** A line's normal width, pixels. */
  readonly line: number;
  readonly ink?: string;
  readonly paper?: string;
  readonly palette?: readonly string[];
  readonly pixel?: number;
  /** Scenery and ground hold back (0 to 1). */
  readonly calm?: number;
  /** No line round the whole: it is laid side by side with more of itself. */
  readonly open?: boolean;
}
export interface PaintJob {
  readonly id: string;
  /** JavaScript: `function paint(art) { … }`. */
  readonly source: string;
  readonly width: number;
  readonly height: number;
  /** Pixels per drawing unit. */
  readonly scale: number;
  readonly seed: number;
  /** Colour names the code may use. */
  readonly colours?: Readonly<Record<string, string>>;
  readonly style: StyleSettings;
  /** Keep the parts apart (a game's character); otherwise one picture. */
  readonly parts?: boolean;
}
export interface PaintedPart {
  readonly name: string;
  readonly z: number;
  /** In drawing units. */
  readonly pivot: readonly [number, number];
  readonly box: readonly [number, number, number, number];
  /** Where it is in the picture file: x, y, w, h in pixels. */
  readonly cell: readonly [number, number, number, number];
  /** A layer the player's colour multiplies. */
  readonly tint?: boolean;
}
/** One picture file and what is in it. */
export interface Painted {
  readonly id: string;
  readonly error?: string;
  readonly png?: Uint8Array;
  readonly w: number;
  readonly h: number;
  readonly parts: readonly PaintedPart[];
  /** A 3D model (session 15, M6): then `png` is the sheet that shows it from all round. */
  readonly model?: PaintedModel;
}
export interface PaintedModel {
  readonly glb: Uint8Array;
  readonly triangles: number;
  readonly clips: readonly string[];
  /** Half width, height and half length. */
  readonly size: readonly [number, number, number];
  readonly foot: number;
}
/** A look drawn as vector data, repainted in the game's medium. */
export interface LookJob {
  readonly kind: "look";
  readonly id: string;
  readonly look: Look;
  readonly material: Material;
  readonly scale: number;
  readonly seed: number;
  readonly style: StyleSettings;
  /** A line of this colour just inside its edge: the hero would be lost on its background. */
  readonly rim?: string;
}
export type Job =
  | (PaintJob & { readonly kind?: "paint" })
  | LookJob
  | GroundJob
  | CapJob
  | SceneryJob
  | BackdropJob
  | SculptJob;

export type Evaluate = (source: string) => (art: unknown) => unknown;

export function paintOne(
  job: Job,
  evaluate: Evaluate,
  deflate: Deflate,
  harden: <T>(v: T) => T = (v) => v,
): Painted {
  try {
    switch (job.kind) {
      case "look": {
        const { painting, tinted, open } = paintLookParts(job.look, job);
        const j = open ? { ...job, style: { ...job.style, open } } : job;
        const list = drawn(painting, j, tinted);
        if (job.rim) for (const d of list) rimmed(d.picture, job.rim, Math.max(1, job.style.line));
        return pack(job.id, list, gridOf(job.style), deflate, job.scale);
      }
      case "ground":
        return single(job.id, paintGround(job), job.scale, deflate);
      case "cap":
        return single(job.id, paintCap(job), job.scale, deflate);
      case "scenery":
        return pack(
          job.id,
          [{ name: "main", z: 0, pivot: [0, 0], picture: paintScenery(job) }],
          gridOf(job.style),
          deflate,
          job.scale,
        );
      case "sculpt":
        return paintSculpture(job, evaluate, deflate, harden);
      case "backdrop": {
        const b = paintBackdrop(job);
        const one = single(job.id, b.picture, job.scale, deflate);
        return { ...one, parts: [{ ...one.parts[0]!, box: [0, b.top, 1, b.height] }] };
      }
      default: {
        const { art, finish } = createPainter({
          width: job.width,
          height: job.height,
          scale: job.scale,
          seed: job.seed,
          ...(job.colours ? { palette: job.colours } : {}),
        });
        evaluate(job.source)(harden(art));
        const all = drawn(finish(), job, []);
        const one = job.parts
          ? all
          : [
              {
                name: "main",
                z: 0,
                pivot: [job.width / 2, job.height] as const,
                picture: all.reduce(
                  (base, m) => (over(base, m.picture, 0, 0), base),
                  blank(all[0]!.picture.w, all[0]!.picture.h),
                ),
              },
            ];
        return pack(job.id, one, gridOf(job.style), deflate, job.scale);
      }
    }
  } catch (e) {
    return { id: job.id, w: 0, h: 0, parts: [], error: e instanceof Error ? e.message : String(e) };
  }
}

interface Drawn {
  readonly name: string;
  readonly z: number;
  readonly pivot: readonly [number, number];
  readonly picture: Picture;
  readonly tint?: boolean;
}

const gridOf = (s: StyleSettings) =>
  s.medium === "pixel" ? Math.max(1, Math.round(s.pixel ?? 4)) : 1;

function drawn(
  painting: Painting,
  job: { readonly style: StyleSettings; readonly seed: number },
  /** Parts with the player's colour in them. */
  tinted: readonly string[],
): Drawn[] {
  return [...painting.parts]
    .sort((a, b) => a.z - b.z)
    .flatMap((p, i): Drawn[] => {
      const picture = render(p.canvas, { ...job.style, seed: job.seed + i * 7 });
      const base = { name: p.name, z: p.z, pivot: p.pivot };
      if (!tinted.includes(p.name)) return [{ ...base, picture }];
      const [mask, detail] = splitTint(picture, p.canvas.tint);
      return [
        { ...base, picture: mask, tint: true },
        ...(detail ? [{ ...base, picture: detail }] : []),
      ];
    });
}

/**
 * The player's colour: a light grey picture of what takes it (the game multiplies it), and what
 * doesn't on top. The grey reaches a little under the top layer, so no gap shows between them.
 */
function splitTint(p: Picture, tint: Float32Array): [Picture, Picture | undefined] {
  const mask = blank(p.w, p.h);
  const top = blank(p.w, p.h);
  let any = false;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x;
      const a = p.rgba[i * 4 + 3]!;
      if (!a) continue;
      let near = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx >= 0 && ny >= 0 && nx < p.w && ny < p.h)
            near = Math.max(near, tint[ny * p.w + nx]!);
        }
      const own = tint[i]!;
      const grey = Math.min(
        255,
        (p.rgba[i * 4]! * 0.3 + p.rgba[i * 4 + 1]! * 0.59 + p.rgba[i * 4 + 2]! * 0.11) * 1.3,
      );
      if (near > 0.02) {
        mask.rgba.fill(own > 0.5 ? grey : Math.max(grey, 150), i * 4, i * 4 + 3);
        mask.rgba[i * 4 + 3] = Math.round(a * Math.min(1, near * 1.5));
      }
      if (own < 0.98) {
        any = true;
        for (let c = 0; c < 3; c++) top.rgba[i * 4 + c] = p.rgba[i * 4 + c]!;
        top.rgba[i * 4 + 3] = Math.round(a * (1 - own));
      }
    }
  return [mask, any ? top : undefined];
}

/** Colours the pixels just inside a picture's edge. */
function rimmed(p: Picture, colour: string, wide: number): void {
  const to = rgb(colour);
  const n = Math.ceil(wide);
  const clear = new Uint8Array(p.w * p.h);
  for (let i = 0; i < clear.length; i++) clear[i] = p.rgba[i * 4 + 3]! < 128 ? 1 : 0;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      if (clear[y * p.w + x]) continue;
      let near = false;
      for (let dy = -n; dy <= n && !near; dy++)
        for (let dx = -n; dx <= n && !near; dx++) {
          const [a, b] = [x + dx, y + dy];
          near = a < 0 || b < 0 || a >= p.w || b >= p.h || clear[b * p.w + a] === 1;
        }
      if (!near) continue;
      const i = (y * p.w + x) * 4;
      for (let c = 0; c < 3; c++)
        p.rgba[i + c] = Math.round(p.rgba[i + c]! * 0.3 + to[c]! * 255 * 0.7);
    }
}

const single = (id: string, p: Picture, s: number, deflate: Deflate): Painted => ({
  id,
  png: encodePng(fewerColours(p), deflate),
  w: p.w,
  h: p.h,
  parts: [
    { name: "main", z: 0, pivot: [0, 0], box: [0, 0, p.w / s, p.h / s], cell: [0, 0, p.w, p.h] },
  ],
});

/** Cuts each picture to what is drawn and lays them all in one file, with room between. */
function pack(
  id: string,
  list: readonly Drawn[],
  grid: number,
  deflate: Deflate,
  s: number,
): Painted {
  const cut = list.flatMap((d) => {
    const { picture } = d;
    const t = trim(picture, 2);
    if (!t.picture.rgba.some((v, i) => i % 4 === 3 && v > 8)) return [];
    // pixel art is cut on its own grid, so its pixels stay whole
    const x = Math.floor(t.x / grid) * grid;
    const y = Math.floor(t.y / grid) * grid;
    const w = Math.min(picture.w - x, Math.ceil((t.x + t.picture.w - x) / grid) * grid);
    const h = Math.min(picture.h - y, Math.ceil((t.y + t.picture.h - y) / grid) * grid);
    return [{ d, x, y, p: grid === 1 ? t.picture : crop(picture, x, y, w, h) }];
  });
  if (!cut.length) throw new Error("nothing was drawn");
  const gap = 2;
  const widest = Math.max(...cut.map((c) => c.p.w));
  const area = cut.reduce((n, c) => n + (c.p.w + gap) * (c.p.h + gap), 0);
  const wide = Math.min(2048, Math.max(widest, Math.ceil(Math.sqrt(area) * 1.15)));
  const at = new Map<(typeof cut)[number], [number, number]>();
  let [cx, cy, row, right] = [0, 0, 0, 0];
  for (const c of [...cut].sort((a, b) => b.p.h - a.p.h)) {
    if (cx + c.p.w > wide) {
      cx = 0;
      cy += row + gap;
      row = 0;
    }
    at.set(c, [cx, cy]);
    cx += c.p.w + gap;
    right = Math.max(right, cx - gap);
    row = Math.max(row, c.p.h);
  }
  const file = blank(right, cy + row);
  const parts = cut.map((c): PaintedPart => {
    const [px, py] = at.get(c)!;
    over(file, c.p, px, py);
    return {
      name: c.d.name,
      z: c.d.z,
      pivot: c.d.pivot,
      box: [c.x / s, c.y / s, c.p.w / s, c.p.h / s],
      cell: [px, py, c.p.w, c.p.h],
      ...(c.d.tint ? { tint: true } : {}),
    };
  });
  return { id, png: encodePng(fewerColours(file), deflate), w: file.w, h: file.h, parts };
}
