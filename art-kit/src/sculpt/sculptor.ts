/**
 * What an artist's `sculpt(art)` code gets: a body plan to start from, soft masses that melt into
 * one skin, marks painted on it, and hard pieces fixed to its bones. Everything is checked here,
 * so odd numbers from the code can't reach the mesh maker.
 */
import { hue, isHex, mix, saturate, tone } from "../core/color.ts";
import { noise, rng } from "../core/noise.ts";
import { MATERIALS, type Material } from "../paint/materials.ts";
import { type Mesh, ball, box, moved, plate, smoothPath, tube, turned } from "./mesh.ts";
import {
  type BodyOptions,
  type Bone,
  type ClipPlan,
  PLANS,
  type PlanName,
  bodyOf,
} from "./plans.ts";
import type { Mass } from "./skin.ts";
import { type V3, add, euler, turn, unit } from "./vec.ts";

export const SCULPT_LIMITS = {
  masses: 90,
  marks: 80,
  pieces: 260,
  bones: 48,
  faces: 14_000,
} as const;

export interface Piece {
  readonly mesh: Mesh;
  readonly bone: number;
  readonly color: string;
  readonly material: Material;
  readonly glow: boolean;
}
export interface Mark {
  readonly at: V3;
  readonly r: V3;
  readonly color: string;
  readonly soft: number;
  readonly all: boolean;
}
export interface Sculpture {
  readonly bones: readonly Bone[];
  readonly clips: readonly ClipPlan[];
  readonly plan: PlanName;
  readonly masses: readonly Mass[];
  readonly marks: readonly Mark[];
  readonly pieces: readonly Piece[];
}
export interface PieceOptions {
  readonly color: string;
  readonly material?: Material;
  readonly bone?: string;
  readonly at?: readonly number[];
  readonly turn?: readonly number[];
  readonly glow?: boolean;
}
export interface MassOptions extends PieceOptions {
  readonly squash?: readonly number[];
  readonly blend?: number;
}

const num = (v: unknown, what: string, lo = -100, hi = 100): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} must be a number`);
  return Math.max(lo, Math.min(hi, v));
};
const list = (v: unknown, n: number, what: string): number[] => {
  if (!Array.isArray(v) || v.length < n) throw new Error(`${what} is a list of ${n} numbers`);
  return Array.from({ length: n }, (_, i) => num((v as unknown[])[i], what));
};
const v3 = (v: unknown, what: string): V3 => list(v, 3, what) as unknown as V3;
const hexOf = (c: unknown): string => {
  if (!isHex(c)) throw new Error('a colour is "#rrggbb"');
  return c;
};

export function createSculptor(seed: number) {
  const random = rng(seed);
  const bones: Bone[] = [{ name: "root", parent: "", at: [0, 0, 0] }];
  const masses: Mass[] = [];
  const marks: Mark[] = [];
  const pieces: Piece[] = [];
  let clips: readonly ClipPlan[] = [];
  let plan: PlanName = "thing";
  let flipped = false;
  let faces = 0;

  const colour = (c: unknown): string => {
    if (c === "tint" || c === "tint2" || isHex(c)) return c;
    throw new Error('a colour is "#rrggbb" (or "tint", the player\'s own colour)');
  };
  const material = (m: unknown): Material => {
    if (m === undefined) return "plain";
    if (!(MATERIALS as readonly unknown[]).includes(m)) throw new Error(`no material ${String(m)}`);
    return m as Material;
  };
  const otherSide = (name: string) =>
    flipped && name.endsWith("L") ? `${name.slice(0, -1)}R` : name;
  const has = (name: string) => bones.some((b) => b.name === name);
  const boneOf = (name: unknown): number => {
    const want = otherSide(typeof name === "string" ? name : has("body") ? "body" : "root");
    const i = bones.findIndex((b) => b.name === want);
    if (i < 0)
      throw new Error(`no bone "${want}": there are ${bones.map((b) => b.name).join(", ")}`);
    return i;
  };
  const side = (p: V3): V3 => (flipped ? [-p[0], p[1], p[2]] : p);

  const place = (mesh: Mesh, o: PieceOptions): void => {
    faces += mesh.q.length;
    if (pieces.length >= SCULPT_LIMITS.pieces || faces > SCULPT_LIMITS.faces)
      throw new Error("too many pieces: use fewer, or fewer sides");
    const r = o.turn === undefined ? undefined : v3(o.turn, "turn");
    const q = r && euler(r[0], r[1], r[2]);
    const at: V3 = o.at === undefined ? [0, 0, 0] : v3(o.at, "at");
    const put = moved(
      mesh,
      (p) => side(add(q ? turn(q, p) : p, at)),
      (n) => side(q ? turn(q, n) : n),
    );
    pieces.push({
      mesh: put,
      bone: boneOf(o.bone),
      color: colour(o.color),
      material: material(o.material),
      glow: o.glow === true,
    });
  };
  const sidesOf = (v: unknown, usual: number) =>
    v === undefined ? usual : Math.round(num(v, "sides", 3, 32));

  const art = {
    /** Picks a body plan; returns where its bones are, by name. `color` gives it plain flesh. */
    body(name: PlanName, o: BodyOptions = {}): Record<string, V3> {
      if (bones.length > 1) throw new Error("the body comes first, once");
      if (!PLANS.includes(name)) throw new Error(`a body is one of ${PLANS.join(", ")}`);
      const b = bodyOf(name, o);
      plan = name;
      bones.push(...b.bones);
      clips = b.clips;
      if (o.color !== undefined)
        for (const f of b.flesh)
          masses.push({
            pts: f.pts,
            squash: f.squash ?? [1, 1, 1],
            bone: boneOf(f.bone),
            color: colour(o.color),
            material: material(o.material),
            blend: Math.max(...f.pts.map((p) => p[3])) * 0.45,
          });
      return Object.fromEntries(bones.map((x) => [x.name, x.at]));
    },
    /** A loose part that swings by itself: an ear, a plait, a cape, an aerial. */
    bone(
      name: string,
      o: { parent: string; at: readonly number[]; sway?: number; rate?: number },
    ): void {
      if (!/^[a-z][a-zA-Z0-9]{0,19}$/.test(name)) throw new Error("a bone's name is a short word");
      const own = otherSide(name);
      if (has(own)) throw new Error(`there is already a bone ${own}`);
      if (bones.length >= SCULPT_LIMITS.bones) throw new Error("too many bones");
      bones.push({
        name: own,
        parent: bones[boneOf(o.parent)]!.name,
        at: side(v3(o.at, "at")),
        sway: num(o.sway ?? 6, "sway", 0, 60),
        rate: Math.round(num(o.rate ?? 1, "rate", 1, 6)),
      });
    },
    mass(pts: readonly (readonly number[])[], o: MassOptions): void {
      if (masses.length >= SCULPT_LIMITS.masses) throw new Error("too many masses");
      if (!Array.isArray(pts) || !pts.length || pts.length > 12)
        throw new Error("a mass is 1 to 12 points [x, y, z, radius]");
      const at = pts.map((p) => {
        const [x, y, z, r] = list(p, 4, "a mass point");
        return [...side([x!, y!, z!]), Math.max(0.002, r!)] as const;
      });
      const squash: V3 = o.squash === undefined ? [1, 1, 1] : v3(o.squash, "squash");
      const fair = (k: number) => Math.max(0.12, Math.min(6, k));
      masses.push({
        pts: at,
        squash: [fair(squash[0]), fair(squash[1]), fair(squash[2])],
        bone: boneOf(o.bone),
        color: colour(o.color),
        material: material(o.material),
        blend: Math.max(
          0.001,
          o.blend === undefined
            ? Math.max(...at.map((p) => p[3])) * 0.4
            : num(o.blend, "blend", 0, 5),
        ),
      });
    },
    /** Paints a place on the skin (and, with `all`, on the hard pieces too). */
    mark(
      at: readonly number[],
      r: number | readonly number[],
      color: string,
      o: { soft?: number; all?: boolean } = {},
    ): void {
      if (marks.length >= SCULPT_LIMITS.marks) throw new Error("too many marks");
      marks.push({
        at: side(v3(at, "a mark's place")),
        r: typeof r === "number" ? [num(r, "r", 0.001), r, r] : v3(r, "r"),
        color: colour(color),
        soft: num(o.soft ?? 0.1, "soft", 0, 1),
        all: o.all === true,
      });
    },
    ball(r: number | readonly number[], o: PieceOptions & { sides?: number }): void {
      const s: V3 = typeof r === "number" ? [r, r, r] : v3(r, "r");
      const fair = (v: number) => num(v, "r", 0.001);
      place(ball(fair(s[0]), fair(s[1]), fair(s[2]), sidesOf(o.sides, 12)), o);
    },
    box(size: readonly number[], o: PieceOptions & { bevel?: number; taper?: number }): void {
      const s = v3(size, "a box's size");
      const [w, h, d] = [Math.max(0.001, s[0]), Math.max(0.001, s[1]), Math.max(0.001, s[2])];
      const bevel = num(o.bevel ?? Math.min(w, h, d) * 0.12, "bevel", 0);
      place(box(w, h, d, bevel, num(o.taper ?? 1, "taper", 0.02, 4)), o);
    },
    turned(profile: readonly (readonly number[])[], o: PieceOptions & { sides?: number }): void {
      if (!Array.isArray(profile) || profile.length < 2 || profile.length > 40)
        throw new Error("a turned shape is 2 to 40 points [radius, height]");
      const pts = profile.map((p) => {
        const [r, y] = list(p, 2, "a profile point");
        return [Math.max(0, r!), y!] as const;
      });
      place(turned(pts, sidesOf(o.sides, 16)), o);
    },
    tube(
      pts: readonly (readonly number[])[],
      o: PieceOptions & { sides?: number; flat?: number; smooth?: number },
    ): void {
      if (!Array.isArray(pts) || pts.length < 2 || pts.length > 24)
        throw new Error("a tube is 2 to 24 points [x, y, z, radius]");
      const thin = (r: number) => Math.max(0.0005, r);
      const at = pts.map((p) => {
        const [x, y, z, r] = list(p, 4, "a tube point");
        return [x!, y!, z!, thin(r!)] as const;
      });
      const steps = Math.round(num(o.smooth ?? (at.length > 2 ? 4 : 1), "smooth", 1, 8));
      const path =
        steps > 1 ? smoothPath(at, steps).map((p) => [p[0], p[1], p[2], thin(p[3])] as const) : at;
      place(tube(path, sidesOf(o.sides, 8), num(o.flat ?? 1, "flat", 0.05, 4)), o);
    },
    plate(outline: readonly (readonly number[])[], thick: number, o: PieceOptions): void {
      if (!Array.isArray(outline) || outline.length < 3 || outline.length > 60)
        throw new Error("a plate is an outline of 3 to 60 points [x, y]");
      const pts = outline.map((p) => {
        const [x, y] = list(p, 2, "an outline point");
        return [x!, y!] as const;
      });
      place(plate(pts, num(thick, "thick", 0.001)), o);
    },
    /** An eye: a ball with an iris and a pupil looking along `look`, and a glint. */
    eye(
      at: readonly number[],
      r: number,
      o: {
        bone?: string;
        color?: string;
        white?: string;
        look?: readonly number[];
        pupil?: number;
      } = {},
    ): void {
      const R = num(r, "r", 0.001);
      const c = v3(at, "at");
      const d = unit(o.look === undefined ? [0, 0, 1] : v3(o.look, "look"));
      const on = (k: number): V3 => add(c, [d[0] * R * k, d[1] * R * k, d[2] * R * k]);
      const bone = o.bone ?? (has("head") ? "head" : undefined);
      const b = { material: "glass" as const, ...(bone ? { bone } : {}) };
      const p = num(o.pupil ?? 0.5, "pupil", 0.1, 1) * 0.68;
      art.ball(R, { color: o.white ?? "#f2efe6", at: c, sides: 12, ...b });
      art.ball(R * 0.72, { color: o.color ?? "#5a3a22", at: on(0.36), sides: 10, ...b });
      art.ball(R * p, { color: "#15110f", at: on(1.13 - p), sides: 10, ...b });
      art.ball(R * 0.15, {
        color: "#ffffff",
        glow: true,
        at: add(on(0.98), [R * 0.22, R * 0.3, 0]),
        sides: 6,
        ...b,
      });
    },
    /** Draws it, and again on the other side (bones that end in L become R). */
    mirror(draw: () => void): void {
      if (flipped) throw new Error("mirror can't go inside mirror");
      draw();
      flipped = true;
      try {
        draw();
      } finally {
        flipped = false;
      }
    },
    random: () => random(),
    between: (a: number, b: number) => a + (b - a) * random(),
    noise: (x: number, y: number) => noise(num(x, "x", -1e6, 1e6), num(y, "y", -1e6, 1e6), seed),
    mix: (a: string, b: string, t: number) => mix(hexOf(a), hexOf(b), num(t, "t", 0, 1)),
    lighter: (c: string, t: number) => tone(hexOf(c), num(t, "t", 0, 1)),
    darker: (c: string, t: number) => tone(hexOf(c), -num(t, "t", 0, 1)),
    stronger: (c: string, k: number) => saturate(hexOf(c), 1 + num(k, "k", 0, 2)),
    greyer: (c: string, k: number) => saturate(hexOf(c), 1 - num(k, "k", 0, 1)),
    turn: (c: string, d: number) => hue(hexOf(c), num(d, "degrees", -360, 360)),
    vary: (c: string, k = 0.08) => tone(hexOf(c), (random() - 0.5) * 2 * num(k, "amount", 0, 1)),
  };
  return {
    art,
    finish(): Sculpture {
      if (!masses.length && !pieces.length) throw new Error("nothing was sculpted");
      return { bones, clips, plan, masses, marks, pieces };
    },
  };
}
export type SculptArt = ReturnType<typeof createSculptor>["art"];
