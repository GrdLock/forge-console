/**
 * Moving and seeing in the building: a circle against the cells (with doors that may be shut),
 * sight lines (walls and shut doors block, windows and display cases don't), and paths for a
 * threat by its own door rules. World metres throughout; a cell is `CELL` metres.
 */
import { overlap } from "./solids.ts";
import { findPath } from "../core/grid.ts";
import type { Building } from "./building.ts";
import { CELL, type CellChar } from "./data.ts";

export interface DoorView {
  /** 0 shut to 1 open. */
  open(index: number): number;
}

/** Who is moving: the keeper, or a threat with its own door rules. */
export interface Mover {
  readonly vents: boolean;
  /** Can open plain and staff doors (a threat passes them; the keeper only passes open ones). */
  readonly opensDoors: boolean;
  /** Can pass heavy doors (opens them, slowly). */
  readonly heavy: boolean;
  /** Cells it may not enter (a threat and the lodge in the rounds). */
  readonly avoidSafe: boolean;
}

export const KEEPER: Mover = { vents: false, opensDoors: false, heavy: false, avoidSafe: false };

export const cellOf = (v: number): number => Math.floor(v / CELL);

/** True when the keeper's body can't stand in this cell. */
export function blocksBody(
  b: Building,
  doors: DoorView,
  f: number,
  x: number,
  y: number,
  who: Mover,
  /** Count a cell furniture stands in the middle of as blocked (paths); a body's own move checks the furniture itself. */
  solidCells = true,
): boolean {
  const c: CellChar = b.cell(f, x, y);
  switch (c) {
    case ".":
    case "~":
      if (solidCells && b.solidCell(f, x, y)) return true;
      break;
    case "=":
      break;
    case "d":
    case "k":
    case "H":
    case "S": {
      const i = b.doorAt(f, x, y);
      const open = i >= 0 ? doors.open(i) : 1;
      if (open > 0.7) break;
      if (who.opensDoors && (c === "d" || c === "k")) break;
      if (who.heavy && c === "H") break;
      return true;
    }
    case "v":
      if (who.vents) break;
      return true;
    default:
      return true;
  }
  if (who.avoidSafe && b.zoneAt(f, x, y)?.safe) return true;
  return false;
}

/** Moves a circle by (dx, dz), sliding along walls. Returns the new x and z. */
export function slide(
  b: Building,
  doors: DoorView,
  f: number,
  x: number,
  z: number,
  dx: number,
  dz: number,
  r: number,
  who: Mover,
): [number, number] {
  const hits = (px: number, pz: number): boolean => {
    const x0 = cellOf(px - r);
    const x1 = cellOf(px + r);
    const z0 = cellOf(pz - r);
    const z1 = cellOf(pz + r);
    for (let cy = z0; cy <= z1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!blocksBody(b, doors, f, cx, cy, who, false)) continue;
        // the circle against the cell's square
        const nx = Math.max(cx * CELL, Math.min(px, (cx + 1) * CELL));
        const nz = Math.max(cy * CELL, Math.min(pz, (cy + 1) * CELL));
        if ((px - nx) ** 2 + (pz - nz) ** 2 < r * r) return true;
      }
    for (const sd of b.solidsNear(f, cellOf(px), cellOf(pz)))
      if (sd.f === f && overlap(sd, px, pz, r) > 1e-6) return true;
    return false;
  };
  let nx = x;
  let nz = z;
  // in short steps, so a fast mover never jumps a wall
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.5)));
  for (let s = 0; s < steps; s++) {
    if (!hits(nx + dx / steps, nz)) nx += dx / steps;
    if (!hits(nx, nz + dz / steps)) nz += dz / steps;
  }
  return [nx, nz];
}

/** Moves a circle by (dx, dz), sliding along furniture and props only (a threat's path has the walls). */
export function slideSolids(
  b: Building,
  f: number,
  x: number,
  z: number,
  dx: number,
  dz: number,
  r: number,
): [number, number] {
  const hits = (px: number, pz: number): boolean => {
    for (const sd of b.solidsNear(f, cellOf(px), cellOf(pz)))
      if (sd.f === f && overlap(sd, px, pz, r) > 1e-6) return true;
    return false;
  };
  // already inside one (put there by a visit or a retry): step straight out
  if (hits(x, z)) return [x + dx, z + dz];
  let nx = x;
  let nz = z;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.5)));
  for (let s = 0; s < steps; s++) {
    if (!hits(nx + dx / steps, nz)) nx += dx / steps;
    if (!hits(nx, nz + dz / steps)) nz += dz / steps;
  }
  return [nx, nz];
}

/** True when a cell stops sight. */
function opaque(b: Building, doors: DoorView, f: number, x: number, y: number): boolean {
  const c = b.cell(f, x, y);
  if (c === "#" || c === " " || c === "h" || c === "v") return true;
  if (c === "d" || c === "k" || c === "H" || c === "S") {
    const i = b.doorAt(f, x, y);
    return i >= 0 ? doors.open(i) < 0.4 : false;
  }
  return false;
}

/** Whether nothing opaque lies between two points on a floor. */
export function sightClear(
  b: Building,
  doors: DoorView,
  f: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 0.4));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (opaque(b, doors, f, cellOf(ax + (bx - ax) * t), cellOf(az + (bz - az) * t))) return false;
  }
  return true;
}

/**
 * Whether a body can walk straight from one point to another on a floor: like `sightClear`, but
 * furniture and glass cases, which the eye sees past, stop it.
 */
export function walkClear(
  b: Building,
  doors: DoorView,
  f: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  who: Mover,
): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(d / 0.4));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = cellOf(ax + (bx - ax) * t);
    const y = cellOf(az + (bz - az) * t);
    if (blocksBody(b, doors, f, x, y, who)) return false;
  }
  return true;
}

/** A path of cell centres (world metres) from one place to another on a floor, or null. */
export function pathOn(
  b: Building,
  doors: DoorView,
  f: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  who: Mover,
): [number, number][] | null {
  const fl = b.floors[f];
  if (!fl) return null;
  const from: [number, number] = [cellOf(fromX), cellOf(fromZ)];
  const to: [number, number] = [cellOf(toX), cellOf(toZ)];
  const cost = (x: number, y: number): number => {
    if (x === from[0] && y === from[1]) return 1;
    if (blocksBody(b, doors, f, x, y, who)) return Infinity;
    const c = b.cell(f, x, y);
    // a threat prefers the open floor to the water and a shut door it must open
    return c === "~" ? 3 : c === "H" ? 4 : 1;
  };
  const cells = findPath({ width: fl.w, height: fl.h, cost }, from, to, 8000);
  if (!cells) return null;
  return cells.map(([x, y]) => [(x + 0.5) * CELL, (y + 0.5) * CELL]);
}

/** Every cell the keeper can reach on a floor from a place, as a set of `x,y` (the night check). */
export function reachable(
  b: Building,
  doors: DoorView,
  f: number,
  x: number,
  z: number,
  who: Mover,
): Set<string> {
  const fl = b.floors[f];
  const out = new Set<string>();
  if (!fl) return out;
  const stack: [number, number][] = [[cellOf(x), cellOf(z)]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    const k = `${cx},${cy}`;
    if (out.has(k) || cx < 0 || cy < 0 || cx >= fl.w || cy >= fl.h) continue;
    if (out.size > 0 && blocksBody(b, doors, f, cx, cy, who)) continue;
    out.add(k);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return out;
}
