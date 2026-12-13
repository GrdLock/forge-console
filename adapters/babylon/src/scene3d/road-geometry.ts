/**
 * The road as mesh data: a banked, hilly ribbon with lane markings (one quad per sample pair,
 * flat colours), the slab's skirt and underside, kerbs, walls, fences, rails, hedges and cliff
 * faces swept along its edges, grass shoulders that meet the ground, tunnels, bridge piers, the
 * start line, boost pads, ramps, arches and signs. Everything lit goes to one mesh, everything
 * that glows to another, and flat marks laid on the road to two "decal" meshes the renderer
 * draws with a depth offset. Pure; tested in Node.
 */
import { type Environment, PART, ROAD_FLAGS, type RoadScene, type ScenePart } from "./lib.ts";
import { type MeshData, addFacet, emptyMesh } from "./mesh-data.ts";
import { kindId } from "./texture-paint.ts";
import { type LevelLook, type ResolvedKinds, type SurfaceKind, resolveKinds } from "./lib.ts";
import {
  type RGB,
  type V3,
  add3,
  cross3,
  hexRgb,
  lerp,
  mixRgb,
  mul3,
  norm3,
  shade,
  sub3,
} from "./vec.ts";

export interface Ground {
  heightAt(x: number, z: number): number;
  colorAt(x: number, z: number): RGB;
  /** How far a grass shoulder reaches from the road edge. */
  readonly shoulder: number;
}

export interface RoadPalette {
  readonly surface: readonly RGB[];
  readonly kerb: readonly [RGB, RGB];
  readonly wall: RGB;
  readonly fence: RGB;
  readonly rail: RGB;
  readonly hedge: RGB;
  readonly glow: RGB;
  readonly ground: RGB;
}

/** The library's default road colours, by surface code (the order of SURFACES). */
const DEFAULT_SURFACE = [
  "#5d6272", // road
  "#b88a58", // dirt
  "#eed79a", // sand
  "#74503a", // mud
  "#b9e4f7", // ice
  "#f2f6ff", // snow
  "#b9844f", // boardwalk
  "#6dc4ee", // shallow-water
  "#ffd84a", // glow
] as const;
const SURFACE_NAMES = [
  "road",
  "dirt",
  "sand",
  "mud",
  "ice",
  "snow",
  "boardwalk",
  "shallow-water",
  "glow",
] as const;

export function roadPalette(env: Environment): RoadPalette {
  const named = env.surfaces ?? {};
  return {
    surface: SURFACE_NAMES.map((n, i) => hexRgb(named[n] ?? DEFAULT_SURFACE[i]!)),
    kerb: [hexRgb(env.kerb?.[0] ?? "#ff4a4a"), hexRgb(env.kerb?.[1] ?? "#ffffff")],
    wall: hexRgb(env.wall ?? "#d9d0c0"),
    fence: hexRgb(env.fence ?? "#b07a48"),
    rail: hexRgb("#b8c0cc"),
    hedge: hexRgb(env.hedge ?? "#3f9a46"),
    glow: hexRgb(named.glow ?? "#ffd84a"),
    ground: hexRgb(env.ground.color),
  };
}

export interface RoadMeshes {
  /** Lit by the sun. */
  readonly lit: MeshData;
  /** Not shaded. */
  readonly glow: MeshData;
  /** Flat marks on the road (lit), to be drawn with a depth offset. */
  readonly decal: MeshData;
  /** Flat glowing marks on the road, to be drawn with a depth offset. */
  readonly decalGlow: MeshData;
}

const UP: V3 = [0, 1, 0];

/** A frame on a road: position, up, side (to the right), forward and width. */
export interface RoadFrame {
  readonly pos: V3;
  readonly up: V3;
  readonly side: V3;
  readonly fwd: V3;
  readonly width: number;
}

const wrap = (road: RoadScene, i: number): number =>
  road.closed ? ((i % road.n) + road.n) % road.n : Math.max(0, Math.min(road.n - 1, i));

const posAt = (road: RoadScene, i: number): V3 => {
  const k = wrap(road, i) * 3;
  return [road.pos[k]!, road.pos[k + 1]!, road.pos[k + 2]!];
};
const upAt = (road: RoadScene, i: number): V3 => {
  const k = wrap(road, i) * 3;
  return [road.up[k]!, road.up[k + 1]!, road.up[k + 2]!];
};
const sideAt = (road: RoadScene, i: number): V3 => {
  const k = wrap(road, i) * 3;
  return [road.side[k]!, road.side[k + 1]!, road.side[k + 2]!];
};
const fwdAt = (road: RoadScene, i: number): V3 =>
  norm3(sub3(posAt(road, i + 1), posAt(road, i - 1)), [0, 0, 1]);

/** The frame at fractional sample `s` (interpolated, forward from the road's direction). */
export function frameAtS(road: RoadScene, s: number): RoadFrame {
  const base = road.closed ? s : Math.max(0, Math.min(road.n - 1.0001, s));
  const i0 = Math.floor(base);
  const t = base - i0;
  const lerp3 = (a: V3, b: V3): V3 => [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];
  const up = norm3(lerp3(upAt(road, i0), upAt(road, i0 + 1)));
  const fwd = norm3(lerp3(fwdAt(road, i0), fwdAt(road, i0 + 1)), [0, 0, 1]);
  const side = norm3(cross3(up, fwd), sideAt(road, i0));
  return {
    pos: lerp3(posAt(road, i0), posAt(road, i0 + 1)),
    up,
    side,
    fwd,
    width: lerp(road.width[wrap(road, i0)]!, road.width[wrap(road, i0 + 1)]!, t),
  };
}

/** A box in a road's frame: centre, axes (unit), half extents, one colour. */
export function orientedBox(
  m: MeshData,
  c: V3,
  side: V3,
  up: V3,
  fwd: V3,
  hs: number,
  hu: number,
  hf: number,
  color: RGB,
  top: RGB = color,
): void {
  const p = (a: number, b: number, d: number): V3 =>
    add3(add3(add3(c, mul3(side, a * hs)), mul3(up, b * hu)), mul3(fwd, d * hf));
  const face = (pts: V3[], hint: V3, col: RGB) => addFacet(m, pts, col, hint);
  face([p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)], side, color);
  face([p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), p(-1, -1, -1)], mul3(side, -1), color);
  face([p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)], up, top);
  face([p(-1, -1, 1), p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1)], mul3(up, -1), color);
  face([p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], fwd, color);
  face([p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)], mul3(fwd, -1), color);
}

const EDGE = { none: 0, kerb: 1, wall: 2, fence: 3, rail: 4, hedge: 5, cliff: 6 } as const;

/** The id a mesh stores for a kind name (0: no surface). */
const K = (name: SurfaceKind | "none"): number => (name === "none" ? 0 : kindId(name));

interface Ctx {
  readonly kinds: ResolvedKinds;
  readonly lit: MeshData;
  readonly glow: MeshData;
  readonly decal: MeshData;
  readonly decalGlow: MeshData;
  readonly pal: RoadPalette;
  readonly ground: Ground;
}

interface ProfilePt {
  /** Metres outward from the road's edge. */
  readonly lat: number;
  /** Metres above the road surface. */
  readonly h: number;
}

/** The ribbon's column positions across half-width `hw`: edge band, edge line, lanes, centre dash. */
export function ribbonColumns(hw: number): number[] {
  const e1 = Math.min(0.5, hw * 0.14);
  const e2 = Math.min(1.05, hw * 0.28);
  const c = Math.min(0.15, hw * 0.04);
  return [-hw, -hw + e1, -hw + e2, -c, c, hw - e2, hw - e1, hw];
}

export function buildRoadMeshes(
  roads: readonly RoadScene[],
  parts: readonly ScenePart[],
  env: Environment,
  ground: Ground,
  look?: LevelLook,
): RoadMeshes {
  const ctx: Ctx = {
    kinds: resolveKinds(env, look),
    lit: emptyMesh(),
    glow: emptyMesh(),
    decal: emptyMesh(),
    decalGlow: emptyMesh(),
    pal: roadPalette(env),
    ground,
  };
  for (const road of roads) buildRoad(ctx, road);
  for (const part of parts) {
    const road = roads[part.road];
    if (road) buildPart(ctx, road, part);
  }
  return { lit: ctx.lit, glow: ctx.glow, decal: ctx.decal, decalGlow: ctx.decalGlow };
}

function buildRoad(ctx: Ctx, road: RoadScene): void {
  const n = road.n;
  const quads = road.closed ? n : n - 1;
  const hasFlag = (i: number, f: number): boolean => (road.flags[wrap(road, i)]! & f) !== 0;
  for (let q = 0; q < quads; q++) {
    const i = q;
    const j = (q + 1) % n;
    if (hasFlag(i, ROAD_FLAGS.gap) || hasFlag(j, ROAD_FLAGS.gap)) continue;
    quad(ctx, road, i, j, q, hasFlag);
  }
}

const at = (road: RoadScene, i: number, lat: number, h: number): V3 => {
  const k = wrap(road, i) * 3;
  return [
    road.pos[k]! + road.side[k]! * lat + road.up[k]! * h,
    road.pos[k + 1]! + road.side[k + 1]! * lat + road.up[k + 1]! * h,
    road.pos[k + 2]! + road.side[k + 2]! * lat + road.up[k + 2]! * h,
  ];
};

function quad(
  ctx: Ctx,
  road: RoadScene,
  i: number,
  j: number,
  q: number,
  hasFlag: (i: number, f: number) => boolean,
): void {
  const { pal } = ctx;
  const hwI = road.width[i]! / 2;
  const hwJ = road.width[j]! / 2;
  const surf = road.surf[i]!;
  const base = pal.surface[surf] ?? pal.surface[0]!;
  const tunnel = hasFlag(i, ROAD_FLAGS.tunnel) && hasFlag(j, ROAD_FLAGS.tunnel);
  const bridge = hasFlag(i, ROAD_FLAGS.bridge) || hasFlag(j, ROAD_FLAGS.bridge);
  const sticky = hasFlag(i, ROAD_FLAGS.sticky) || hasFlag(j, ROAD_FLAGS.sticky);
  const dark = tunnel ? 0.62 : 1;
  const upHint = norm3(add3(upAt(road, i), upAt(road, j)));
  const stripe = ((q >> 2) & 1) === 1 ? 1.035 : 0.965;
  const isRoad = surf === 0;
  const isGlow = surf === 8;
  const target = isGlow ? ctx.glow : ctx.lit;

  // ---- the ribbon ---------------------------------------------------------------------------
  const ci = ribbonColumns(hwI);
  const cj = ribbonColumns(hwJ);
  const main = shade(base, stripe * dark);
  const plank = surf === 6 ? shade(base, (q & 1) === 0 ? 0.92 : 1.04 * dark) : main;
  const dash = isRoad && q % 6 < 3;
  // what the road is made of, and (on asphalt) the worn paint of its lines
  const surfKind = K(ctx.kinds.road[SURFACE_NAMES[surf] ?? "road"] ?? "none");
  const lineKind = isRoad ? K("painted") : surfKind;
  const bands: { col: RGB; mesh: MeshData; kind: number }[] = [
    { col: shade(base, 0.86 * dark), mesh: target, kind: surfKind },
    isRoad
      ? { col: shade([0.96, 0.96, 0.94], dark), mesh: ctx.lit, kind: lineKind }
      : { col: shade(base, 0.8 * dark), mesh: target, kind: surfKind },
    { col: plank, mesh: target, kind: surfKind },
    {
      col: dash ? shade([0.93, 0.93, 0.9], dark) : plank,
      mesh: target,
      kind: dash ? lineKind : surfKind,
    },
    { col: plank, mesh: target, kind: surfKind },
    isRoad
      ? { col: shade([0.96, 0.96, 0.94], dark), mesh: ctx.lit, kind: lineKind }
      : { col: shade(base, 0.8 * dark), mesh: target, kind: surfKind },
    { col: shade(base, 0.86 * dark), mesh: target, kind: surfKind },
  ];
  if (sticky) {
    bands[1] = { col: pal.glow, mesh: ctx.glow, kind: 0 };
    bands[5] = { col: pal.glow, mesh: ctx.glow, kind: 0 };
  }
  for (let b = 0; b < 7; b++) {
    const band = bands[b]!;
    band.mesh.kind = band.kind;
    addFacet(
      band.mesh,
      [
        at(road, i, ci[b]!, 0),
        at(road, i, ci[b + 1]!, 0),
        at(road, j, cj[b + 1]!, 0),
        at(road, j, cj[b]!, 0),
      ],
      band.col,
      upHint,
    );
  }

  // ---- thickness: skirts, underside, ends -----------------------------------------------------
  ctx.lit.kind = isGlow ? 0 : surf === 0 ? K("asphalt") : surfKind;
  const thick = bridge ? 1.1 : 0.55;
  const under = shade(base, 0.5 * dark);
  for (const s of [-1, 1] as const) {
    const out = norm3(add3(mul3(sideAt(road, i), s), mul3(sideAt(road, j), s)));
    addFacet(
      ctx.lit,
      [
        at(road, i, s * hwI, 0),
        at(road, i, s * hwI, -thick),
        at(road, j, s * hwJ, -thick),
        at(road, j, s * hwJ, 0),
      ],
      under,
      out,
    );
  }
  if (bridge || sticky) {
    addFacet(
      ctx.lit,
      [
        at(road, i, -hwI, -thick),
        at(road, i, hwI, -thick),
        at(road, j, hwJ, -thick),
        at(road, j, -hwJ, -thick),
      ],
      shade(under, 0.8),
      mul3(upHint, -1),
    );
  }
  const startsRun = (!road.closed && i === 0) || hasFlag(i - 1, ROAD_FLAGS.gap);
  const endsRun = (!road.closed && j === road.n - 1) || hasFlag(j + 1, ROAD_FLAGS.gap);
  const capCol = shade(under, 1.15);
  if (startsRun) {
    addFacet(
      ctx.lit,
      [
        at(road, i, -hwI, 0),
        at(road, i, hwI, 0),
        at(road, i, hwI, -thick),
        at(road, i, -hwI, -thick),
      ],
      capCol,
      mul3(fwdAt(road, i), -1),
    );
  }
  if (endsRun) {
    addFacet(
      ctx.lit,
      [
        at(road, j, -hwJ, 0),
        at(road, j, hwJ, 0),
        at(road, j, hwJ, -thick),
        at(road, j, -hwJ, -thick),
      ],
      capCol,
      fwdAt(road, j),
    );
  }

  // ---- edges, shoulders ---------------------------------------------------------------------
  for (const s of [-1, 1] as const) {
    let code = (s < 0 ? road.edgeL[i] : road.edgeR[i])!;
    if (bridge && code === EDGE.none) code = EDGE.rail;
    edge(ctx, road, i, j, q, s, code, hwI, hwJ, base);
    if (
      code !== EDGE.cliff &&
      !tunnel &&
      !bridge &&
      !sticky &&
      upAt(road, i)[1] > 0.55 &&
      upAt(road, j)[1] > 0.55
    )
      shoulder(ctx, road, i, j, s, hwI, hwJ);
  }

  if (tunnel) tunnelArch(ctx, road, i, j, q, hwI, hwJ, hasFlag);
  if (bridge && i % 8 === 0 && hasFlag(i, ROAD_FLAGS.bridge)) pillars(ctx, road, i, hwI);
}

/** A strip swept along the edge from sample i to j through the profile's points. */
function sweep(
  m: MeshData,
  road: RoadScene,
  i: number,
  j: number,
  s: -1 | 1,
  hwI: number,
  hwJ: number,
  prof: readonly ProfilePt[],
  colors: readonly RGB[],
  inside: ProfilePt | null,
  closed = false,
): void {
  const pI = prof.map((p) => at(road, i, s * (hwI + p.lat), p.h));
  const pJ = prof.map((p) => at(road, j, s * (hwJ + p.lat), p.h));
  const outI = mul3(sideAt(road, i), s);
  const upI = upAt(road, i);
  const segs = closed ? prof.length : prof.length - 1;
  for (let k = 0; k < segs; k++) {
    const k2 = (k + 1) % prof.length;
    const a = prof[k]!;
    const b = prof[k2]!;
    const mid = { lat: (a.lat + b.lat) / 2, h: (a.h + b.h) / 2 };
    const ref = inside ?? { lat: mid.lat - (b.h - a.h), h: mid.h + (b.lat - a.lat) };
    const hint = add3(mul3(outI, mid.lat - ref.lat), mul3(upI, mid.h - ref.h));
    addFacet(m, [pI[k]!, pI[k2]!, pJ[k2]!, pJ[k]!], colors[k % colors.length]!, hint);
  }
}

function edge(
  ctx: Ctx,
  road: RoadScene,
  i: number,
  j: number,
  q: number,
  s: -1 | 1,
  code: number,
  hwI: number,
  hwJ: number,
  base: RGB,
): void {
  const { pal } = ctx;
  switch (code) {
    case EDGE.kerb: {
      ctx.lit.kind = K(ctx.kinds.kerb);
      const c = pal.kerb[q & 1]!;
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: -1.5, h: 0 },
          { lat: -1.15, h: 0.14 },
          { lat: 0.05, h: 0.14 },
          { lat: 0.05, h: -0.1 },
        ],
        [shade(c, 0.9), shade(c, 1.05), shade(c, 0.8)],
        { lat: -0.6, h: -0.2 },
      );
      break;
    }
    case EDGE.wall: {
      ctx.lit.kind = K(ctx.kinds.wall);
      const c = pal.wall;
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: 0, h: -0.6 },
          { lat: 0, h: 0.55 },
          { lat: 0, h: 1.05 },
          { lat: 0.9, h: 1.05 },
          { lat: 0.9, h: -0.6 },
        ],
        [shade(c, 0.97), shade(mixRgb(c, pal.kerb[0], 0.5), 1), shade(c, 1.12), shade(c, 0.8)],
        { lat: 0.45, h: 0.5 },
      );
      break;
    }
    case EDGE.fence: {
      ctx.lit.kind = K(ctx.kinds.fence);
      const c = pal.fence;
      for (const [h0, h1] of [
        [0.45, 0.62],
        [0.95, 1.12],
      ] as const)
        sweep(
          ctx.lit,
          road,
          i,
          j,
          s,
          hwI,
          hwJ,
          [
            { lat: 0.3, h: h0 },
            { lat: 0.3, h: h1 },
            { lat: 0.46, h: h1 },
            { lat: 0.46, h: h0 },
          ],
          [shade(c, 0.95), shade(c, 1.1), shade(c, 0.85), shade(c, 0.7)],
          { lat: 0.38, h: (h0 + h1) / 2 },
          true,
        );
      if (i % 2 === 0) post(ctx, road, i, s, hwI, 0.38, 0.65, 0.11, 0.7, shade(c, 0.78));
      break;
    }
    case EDGE.rail: {
      ctx.lit.kind = K("metal");
      const c = pal.rail;
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: 0.25, h: 0.42 },
          { lat: 0.25, h: 0.88 },
          { lat: 0.42, h: 0.88 },
          { lat: 0.42, h: 0.42 },
        ],
        [shade(c, 1), shade(c, 1.1), shade(c, 0.85), shade(c, 0.7)],
        { lat: 0.33, h: 0.65 },
        true,
      );
      if (i % 2 === 0) post(ctx, road, i, s, hwI, 0.33, 0.3, 0.08, 0.5, shade(c, 0.6));
      break;
    }
    case EDGE.hedge: {
      ctx.lit.kind = K(ctx.kinds.hedge);
      const c = pal.hedge;
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: 0.1, h: -0.5 },
          { lat: 0.1, h: 1.0 },
          { lat: 0.5, h: 1.5 },
          { lat: 1.3, h: 1.5 },
          { lat: 1.7, h: 1.0 },
          { lat: 1.7, h: -0.5 },
        ],
        [shade(c, 0.82), shade(c, 1.02), shade(c, 1.18), shade(c, 1.02), shade(c, 0.75)],
        { lat: 0.9, h: 0.5 },
      );
      break;
    }
    case EDGE.cliff: {
      // a striped lip you can see from far away, then a rock face down to the ground
      ctx.lit.kind = K("painted");
      const stripe = (q & 1) === 0 ? hexRgb("#ff9a3c") : hexRgb("#fff3d6");
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: -0.5, h: 0 },
          { lat: -0.3, h: 0.2 },
          { lat: 0.5, h: 0.2 },
          { lat: 0.6, h: -0.15 },
        ],
        [shade(stripe, 0.95), shade(stripe, 1.05), shade(stripe, 0.8)],
        { lat: 0.05, h: -0.5 },
      );
      const e = at(road, i, s * (hwI + 1.5), 0);
      const depth = Math.min(40, Math.max(4, e[1] - ctx.ground.heightAt(e[0], e[2]) + 1));
      const rock = hexRgb("#a08a72");
      ctx.lit.kind = K("rock");
      sweep(
        ctx.lit,
        road,
        i,
        j,
        s,
        hwI,
        hwJ,
        [
          { lat: 0.6, h: -0.15 },
          { lat: 1.0, h: -depth * 0.3 },
          { lat: 1.8, h: -depth * 0.65 },
          { lat: 3.0, h: -depth },
        ],
        [shade(rock, 1), shade(rock, 0.84), shade(rock, 0.68)],
        { lat: -2, h: -depth * 0.4 },
      );
      break;
    }
    default:
      break;
  }
  void base;
}

function post(
  ctx: Ctx,
  road: RoadScene,
  i: number,
  s: -1 | 1,
  hw: number,
  lat: number,
  hu: number,
  hs: number,
  centreH: number,
  color: RGB,
): void {
  const side = sideAt(road, i);
  const up = upAt(road, i);
  const fwd = fwdAt(road, i);
  const c = at(road, i, s * (hw + lat), centreH);
  orientedBox(ctx.lit, c, side, up, fwd, hs, hu, hs, color, shade(color, 1.2));
}

/** A grass slope from the road edge down (or up) to the ground. */
function shoulder(
  ctx: Ctx,
  road: RoadScene,
  i: number,
  j: number,
  s: -1 | 1,
  hwI: number,
  hwJ: number,
): void {
  const { ground } = ctx;
  const S = ground.shoulder;
  const outer = (k: number, hw: number): V3 | null => {
    const sd = sideAt(road, k);
    const dx = sd[0] * s;
    const dz = sd[2] * s;
    const l = Math.hypot(dx, dz);
    if (l < 0.3) return null;
    const e = at(road, k, s * hw, 0);
    const x = e[0] + (dx / l) * S;
    const z = e[2] + (dz / l) * S;
    const y = ground.heightAt(x, z);
    if (e[1] - y > 14 || y - e[1] > 8) return null;
    return [x, y, z];
  };
  const oi = outer(i, hwI);
  const oj = outer(j, hwJ);
  if (!oi || !oj) return;
  const color = ground.colorAt((oi[0] + oj[0]) / 2, (oi[2] + oj[2]) / 2);
  ctx.lit.kind = K(ctx.kinds.ground);
  addFacet(
    ctx.lit,
    [at(road, i, s * (hwI - 0.4), -0.08), oi, oj, at(road, j, s * (hwJ - 0.4), -0.08)],
    color,
    UP,
  );
}

function pillars(ctx: Ctx, road: RoadScene, i: number, hw: number): void {
  const k = i * 3;
  const side = norm3([road.side[k]!, 0, road.side[k + 2]!], [1, 0, 0]);
  const fwd = norm3(cross3(UP, side), [0, 0, 1]);
  const f = fwdAt(road, i);
  ctx.lit.kind = K("rock");
  const sideH = norm3(cross3(UP, [f[0], 0, f[2]]), side);
  const fwdH = norm3(cross3(UP, sideH), fwd);
  for (const lat of [-hw * 0.55, hw * 0.55]) {
    const top = at(road, i, lat, -1.1);
    const g = ctx.ground.heightAt(top[0], top[2]) - 0.4;
    const h = top[1] - g;
    if (h < 1.2) continue;
    const c: V3 = [top[0], g + h / 2, top[2]];
    orientedBox(
      ctx.lit,
      c,
      sideH,
      UP,
      fwdH,
      0.75,
      h / 2,
      0.75,
      [0.78, 0.75, 0.7],
      [0.88, 0.85, 0.8],
    );
  }
}

function tunnelArch(
  ctx: Ctx,
  road: RoadScene,
  i: number,
  j: number,
  q: number,
  hwI: number,
  hwJ: number,
  hasFlag: (i: number, f: number) => boolean,
): void {
  const K = 10;
  const arch = (k: number, hw: number, grow: number, ptIndex: number): V3 => {
    const a = (Math.PI * ptIndex) / K;
    const R = hw + 1.4 + grow;
    const H = hw * 0.9 + 3.2 + grow;
    return at(road, k, R * Math.cos(a), H * Math.sin(a));
  };
  ctx.lit.kind = kindId("rock");
  const rock = shade(ctx.pal.ground, 1.05);
  const inner = hexRgb("#5b5468");
  const stone = hexRgb("#d8cfba");
  const upI = upAt(road, i);
  for (let a = 0; a < K; a++) {
    const alt = (a + q) % 2 === 0 ? 1 : 0.94;
    const mid = (a + 0.5) * (Math.PI / K);
    const out = add3(mul3(sideAt(road, i), Math.cos(mid)), mul3(upI, Math.sin(mid)));
    // outer skin (grown by the wall thickness), then the inside
    addFacet(
      ctx.lit,
      [
        arch(i, hwI, 0.9, a),
        arch(i, hwI, 0.9, a + 1),
        arch(j, hwJ, 0.9, a + 1),
        arch(j, hwJ, 0.9, a),
      ],
      shade(rock, alt),
      out,
    );
    addFacet(
      ctx.lit,
      [arch(i, hwI, 0, a), arch(i, hwI, 0, a + 1), arch(j, hwJ, 0, a + 1), arch(j, hwJ, 0, a)],
      shade(inner, alt),
      mul3(out, -1),
    );
  }
  const portal = (k: number, hw: number, face: V3) => {
    ctx.lit.kind = kindId("brick");
    for (let a = 0; a < K; a++)
      addFacet(
        ctx.lit,
        [arch(k, hw, 0, a), arch(k, hw, 0.9, a), arch(k, hw, 0.9, a + 1), arch(k, hw, 0, a + 1)],
        stone,
        face,
      );
  };
  if (!hasFlag(i - 1, ROAD_FLAGS.tunnel)) portal(i, hwI, mul3(fwdAt(road, i), -1));
  if (!hasFlag(j + 1, ROAD_FLAGS.tunnel)) portal(j, hwJ, fwdAt(road, j));
  if (q % 4 === 0) {
    const ceiling = at(road, i, 0, hwI * 0.9 + 3.2 - 0.25);
    orientedBox(
      ctx.glow,
      ceiling,
      sideAt(road, i),
      upI,
      fwdAt(road, i),
      0.4,
      0.07,
      0.9,
      [1, 0.94, 0.7],
    );
  }
}

// ---- track parts ---------------------------------------------------------------------------

function buildPart(ctx: Ctx, road: RoadScene, part: ScenePart): void {
  const f = frameAtS(road, part.s);
  const at2 = (lat: number, along: number, h: number): V3 =>
    add3(add3(add3(f.pos, mul3(f.side, lat)), mul3(f.fwd, along)), mul3(f.up, h));
  const { pal } = ctx;
  ctx.lit.kind = K("painted");
  const flat = (m: MeshData, pts: [number, number][], col: RGB, h = 0.025): void => {
    addFacet(
      m,
      pts.map(([lat, along]) => at2(lat, along, h)),
      col,
      f.up,
    );
  };
  switch (part.kind) {
    case "start": {
      const w = part.w > 0 ? part.w : f.width;
      const cols = Math.max(4, Math.round(w / 1.2));
      const half = Math.max(1, part.len) / 2;
      const cw = w / cols;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < 2; r++) {
          const col: RGB = (c + r) % 2 === 0 ? [0.96, 0.96, 0.96] : [0.1, 0.1, 0.12];
          const a = -w / 2 + c * cw + part.lat;
          const b0 = -half + r * half;
          flat(
            ctx.decal,
            [
              [a, b0],
              [a + cw, b0],
              [a + cw, b0 + half],
              [a, b0 + half],
            ],
            col,
          );
        }
      }
      if (!part.model) arch(ctx, f, part.lat, w, [0.22, 0.28, 0.5]);
      break;
    }
    case "gate": {
      if (!part.model) arch(ctx, f, part.lat, part.w > 0 ? part.w : f.width, pal.kerb[0]);
      break;
    }
    case PART.boost: {
      const w = Math.max(2, part.w);
      const len = Math.max(2, part.len);
      const hl = len / 2;
      const hw = w / 2;
      const gl = pal.glow;
      flat(
        ctx.decalGlow,
        [
          [part.lat - hw, -hl],
          [part.lat + hw, -hl],
          [part.lat + hw, hl],
          [part.lat - hw, hl],
        ],
        shade([1, 0.55, 0.15], 0.9),
        0.03,
      );
      // chevrons pointing the way the road goes
      for (let c = 0; c < 3; c++) {
        const a = -hl + (c + 0.35) * (len / 3.4);
        const t = len / 8;
        flat(
          ctx.decalGlow,
          [
            [part.lat - hw * 0.8, a],
            [part.lat, a + t * 1.6],
            [part.lat + hw * 0.8, a],
            [part.lat + hw * 0.8, a - t * 0.7],
            [part.lat, a + t * 0.9],
            [part.lat - hw * 0.8, a - t * 0.7],
          ],
          c === 1 ? [1, 1, 0.85] : mixRgb(gl, [1, 1, 1], 0.5),
          0.04,
        );
      }
      break;
    }
    case "ramp": {
      ctx.lit.kind = K("wood");
      const w = Math.max(2, part.w);
      const len = Math.max(2, part.len);
      const lift = Math.min(1.1, len * 0.18);
      const hl = len / 2;
      const hw = w / 2;
      const lo = (lat: number): V3 => at2(lat, -hl, 0.02);
      const hi = (lat: number): V3 => at2(lat, hl, lift);
      const bars = 4;
      for (let b = 0; b < bars; b++) {
        const t0 = b / bars;
        const t1 = (b + 1) / bars;
        const lerpP = (lat: number, t: number): V3 => {
          const a = lo(lat);
          const c = hi(lat);
          return [lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t)];
        };
        const col: RGB = b % 2 === 0 ? [1, 0.7, 0.18] : [0.15, 0.15, 0.2];
        addFacet(
          ctx.lit,
          [
            lerpP(part.lat - hw, t0),
            lerpP(part.lat + hw, t0),
            lerpP(part.lat + hw, t1),
            lerpP(part.lat - hw, t1),
          ],
          col,
          add3(f.up, mul3(f.fwd, -0.5)),
        );
      }
      const side = (sgn: number) => {
        const lat = part.lat + sgn * hw;
        addFacet(
          ctx.lit,
          [lo(lat), hi(lat), at2(lat, hl, 0.02)],
          [0.7, 0.45, 0.1],
          mul3(f.side, sgn),
        );
      };
      side(-1);
      side(1);
      addFacet(
        ctx.lit,
        [
          at2(part.lat - hw, hl, 0.02),
          hi(part.lat - hw),
          hi(part.lat + hw),
          at2(part.lat + hw, hl, 0.02),
        ],
        [0.6, 0.38, 0.08],
        f.fwd,
      );
      break;
    }
    case "sign": {
      if (part.model) break;
      const lat = part.lat;
      orientedBox(
        ctx.lit,
        at2(lat, 0, 1.1),
        f.side,
        f.up,
        f.fwd,
        0.08,
        1.1,
        0.08,
        [0.45, 0.4, 0.35],
      );
      const board = at2(lat, 0, 2.5);
      orientedBox(
        ctx.lit,
        board,
        f.side,
        f.up,
        f.fwd,
        1.1,
        0.75,
        0.07,
        [1, 0.72, 0.2],
        [1, 0.8, 0.3],
      );
      const face = (a: number, b: number, h: number): V3 => at2(lat + a, -0.1, 2.5 + b + h);
      addFacet(
        ctx.glow,
        [face(0, 0.55, 0), face(-0.6, -0.05, 0), face(0.6, -0.05, 0)],
        [1, 1, 1],
        mul3(f.fwd, -1),
      );
      addFacet(
        ctx.glow,
        [face(-0.2, -0.05, 0), face(0.2, -0.05, 0), face(0.2, -0.5, 0), face(-0.2, -0.5, 0)],
        [1, 1, 1],
        mul3(f.fwd, -1),
      );
      break;
    }
    case "stand": {
      if (part.model) break;
      const tiers = 3;
      const depth = Math.max(2, part.w) / tiers;
      const sign = part.lat < 0 ? -1 : 1;
      for (let t = 0; t < tiers; t++) {
        const lat = part.lat + sign * (t - (tiers - 1) / 2) * depth;
        const h = (t + 1) * 0.9;
        const col: RGB = t % 2 === 0 ? [0.9, 0.86, 0.78] : mixRgb(pal.kerb[0], [1, 1, 1], 0.2);
        orientedBox(
          ctx.lit,
          at2(lat + sign * depth * (t * 0.0), 0, h / 2 - 0.2),
          f.side,
          f.up,
          f.fwd,
          depth / 2,
          h / 2,
          Math.max(2, part.len) / 2,
          col,
          shade(col, 1.12),
        );
      }
      break;
    }
  }
}

/** Two posts and a banner across the road. */
function arch(ctx: Ctx, f: RoadFrame, lat: number, w: number, color: RGB): void {
  const half = w / 2 + 0.9;
  for (const s of [-1, 1]) {
    const c = add3(add3(f.pos, mul3(f.side, lat + s * half)), mul3(f.up, 3.2));
    orientedBox(ctx.lit, c, f.side, f.up, f.fwd, 0.35, 3.2, 0.35, color, shade(color, 1.2));
  }
  const n = Math.max(4, Math.round((half * 2) / 1.2));
  const cw = (half * 2) / n;
  for (let k = 0; k < n; k++) {
    const x = lat - half + (k + 0.5) * cw;
    const c = add3(add3(f.pos, mul3(f.side, x)), mul3(f.up, 6.5));
    const col: RGB = k % 2 === 0 ? [0.96, 0.96, 0.96] : [0.12, 0.12, 0.16];
    orientedBox(ctx.lit, c, f.side, f.up, f.fwd, cw / 2, 0.55, 0.22, col);
  }
}
