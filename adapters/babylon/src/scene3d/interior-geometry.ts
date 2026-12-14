/**
 * An interior's geometry from its cells, with no engine in it: each floor's floor and ceiling
 * quads, its walls (with a dado band where a zone has one), the steps between ceilings of
 * different heights (lintels over doors), and where the doors, cases and cabinets stand. Every
 * facet carries its zone's surface kind and tint. Pure, so it runs and is tested in Node.
 */
import type { InteriorScene, SurfaceKind } from "./lib.ts";
import { type MeshData, addFacet, emptyMesh } from "./mesh-data.ts";
import { kindId } from "./texture-paint.ts";
import { type RGB, type V3, hexRgb } from "./vec.ts";

/** The height of a door's opening, and of an arch with no zone. */
export const DOOR_HEIGHT = 2.35;
export const ARCH_HEIGHT = 3.4;
const DADO = 0.95;

/** The colour a kind is when the zone gives none: dull, real-world tones. */
const KIND_TINT: Partial<Record<SurfaceKind, string>> = {
  parquet: "#6a4a30",
  wallpaper: "#5e5040",
  marble: "#a39d91",
  carpet: "#5a2c24",
  panelling: "#3c2a1d",
  ceiling: "#77736a",
  plaster: "#8a857a",
  tiles: "#8a8579",
  concrete: "#74716b",
  brick: "#77493a",
  wood: "#5a4330",
  metal: "#5c5d5e",
  rust: "#6a4a35",
};
const tintOf = (kind: SurfaceKind, hex?: string): RGB =>
  hexRgb(hex ?? KIND_TINT[kind] ?? "#888888");
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

type Floor = InteriorScene["floors"][number];
type Zone = Floor["zones"][number];

export interface FloorGeometry {
  /** Floors, walls and ceilings, textured by kind. */
  readonly shell: MeshData;
  /** The glass of display cases (drawn see-through). */
  readonly glass: MeshData;
}

const SOLID = "# ";
const isWalkable = (c: string): boolean => !SOLID.includes(c) && c !== "w" && c !== "v";

export function cellAt(f: Floor, x: number, y: number): string {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return " ";
  return f.cells[y * f.w + x]!;
}

/**
 * Whether a line across a floor, from (ax, az) to (bx, bz) in metres, passes no wall, vent or
 * shut door (`doorOpen` gives a door cell's opening, 0 to 1): the same cells stop sight as in
 * the horror library's own sight.
 */
export function sightClear(
  f: Floor,
  cell: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  doorOpen: (x: number, y: number) => number,
): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4);
  let lastX = Math.floor(ax / cell);
  let lastY = Math.floor(az / cell);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const cx = Math.floor((ax + (bx - ax) * t) / cell);
    const cy = Math.floor((az + (bz - az) * t) / cell);
    if (cx === lastX && cy === lastY) continue;
    lastX = cx;
    lastY = cy;
    const c = cellAt(f, cx, cy);
    if (c === "#" || c === " " || c === "h" || c === "v") return false;
    if ((c === "d" || c === "k" || c === "H" || c === "S") && doorOpen(cx, cy) < 0.4) return false;
  }
  return true;
}

export function zoneAt(f: Floor, x: number, y: number): Zone | null {
  // the last zone that holds the cell wins, as the library's zone map does
  let found: Zone | null = null;
  for (const z of f.zones) if (x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h) found = z;
  return found;
}

/** A walkable cell's zone, or the zone of a walkable neighbour (doorways and arches). */
function zoneNear(f: Floor, x: number, y: number): Zone | null {
  const own = zoneAt(f, x, y);
  if (own) return own;
  for (const [dx, dy] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const) {
    const z = zoneAt(f, x + dx, y + dy);
    if (z && isWalkable(cellAt(f, x + dx, y + dy))) return z;
  }
  return null;
}

/** How high a walkable cell's ceiling is. */
export function ceilingAt(f: Floor, x: number, y: number): number {
  const c = cellAt(f, x, y);
  if (c === "d" || c === "k" || c === "H" || c === "S") return DOOR_HEIGHT;
  const z = zoneAt(f, x, y);
  if (z) return z.height;
  const near = zoneNear(f, x, y);
  return near ? Math.min(near.height, ARCH_HEIGHT) : ARCH_HEIGHT;
}

/** Builds one floor's shell: every walkable cell's floor and ceiling, and its walls. */
export function buildFloor(f: Floor, cell: number): FloorGeometry {
  const shell = emptyMesh();
  const glass = emptyMesh();
  const y0 = f.level;
  const quad = (pts: V3[], color: RGB, normal: V3, kind: SurfaceKind): void => {
    shell.kind = kindId(kind);
    addFacet(shell, pts, color, normal);
  };
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      const c = cellAt(f, x, y);
      if (!isWalkable(c)) continue;
      const zone = zoneNear(f, x, y);
      const floorKind: SurfaceKind = zone?.floor ?? "concrete";
      const wallKind: SurfaceKind = zone?.wall ?? "plaster";
      const ceilKind: SurfaceKind = zone?.ceiling ?? "plaster";
      const x0 = x * cell;
      const x1 = x0 + cell;
      const z0 = y * cell;
      const z1 = z0 + cell;
      const top = y0 + ceilingAt(f, x, y);
      // the floor, a shade darker at doors (worn thresholds)
      const ft = tintOf(floorKind, zone?.floorTint);
      quad(
        [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y0, z1],
          [x0, y0, z1],
        ],
        c === "d" || c === "k" ? shade(ft, 0.8) : ft,
        [0, 1, 0],
        floorKind,
      );
      quad(
        [
          [x0, top, z0],
          [x0, top, z1],
          [x1, top, z1],
          [x1, top, z0],
        ],
        tintOf(ceilKind),
        [0, -1, 0],
        ceilKind,
      );
      // walls on the sides that meet a solid cell, and steps up to a higher neighbour's ceiling
      const sides: [number, number, V3, V3, V3][] = [
        [0, -1, [x0, 0, z0], [x1, 0, z0], [0, 0, 1]],
        [0, 1, [x1, 0, z1], [x0, 0, z1], [0, 0, -1]],
        [-1, 0, [x0, 0, z1], [x0, 0, z0], [1, 0, 0]],
        [1, 0, [x1, 0, z0], [x1, 0, z1], [-1, 0, 0]],
      ];
      const wt = tintOf(wallKind, zone?.wallTint);
      for (const [dx, dy, a, b, n] of sides) {
        const nc = cellAt(f, x + dx, y + dy);
        if (isWalkable(nc)) {
          // a lower ceiling next door (a doorway, an arch): the wall above it, seen from here
          const other = ceilingAt(f, x + dx, y + dy);
          const mine = ceilingAt(f, x, y);
          if (other < mine - 0.01) {
            quad(
              [
                [a[0], y0 + other, a[2]],
                [b[0], y0 + other, b[2]],
                [b[0], y0 + mine, b[2]],
                [a[0], y0 + mine, a[2]],
              ],
              wt,
              n,
              wallKind,
            );
          }
          continue;
        }
        const dado = zone?.dado && c !== "d" && c !== "k" && c !== "H" && c !== "S";
        const split = dado ? y0 + DADO : y0;
        if (dado) {
          quad(
            [
              [a[0], y0, a[2]],
              [b[0], y0, b[2]],
              [b[0], split, b[2]],
              [a[0], split, a[2]],
            ],
            tintOf(zone.dado!, undefined),
            n,
            zone.dado!,
          );
          // a dark rail on top of the dado
          quad(
            [
              [a[0], split, a[2]],
              [b[0], split, b[2]],
              [b[0], split + 0.06, b[2]],
              [a[0], split + 0.06, a[2]],
            ],
            hexRgb("#2a1c12"),
            n,
            "wood",
          );
        }
        quad(
          [
            [a[0], dado ? split + 0.06 : y0, a[2]],
            [b[0], dado ? split + 0.06 : y0, b[2]],
            [b[0], top, b[2]],
            [a[0], top, a[2]],
          ],
          wt,
          n,
          wallKind,
        );
        // trim: a moulded cornice under the ceiling, and a skirting board where there's no dado
        const out = (p: V3, d: number, h: number): V3 => [p[0] + n[0] * d, h, p[2] + n[2] * d];
        const cornice = shade(tintOf(ceilKind), 0.82);
        quad(
          [out(a, 0.1, top - 0.24), out(b, 0.1, top - 0.24), out(b, 0.1, top), out(a, 0.1, top)],
          cornice,
          n,
          "plaster",
        );
        quad(
          [
            out(a, 0, top - 0.24),
            out(b, 0, top - 0.24),
            out(b, 0.1, top - 0.24),
            out(a, 0.1, top - 0.24),
          ],
          shade(cornice, 0.6),
          [0, -1, 0],
          "plaster",
        );
        if (!dado && c !== "d" && c !== "k" && c !== "H" && c !== "S") {
          quad(
            [out(a, 0.03, y0), out(b, 0.03, y0), out(b, 0.03, y0 + 0.16), out(a, 0.03, y0 + 0.16)],
            hexRgb("#2a1c12"),
            n,
            "wood",
          );
          quad(
            [
              out(a, 0, y0 + 0.16),
              out(b, 0, y0 + 0.16),
              out(b, 0.03, y0 + 0.16),
              out(a, 0.03, y0 + 0.16),
            ],
            hexRgb("#2a1c12"),
            [0, 1, 0],
            "wood",
          );
        }
        // a skirting board where there is no dado
        if (!dado) {
          const o: V3 = [n[0] * 0.02, 0, n[2] * 0.02];
          quad(
            [
              [a[0] + o[0], y0, a[2] + o[2]],
              [b[0] + o[0], y0, b[2] + o[2]],
              [b[0] + o[0], y0 + 0.14, b[2] + o[2]],
              [a[0] + o[0], y0 + 0.14, a[2] + o[2]],
            ],
            hexRgb("#2e241c"),
            n,
            "wood",
          );
        }
      }
      if (c === "c") addCase(shell, glass, x0, y0, z0, cell);
      if (c === "h") addCabinet(shell, x0, y0, z0, cell, f, x, y);
    }
  }
  return { shell, glass };
}

/** An axis-aligned box's faces (no bottom), all of one kind and colour. */
export function addBox(
  m: MeshData,
  min: V3,
  max: V3,
  color: RGB,
  kind: SurfaceKind,
  bottom = false,
): void {
  const [ax, ay, az] = min;
  const [bx, by, bz] = max;
  m.kind = kindId(kind);
  const f = (pts: V3[], n: V3): void => {
    addFacet(m, pts, color, n);
  };
  f(
    [
      [ax, by, az],
      [ax, by, bz],
      [bx, by, bz],
      [bx, by, az],
    ],
    [0, 1, 0],
  );
  if (bottom)
    f(
      [
        [ax, ay, az],
        [bx, ay, az],
        [bx, ay, bz],
        [ax, ay, bz],
      ],
      [0, -1, 0],
    );
  f(
    [
      [ax, ay, az],
      [bx, ay, az],
      [bx, by, az],
      [ax, by, az],
    ],
    [0, 0, -1],
  );
  f(
    [
      [bx, ay, bz],
      [ax, ay, bz],
      [ax, by, bz],
      [bx, by, bz],
    ],
    [0, 0, 1],
  );
  f(
    [
      [ax, ay, bz],
      [ax, ay, az],
      [ax, by, az],
      [ax, by, bz],
    ],
    [-1, 0, 0],
  );
  f(
    [
      [bx, ay, az],
      [bx, ay, bz],
      [bx, by, bz],
      [bx, by, az],
    ],
    [1, 0, 0],
  );
}

/** A display case: a dark plinth, a brass-edged glass box, a lid. */
function addCase(
  shell: MeshData,
  glass: MeshData,
  x0: number,
  y0: number,
  z0: number,
  cell: number,
): void {
  const m = 0.18;
  const ax = x0 + m;
  const az = z0 + m;
  const bx = x0 + cell - m;
  const bz = z0 + cell - m;
  addBox(shell, [ax, y0, az], [bx, y0 + 0.3, bz], hexRgb("#2b1e15"), "wood");
  addBox(
    shell,
    [ax - 0.02, y0 + 2.4, az - 0.02],
    [bx + 0.02, y0 + 2.5, bz + 0.02],
    hexRgb("#2b1e15"),
    "wood",
  );
  // brass corner posts
  for (const [px, pz] of [
    [ax, az],
    [bx, az],
    [ax, bz],
    [bx, bz],
  ] as const)
    addBox(
      shell,
      [px - 0.025, y0 + 0.3, pz - 0.025],
      [px + 0.025, y0 + 2.4, pz + 0.025],
      hexRgb("#8a6a32"),
      "metal",
    );
  addBox(glass, [ax, y0 + 0.3, az], [bx, y0 + 2.4, bz], hexRgb("#a8c0c4"), "glass");
}

/** A tall cabinet to hide in, its back to the nearest wall. */
function addCabinet(
  shell: MeshData,
  x0: number,
  y0: number,
  z0: number,
  cell: number,
  f: Floor,
  x: number,
  y: number,
): void {
  // face away from the solid side
  const solid = (dx: number, dy: number) => !isWalkable(cellAt(f, x + dx, y + dy));
  const depth = 0.9;
  let min: V3 = [x0 + 0.15, y0, z0 + 0.1];
  let max: V3 = [x0 + cell - 0.15, y0 + 2.25, z0 + 0.1 + depth];
  if (solid(0, 1)) {
    min = [x0 + 0.15, y0, z0 + cell - 0.1 - depth];
    max = [x0 + cell - 0.15, y0 + 2.25, z0 + cell - 0.1];
  } else if (solid(-1, 0)) {
    min = [x0 + 0.1, y0, z0 + 0.15];
    max = [x0 + 0.1 + depth, y0 + 2.25, z0 + cell - 0.15];
  } else if (solid(1, 0)) {
    min = [x0 + cell - 0.1 - depth, y0, z0 + 0.15];
    max = [x0 + cell - 0.1, y0 + 2.25, z0 + cell - 0.15];
  }
  addBox(shell, min, max, hexRgb("#3a2618"), "panelling");
  // a cornice
  addBox(
    shell,
    [min[0] - 0.05, max[1], min[2] - 0.05],
    [max[0] + 0.05, max[1] + 0.12, max[2] + 0.05],
    hexRgb("#2a1a10"),
    "wood",
  );
}

/** A door leaf in its own space: hinge at the origin, the leaf along +x, `w` wide. */
export function doorLeaf(kind: InteriorScene["doors"][number]["kind"], w: number): MeshData {
  const m = emptyMesh();
  const h = DOOR_HEIGHT - 0.02;
  if (kind === "shutter") {
    // a steel roller shutter: slats
    for (let i = 0; i < 12; i++) {
      const y = (i * h) / 12;
      addBox(
        m,
        [0, y, -0.05],
        [w, y + h / 12 - 0.02, 0.05],
        hexRgb(i % 2 ? "#4a4c4e" : "#55575a"),
        "metal",
        true,
      );
    }
    return m;
  }
  const t = kind === "heavy" ? 0.14 : 0.06;
  const wood = kind === "heavy" ? "#2a2420" : kind === "staff" ? "#4a3a2a" : "#3e2a1c";
  addBox(m, [0, 0, -t], [w, h, t], hexRgb(wood), kind === "heavy" ? "metal" : "wood", true);
  // raised panels on both faces and a brass knob
  for (const s of [-1, 1]) {
    addBox(
      m,
      [0.15, 0.25, s > 0 ? t : -t - 0.02],
      [w - 0.15, h * 0.45, s > 0 ? t + 0.02 : -t],
      hexRgb("#33241a"),
      "panelling",
    );
    addBox(
      m,
      [0.15, h * 0.52, s > 0 ? t : -t - 0.02],
      [w - 0.15, h - 0.2, s > 0 ? t + 0.02 : -t],
      hexRgb("#33241a"),
      "panelling",
    );
    addBox(
      m,
      [w - 0.2, 1.0, s > 0 ? t : -t - 0.07],
      [w - 0.13, 1.07, s > 0 ? t + 0.07 : -t],
      hexRgb("#a07a38"),
      "metal",
    );
  }
  return m;
}

/** A light fitting's glowing part, at the origin. */
export function fittingGlow(kind: InteriorScene["fixtures"][number]["kind"], color: RGB): MeshData {
  const m = emptyMesh();
  const c: RGB = [
    Math.min(1, color[0] * 1.1),
    Math.min(1, color[1] * 1.1),
    Math.min(1, color[2] * 1.1),
  ];
  switch (kind) {
    case "tube":
      addBox(m, [-0.7, -0.04, -0.05], [0.7, 0.04, 0.05], c, "glass", true);
      break;
    case "exit-sign":
      addBox(m, [-0.25, -0.1, -0.03], [0.25, 0.1, 0.03], c, "glass", true);
      break;
    case "chandelier":
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const x = Math.cos(a) * 0.55;
        const z = Math.sin(a) * 0.55;
        addBox(m, [x - 0.03, -0.02, z - 0.03], [x + 0.03, 0.12, z + 0.03], c, "glass", true);
      }
      break;
    case "case-light":
      addBox(m, [-0.5, -0.02, -0.5], [0.5, 0.0, 0.5], c, "glass", true);
      break;
    default:
      addBox(m, [-0.06, -0.06, -0.06], [0.06, 0.06, 0.06], c, "glass", true);
  }
  return m;
}

/** The dark metal of a fitting (its bracket, its shade), at the origin. */
export function fittingBody(kind: InteriorScene["fixtures"][number]["kind"]): MeshData {
  const m = emptyMesh();
  const brass = hexRgb("#5a4626");
  switch (kind) {
    case "chandelier":
      addBox(m, [-0.6, -0.04, -0.04], [0.6, 0.0, 0.04], brass, "metal");
      addBox(m, [-0.04, -0.04, -0.6], [0.04, 0.0, 0.6], brass, "metal");
      addBox(m, [-0.02, 0, -0.02], [0.02, 1.2, 0.02], brass, "metal");
      break;
    case "tube":
      addBox(m, [-0.75, 0.04, -0.08], [0.75, 0.1, 0.08], hexRgb("#6a6a66"), "metal");
      break;
    case "sconce":
      addBox(m, [-0.05, -0.2, -0.05], [0.05, -0.06, 0.05], brass, "metal");
      break;
    case "desk-lamp":
      addBox(m, [-0.12, -0.5, -0.12], [0.12, -0.46, 0.12], brass, "metal");
      addBox(m, [-0.015, -0.46, -0.015], [0.015, -0.05, 0.015], brass, "metal");
      addBox(m, [-0.14, 0.04, -0.14], [0.14, 0.1, 0.14], hexRgb("#2a4a30"), "metal");
      break;
    case "work-lamp":
      addBox(m, [-0.1, 0.05, -0.1], [0.1, 0.12, 0.1], hexRgb("#3a3a38"), "metal");
      break;
    case "bulb":
      addBox(m, [-0.01, 0.06, -0.01], [0.01, 0.6, 0.01], hexRgb("#1a1a1a"), "metal");
      break;
    default:
      break;
  }
  return m;
}
