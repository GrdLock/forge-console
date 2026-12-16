/**
 * A player's own drawing made ready for a game (session 15, M8). Code only, so it works with no
 * network and nobody sees the drawing: specks go, small gaps in an outline are closed, what an
 * outline holds becomes paper, and the rest is clear. With a list of where its head and limbs are
 * it is cut into a puppet; without one, or when the list is no good, it moves as one piece, which
 * works for any drawing.
 *
 * The same drawing always gives the same file, whatever game it goes into: that is what lets an
 * adult allow one drawing by hand (the guard knows files by their hash).
 */
import { deflateSync } from "node:zlib";
import {
  type Picture,
  type Solid,
  blank,
  encodePng,
  fewerColours,
  over,
  resize,
  rgb,
  trim,
  writeGlb,
  enlarge,
} from "@forge/art-kit";
import { DRAWING_SIDE, type Drawing, type Look, type Part, unpackDrawing } from "@forge/game-lib";
import type { Painted } from "./core.ts";

const N = DRAWING_SIDE;
const PAPER = "#fbf7ec";
/** Gaps in an outline up to twice these are closed, pixels. */
const GAPS = [0, 4, 15];
/** Anything smaller on its own is a slip of the pen. */
const SPECK = 90;
/** A finished drawing's longer side, pixels. */
const SIDE = 384;

const LIMBS = ["head", "armL", "armR", "legL", "legR", "tail"] as const;
export type Limb = (typeof LIMBS)[number];
/** Where things are in the cleaned drawing: left, top, right, bottom, in hundredths of it. */
export interface Joints {
  readonly limbs: Readonly<Partial<Record<Limb, readonly [number, number, number, number]>>>;
  /** Which way it looks; games draw their heroes looking right. */
  readonly facing?: "left" | "right" | "front";
}

/** Joints from outside, or undefined when there is nothing usable in them. */
export function readJoints(raw: unknown): Joints | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { limbs, facing } = raw as { limbs?: unknown; facing?: unknown };
  if (typeof limbs !== "object" || limbs === null) return undefined;
  const out: Partial<Record<Limb, [number, number, number, number]>> = {};
  for (const name of LIMBS) {
    const b = (limbs as Record<string, unknown>)[name];
    if (!Array.isArray(b) || b.length !== 4) continue;
    const v = b.map((n) => (typeof n === "number" && n >= 0 && n <= 100 ? n : NaN));
    if (v[2]! - v[0]! >= 2 && v[3]! - v[1]! >= 2) out[name] = v as [number, number, number, number];
  }
  return {
    limbs: out,
    ...(facing === "left" || facing === "right" || facing === "front" ? { facing } : {}),
  };
}

/** Pixels reachable from the seeds through those that are open; four ways. */
function flood(open: (i: number) => boolean, seeds: Iterable<number>, w: number, h: number) {
  const seen = new Uint8Array(w * h);
  const todo: number[] = [];
  const put = (i: number) => {
    if (!seen[i] && open(i)) {
      seen[i] = 1;
      todo.push(i);
    }
  };
  for (const s of seeds) put(s);
  for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
    const x = i % w;
    if (x > 0) put(i - 1);
    if (x < w - 1) put(i + 1);
    if (i >= w) put(i - w);
    if (i < w * (h - 1)) put(i + w);
  }
  return seen;
}

/** Grows a mask by `r` pixels, as a square. */
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const across = new Uint8Array(m.length);
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++)
    for (let x = 0, last = -Infinity, next = -1; x < w; x++) {
      if (m[y * w + x]) last = x;
      if (next < x) for (next = x; next < w && !m[y * w + next];) next++;
      if (x - last <= r || next - x <= r) across[y * w + x] = next < w || x - last <= r ? 1 : 0;
    }
  for (let x = 0; x < w; x++)
    for (let y = 0, last = -Infinity, next = -1; y < h; y++) {
      if (across[y * w + x]) last = y;
      if (next < y) for (next = y; next < h && !across[next * w + x];) next++;
      if (y - last <= r || (next < h && next - y <= r)) out[y * w + x] = 1;
    }
  return out;
}

function* border(w: number, h: number): Iterable<number> {
  for (let x = 0; x < w; x++) yield* [x, (h - 1) * w + x];
  for (let y = 0; y < h; y++) yield* [y * w, y * w + w - 1];
}

/** The pieces of a mask, biggest first, each as the list of its pixels. */
function islands(m: Uint8Array, w: number, h: number): number[][] {
  const left = m.slice();
  const out: number[][] = [];
  for (let i = 0; i < left.length; i++) {
    if (!left[i]) continue;
    const got = flood((k) => left[k] === 1, [i], w, h);
    const list: number[] = [];
    for (let k = i; k < got.length; k++)
      if (got[k]) {
        list.push(k);
        left[k] = 0;
      }
    out.push(list);
  }
  return out.sort((a, b) => b.length - a.length);
}

/** The drawing cleaned up and cut out, at the size games use. Throws for an empty one. */
export function cleanDrawing(d: Drawing, facing?: Joints["facing"]): Picture {
  const px = unpackDrawing(d);
  if (!px) throw new Error("that isn't a drawing");
  const ink = px.map((c) => (c ? 1 : 0));
  // a place is inside when the edge can't reach it without squeezing through a gap; it must be
  // roomier than the gap itself, so the space between two legs stays open
  const solid = ink.slice();
  for (const gap of GAPS) {
    const near = grow(ink, N, N, gap);
    const far = flood((i) => !near[i], border(N, N), N, N);
    const outside = grow(far, N, N, gap + (gap ? 1 : 0));
    const held = ink.map((v, i) => (v || outside[i] ? 0 : 1));
    for (const place of islands(held, N, N)) {
      const roomy = place.reduce((n, i) => n + (near[i] ? 0 : 1), 0);
      if (gap && (roomy < 12 || place.length < gap * 100)) continue;
      for (const i of place) solid[i] = 1;
    }
  }
  const parts = islands(solid, N, N);
  const least = Math.min(SPECK, (parts[0]?.length ?? 0) / 20);
  const keep = new Uint8Array(N * N);
  for (const p of parts) if (p.length >= least) for (const i of p) keep[i] = 1;
  const colours = [PAPER, ...d.colours].map((c) => rgb(c).map((v) => Math.round(v * 255)));
  const whole = blank(N, N);
  for (let i = 0; i < keep.length; i++)
    if (keep[i]) whole.rgba.set([...colours[px[i]!]!, 255], i * 4);
  const cut = trim(whole, 0).picture;
  if (cut.w < 8 || cut.h < 8) throw new Error("there is nothing drawn on it");
  const k = SIDE / Math.max(cut.w, cut.h);
  const small = k < 1 ? resize(cut, cut.w * k, cut.h * k) : cut;
  return facing === "left" ? mirrored(small) : small;
}

function mirrored(p: Picture): Picture {
  const out = blank(p.w, p.h);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const s = (y * p.w + x) * 4;
      out.rgba.set(p.rgba.subarray(s, s + 4), (y * p.w + p.w - 1 - x) * 4);
    }
  return out;
}

/** One piece of the puppet: its picture, where it was, and where it turns. */
interface Piece {
  readonly limb: Limb | "body";
  readonly picture: Picture;
  readonly x: number;
  readonly y: number;
  readonly pivot: readonly [number, number];
}

const masked = (p: Picture, m: Uint8Array): Picture => {
  const out = blank(p.w, p.h);
  for (let i = 0; i < m.length; i++)
    if (m[i]) out.rgba.set(p.rgba.subarray(i * 4, i * 4 + 4), i * 4);
  return out;
};

/** Cuts a drawing at its joints. A limb that doesn't hang on the body stays part of it. */
function piecesOf(p: Picture, joints: Joints | undefined): Piece[] {
  const { w, h } = p;
  const all = new Uint8Array(w * h);
  let area = 0;
  for (let i = 0; i < all.length; i++) if (p.rgba[i * 4 + 3]! > 8) area += all[i] = 1;
  const whole: Piece[] = [{ limb: "body", picture: p, x: 0, y: 0, pivot: [w / 2, h] }];
  if (!joints) return whole;
  const flip = joints.facing === "left";
  const boxes = Object.entries(joints.limbs)
    .map(([limb, [x0, y0, x1, y1]]) => ({
      limb: limb as Limb,
      box: [
        ((flip ? 100 - x1 : x0) / 100) * w,
        (y0 / 100) * h,
        ((flip ? 100 - x0 : x1) / 100) * w,
        (y1 / 100) * h,
      ] as const,
      size: (x1 - x0) * (y1 - y0),
    }))
    .sort((a, b) => a.size - b.size);
  const body = all.slice();
  const limbs: Piece[] = [];
  for (const { limb, box } of boxes) {
    const m = new Uint8Array(w * h);
    for (let y = Math.max(0, Math.floor(box[1])); y < Math.min(h, box[3]); y++)
      for (let x = Math.max(0, Math.floor(box[0])); x < Math.min(w, box[2]); x++)
        if (body[y * w + x]) m[y * w + x] = 1;
    const main = islands(m, w, h)[0] ?? [];
    if (main.length < area * 0.004 || main.length > area * (limb === "head" ? 0.65 : 0.4)) continue;
    const own = new Uint8Array(w * h);
    for (const i of main) own[i] = 1;
    const rest = body.map((v, i) => (v && !own[i] ? 1 : 0));
    // where it hangs on: its pixels right beside the rest
    const touch = grow(rest, w, h, 2);
    let [sx, sy, n] = [0, 0, 0];
    for (const i of main)
      if (touch[i]) {
        sx += i % w;
        sy += Math.floor(i / w);
        n++;
      }
    if (n < 4) continue;
    body.set(rest);
    const t = trim(masked(p, own), 1);
    limbs.push({ limb, picture: t.picture, x: t.x, y: t.y, pivot: [sx / n, sy / n] });
  }
  const left = islands(body, w, h)[0]?.length ?? 0;
  if (!limbs.length || left < area * 0.15) return whole;
  // the body reaches a little into each limb, so no gap opens when the limb turns
  const wide = grow(body, w, h, Math.round(Math.max(w, h) * 0.035));
  const t = trim(
    masked(
      p,
      wide.map((v, i) => (v && all[i] ? 1 : 0)),
    ),
    1,
  );
  return [{ limb: "body", picture: t.picture, x: t.x, y: t.y, pivot: [w / 2, h] }, ...limbs];
}

/** How each piece moves; what isn't named stays still. */
type Moves = NonNullable<Part["anim"]>;
const swing = (amp: number): Moves => ({
  run: { rot: [amp, 11] },
  jump: { hold: amp * 0.7 },
  fall: { hold: -amp * 0.5 },
  kick: { hold: -Math.abs(amp) * 1.6 },
  happy: { rot: [amp * 0.6, 8] },
});
const reach = (amp: number): Moves => ({
  ...swing(amp),
  idle: { rot: [amp * 0.08, 2] },
  attack: { hold: -Math.abs(amp) * 2.2 },
  throw: { hold: -Math.abs(amp) * 2.6 },
  block: { hold: -Math.abs(amp) * 1.5 },
  happy: { rot: [0.5, 9], hold: -Math.abs(amp) },
});
const MOVES: Readonly<Record<Limb, Moves>> = {
  head: { idle: { rot: [0.035, 1.7] }, run: { rot: [0.05, 11] }, happy: { rot: [0.12, 7] } },
  armL: reach(0.42),
  armR: reach(-0.42),
  legL: swing(-0.5),
  legR: swing(0.5),
  tail: {
    idle: { rot: [0.14, 2.6] },
    run: { rot: [0.25, 9] },
    happy: { rot: [0.35, 12] },
  },
};
/** The whole drawing in one piece: it leans, hops and squashes. */
const WHOLE: Moves = {
  idle: { sy: [0.018, 2.4] },
  run: { rot: [0.1, 10], sy: [0.045, 20] },
  jump: { hold: -0.1 },
  fall: { hold: 0.08 },
  hurt: { rot: [0.16, 26] },
  hit: { rot: [0.16, 26] },
  attack: { hold: 0.2 },
  special: { rot: [0.22, 14] },
  sleep: { sy: [0.04, 1.4] },
  happy: { rot: [0.14, 9], y: [0.06, 9] },
  kick: { hold: -0.2 },
  block: { hold: -0.12 },
  throw: { hold: 0.24 },
  down: { hold: 1.45 },
};
const ORDER: Readonly<Record<Limb | "body", number>> = {
  tail: -3,
  legL: -2,
  armL: -1,
  body: 0,
  legR: 1,
  head: 2,
  armR: 3,
};

/** A drawing ready to be a hero: its file, and its pieces with how they move. */
export interface Drawn {
  readonly painted: Painted;
  readonly picture: Picture;
  readonly pieces: readonly {
    readonly limb: Limb | "body";
    /** In pixels of the picture. */
    readonly box: readonly [number, number, number, number];
    readonly pivot: readonly [number, number];
    readonly cell: readonly [number, number, number, number];
  }[];
}

const deflate = (d: Uint8Array) => new Uint8Array(deflateSync(d));

export function drawnHero(d: Drawing, joints?: Joints): Drawn {
  const picture = cleanDrawing(d, joints?.facing);
  const list = piecesOf(picture, joints);
  const gap = 2;
  const wide = list.reduce((n, p) => n + p.picture.w + gap, -gap);
  const file = blank(wide, Math.max(...list.map((p) => p.picture.h)));
  let at = 0;
  const pieces = list.map((p) => {
    over(file, p.picture, at, 0);
    const cell = [at, 0, p.picture.w, p.picture.h] as const;
    at += p.picture.w + gap;
    return {
      limb: p.limb,
      box: [p.x, p.y, p.picture.w, p.picture.h] as const,
      pivot: p.pivot,
      cell,
    };
  });
  const painted: Painted = {
    id: "drawn",
    png: encodePng(fewerColours(file), deflate),
    w: file.w,
    h: file.h,
    parts: pieces.map((p, i) => ({
      name: `p${String(i)}`,
      z: ORDER[p.limb],
      pivot: p.pivot,
      box: p.box,
      cell: p.cell,
    })),
  };
  return { painted, picture, pieces };
}

/**
 * The look a drawn hero has in a game: as tall as the one it stands in for and on the same ground,
 * so hit boxes and jumps stay right. `shape` gives what each piece shows.
 */
export function heroLook(
  old: Look,
  oldBox: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  hero: Drawn,
  shape: (
    i: number,
    box: readonly [number, number, number, number],
    perTile: number,
  ) => Part["shapes"],
): Look {
  const { w, h } = hero.picture;
  const tall = oldBox.y1 - oldBox.y0;
  const wide = oldBox.x1 - oldBox.x0;
  const k = Math.min(tall / h, (wide * 1.7) / w);
  const [x0, y0] = [(oldBox.x0 + oldBox.x1) / 2 - (w * k) / 2, oldBox.y1 - h * k];
  const n = (v: number) => Math.round(v * 1000) / 1000;
  const one = hero.pieces.length === 1;
  const parts = hero.pieces.map((p, i): Part => {
    const [x, y, pw, ph] = p.box;
    const box = [n(x0 + x * k), n(y0 + y * k), n(pw * k), n(ph * k)] as const;
    return {
      shapes: shape(i, box, 1 / k),
      pivot: [n(x0 + p.pivot[0] * k), n(y0 + p.pivot[1] * k)],
      z: ORDER[p.limb],
      ...(one ? { anim: WHOLE } : p.limb === "body" ? {} : { anim: MOVES[p.limb] }),
    };
  });
  return {
    size: old.size,
    ...(old.shadow !== undefined ? { shadow: old.shadow } : {}),
    ...(old.float !== undefined ? { float: old.float } : {}),
    parts,
  };
}

/** Rows of cells a paper figure is cut from. */
const ROWS = 88;
/**
 * The drawing as a paper figure for a 3D game: cut out with a white edge, a little thick, the
 * drawing on both sides. One size for every game, which scales it to the model it stands in for.
 */
export function paperFigure(d: Drawing, joints?: Joints): Painted {
  const p = cleanDrawing(d, joints?.facing);
  const edge = Math.round(Math.max(p.w, p.h) * 0.03) + 2;
  const [w, h] = [p.w + edge * 2, p.h + edge * 2];
  const card = blank(w, h);
  over(card, p, edge, edge);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = card.rgba[i * 4 + 3]! > 100 ? 1 : 0;
  const paper = grow(mask, w, h, edge - 1);
  const texture = blank(w, h, "#f6f1e4");
  over(texture, card, 0, 0);

  const size = h / ROWS;
  const cols = Math.ceil(w / size);
  const full = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= ROWS) return false;
    const x = Math.min(w - 1, Math.floor((c + 0.5) * size));
    return paper[Math.min(h - 1, Math.floor((r + 0.5) * size)) * w + x] === 1;
  };
  const [pos, nor, uv]: [number[], number[], number[]] = [[], [], []];
  const index: number[] = [];
  const thick = 0.02;
  const X = (c: number) => (c * size - w / 2) / h;
  const Y = (r: number) => 1 - (r * size) / h;
  const U = (c: number) => Math.min(1, (c * size) / w);
  const V = (r: number) => Math.min(1, (r * size) / h);
  const quad = (
    c: readonly (readonly [number, number, number, number, number])[],
    normal: readonly number[],
  ) => {
    const at = pos.length / 3;
    for (const [x, y, z, u, v] of c) {
      pos.push(x, y, z);
      nor.push(...normal);
      uv.push(u, v);
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < cols;) {
      if (!full(c, r)) {
        c++;
        continue;
      }
      let e = c;
      while (full(e, r)) e++;
      const [a, b, t, u] = [X(c), X(e), Y(r), Y(r + 1)];
      const [ua, ub, vt, vu] = [U(c), U(e), V(r), V(r + 1)];
      // seen from the front the drawing reads as drawn, from behind as its mirror image
      quad(
        [
          [a, u, thick, ua, vu],
          [b, u, thick, ub, vu],
          [b, t, thick, ub, vt],
          [a, t, thick, ua, vt],
        ],
        [0, 0, 1],
      );
      quad(
        [
          [b, u, -thick, ub, vu],
          [a, u, -thick, ua, vu],
          [a, t, -thick, ua, vt],
          [b, t, -thick, ub, vt],
        ],
        [0, 0, -1],
      );
      quad(
        [
          [a, u, -thick, 0, 0],
          [a, u, thick, 0, 0],
          [a, t, thick, 0, 0],
          [a, t, -thick, 0, 0],
        ],
        [-1, 0, 0],
      );
      quad(
        [
          [b, u, thick, 0, 0],
          [b, u, -thick, 0, 0],
          [b, t, -thick, 0, 0],
          [b, t, thick, 0, 0],
        ],
        [1, 0, 0],
      );
      // the top and bottom edges, where the next row has nothing
      for (const [row, y, up] of [
        [r - 1, t, 1],
        [r + 1, u, -1],
      ] as const)
        for (let f = c; f < e;) {
          if (full(f, row)) {
            f++;
            continue;
          }
          let g = f;
          while (g < e && !full(g, row)) g++;
          const [l, m] = [X(f), X(g)];
          quad(
            up > 0
              ? [
                  [l, y, thick, 0, 0],
                  [m, y, thick, 0, 0],
                  [m, y, -thick, 0, 0],
                  [l, y, -thick, 0, 0],
                ]
              : [
                  [l, y, -thick, 0, 0],
                  [m, y, -thick, 0, 0],
                  [m, y, thick, 0, 0],
                  [l, y, thick, 0, 0],
                ],
            [0, up, 0],
          );
          f = g;
        }
      c = e;
    }
  const n = pos.length / 3;
  const solid: Solid = {
    pos: Float32Array.from(pos),
    nor: Float32Array.from(nor),
    uv: Float32Array.from(uv),
    joints: new Uint8Array(n * 4),
    weights: new Uint8Array(n * 4),
    index: { matte: Uint32Array.from(index) },
    bones: [],
    clips: [],
    texture,
    size: [w / h / 2, 1, thick],
    foot: 0,
    triangles: index.length / 3,
    piece: new Int32Array(n / 4),
  };
  return {
    id: "figure",
    png: encodePng(fewerColours(p), deflate),
    w: p.w,
    h: p.h,
    parts: [{ name: "main", z: 0, pivot: [0, 0], box: [0, 0, p.w, p.h], cell: [0, 0, p.w, p.h] }],
    model: {
      glb: writeGlb(solid, deflate, { line: "#202020" }),
      triangles: solid.triangles,
      clips: [],
      size: solid.size,
      foot: 0,
    },
  };
}

/** The drawing as an AI is shown it: the cleaned pixels on plain paper, written new. */
/** The digits of a ruler, three wide and five high. */
const GLYPHS: Readonly<Record<string, readonly number[]>> = {
  "0": [7, 5, 5, 5, 7],
  "1": [2, 6, 2, 2, 7],
  "2": [7, 1, 7, 4, 7],
  "3": [7, 1, 7, 1, 7],
  "4": [5, 5, 7, 1, 1],
  "5": [7, 4, 7, 1, 7],
  "6": [7, 4, 7, 5, 7],
  "7": [7, 1, 2, 2, 2],
  "8": [7, 5, 7, 5, 7],
  "9": [7, 5, 7, 1, 7],
};

/**
 * The same, large, with a ruler along the top and the left and a fine grid: places read off a
 * bare picture come out a tenth wrong or more.
 */
export function drawingWithRuler(d: Drawing): string {
  const p = enlarge(cleanDrawing(d), 2);
  const M = 60;
  const out = blank(p.w + M, p.h + M, "#ffffff");
  const set = (x: number, y: number, c: readonly number[], mix = 1) => {
    if (x < 0 || y < 0 || x >= out.w || y >= out.h) return;
    const i = (y * out.w + x) * 4;
    for (let k = 0; k < 3; k++)
      out.rgba[i + k] = Math.round(out.rgba[i + k]! * (1 - mix) + c[k]! * mix);
  };
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) set(x + M, y + M, [201, 210, 218]);
  over(out, p, M, M);
  const write = (text: string, x0: number, y0: number) =>
    [...text].forEach((ch, n) =>
      GLYPHS[ch]!.forEach((row, j) => {
        for (let i = 0; i < 3; i++)
          if (row & (4 >> i))
            for (let a = 0; a < 16; a++)
              set(x0 + (n * 4 + i) * 4 + (a % 4), y0 + j * 4 + (a >> 2), [200, 0, 90]);
      }),
    );
  for (let t = 0; t <= 10; t++) {
    const x = M + Math.min(p.w - 1, Math.round((p.w * t) / 10));
    const y = M + Math.min(p.h - 1, Math.round((p.h * t) / 10));
    for (let i = M - 10; i < out.h; i++) set(x, i, [200, 0, 90], i < M ? 1 : 0.45);
    for (let i = M - 10; i < out.w; i++) set(i, y, [200, 0, 90], i < M ? 1 : 0.45);
    const label = String(t * 10);
    write(label, Math.min(out.w - label.length * 16, x - label.length * 8), 14);
    write(label, 2, Math.min(out.h - 20, y - 10));
  }
  return Buffer.from(encodePng(out, deflate)).toString("base64");
}

export function drawingForAi(d: Drawing): string {
  const p = cleanDrawing(d);
  const out = blank(p.w, p.h, "#c9d2da");
  over(out, p, 0, 0);
  return Buffer.from(encodePng(out, deflate)).toString("base64");
}
