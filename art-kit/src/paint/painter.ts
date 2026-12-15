/**
 * What an artist's code can do: draw shapes that have a form and a material, then detail on top
 * of them. The artist says what a thing looks like; the medium decides how it is painted. There
 * is no way to write text, read a file, or draw anything the kit didn't make.
 */
import { hex, hue, isHex, mix, rgb, saturate, tone, toLinear, type Rgb } from "../core/color.ts";
import { clamp, fbm, noise, rng, type Rng } from "../core/noise.ts";
import {
  ellipseRing,
  limbRings,
  points,
  rectRing,
  ringOf,
  spline,
  svgRings,
  type Point,
  type Ring,
} from "../core/path.ts";
import { fillRings, intersect, type Mask } from "../core/raster.ts";
import { Canvas, type Layer } from "./canvas.ts";
import { MATERIALS, type Material } from "./materials.ts";

/** An outline, from one of the path functions. */
export interface Path {
  readonly rings: readonly Ring[];
  readonly union: boolean;
}
/** A colour, or one that changes across the drawing. */
export type Paint =
  | string
  | {
      readonly from: string;
      readonly to: string;
      /** From this point to that one; or `around` a point out to `r`. */
      readonly at?: readonly [number, number, number, number];
      readonly around?: readonly [number, number];
      readonly r?: number;
    };

export interface ShapeOptions {
  color: Paint;
  material?: Material;
  /** round: swells like a body; bevel: a hard thing with a soft edge; flat: a flat face. */
  form?: "round" | "flat" | "bevel";
  depth?: number;
  bevel?: number;
  /** How far it stands off what is under it (its shadow). */
  lift?: number;
  alpha?: number;
  /** Draw only where this shape is. */
  on?: Shape;
  /** Line media draw its outline (default yes). */
  line?: boolean;
}
export interface DetailOptions {
  color: Paint;
  on?: Shape;
  alpha?: number;
  /** groove: cut in (a seam, a wrinkle); ridge: stands up (a vein, a wire). */
  form?: "flat" | "groove" | "ridge";
  line?: boolean;
}
export interface FurOptions {
  color: Paint;
  tip?: Paint;
  length?: number;
  width?: number;
  /** Hairs per 10 x 10 units. */
  density?: number;
  /** Which way it lies: [x, y, dx, dy] arrows; hairs between them blend. */
  flow?: readonly (readonly [number, number, number, number])[];
  messy?: number;
  /** Hairs stick out past the outline (default yes). */
  over?: boolean;
}
export interface SoftOptions {
  color: string;
  on?: Shape;
  alpha?: number;
  stretch?: number;
  turn?: number;
}

/** A shape that was drawn, to put detail on. */
export interface Shape {
  readonly kind: "shape";
}

export interface PartInfo {
  readonly name: string;
  readonly pivot: readonly [number, number];
  readonly z: number;
  readonly canvas: Canvas;
}

export interface PainterOptions {
  /** The drawing's size in units; y grows downward. */
  readonly width: number;
  readonly height: number;
  /** Pixels per unit. */
  readonly scale: number;
  readonly seed: number;
  /** Colour names the artist may use besides `#rrggbb`. */
  readonly palette?: Readonly<Record<string, string>>;
  readonly tint?: string;
  readonly fall?: readonly [number, number];
}

export const PAINT_LIMITS = {
  /** Shapes, strokes and dabs in one drawing. */
  marks: 6000,
  hairs: 9000,
  parts: 16,
  /** Pixels touched, all marks together. */
  work: 150_000_000,
  side: 2048,
} as const;

export interface Painting {
  readonly parts: readonly PartInfo[];
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/** The tools an artist's code is given, as plain functions. */
export type Art = ReturnType<typeof createPainter>["art"];

const FUR = MATERIALS.indexOf("fur");

export function createPainter(o: PainterOptions) {
  const W = Math.round(o.width * o.scale);
  const H = Math.round(o.height * o.scale);
  if (!(W >= 2 && H >= 2 && W <= PAINT_LIMITS.side && H <= PAINT_LIMITS.side))
    throw new Error(`a picture is 2 to ${String(PAINT_LIMITS.side)} pixels a side`);
  const random: Rng = rng(o.seed);
  const parts: PartInfo[] = [];
  const masks = new WeakMap<Shape, Mask>();
  let canvas = new Canvas(W, H, o.scale, o.fall);
  let used = false;
  let marks = 0;
  let hairs = 0;
  let work = 0;
  const spend = (w: number, h: number) => {
    marks++;
    work += w * h;
    if (marks > PAINT_LIMITS.marks) throw new Error("too many shapes in one drawing");
    if (work > PAINT_LIMITS.work) throw new Error("the drawing takes too much work");
    used = true;
  };
  const number = (v: unknown, name: string): number => {
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${name} must be a number`);
    return v;
  };
  const named = (c: string): string => {
    if (isHex(c)) return c;
    if (c === "$tint") return o.tint ?? "#b8b8b8";
    const p = o.palette && Object.hasOwn(o.palette, c) ? o.palette[c] : undefined;
    if (p) return p;
    throw new Error(
      `no colour ${JSON.stringify(c)}: use "#rrggbb"${
        o.palette ? ` or one of ${Object.keys(o.palette).join(", ")}` : ""
      }`,
    );
  };
  const paintOf = (p: Paint): ((x: number, y: number) => Rgb) => {
    if (typeof p === "string") {
      const c = rgb(named(p));
      return () => c;
    }
    if (p === null || typeof p !== "object") throw new Error("a colour is text or a gradient");
    const a = rgb(named(p.from));
    const b = rgb(named(p.to));
    const blend = (t: number): Rgb => {
      const k = clamp(t);
      const s = k * k * (3 - 2 * k);
      return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
    };
    if (p.around) {
      const [cx, cy] = p.around;
      const r = number(p.r ?? 10, "r");
      return (x, y) => blend(Math.hypot(x - cx, y - cy) / r);
    }
    const [x0, y0, x1, y1] = p.at ?? [0, 0, 0, o.height];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = dx * dx + dy * dy || 1;
    return (x, y) => blend(((x - x0) * dx + (y - y0) * dy) / l);
  };
  const isTint = (p: Paint) => p === "$tint";
  const baseOf = (on: Shape | undefined): Mask | undefined => {
    if (on === undefined) return undefined;
    const base = masks.get(on);
    if (!base) throw new Error("`on` is a shape that art.shape returned");
    return base;
  };
  const maskOf = (p: Path, on?: Shape): Mask => {
    if (!p?.rings) throw new Error("the first argument is a path: art.blob, art.limb, art.path…");
    const px = p.rings.map((r) => r.map((v) => v * o.scale));
    const m = fillRings(px, W, H, p.union);
    const base = baseOf(on);
    return base ? intersect(m, base) : m;
  };
  const keep = (m: Mask): Shape => {
    const s: Shape = Object.freeze({ kind: "shape" as const });
    masks.set(s, m);
    return s;
  };
  const layer = (extra: Partial<Omit<Layer, "color">> & { color: Paint }): Layer => ({
    material: "plain",
    form: "on",
    depth: 1,
    bevel: 1,
    lift: 0,
    alpha: 1,
    line: false,
    seed: (o.seed + marks * 101) >>> 0,
    groove: 0,
    ...extra,
    color: paintOf(extra.color),
  });
  const grooveOf = (f: DetailOptions["form"]) => (f === "groove" ? -1 : f === "ridge" ? 1 : 0);
  /** Calls `put` for every pixel of a soft round spot, with how strong it is there. */
  const soft = (
    x: number,
    y: number,
    r: number,
    opt: SoftOptions,
    put: (i: number, k: number, c: Rgb) => void,
  ) => {
    const rr = Math.max(0.01, number(r, "r")) * o.scale;
    const st = clamp(number(opt.stretch ?? 1, "stretch"), 0.1, 10);
    const reach = rr * Math.max(1, st);
    const cx = number(x, "x") * o.scale;
    const cy = number(y, "y") * o.scale;
    const a = (number(opt.turn ?? 0, "turn") * Math.PI) / 180;
    const [co, si] = [Math.cos(a), Math.sin(a)];
    const c0 = rgb(named(opt.color));
    const c: Rgb = [toLinear(c0[0]), toLinear(c0[1]), toLinear(c0[2])];
    const base = baseOf(opt.on);
    const alpha = clamp(number(opt.alpha ?? 0.5, "alpha"));
    const x0 = Math.max(0, Math.floor(cx - reach));
    const x1 = Math.min(W, Math.ceil(cx + reach));
    const y0 = Math.max(0, Math.floor(cy - reach));
    const y1 = Math.min(H, Math.ceil(cy + reach));
    spend(Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    for (let py = y0; py < y1; py++)
      for (let px = x0; px < x1; px++) {
        const u = ((px + 0.5 - cx) * co + (py + 0.5 - cy) * si) / (rr * st);
        const v = (-(px + 0.5 - cx) * si + (py + 0.5 - cy) * co) / rr;
        const d = u * u + v * v;
        if (d >= 1) continue;
        let k = (1 - d) * (1 - d) * alpha;
        if (base) {
          const mx = px - base.x0;
          const my = py - base.y0;
          if (mx < 0 || my < 0 || mx >= base.w || my >= base.h) continue;
          k *= base.data[my * base.w + mx]!;
        }
        put(py * W + px, k, c);
      }
  };

  const art = {
    width: o.width,
    height: o.height,
    /** 0 up to 1, the same every time the drawing is made. */
    random,
    /** Between a and b. */
    between: (a: number, b: number) => a + (b - a) * random(),
    noise: (x: number, y: number) => noise(x, y, o.seed),
    clouds: (x: number, y: number) => fbm(x, y, o.seed, 4),

    // ---- colours
    mix: (a: string, b: string, t: number) => mix(named(a), named(b), clamp(t)),
    lighter: (c: string, t = 0.2) => tone(named(c), clamp(t)),
    darker: (c: string, t = 0.2) => tone(named(c), -clamp(t)),
    stronger: (c: string, k = 1.3) => saturate(named(c), k),
    greyer: (c: string, k = 0.6) => saturate(named(c), k),
    turn: (c: string, degrees: number) => hue(named(c), degrees),
    /** The colour a little off, each time different: for hand-made variety. */
    vary: (c: string, amount = 0.08) => {
      const v = rgb(named(c));
      const k = 1 + (random() - 0.5) * 2 * amount;
      return hex([v[0] * k, v[1] * k, v[2] * k * (1 + (random() - 0.5) * amount)]);
    },

    // ---- outlines
    /** A smooth closed outline through the points. */
    blob: (pts: readonly Point[]): Path => ({
      rings: [ringOf(spline(points(pts), true, 10))],
      union: false,
    }),
    /** A closed outline with straight sides. */
    poly: (pts: readonly Point[]): Path => ({ rings: [ringOf(points(pts))], union: false }),
    ellipse: (x: number, y: number, rx: number, ry: number, turn = 0): Path => ({
      rings: [ellipseRing(x, y, rx, ry, (turn * Math.PI) / 180)],
      union: false,
    }),
    rect: (x: number, y: number, w: number, h: number, r = 0): Path => ({
      rings: [rectRing(x, y, w, h, r)],
      union: false,
    }),
    /** A tapering limb along [x, y, radius] points: arms, legs, tails, branches, horns. */
    limb: (pts: readonly (readonly [number, number, number])[]): Path => {
      points(pts as unknown as Point[]);
      return { rings: limbRings(pts), union: true };
    },
    /** SVG path data. */
    path: (d: string): Path => ({ rings: svgRings(d), union: false }),
    /** Several outlines as one. */
    join: (...paths: Path[]): Path => ({ rings: paths.flatMap((p) => p.rings), union: true }),

    // ---- drawing
    /** A solid thing with a form and a material. Returns it, so detail can go on it. */
    shape(path: Path, opt: ShapeOptions): Shape {
      const m = maskOf(path, opt.on);
      spend(m.w, m.h);
      const material = opt.material ?? "plain";
      if (!MATERIALS.includes(material))
        throw new Error(`no material ${String(material)}: ${MATERIALS.join(", ")}`);
      const lift = number(opt.lift ?? Math.min(o.width, o.height) * 0.02, "lift");
      canvas.add(
        m,
        layer({
          color: opt.color,
          material,
          form: opt.form ?? "round",
          depth: clamp(number(opt.depth ?? 1, "depth"), 0.05, 2),
          bevel: clamp(number(opt.bevel ?? 2, "bevel"), 0.1, 40) * o.scale,
          lift: clamp(lift, 0, 20) * o.scale,
          alpha: clamp(number(opt.alpha ?? 1, "alpha")),
          line: opt.line !== false,
        }),
        isTint(opt.color),
      );
      return keep(m);
    },
    /** Colour laid on a surface: a marking, a patch, a stripe, a window's shine. */
    patch(path: Path, opt: DetailOptions): Shape {
      const m = maskOf(path, opt.on);
      spend(m.w, m.h);
      canvas.add(
        m,
        layer({
          color: opt.color,
          alpha: clamp(number(opt.alpha ?? 1, "alpha")),
          groove: grooveOf(opt.form),
          bevel: o.scale,
          line: opt.line === true,
        }),
        isTint(opt.color),
      );
      return keep(m);
    },
    /** A drawn line through [x, y] points; `width` is one number or one for each point. */
    stroke(
      pts: readonly Point[],
      opt: DetailOptions & { width?: number | readonly number[] },
    ): void {
      const line = points(pts);
      const width = opt.width ?? 0.6;
      const r = (i: number) =>
        (typeof width === "number"
          ? number(width, "width")
          : number(width[Math.min(i, width.length - 1)] ?? 0.5, "width")) / 2;
      const rings = limbRings(line.map((p, i) => [p[0], p[1], r(i)] as const));
      const m = maskOf({ rings, union: true }, opt.on);
      spend(m.w, m.h);
      canvas.add(
        m,
        layer({
          color: opt.color,
          alpha: clamp(number(opt.alpha ?? 1, "alpha")),
          groove: grooveOf(opt.form),
          bevel: Math.max(0.5, r(Math.floor(line.length / 2)) * o.scale),
          line: opt.line !== false,
        }),
        isTint(opt.color),
      );
    },
    /** A soft cloud of colour: a blush, a warm belly, a faded hem. */
    airbrush(x: number, y: number, r: number, opt: SoftOptions): void {
      const c = canvas;
      soft(x, y, r, opt, (i, k, v) => {
        c.r[i]! += (v[0] - c.r[i]!) * k;
        c.g[i]! += (v[1] - c.g[i]!) * k;
        c.b[i]! += (v[2] - c.b[i]!) * k;
      });
    },
    /** A soft dark place: under a brim, between legs, inside a fold. */
    shade(
      x: number,
      y: number,
      r: number,
      opt: Omit<SoftOptions, "color" | "alpha"> & { amount?: number } = {},
    ): void {
      const c = canvas;
      soft(x, y, r, { ...opt, color: "#000000", alpha: opt.amount ?? 0.5 }, (i, k) => {
        c.open[i]! *= 1 - k;
      });
    },
    /** Something that gives light: a lamp, an ember, an eye in the dark. */
    glow(
      x: number,
      y: number,
      r: number,
      opt: Omit<SoftOptions, "alpha"> & { amount?: number },
    ): void {
      const power = clamp(number(opt.amount ?? 1, "amount"), 0, 4);
      const c = canvas;
      soft(x, y, r, { ...opt, alpha: 1 }, (i, k, v) => {
        c.er[i]! += v[0] * k * power;
        c.eg[i]! += v[1] * k * power;
        c.eb[i]! += v[2] * k * power;
      });
    },
    /** Hair, fur, grass or feathers over a shape. */
    fur(on: Shape, opt: FurOptions): void {
      const base = baseOf(on)!;
      const len = number(opt.length ?? 4, "length");
      const wide = number(opt.width ?? 0.5, "width");
      const messy = number(opt.messy ?? 0.3, "messy");
      const root = paintOf(opt.color);
      const tip = paintOf(opt.tip ?? opt.color);
      const step = 10 / Math.sqrt(clamp(number(opt.density ?? 40, "density"), 1, 400));
      const list: Point[] = [];
      for (let y = base.y0 / o.scale; y < (base.y0 + base.h) / o.scale; y += step)
        for (let x = base.x0 / o.scale; x < (base.x0 + base.w) / o.scale; x += step) {
          const px = x + random() * step;
          const py = y + random() * step;
          const mx = Math.floor(px * o.scale) - base.x0;
          const my = Math.floor(py * o.scale) - base.y0;
          if (mx < 0 || my < 0 || mx >= base.w || my >= base.h) continue;
          if (base.data[my * base.w + mx]! > 0.6) list.push([px, py]);
        }
      hairs += list.length;
      if (hairs > PAINT_LIMITS.hairs) throw new Error("too many hairs: lower the density");
      for (const at of list)
        hair(at, { len, wide, messy, root, tip, flow: opt.flow ?? [] }, on, opt);
      used = true;
    },
    /** Points spread evenly over a shape, for spots, leaves, rivets, windows, scales. */
    scatter(on: Shape, spacing: number): Point[] {
      const base = baseOf(on)!;
      const step = Math.max(0.5, number(spacing, "spacing"));
      const out: Point[] = [];
      const x1 = (base.x0 + base.w) / o.scale;
      for (let y = base.y0 / o.scale, row = 0; y < (base.y0 + base.h) / o.scale; y += step, row++)
        for (let x = base.x0 / o.scale + (row % 2) * step * 0.5; x < x1; x += step) {
          const px = x + (random() - 0.5) * step * 0.7;
          const py = y + (random() - 0.5) * step * 0.7;
          const mx = Math.floor(px * o.scale) - base.x0;
          const my = Math.floor(py * o.scale) - base.y0;
          if (mx < 0 || my < 0 || mx >= base.w || my >= base.h) continue;
          if (base.data[my * base.w + mx]! > 0.8) out.push([px, py]);
          if (out.length >= 1500) return out;
        }
      return out;
    },
    /**
     * A piece that moves on its own in the game (a head, an arm, a wheel), turning about `pivot`.
     * Everything drawn inside belongs to it. Lower `z` is further back.
     */
    part(
      name: string,
      opt: { pivot: readonly [number, number]; z?: number },
      draw: () => void,
    ): void {
      if (!/^[a-z][a-z0-9-]{0,19}$/.test(name)) throw new Error("a part's name is a short id");
      if (parts.length >= PAINT_LIMITS.parts) throw new Error("too many parts");
      if (parts.some((p) => p.name === name)) throw new Error(`there is already a part ${name}`);
      const outer = canvas;
      const wasUsed = used;
      const mine = new Canvas(W, H, o.scale, o.fall);
      canvas = mine;
      used = false;
      draw();
      if (used)
        parts.push({
          name,
          pivot: [number(opt.pivot[0], "pivot"), number(opt.pivot[1], "pivot")],
          z: number(opt.z ?? parts.length + 1, "z"),
          canvas: mine,
        });
      canvas = outer;
      used = wasUsed;
    },
  };

  interface Hair {
    readonly len: number;
    readonly wide: number;
    readonly messy: number;
    readonly root: (x: number, y: number) => Rgb;
    readonly tip: (x: number, y: number) => Rgb;
    readonly flow: readonly (readonly [number, number, number, number])[];
  }
  function hair([x, y]: Point, f: Hair, on: Shape, opt: FurOptions): void {
    const c = canvas;
    const i =
      Math.min(H - 1, Math.floor(y * o.scale)) * W + Math.min(W - 1, Math.floor(x * o.scale));
    let dx = 0;
    let dy = 0;
    if (f.flow.length) {
      for (const v of f.flow) {
        const d = 1 / ((x - v[0]) ** 2 + (y - v[1]) ** 2 + 4);
        const l = Math.hypot(v[2], v[3]) || 1;
        dx += (v[2] / l) * d;
        dy += (v[3] / l) * d;
      }
    } else {
      dx = c.nx[i]! * 0.8;
      dy = c.ny[i]! * 0.5 + 0.8;
    }
    const a = Math.atan2(dy, dx) + (random() - 0.5) * 2 * f.messy;
    const l = f.len * (0.6 + random() * 0.7);
    const b = a + (random() - 0.5) * f.messy;
    const mid: Point = [x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5];
    const nx = -Math.sin(a) * f.wide * 0.5;
    const ny = Math.cos(a) * f.wide * 0.5;
    const ring: Ring = [
      x + nx,
      y + ny,
      mid[0] + nx * 0.8,
      mid[1] + ny * 0.8,
      mid[0] + Math.cos(b) * l * 0.5,
      mid[1] + Math.sin(b) * l * 0.5,
      mid[0] - nx * 0.8,
      mid[1] - ny * 0.8,
      x - nx,
      y - ny,
    ];
    const m = maskOf({ rings: [ring], union: false }, opt.over === false ? on : undefined);
    const j = 0.86 + random() * 0.28;
    const c0 = f.root(x, y);
    const c1 = f.tip(x, y);
    const [rx, ry, id] = [c.nx[i]!, c.ny[i]!, c.id[i]!];
    for (let yy = 0; yy < m.h; yy++)
      for (let xx = 0; xx < m.w; xx++) {
        const v = m.data[yy * m.w + xx]! * 0.9;
        if (v <= 0.01) continue;
        const q = (yy + m.y0) * W + xx + m.x0;
        const ux = (xx + m.x0) / o.scale - x;
        const uy = (yy + m.y0) / o.scale - y;
        const t = clamp((ux * Math.cos(a) + uy * Math.sin(a)) / l);
        const was = c.a[q]!;
        const now = v + was * (1 - v);
        const k = v / now;
        const lit = j * (0.82 + t * 0.3);
        c.r[q]! += (toLinear(clamp((c0[0] + (c1[0] - c0[0]) * t) * lit)) - c.r[q]!) * k;
        c.g[q]! += (toLinear(clamp((c0[1] + (c1[1] - c0[1]) * t) * lit)) - c.g[q]!) * k;
        c.b[q]! += (toLinear(clamp((c0[2] + (c1[2] - c0[2]) * t) * lit)) - c.b[q]!) * k;
        c.a[q] = now;
        if (was < 0.5) {
          c.nx[q]! += (rx - c.nx[q]!) * k;
          c.ny[q]! += (ry - c.ny[q]!) * k;
          c.mat[q] = FUR;
          c.id[q] = id;
        }
        c.bx[q]! += (nx * 0.9 - c.bx[q]!) * k * 0.6;
        c.by[q]! += (ny * 0.9 - c.by[q]!) * k * 0.6;
      }
  }

  return {
    art,
    /** The finished drawing: its parts, furthest back first. What is in no part is `main`. */
    finish(): Painting {
      const all: PartInfo[] = [...parts];
      if (used) all.push({ name: "main", pivot: [o.width / 2, o.height], z: 0, canvas });
      if (all.length === 0) throw new Error("nothing was drawn");
      all.sort((a, b) => a.z - b.z);
      return { parts: all, width: o.width, height: o.height, scale: o.scale };
    },
  };
}
