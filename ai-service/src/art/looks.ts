/**
 * The medium pass (session 15): repaints a look drawn as vector data in the game's medium. Code
 * only, so every game has a floor in its style. Each part is painted on its own, so pivots and
 * wiggles work as before, and the player's colour still goes where `$tint` was.
 */
import { createPainter, type Material, type Painting } from "@forge/art-kit";
import type { Look, Shape } from "@forge/game-lib";

/** Drawing units in a tile. */
export const UNITS = 24;

const WORDS: readonly (readonly [RegExp, Material])[] = [
  [/\b(stone|rock|boulder|cliff|statue|grave|concrete|castle|ruin)/i, "stone"],
  [/\b(brick|wall|chimney)/i, "brick"],
  [
    /\b(metal|iron|steel|robot|car|kart|truck|tank|plane|ship|gun|sword|armou?r|knight|gear|coin|key|machine|digger|excavator)/i,
    "metal",
  ],
  [/\b(wood|wooden|crate|barrel|plank|door|fence|boat|raft|sign|table)/i, "wood"],
  [
    /\b(fur|fox|wolf|dog|cat|bear|mouse|rabbit|bunny|horse|deer|lion|rat|squirrel|badger|otter|sheep)/i,
    "fur",
  ],
  [/\b(leaf|leaves|bush|tree|plant|vine|grass|flower|cabbage|crop|frog|lizard|snake)/i, "leaf"],
  [/\b(ice|crystal|gem|diamond|frost)/i, "ice"],
  [/\b(bone|skull|skeleton|shell|tooth|tusk)/i, "bone"],
  [/\b(card|paper|scroll|book|map|letter)/i, "paper"],
  [/\b(water|wave|puddle|river|bubble)/i, "water"],
  [/\b(glass|window|bottle|potion|lamp|lantern|bulb)/i, "glass"],
  [/\b(snow|snowman)/i, "snow"],
  [/\b(rust|rusty|scrap)/i, "rust"],
  [/\b(cloth|flag|tent|cape|robe|banner|sail)/i, "cloth"],
];
/** A material from the words that describe a thing. */
export const materialOf = (what: string): Material =>
  WORDS.find(([w]) => w.test(what))?.[1] ?? "plain";

export interface LookPaintOptions {
  readonly scale: number;
  readonly seed: number;
  readonly material: Material;
  /** Eyes are painted too (a still picture); in a game they stay live. */
  readonly eyes?: boolean;
}

/** Where the look's origin (feet, bottom middle) is in the drawing, in units. */
export interface LookPainting {
  readonly painting: Painting;
  readonly origin: readonly [number, number];
  /** Parts by their place in the look (`p0`, `p1`…). */
  readonly parts: readonly string[];
  /** The ones with the player's colour in them. */
  readonly tinted: readonly string[];
  /** It fills its whole box, to be laid side by side with more of itself. */
  readonly open: boolean;
}

/** Room round a repainted look. */
export const PAD = 2;
/** Where a look's origin (feet, bottom middle) is in its drawing, in units. */
export const originOf = (look: Look): readonly [number, number] => {
  const b = bounds(look);
  return [-b.x0 * UNITS + PAD, -b.y0 * UNITS + PAD];
};

/** Room round an AI's own drawing, whose ears or tail may reach further than the plain look. */
export const PAINTER_PAD = 6;
export const painterOrigin = (look: Look): readonly [number, number] => {
  const b = bounds(look);
  return [-b.x0 * UNITS + PAINTER_PAD, -b.y0 * UNITS + PAINTER_PAD];
};

export function paintLookParts(look: Look, o: LookPaintOptions): LookPainting {
  const box = bounds(look);
  const width = (box.x1 - box.x0) * UNITS + PAD * 2;
  const height = (box.y1 - box.y0) * UNITS + PAD * 2;
  const [ox, oy] = originOf(look);
  const { art, finish } = createPainter({
    width,
    height,
    scale: o.scale,
    seed: o.seed,
    tint: "#c4c4c4",
  });
  const X = (v: number) => v * UNITS + ox;
  const Y = (v: number) => v * UNITS + oy;
  const names: string[] = [];
  const tinted: string[] = [];
  // a look that fills its whole box is laid side by side with others: no line round its edge
  const fills = (s: Shape) =>
    s.t === "rect" &&
    (s.r ?? 0) < 0.06 &&
    s.w >= (box.x1 - box.x0) * 0.9 &&
    s.h >= (box.y1 - box.y0) * 0.9;
  // a small mark (a spot, a button) keeps its own colour: no line round it and little shade
  const small = (s: Shape) => {
    const [w, h] =
      s.t === "circle"
        ? [s.r * 2, s.r * 2]
        : s.t === "ellipse"
          ? [s.rx * 2, s.ry * 2]
          : s.t === "rect"
            ? [s.w, s.h]
            : [9, 9];
    return Math.min(w, h) < 0.16 * Math.min(box.x1 - box.x0, box.y1 - box.y0);
  };
  const draw = (s: Shape): void => {
    const size = Math.min(width, height);
    switch (s.t) {
      case "image":
        return;
      case "eye": {
        if (!o.eyes) return;
        const r = s.r * UNITS;
        art.shape(art.ellipse(X(s.x), Y(s.y), r, r), {
          color: "#f4f1ea",
          material: "glass",
          lift: 0,
        });
        art.patch(art.ellipse(X(s.x) + r * 0.25, Y(s.y), r * 0.55, r * 0.55), { color: "#201a26" });
        return;
      }
      case "line": {
        const pts = pairs(s.pts).map(([x, y]) => [X(x), Y(y)] as const);
        const w = s.width * UNITS;
        if (w > 2)
          art.shape(art.limb(pts.map(([x, y]) => [x, y, w / 2] as const)), {
            color: s.color,
            material: o.material,
            lift: Math.min(1, w * 0.2),
          });
        else art.stroke(pts, { color: s.color, width: Math.max(0.4, w) });
        return;
      }
      default: {
        const path =
          s.t === "ellipse"
            ? art.ellipse(X(s.x), Y(s.y), Math.abs(s.rx) * UNITS, Math.abs(s.ry) * UNITS)
            : s.t === "circle"
              ? art.ellipse(X(s.x), Y(s.y), Math.abs(s.r) * UNITS, Math.abs(s.r) * UNITS)
              : s.t === "rect"
                ? art.rect(X(s.x), Y(s.y), s.w * UNITS, s.h * UNITS, (s.r ?? 0) * UNITS)
                : art.poly(pairs(s.pts).map(([x, y]) => [X(x), Y(y)] as const));
        const hard = s.t === "rect" && (s.r ?? 0) < 0.12;
        if (s.fill)
          art.shape(path, {
            color: s.fill,
            material: o.material,
            ...(fills(s) || small(s) ? { line: false } : {}),
            form: fills(s) ? "flat" : hard ? "bevel" : "round",
            bevel: Math.max(0.8, size * 0.02),
            depth: small(s) ? 0.4 : 0.8,
            lift: small(s) || fills(s) ? 0 : size * 0.012,
          });
        if (s.stroke && s.t === "poly" && !s.fill) {
          const pts = pairs(s.pts).map(([x, y]) => [X(x), Y(y)] as const);
          art.stroke(s.closed === false ? pts : [...pts, pts[0]!], {
            color: s.stroke.color,
            width: Math.max(0.4, s.stroke.width * UNITS),
          });
        }
      }
    }
  };
  look.parts.forEach((part, i) => {
    if (part.shapes.every((s) => s.t === "eye" && !o.eyes)) return;
    const name = `p${i}`;
    names.push(name);
    if (JSON.stringify(part.shapes).includes('"$tint"')) tinted.push(name);
    const pivot = part.pivot ?? [0, 0];
    art.part(name, { pivot: [X(pivot[0]), Y(pivot[1])], z: (part.z ?? 0) * 20 + i }, () => {
      for (const s of part.shapes) draw(s);
    });
  });
  return {
    painting: finish(),
    origin: [ox, oy],
    parts: names,
    tinted,
    open: look.parts.some((p) => p.shapes.some(fills)),
  };
}

const pairs = (v: readonly number[]): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i]!, v[i + 1]!]);
  return out;
};

/** The look's box in tiles, from its shapes. */
export function bounds(look: Look): { x0: number; y0: number; x1: number; y1: number } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const put = (ax: number, ay: number, bx: number, by: number) => {
    x0 = Math.min(x0, ax, bx);
    x1 = Math.max(x1, ax, bx);
    y0 = Math.min(y0, ay, by);
    y1 = Math.max(y1, ay, by);
  };
  for (const s of look.parts.flatMap((p) => p.shapes))
    if (s.t === "ellipse")
      put(s.x - Math.abs(s.rx), s.y - Math.abs(s.ry), s.x + Math.abs(s.rx), s.y + Math.abs(s.ry));
    else if (s.t === "circle" || s.t === "eye") put(s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r);
    else if (s.t === "rect" || s.t === "image") put(s.x, s.y, s.x + s.w, s.y + s.h);
    else {
      const w = s.t === "line" ? s.width / 2 : 0;
      for (const [x, y] of pairs(s.pts)) put(x - w, y - w, x + w, y + w);
    }
  if (!(x1 > x0 && y1 > y0)) return { x0: -0.5, y0: -1, x1: 0.5, y1: 0 };
  return { x0, y0, x1, y1 };
}
