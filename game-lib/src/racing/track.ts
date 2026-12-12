/**
 * Tracks: a closed 3D spline with width, bank, surfaces and edges, sampled every metre into
 * frames (forward, up, side), plus branch roads that leave and rejoin the main road. A racer's
 * place is (road, s, lat, height) in the road's own frame, so hills, banks, jumps and loops
 * are just a road whose frame turns.
 */
import { EDGES, SURFACES } from "../world3d/schema.ts";
import type { Branch, Section, TrackData } from "./data.ts";
import {
  type V3,
  add,
  cross,
  dot,
  len,
  lerp3,
  mul,
  norm,
  rotateAbout,
  smoothstep,
  sub,
} from "./vec3.ts";

export const SURFACE_CODE: Readonly<Record<string, number>> = Object.fromEntries(
  SURFACES.map((s, i) => [s, i]),
);
export const EDGE_CODE: Readonly<Record<string, number>> = Object.fromEntries(
  EDGES.map((s, i) => [s, i]),
);
export const EDGE = {
  none: EDGE_CODE.none!,
  kerb: EDGE_CODE.kerb!,
  wall: EDGE_CODE.wall!,
  fence: EDGE_CODE.fence!,
  rail: EDGE_CODE.rail!,
  hedge: EDGE_CODE.hedge!,
  cliff: EDGE_CODE.cliff!,
} as const;
export const FLAG = { gap: 1, tunnel: 2, bridge: 4, sticky: 8 } as const;

/** A hard edge stops a kart; kerb and none let it drive onto the verge. */
export const isHardEdge = (code: number): boolean =>
  code === EDGE.wall || code === EDGE.fence || code === EDGE.rail || code === EDGE.hedge;

/** Grip and top-speed scale per surface (the surface a kart is on decides how it drives). */
export const SURFACE_PROPS: Readonly<Record<string, { grip: number; top: number }>> = {
  road: { grip: 1, top: 1 },
  dirt: { grip: 0.85, top: 0.78 },
  sand: { grip: 0.7, top: 0.62 },
  mud: { grip: 0.6, top: 0.52 },
  ice: { grip: 0.22, top: 1 },
  snow: { grip: 0.6, top: 0.85 },
  boardwalk: { grip: 1, top: 1 },
  "shallow-water": { grip: 0.8, top: 0.68 },
  glow: { grip: 1, top: 1.12 },
};

export interface Road {
  readonly id: string;
  readonly closed: boolean;
  /** Metres between samples (close to 1). */
  readonly h: number;
  readonly n: number;
  readonly length: number;
  readonly pos: readonly V3[];
  readonly fwd: readonly V3[];
  readonly up: readonly V3[];
  readonly side: readonly V3[];
  /** Signed: positive turns right. 1/metres. */
  readonly curv: readonly number[];
  readonly width: number[];
  readonly surf: number[];
  readonly edgeL: number[];
  readonly edgeR: number[];
  readonly flags: number[];
  readonly verge: number[];
  readonly vergeSurf: number[];
  /** Metres along the road of each control point (the main road only). */
  readonly ptS: readonly number[];
}

export interface BranchRoad {
  readonly data: Branch;
  readonly road: Road;
  /** The index in `Track.roads`. */
  readonly index: number;
  open: boolean;
}

export interface Track {
  readonly data: TrackData;
  readonly main: Road;
  readonly branches: BranchRoad[];
  readonly roads: readonly Road[];
  readonly length: number;
  /** Where the lap gates are on the main road (gate 0 is the start line). */
  readonly gates: readonly number[];
}

export interface Frame {
  pos: V3;
  fwd: V3;
  up: V3;
  side: V3;
  width: number;
  surf: number;
  edgeL: number;
  edgeR: number;
  flags: number;
  verge: number;
  vergeSurf: number;
  curv: number;
}

// ---- the spline ----------------------------------------------------------------------------
function catmullRom(p0: V3, p1: V3, p2: V3, p3: V3, steps: number): V3[] {
  const knot = (a: V3, b: V3) => Math.max(1e-6, Math.sqrt(len(sub(b, a))));
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const lp = (a: V3, b: V3, ta: number, tb: number, t: number): V3 =>
    add(mul(a, (tb - t) / (tb - ta)), mul(b, (t - ta) / (tb - ta)));
  const out: V3[] = [];
  for (let k = 0; k < steps; k++) {
    const t = t1 + ((t2 - t1) * k) / steps;
    const a1 = lp(p0, p1, t0, t1, t);
    const a2 = lp(p1, p2, t1, t2, t);
    const a3 = lp(p2, p3, t2, t3, t);
    const b1 = lp(a1, a2, t0, t2, t);
    const b2 = lp(a2, a3, t1, t3, t);
    out.push(lp(b1, b2, t1, t2, t));
  }
  return out;
}

/** Control points `[x, z, y]` in the data become world vectors `[x, y, z]`. */
export const worldPoint = (p: readonly number[]): V3 => [p[0]!, p[2]!, p[1]!];

interface Dense {
  readonly pts: V3[];
  /** Index in `pts` where each control point's segment starts. */
  readonly starts: number[];
}

function denseClosed(ctrl: V3[]): Dense {
  const n = ctrl.length;
  const at = (i: number): V3 => ctrl[((i % n) + n) % n]!;
  const pts: V3[] = [];
  const starts: number[] = [];
  for (let i = 0; i < n; i++) {
    starts.push(pts.length);
    pts.push(...catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), 40));
  }
  return { pts, starts };
}

/** Open: the path runs from ctrl[1] to ctrl[n-2]; the first and last points only shape the ends. */
function denseOpen(ctrl: V3[]): Dense {
  const pts: V3[] = [];
  const starts: number[] = [];
  for (let i = 1; i < ctrl.length - 2; i++) {
    starts.push(pts.length);
    pts.push(...catmullRom(ctrl[i - 1]!, ctrl[i]!, ctrl[i + 1]!, ctrl[i + 2]!, 40));
  }
  starts.push(pts.length);
  pts.push(ctrl[ctrl.length - 2]!);
  return { pts, starts };
}

const greatestSectionAt = (sections: readonly Section[], s: number): Section[] =>
  sections.filter((x) => s >= x.from && s <= x.to);

function makeRoad(
  id: string,
  ctrl: V3[],
  closed: boolean,
  baseWidth: number,
  sections: readonly Section[],
  banks: readonly (readonly [number, number])[],
): Road {
  const { pts, starts } = closed ? denseClosed(ctrl) : denseOpen(ctrl);
  // length of the dense polyline and each control point's share of it
  const cum = [0];
  const total = closed ? pts.length : pts.length - 1;
  for (let i = 1; i <= total; i++) {
    cum.push(cum[i - 1]! + len(sub(pts[i % pts.length]!, pts[i - 1]!)));
  }
  const length = cum[total]!;
  const count = Math.max(8, Math.round(length));
  const h = length / count;
  const n = closed ? count : count + 1;
  const pos: V3[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const d = k * h;
    while (j < total - 1 && cum[j + 1]! < d) j++;
    const a = pts[j]!;
    const b = pts[(j + 1) % pts.length]!;
    const t = (d - cum[j]!) / Math.max(1e-9, cum[j + 1]! - cum[j]!);
    pos.push(lerp3(a, b, Math.min(1, Math.max(0, t))));
  }
  const ptS = starts.map((si) => cum[Math.min(si, total)]!);

  const idx = (i: number) => (closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i)));
  const fwd: V3[] = pos.map((_, i) => norm(sub(pos[idx(i + 1)]!, pos[idx(i - 1)]!)));

  // sticky ranges, with a fade so the frame eases back to "up is up"
  const stickyAt = (s: number) => sections.some((x) => x.sticky && s >= x.from && s <= x.to);
  const stickyW: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = i * h;
    let w = stickyAt(s) ? 1 : 0;
    if (w === 0) {
      for (const x of sections) {
        if (!x.sticky) continue;
        const d = s < x.from ? x.from - s : s - x.to;
        if (d < 12) w = Math.max(w, 1 - d / 12);
      }
    }
    stickyW.push(w);
  }

  // control-point banks, eased between
  const bankAtS = (s: number): number => {
    if (!banks.length) return 0;
    const list = [...banks]
      .sort((a, b) => a[0] - b[0])
      .map(([p, deg]) => [ptS[p] ?? 0, deg] as const);
    let prev = list[list.length - 1]!;
    let next = list[0]!;
    for (let q = 0; q < list.length; q++) {
      if (list[q]![0] > s) {
        next = list[q]!;
        prev = list[(q + list.length - 1) % list.length]!;
        break;
      }
      if (q === list.length - 1) {
        prev = list[q]!;
        next = list[0]!;
      }
    }
    let span = next[0] - prev[0];
    let off = s - prev[0];
    if (span <= 0) {
      span += length;
      if (off < 0) off += length;
    }
    // bank holds near its point and eases between points
    const t = smoothstep(0, 1, Math.min(1, Math.max(0, off / Math.max(1, span))));
    return prev[1] + (next[1] - prev[1]) * t;
  };

  const up: V3[] = [];
  const side: V3[] = [];
  let rmf: V3 = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const f = fwd[i]!;
    const gsRaw = sub([0, 1, 0], mul(f, f[1]));
    const gs = len(gsRaw) < 1e-4 ? rmf : norm(gsRaw);
    let u: V3 = gs;
    if (stickyW[i]! > 0) {
      if (i === 0 || stickyW[i - 1]! === 0) rmf = gs;
      rmf = norm(sub(rmf, mul(f, dot(rmf, f))));
      u = norm(lerp3(gs, rmf, stickyW[i]!));
    } else {
      rmf = gs;
    }
    const bank = (bankAtS(i * h) * Math.PI) / 180;
    if (bank !== 0) u = norm(rotateAbout(u, f, -bank));
    up.push(u);
    side.push(norm(cross(u, f)));
  }

  const curv = pos.map((_, i) => {
    const dT = sub(fwd[idx(i + 1)]!, fwd[idx(i - 1)]!);
    return dot(dT, side[i]!) / (2 * h);
  });

  const width = new Array<number>(n).fill(baseWidth);
  const surf = new Array<number>(n).fill(0);
  const edgeL = new Array<number>(n).fill(EDGE.kerb);
  const edgeR = new Array<number>(n).fill(EDGE.kerb);
  const flags = new Array<number>(n).fill(0);
  const verge = new Array<number>(n).fill(6);
  const vergeSurf = new Array<number>(n).fill(SURFACE_CODE.dirt!);
  for (let i = 0; i < n; i++) {
    const s = i * h;
    for (const x of greatestSectionAt(sections, s)) {
      if (x.width !== undefined) width[i] = x.width;
      if (x.surface) surf[i] = SURFACE_CODE[x.surface]!;
      if (x.edge) {
        edgeL[i] = EDGE_CODE[x.edge]!;
        edgeR[i] = EDGE_CODE[x.edge]!;
      }
      if (x.edgeL) edgeL[i] = EDGE_CODE[x.edgeL]!;
      if (x.edgeR) edgeR[i] = EDGE_CODE[x.edgeR]!;
      if (x.verge !== undefined) verge[i] = x.verge;
      if (x.vergeSurface) vergeSurf[i] = SURFACE_CODE[x.vergeSurface]!;
      if (x.gap) flags[i]! |= FLAG.gap;
      if (x.tunnel) flags[i]! |= FLAG.tunnel;
      if (x.bridge) flags[i]! |= FLAG.bridge;
      if (x.sticky) flags[i]! |= FLAG.sticky;
    }
  }
  return {
    id,
    closed,
    h,
    n,
    length,
    pos,
    fwd,
    up,
    side,
    curv,
    width,
    surf,
    edgeL,
    edgeR,
    flags,
    verge,
    vergeSurf,
    ptS,
  };
}

/** The frame at distance `s` along a road (wrapped for a closed road, clamped for an open one). */
export function frameAt(road: Road, sIn: number): Frame {
  const s = road.closed
    ? ((sIn % road.length) + road.length) % road.length
    : Math.min(road.length, Math.max(0, sIn));
  const f = s / road.h;
  let i = Math.floor(f);
  let t = f - i;
  if (!road.closed && i >= road.n - 1) {
    i = road.n - 2;
    t = 1;
  }
  const j = road.closed ? (i + 1) % road.n : i + 1;
  const a = i % road.n;
  const near = t < 0.5 ? a : j;
  return {
    pos: lerp3(road.pos[a]!, road.pos[j]!, t),
    fwd: norm(lerp3(road.fwd[a]!, road.fwd[j]!, t)),
    up: norm(lerp3(road.up[a]!, road.up[j]!, t)),
    side: norm(lerp3(road.side[a]!, road.side[j]!, t)),
    width: road.width[a]! + (road.width[j]! - road.width[a]!) * t,
    surf: road.surf[near]!,
    edgeL: road.edgeL[near]!,
    edgeR: road.edgeR[near]!,
    flags: road.flags[near]!,
    verge: road.verge[near]!,
    vergeSurf: road.vergeSurf[near]!,
    curv: road.curv[a]! + (road.curv[j]! - road.curv[a]!) * t,
  };
}

/** The world position at (s, lat, height) on a road. */
export function worldAt(road: Road, s: number, lat: number, height = 0): V3 {
  const f = frameAt(road, s);
  return add(add(f.pos, mul(f.side, lat)), mul(f.up, height));
}

export interface Located {
  readonly s: number;
  readonly lat: number;
  readonly dy: number;
  /** Distance in the road's plane. */
  readonly dist: number;
}

/** Where a world point is on a road, searching only near `hint` (an `s`) so far-off parts of a winding road can't win. */
export function locate(road: Road, p: V3, hint: number, window = 40): Located {
  const reach = Math.ceil(window / road.h);
  const centre = Math.round(hint / road.h);
  let best = 0;
  let bd = Infinity;
  for (let o = -reach; o <= reach; o++) {
    let i = centre + o;
    if (road.closed) i = ((i % road.n) + road.n) % road.n;
    else if (i < 0 || i >= road.n) continue;
    const d = sub(p, road.pos[i]!);
    const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  }
  const q = road.pos[best]!;
  const f = road.fwd[best]!;
  const rel = sub(p, q);
  const along = Math.max(-road.h, Math.min(road.h, dot(rel, f)));
  let s = best * road.h + along;
  if (road.closed) s = ((s % road.length) + road.length) % road.length;
  else s = Math.min(road.length, Math.max(0, s));
  return { s, lat: dot(rel, road.side[best]!), dy: dot(rel, road.up[best]!), dist: Math.sqrt(bd) };
}

// ---- building a track ----------------------------------------------------------------------
export function buildTrack(data: TrackData): Track {
  const ctrl = data.points.map(worldPoint);
  const main = makeRoad("main", ctrl, true, data.width, data.sections, data.banks);
  const branches: BranchRoad[] = data.branches.map((b, k) => {
    const from = Math.min(b.from, main.length - 1);
    const to = Math.max(from + 20, Math.min(b.to, main.length - 1));
    const interior = b.points.map(worldPoint);
    const run = [
      frameAt(main, from - 14).pos,
      frameAt(main, from).pos,
      ...interior,
      frameAt(main, to).pos,
      frameAt(main, to + 14).pos,
    ];
    const road = makeRoad(
      b.id,
      run,
      false,
      b.width ?? Math.max(10, data.width * 0.8),
      b.sections,
      [],
    );
    return { data: b, road, index: k + 1, open: true };
  });
  // a drawbridge's span is a gap in the road while it is up; the bridge itself fills it when down
  for (const hz of data.hazards) {
    if (hz.kind !== "drawbridge" || hz.to === undefined) continue;
    const r = hz.road === "main" ? main : branches.find((b) => b.data.id === hz.road)?.road;
    if (!r) continue;
    for (let i = 0; i < r.n; i++) {
      const sx = i * r.h;
      if (sx >= hz.s && sx <= hz.to) r.flags[i]! |= FLAG.gap;
    }
  }
  const gateCount = Math.max(2, Math.floor(main.length / 200));
  const gates = Array.from({ length: gateCount }, (_, k) => (k * main.length) / gateCount);
  return {
    data,
    main,
    branches,
    roads: [main, ...branches.map((b) => b.road)],
    length: main.length,
    gates,
  };
}

/** Distance along the main road a place on any road counts as (a branch maps from fork to merge). */
export function mainEquivalent(track: Track, roadIndex: number, s: number): number {
  if (roadIndex === 0) return s;
  const b = track.branches[roadIndex - 1]!;
  const t = Math.min(1, Math.max(0, s / b.road.length));
  return b.data.from + t * (b.data.to - b.data.from);
}

export const roadIndexOf = (track: Track, id: string): number =>
  id === "main" ? 0 : (track.branches.find((b) => b.data.id === id)?.index ?? 0);
