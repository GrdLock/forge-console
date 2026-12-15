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
  over,
  render,
  trim,
  type Deflate,
  type Light,
  type Medium,
  type Painting,
  type Picture,
} from "@forge/art-kit";

export interface StyleSettings {
  readonly medium: Medium;
  readonly light?: Light;
  /** A line's normal width, pixels. */
  readonly line: number;
  readonly ink?: string;
  readonly paper?: string;
  readonly palette?: readonly string[];
  readonly pixel?: number;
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
  readonly w: number;
  readonly h: number;
  readonly png: Uint8Array;
}
export interface Painted {
  readonly id: string;
  readonly error?: string;
  readonly parts: readonly PaintedPart[];
}

export type Evaluate = (source: string) => (art: unknown) => unknown;

export function paintOne(
  job: PaintJob,
  evaluate: Evaluate,
  deflate: Deflate,
  harden: <T>(v: T) => T = (v) => v,
): Painted {
  try {
    const { art, finish } = createPainter({
      width: job.width,
      height: job.height,
      scale: job.scale,
      seed: job.seed,
      ...(job.colours ? { palette: job.colours } : {}),
    });
    evaluate(job.source)(harden(art));
    const painting = finish();
    return { id: job.id, parts: pictures(painting, job, deflate) };
  } catch (e) {
    return { id: job.id, parts: [], error: e instanceof Error ? e.message : String(e) };
  }
}

function pictures(painting: Painting, job: PaintJob, deflate: Deflate): PaintedPart[] {
  const made = painting.parts.map((p, i) => ({
    part: p,
    picture: render(p.canvas, { ...job.style, seed: job.seed + i * 7 }),
  }));
  const list: { name: string; z: number; pivot: readonly [number, number]; picture: Picture }[] =
    job.parts
      ? made.map(({ part, picture }) => ({
          name: part.name,
          z: part.z,
          pivot: part.pivot,
          picture,
        }))
      : [
          {
            name: "main",
            z: 0,
            pivot: [job.width / 2, job.height],
            picture: made.reduce(
              (base, m) => (over(base, m.picture, 0, 0), base),
              blank(made[0]!.picture.w, made[0]!.picture.h),
            ),
          },
        ];
  const s = job.scale;
  const grid = job.style.medium === "pixel" ? Math.max(1, Math.round(job.style.pixel ?? 4)) : 1;
  return list.map(({ name, z, pivot, picture }) => {
    const t = trim(picture, 2);
    // pixel art is cut on its own grid, so its pixels stay whole
    const x = Math.floor(t.x / grid) * grid;
    const y = Math.floor(t.y / grid) * grid;
    const w = Math.min(picture.w - x, Math.ceil((t.x + t.picture.w - x) / grid) * grid);
    const h = Math.min(picture.h - y, Math.ceil((t.y + t.picture.h - y) / grid) * grid);
    const cut = grid === 1 ? t.picture : crop(picture, x, y, w, h);
    return {
      name,
      z,
      pivot,
      box: [x / s, y / s, cut.w / s, cut.h / s] as const,
      w: cut.w,
      h: cut.h,
      png: encodePng(cut, deflate),
    };
  });
}
