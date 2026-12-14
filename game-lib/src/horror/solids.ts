/**
 * What stands in the way: furniture and props as rectangles on the floor plan, turned with the
 * piece. The keeper and the threats both stop at their edges, and a cell whose centre one covers
 * counts as blocked, so paths go round it.
 */

import type { InteriorFurnitureKind } from "../scene/protocol3d.ts";

/**
 * Each solid kind's footprint at yaw 0, in metres about its place: [left, right, back, front]
 * (x from, x to, z from, z to). Kinds not listed are flat, hung on a wall above head height, sit
 * on another piece, or are walked onto (the stairs). The page's models fit these (a test checks).
 */
export const FURNITURE_FOOTPRINT: Partial<
  Record<InteriorFurnitureKind, readonly [number, number, number, number]>
> = {
  plinth: [-0.4, 0.4, -0.4, 0.4],
  bust: [-0.4, 0.4, -0.4, 0.4],
  statue: [-0.45, 0.45, -0.45, 0.45],
  mannequin: [-0.25, 0.25, -0.24, 0.24],
  "grandfather-clock": [-0.28, 0.28, -0.2, 0.2],
  bench: [-0.9, 0.9, -0.23, 0.23],
  chair: [-0.24, 0.24, -0.24, 0.24],
  armchair: [-0.43, 0.43, -0.46, 0.4],
  sofa: [-0.96, 0.96, -0.45, 0.4],
  table: [-0.65, 0.65, -0.4, 0.4],
  desk: [-0.8, 0.8, -0.4, 0.41],
  "lodge-desk": [-1.3, 1.3, -0.4, 0.4],
  bureau: [-0.55, 0.55, -0.29, 0.3],
  "filing-cabinet": [-0.25, 0.25, -0.31, 0.34],
  locker: [-0.45, 0.45, -0.25, 0.28],
  bookcase: [-0.65, 0.65, -0.17, 0.17],
  shelves: [-0.6, 0.67, -0.24, 0.24],
  "archive-boxes": [-0.7, 0.39, -0.25, 0.23],
  crate: [-0.41, 0.41, -0.41, 0.41],
  crates: [-0.41, 1.29, -0.41, 0.41],
  "dust-sheet": [-0.72, 0.72, -0.49, 0.49],
  "sheeted-figure": [-0.38, 0.4, -0.39, 0.39],
  barrier: [-1.06, 1.06, -0.15, 0.15],
  "sign-stand": [-0.25, 0.25, -0.19, 0.19],
  "coat-stand": [-0.36, 0.36, -0.22, 0.4],
  radiator: [-0.5, 0.58, 0.02, 0.18],
  pipes: [-0.37, 0.37, 0.05, 0.19],
  "breaker-panel": [-0.5, 0.5, 0, 0.4],
  "glass-cabinet": [-0.53, 0.53, -0.25, 0.25],
  vitrine: [-0.55, 0.55, -0.3, 0.3],
  candelabra: [-0.31, 0.31, -0.17, 0.17],
  palm: [-0.57, 0.57, -0.53, 0.6],
  fireplace: [-1, 1, 0, 0.7],
  piano: [-0.75, 0.75, -0.3, 0.51],
  counter: [-1.15, 1.15, -0.33, 0.37],
  trolley: [-0.45, 0.45, -0.27, 0.27],
  ladder: [-0.24, 0.24, -0.07, 0.63],
  bucket: [-0.18, 0.24, -0.17, 0.17],
  easel: [-0.4, 0.4, -0.59, 0.17],
  workbench: [-0.95, 0.95, -0.38, 0.38],
  wardrobe: [-0.6, 0.6, -0.3, 0.33],
  "wax-figure": [-0.45, 0.45, -0.45, 0.45],
  boiler: [-1, 1.05, -0.76, 0.76],
  generator: [-1, 1.01, -0.5, 0.5],
  cage: [-0.97, 0.97, -0.97, 0.99],
  bell: [-0.33, 0.33, -0.3, 0.3],
};

/** A rectangle on one floor: its centre, its turn and its half sizes, in metres. */
export interface Solid {
  readonly f: number;
  readonly x: number;
  readonly z: number;
  readonly cos: number;
  readonly sin: number;
  readonly hx: number;
  readonly hz: number;
}

const DEG = Math.PI / 180;

/** A solid from a local rectangle [x0, x1, z0, z1] about a place turned by yaw degrees. */
export function solidOf(
  f: number,
  x: number,
  z: number,
  yawDeg: number,
  r: readonly [number, number, number, number],
): Solid {
  const cos = Math.cos(yawDeg * DEG);
  const sin = Math.sin(yawDeg * DEG);
  const lx = (r[0] + r[1]) / 2;
  const lz = (r[2] + r[3]) / 2;
  // turned as the page turns a model: x' = cos x + sin z, z' = -sin x + cos z
  return {
    f,
    x: x + cos * lx + sin * lz,
    z: z - sin * lx + cos * lz,
    cos,
    sin,
    hx: (r[1] - r[0]) / 2,
    hz: (r[3] - r[2]) / 2,
  };
}

/** How far a circle at (x, z) of radius r reaches into a solid (0 or less: clear). */
export function overlap(s: Solid, x: number, z: number, r: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  // into the solid's own frame (the inverse turn)
  const lx = s.cos * dx - s.sin * dz;
  const lz = s.sin * dx + s.cos * dz;
  const nx = Math.max(-s.hx, Math.min(s.hx, lx));
  const nz = Math.max(-s.hz, Math.min(s.hz, lz));
  const d = Math.hypot(lx - nx, lz - nz);
  if (d > 0) return r - d;
  // the centre is inside: as deep as the nearest edge, plus the radius
  return r + Math.min(s.hx - Math.abs(lx), s.hz - Math.abs(lz));
}

/** True when a circle on floor f touches any of the solids. */
export function hitsSolid(
  solids: readonly Solid[],
  f: number,
  x: number,
  z: number,
  r: number,
): boolean {
  for (const s of solids) if (s.f === f && overlap(s, x, z, r) > 1e-6) return true;
  return false;
}
