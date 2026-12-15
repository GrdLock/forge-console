/**
 * Model parts as geometry: each primitive of `models.json` (box, rounded box, sphere, cylinder,
 * cone, capsule, torus, wedge, lathe) turned into flat-shaded, flat-coloured mesh data, and a
 * whole model into the pieces the renderer needs: static geometry merged into one lit and one
 * glowing mesh, and the moving parts (those with a role) kept apart around their own centres.
 * Pure: arrays in, arrays out.
 */
import type { Model, ModelPart, SurfaceKind } from "./lib.ts";
import { kindId } from "./texture-paint.ts";
import {
  type MeshData,
  addFacet,
  appendMesh,
  emptyMesh,
  eulerMatrix,
  setAllKinds,
  transformMesh,
} from "./mesh-data.ts";
import { type RGB, type V3, hexRgb } from "./vec.ts";

const TAU = Math.PI * 2;

/** `#rrggbb`, `$tint` or `$tint2` as channels. */
export function partColor(c: string, tint: RGB, tint2: RGB): RGB {
  return c === "$tint" ? tint : c === "$tint2" ? tint2 : hexRgb(c);
}

/** Sides round a turned shape: more for wide ones, so a big wheel still looks round. */
const sidesFor = (diameter: number): number => (diameter > 3 ? 16 : diameter > 1 ? 12 : 10);

/**
 * A surface of revolution about the vertical axis: `profile` is (radius, height) pairs, listed
 * from the bottom up, and every segment becomes a ring of facets. Segments on the axis are
 * dropped and the ends of the profile are capped by the caller (profiles include the axis points).
 */
function revolve(
  m: MeshData,
  profile: readonly (readonly [number, number])[],
  sides: number,
  color: RGB,
  sx = 1,
  sz = 1,
): void {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, y0] = profile[k]!;
    const [r1, y1] = profile[k + 1]!;
    if (r0 < 1e-9 && r1 < 1e-9) continue;
    const dr = r1 - r0;
    const dy = y1 - y0;
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * TAU;
      const a1 = ((s + 1) / sides) * TAU;
      const am = (a0 + a1) / 2;
      const pt = (r: number, y: number, a: number): V3 => [
        r * Math.cos(a) * sx,
        y,
        r * Math.sin(a) * sz,
      ];
      const pts: V3[] = [];
      const push = (p: V3) => {
        const q = pts[pts.length - 1];
        if (!q || Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-9) pts.push(p);
      };
      push(pt(r0, y0, a0));
      push(pt(r1, y1, a0));
      push(pt(r1, y1, a1));
      push(pt(r0, y0, a1));
      // drop a repeat of the first point at the end (a ring that closes on itself)
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      if (
        pts.length > 3 &&
        Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-9
      )
        pts.pop();
      // outward normal of the profile segment, turned to this facet's mid angle
      const hint: V3 = [dy * Math.cos(am), -dr, dy * Math.sin(am)];
      addFacet(m, pts, color, hint);
    }
  }
}

function box(m: MeshData, hx: number, hy: number, hz: number, color: RGB): void {
  const c = (sx: number, sy: number, sz: number): V3 => [sx * hx, sy * hy, sz * hz];
  const quads: [V3[], V3][] = [
    [
      [c(1, -1, -1), c(1, 1, -1), c(1, 1, 1), c(1, -1, 1)],
      [1, 0, 0],
    ],
    [
      [c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1), c(-1, -1, -1)],
      [-1, 0, 0],
    ],
    [
      [c(-1, 1, -1), c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1)],
      [0, 1, 0],
    ],
    [
      [c(-1, -1, 1), c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1)],
      [0, -1, 0],
    ],
    [
      [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)],
      [0, 0, 1],
    ],
    [
      [c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1)],
      [0, 0, -1],
    ],
  ];
  for (const [pts, hint] of quads) addFacet(m, pts, color, hint);
}

/** A box with its edges and corners bevelled (a chamfer of a few facets): soft, toy-like. */
function roundedBox(m: MeshData, hx: number, hy: number, hz: number, color: RGB): void {
  const h = [hx, hy, hz];
  const r = 0.32 * Math.min(hx, hy, hz);
  const inner = h.map((v) => Math.max(0, v - r));
  const lines = h.map((v, a) => [-v, -inner[a]!, inner[a]!, v]);
  const map = (v: V3): V3 => {
    const q = v.map((x, a) => Math.max(-inner[a]!, Math.min(inner[a]!, x)));
    const d = v.map((x, a) => x - q[a]!);
    const l = Math.hypot(d[0]!, d[1]!, d[2]!);
    if (l < 1e-9) return [q[0]!, q[1]!, q[2]!];
    return [q[0]! + (d[0]! * r) / l, q[1]! + (d[1]! * r) / l, q[2]! + (d[2]! * r) / l];
  };
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const w = (axis + 2) % 3;
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const corner = (iu: number, jw: number): V3 => {
            const v = [0, 0, 0];
            v[axis] = sign * h[axis]!;
            v[u] = lines[u]![iu]!;
            v[w] = lines[w]![jw]!;
            return map(v as unknown as V3);
          };
          const pts = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
          const cx = (pts[0]![0] + pts[1]![0] + pts[2]![0] + pts[3]![0]) / 4;
          const cy = (pts[0]![1] + pts[1]![1] + pts[2]![1] + pts[3]![1]) / 4;
          const cz = (pts[0]![2] + pts[1]![2] + pts[2]![2] + pts[3]![2]) / 4;
          addFacet(m, pts, color, [cx, cy, cz]);
        }
      }
    }
  }
}

function wedge(m: MeshData, hx: number, hy: number, hz: number, color: RGB): void {
  // a slope: tall at the back (-z), running down to a thin edge at the front (+z)
  const bb: V3 = [0, -hy, -hz];
  const fb: V3 = [0, -hy, hz];
  const bt: V3 = [0, hy, -hz];
  const at = (p: V3, x: number): V3 => [x, p[1], p[2]];
  const cx = 0;
  const cy = -hy / 3;
  const cz = -hz / 3;
  const out = (p: V3): V3 => [p[0] - cx, p[1] - cy, p[2] - cz];
  const quad = (pts: V3[]) => {
    const c: V3 = [
      pts.reduce((a, p) => a + p[0], 0) / pts.length,
      pts.reduce((a, p) => a + p[1], 0) / pts.length,
      pts.reduce((a, p) => a + p[2], 0) / pts.length,
    ];
    addFacet(m, pts, color, out(c));
  };
  quad([at(bb, -hx), at(bb, hx), at(fb, hx), at(fb, -hx)]); // floor
  quad([at(bb, -hx), at(bt, -hx), at(bt, hx), at(bb, hx)]); // back
  quad([at(bt, -hx), at(fb, -hx), at(fb, hx), at(bt, hx)]); // slope
  quad([at(bb, -hx), at(fb, -hx), at(bt, -hx)]); // left side
  quad([at(bb, hx), at(bt, hx), at(fb, hx)]); // right side
}

function torus(m: MeshData, diameter: number, thickness: number, color: RGB): void {
  const r = Math.max(0.001, thickness / 2);
  const R = Math.max(r, diameter / 2 - r);
  const U = diameter > 1.5 ? 16 : 12;
  const V = 6;
  const P = (u: number, v: number): V3 => [
    (R + r * Math.cos(v)) * Math.cos(u),
    r * Math.sin(v),
    (R + r * Math.cos(v)) * Math.sin(u),
  ];
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const u0 = (i / U) * TAU;
      const u1 = ((i + 1) / U) * TAU;
      const v0 = (j / V) * TAU;
      const v1 = ((j + 1) / V) * TAU;
      const pts = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
      const um = (u0 + u1) / 2;
      const c: V3 = [
        (pts[0]![0] + pts[1]![0] + pts[2]![0] + pts[3]![0]) / 4 - R * Math.cos(um),
        (pts[0]![1] + pts[1]![1] + pts[2]![1] + pts[3]![1]) / 4,
        (pts[0]![2] + pts[1]![2] + pts[2]![2] + pts[3]![2]) / 4 - R * Math.sin(um),
      ];
      addFacet(m, pts, color, c);
    }
  }
}

/** Three dimensions from a size list that may be shorter: what is missing repeats the first. */
const dims = (size: readonly number[]): [number, number, number] => {
  const s0 = size[0] ?? 1;
  return [s0, size[1] ?? s0, size[2] ?? s0];
};

/** The geometry of one part around its own centre (rotation applied, position not). */
export function partGeometry(
  part: ModelPart,
  tint: RGB,
  tint2: RGB,
  surface: SurfaceKind | "none" = "none",
): MeshData {
  const m = emptyMesh();
  const color = partColor(part.c, tint, tint2);
  const size = part.size ?? [1, 1, 1];
  const sides = (d: number): number => (part.smooth ? 24 : sidesFor(d));
  switch (part.s) {
    case "box":
    case "rbox":
    case "wedge": {
      const [w, h, d] = dims(size);
      if (w <= 0 || h <= 0 || d <= 0) break;
      if (part.s === "box") box(m, w / 2, h / 2, d / 2, color);
      else if (part.s === "rbox") roundedBox(m, w / 2, h / 2, d / 2, color);
      else wedge(m, w / 2, h / 2, d / 2, color);
      break;
    }
    case "sphere": {
      const [dx, dy, dz] = dims(size);
      if (dx <= 0 || dy <= 0 || dz <= 0) break;
      const rings = part.smooth ? 14 : 6;
      const profile: [number, number][] = [];
      for (let k = 0; k <= rings; k++) {
        const phi = -Math.PI / 2 + (Math.PI * k) / rings;
        profile.push([Math.cos(phi) * (k === 0 || k === rings ? 0 : 1), Math.sin(phi) * 0.5 * dy]);
      }
      revolve(m, profile, sides(Math.max(dx, dz)), color, dx / 2, dz / 2);
      break;
    }
    case "cylinder": {
      const [db, h, dt] = dims(size);
      const dTop = size.length >= 3 ? dt : db;
      if (h <= 0 || (db <= 0 && dTop <= 0)) break;
      revolve(
        m,
        [
          [0, -h / 2],
          [db / 2, -h / 2],
          [dTop / 2, h / 2],
          [0, h / 2],
        ],
        sides(Math.max(db, dTop)),
        color,
      );
      break;
    }
    case "cone": {
      const d = size[0] ?? 1;
      const h = size[1] ?? d;
      if (d <= 0 || h <= 0) break;
      revolve(
        m,
        [
          [0, -h / 2],
          [d / 2, -h / 2],
          [0, h / 2],
        ],
        sides(d),
        color,
      );
      break;
    }
    case "capsule": {
      const d = size[0] ?? 1;
      const h = Math.max(size[1] ?? d, d);
      if (d <= 0) break;
      const r = d / 2;
      const half = h / 2 - r;
      const profile: [number, number][] = [[0, -half - r]];
      const rings = 3;
      for (let k = 1; k <= rings; k++) {
        const phi = -Math.PI / 2 + (Math.PI / 2) * (k / rings);
        profile.push([Math.cos(phi) * r, -half + Math.sin(phi) * r]);
      }
      for (let k = 0; k <= rings; k++) {
        const phi = (Math.PI / 2) * (k / rings);
        profile.push([Math.cos(phi) * r, half + Math.sin(phi) * r]);
      }
      profile[profile.length - 1] = [0, half + r];
      revolve(m, profile, sides(d), color);
      break;
    }
    case "torus":
      torus(m, size[0] ?? 1, size[1] ?? (size[0] ?? 1) / 4, color);
      break;
    case "lathe": {
      const pts = part.pts ?? [];
      let profile: [number, number][] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) profile.push([Math.max(0, pts[i]!), pts[i + 1]!]);
      if (profile.length < 2) break;
      if (profile[0]![1] > profile[profile.length - 1]![1]) profile = profile.reverse();
      const first = profile[0]!;
      const last = profile[profile.length - 1]!;
      if (first[0] > 0) profile.unshift([0, first[1]]);
      if (last[0] > 0) profile.push([0, last[1]]);
      const widest = Math.max(...profile.map((p) => p[0])) * 2;
      revolve(m, profile, sides(widest), color);
      break;
    }
  }
  if (part.smooth) smoothNormals(m);
  if (part.r) transformMesh(m, eulerMatrix(part.r[0], part.r[1], part.r[2]));
  // what it is made of: the part's own, else the model's, and nothing for a glowing part
  const kind = part.glow ? "none" : (part.surface ?? surface);
  if (kind !== "none") setAllKinds(m, kindId(kind));
  return m;
}

/**
 * Shades a mesh smoothly: corners that meet share the mean of the facets round them, except
 * across a sharp edge (over about 60 degrees), which stays an edge.
 */
export function smoothNormals(m: MeshData): void {
  const at = new Map<string, number[]>();
  for (let i = 0; i < m.positions.length / 3; i++) {
    const key = [0, 1, 2].map((k) => Math.round(m.positions[i * 3 + k]! * 1e4)).join(",");
    const list = at.get(key);
    if (list) list.push(i);
    else at.set(key, [i]);
  }
  const flat = [...m.normals];
  for (const list of at.values())
    for (const i of list) {
      let [x, y, z] = [0, 0, 0];
      for (const j of list) {
        const dot =
          flat[i * 3]! * flat[j * 3]! +
          flat[i * 3 + 1]! * flat[j * 3 + 1]! +
          flat[i * 3 + 2]! * flat[j * 3 + 2]!;
        if (dot < 0.5) continue;
        x += flat[j * 3]!;
        y += flat[j * 3 + 1]!;
        z += flat[j * 3 + 2]!;
      }
      const l = Math.hypot(x, y, z) || 1;
      m.normals[i * 3] = x / l;
      m.normals[i * 3 + 1] = y / l;
      m.normals[i * 3 + 2] = z / l;
    }
}

/** A part moved to its place in the model. */
export function partInPlace(
  part: ModelPart,
  tint: RGB,
  tint2: RGB,
  surface: SurfaceKind | "none" = "none",
): MeshData {
  const m = partGeometry(part, tint, tint2, surface);
  return transformMesh(m, null, part.p ?? [0, 0, 0]);
}

/** Half the size the part turns through, for a wheel's speed: radius in metres. */
export function partRadius(part: ModelPart): number {
  const size = part.size ?? [1, 1, 1];
  if (part.s === "cylinder" || part.s === "torus" || part.s === "sphere" || part.s === "cone")
    return Math.max(0.01, (size[0] ?? 1) / 2);
  return Math.max(0.01, Math.max(...size) / 2);
}

export interface MovingPart {
  readonly role: NonNullable<ModelPart["role"]>;
  readonly rate: number;
  readonly amp: number | undefined;
  readonly centre: V3;
  readonly radius: number;
  readonly glow: boolean;
  /** Geometry around the part's own centre. */
  readonly mesh: MeshData;
}

export interface ModelBuild {
  /** All parts with no role, merged: lit by the sun. */
  readonly lit: MeshData;
  /** All glowing parts with no role, merged: not shaded. */
  readonly glow: MeshData;
  readonly moving: MovingPart[];
}

/** Everything a model is made of: static parts merged, moving parts apart. */
export function buildModel(
  model: Model,
  tint: string | undefined,
  tint2: string | undefined,
): ModelBuild {
  const t1 = hexRgb(tint ?? model.tint ?? "#ffffff");
  const t2 = hexRgb(tint2 ?? model.tint2 ?? "#ffffff");
  const lit = emptyMesh();
  const glow = emptyMesh();
  const moving: MovingPart[] = [];
  for (const part of model.parts) {
    if (part.role) {
      moving.push({
        role: part.role,
        rate: part.rate ?? 1,
        amp: part.amp,
        centre: part.p ?? [0, 0, 0],
        radius: partRadius(part),
        glow: part.glow === true,
        mesh: partGeometry(part, t1, t2, model.surface ?? "painted"),
      });
    } else {
      appendMesh(part.glow ? glow : lit, partInPlace(part, t1, t2, model.surface ?? "painted"));
    }
  }
  return { lit, glow, moving };
}

/** A model as one still piece (moving parts at rest), for scenery. */
export function flattenModel(
  model: Model,
  tint: string | undefined,
  tint2: string | undefined,
): { lit: MeshData; glow: MeshData } {
  const t1 = hexRgb(tint ?? model.tint ?? "#ffffff");
  const t2 = hexRgb(tint2 ?? model.tint2 ?? "#ffffff");
  const lit = emptyMesh();
  const glow = emptyMesh();
  for (const part of model.parts)
    appendMesh(part.glow ? glow : lit, partInPlace(part, t1, t2, model.surface ?? "painted"));
  return { lit, glow };
}
