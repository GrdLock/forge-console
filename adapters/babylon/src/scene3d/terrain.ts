/**
 * The ground: a height-field grid with seeded rolling hills that is pressed down beside every
 * road (so the road always sits on or above it) and rises again away from it, plus the water
 * plane. Pure: it returns mesh data and a height function the road builder uses to land its
 * shoulders, pillars and cliff faces.
 */
import { ROAD_FLAGS, type Environment, type RoadScene } from "./lib.ts";
import { type MeshData, emptyMesh } from "./mesh-data.ts";
import { type RGB, clamp, fbm, hexRgb, lerp, mixRgb, shade, smoothstep } from "./vec.ts";

export const EDGE_CLIFF = 6;

export interface RoadPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How far below this point the ground must stay. */
  readonly clearance: number;
}

/** The surface points (centre and both edges) of every drawn sample, with their clearances. */
export function roadPoints(roads: readonly RoadScene[]): RoadPoint[] {
  const out: RoadPoint[] = [];
  for (const road of roads) {
    for (let i = 0; i < road.n; i++) {
      const f = road.flags[i]!;
      if (f & ROAD_FLAGS.gap) continue;
      const k = i * 3;
      const hw = road.width[i]! / 2;
      const bridge = (f & ROAD_FLAGS.bridge) !== 0;
      const clear = bridge ? 7 : 0.7;
      const cx = road.pos[k]!;
      const cy = road.pos[k + 1]!;
      const cz = road.pos[k + 2]!;
      out.push({ x: cx, y: cy, z: cz, clearance: clear });
      for (const s of [-1, 1] as const) {
        const code = s < 0 ? road.edgeL[i]! : road.edgeR[i]!;
        out.push({
          x: cx + road.side[k]! * hw * s,
          y: cy + road.side[k + 1]! * hw * s,
          z: cz + road.side[k + 2]! * hw * s,
          clearance: code === EDGE_CLIFF ? 24 : clear,
        });
      }
    }
  }
  return out;
}

export interface Terrain {
  readonly mesh: MeshData;
  /** Ground height at (x, z), by the same triangles the mesh has. */
  heightAt(x: number, z: number): number;
  /** The ground colour near (x, z), for the things that blend into it. */
  colorAt(x: number, z: number): RGB;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly cell: number;
  /** The lowest road point, which the water level is measured from. */
  readonly lowestRoad: number;
  readonly waterY: number | null;
}

export interface TerrainOptions {
  /** Grid cell in metres at best (it grows for a very large world). */
  readonly cell?: number;
  /** How far past the roads the ground goes: the fog's far distance, normally. */
  readonly margin?: number;
}

const SLOPE = 0.6;

export function buildTerrain(
  roads: readonly RoadScene[],
  env: Environment,
  options: TerrainOptions = {},
): Terrain {
  const points = roadPoints(roads);
  // a level with no road (a menu's stage) is flat at the origin, where its racer stands
  if (points.length === 0) points.push({ x: 0, y: 0, z: 0, clearance: 0 });
  const margin = clamp(options.margin ?? env.fog.far, 250, 1100);
  let minX = -150;
  let maxX = 150;
  let minZ = -150;
  let maxZ = 150;
  let lowest = 0;
  if (points.length > 0) {
    minX = minZ = Infinity;
    maxX = maxZ = -Infinity;
    lowest = Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      lowest = Math.min(lowest, p.y);
    }
  }
  minX -= margin;
  maxX += margin;
  minZ -= margin;
  maxZ += margin;
  let cell = options.cell ?? 8;
  const span = Math.max(maxX - minX, maxZ - minZ);
  while ((span / cell) ** 2 > 90000) cell *= 1.15;
  const nx = Math.ceil((maxX - minX) / cell) + 1;
  const nz = Math.ceil((maxZ - minZ) / cell) + 1;
  const gx = (i: number): number => minX + i * cell;
  const gz = (j: number): number => minZ + j * cell;

  // ---- the large-scale level of the ground: a blurred map of the road's own height ------------
  const COARSE = 64;
  const cx = Math.ceil((maxX - minX) / COARSE) + 1;
  const cz = Math.ceil((maxZ - minZ) / COARSE) + 1;
  const sum = new Float64Array(cx * cz);
  const cnt = new Float64Array(cx * cz);
  for (const p of points) {
    const i = clamp(Math.floor((p.x - minX) / COARSE), 0, cx - 1);
    const j = clamp(Math.floor((p.z - minZ) / COARSE), 0, cz - 1);
    sum[j * cx + i] = sum[j * cx + i]! + p.y;
    cnt[j * cx + i] = cnt[j * cx + i]! + 1;
  }
  let level = new Float64Array(cx * cz);
  let known = new Uint8Array(cx * cz);
  for (let k = 0; k < level.length; k++) {
    if (cnt[k]! > 0) {
      level[k] = sum[k]! / cnt[k]!;
      known[k] = 1;
    }
  }
  for (let pass = 0; pass < 12; pass++) {
    const next = level.slice();
    const nk = known.slice();
    for (let j = 0; j < cz; j++) {
      for (let i = 0; i < cx; i++) {
        if (known[j * cx + i]) continue;
        let s = 0;
        let c = 0;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= cx || b >= cz || !known[b * cx + a]) continue;
          s += level[b * cx + a]!;
          c++;
        }
        if (c > 0) {
          next[j * cx + i] = s / c;
          nk[j * cx + i] = 1;
        }
      }
    }
    level = next;
    known = nk;
  }
  for (let k = 0; k < level.length; k++) if (!known[k]) level[k] = lowest;
  for (let pass = 0; pass < 2; pass++) {
    const next = level.slice();
    for (let j = 0; j < cz; j++) {
      for (let i = 0; i < cx; i++) {
        let s = level[j * cx + i]! * 2;
        let c = 2;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= cx || b >= cz) continue;
          s += level[b * cx + a]!;
          c++;
        }
        next[j * cx + i] = s / c;
      }
    }
    level = next;
  }
  const levelAt = (x: number, z: number): number => {
    const u = clamp((x - minX) / COARSE, 0, cx - 1.001);
    const v = clamp((z - minZ) / COARSE, 0, cz - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fz = v - j;
    return lerp(
      lerp(level[j * cx + i]!, level[j * cx + i + 1]!, fx),
      lerp(level[(j + 1) * cx + i]!, level[(j + 1) * cx + i + 1]!, fx),
      fz,
    );
  };

  // ---- hills --------------------------------------------------------------------------------
  const hills = env.ground.hills;
  const hillAt = (x: number, z: number): number =>
    hills ? hills.height * fbm(x / hills.scale, z / hills.scale, hills.seed) : 0;

  // ---- the cap the roads put on the ground (a cone around every road point) -------------------
  const S = cell * 1.5;
  const reach = S + Math.min(250, ((hills?.height ?? 0) + 24) / SLOPE);
  const cap = new Float32Array(nx * nz).fill(Infinity);
  for (const p of points) {
    const i0 = Math.max(0, Math.floor((p.x - reach - minX) / cell));
    const i1 = Math.min(nx - 1, Math.ceil((p.x + reach - minX) / cell));
    const j0 = Math.max(0, Math.floor((p.z - reach - minZ) / cell));
    const j1 = Math.min(nz - 1, Math.ceil((p.z + reach - minZ) / cell));
    const base = p.y - p.clearance;
    for (let j = j0; j <= j1; j++) {
      const dz = gz(j) - p.z;
      for (let i = i0; i <= i1; i++) {
        const dx = gx(i) - p.x;
        const d = Math.hypot(dx, dz);
        if (d > reach) continue;
        const v = base + SLOPE * Math.max(0, d - S);
        const k = j * nx + i;
        if (v < cap[k]!) cap[k] = v;
      }
    }
  }

  // ---- heights, normals and colours ----------------------------------------------------------
  const height = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = gx(i);
      const z = gz(j);
      const h = levelAt(x, z) + hillAt(x, z);
      height[j * nx + i] = Math.min(h, cap[j * nx + i]!);
    }
  }
  const heightAt = (x: number, z: number): number => {
    const u = clamp((x - minX) / cell, 0, nx - 1.0001);
    const v = clamp((z - minZ) / cell, 0, nz - 1.0001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fz = v - j;
    const h00 = height[j * nx + i]!;
    const h10 = height[j * nx + i + 1]!;
    const h01 = height[(j + 1) * nx + i]!;
    const h11 = height[(j + 1) * nx + i + 1]!;
    return fz <= fx
      ? h00 + (h10 - h00) * fx + (h11 - h10) * fz
      : h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  };

  const c1 = hexRgb(env.ground.color);
  const c2 = env.ground.color2 ? hexRgb(env.ground.color2) : shade(c1, 1.14);
  const seed = hills?.seed ?? 3;
  const sand: RGB = [0.93, 0.84, 0.6];
  // measured from the lowest road, which it never covers, whatever the data says
  const waterY = env.water
    ? lowest + (roads.length > 0 ? Math.min(env.water.y, -0.3) : env.water.y)
    : null;
  const colorAt = (x: number, z: number): RGB => {
    const n = fbm(x / 70 + 31, z / 70 - 17, seed + 5);
    let c = mixRgb(c1, c2, smoothstep(0.3, 0.7, n));
    const h = heightAt(x, z);
    c = shade(c, 0.94 + clamp((h - lowest) / 80, 0, 0.14));
    if (waterY !== null && h < waterY + 0.6)
      c = mixRgb(c, sand, smoothstep(waterY + 0.6, waterY - 0.2, h));
    return c;
  };

  const mesh = emptyMesh();
  const idx = (i: number, j: number): number => j * nx + i;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = gx(i);
      const z = gz(j);
      const h = height[idx(i, j)]!;
      const hl = height[idx(Math.max(0, i - 1), j)]!;
      const hr = height[idx(Math.min(nx - 1, i + 1), j)]!;
      const hd = height[idx(i, Math.max(0, j - 1))]!;
      const hu = height[idx(i, Math.min(nz - 1, j + 1))]!;
      const dx = (hr - hl) / (cell * (i === 0 || i === nx - 1 ? 1 : 2));
      const dz = (hu - hd) / (cell * (j === 0 || j === nz - 1 ? 1 : 2));
      const len = Math.hypot(dx, 1, dz);
      mesh.positions.push(x, h, z);
      mesh.normals.push(-dx / len, 1 / len, -dz / len);
      const c = colorAt(x, z);
      mesh.colors.push(c[0], c[1], c[2], 1);
    }
  }
  // facing up: cross(p0 - p1, p2 - p1) points up (see addFacet); the diagonal is the one
  // heightAt uses
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = idx(i, j);
      const b = idx(i + 1, j);
      const c = idx(i, j + 1);
      const d = idx(i + 1, j + 1);
      mesh.indices.push(a, d, c, a, b, d);
    }
  }
  return {
    mesh,
    heightAt,
    colorAt,
    minX,
    minZ,
    maxX,
    maxZ,
    cell,
    lowestRoad: lowest,
    waterY,
  };
}
