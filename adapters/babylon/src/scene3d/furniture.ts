/**
 * An interior's furniture (session 13c): each kind of the protocol's `INTERIOR_FURNITURE` is a
 * small builder of boxes, cylinders and balls, the way a set dresser works, in the piece's own
 * space (its origin on the floor at its centre, or for a wall piece on the wall's face; +z is its
 * front, y is up, metres). Packages only name a kind, a place, a turn and a tint: the shapes are
 * the adapter's. A floor's pieces are joined into one lit mesh and one glowing mesh.
 */
import type { InteriorFurnitureKind, InteriorScene } from "./lib.ts";
import {
  type MeshData,
  addFacet,
  appendMesh,
  emptyMesh,
  eulerMatrix,
  transformMesh,
} from "./mesh-data.ts";
import { kindId } from "./texture-paint.ts";
import type { SurfaceKind } from "./lib.ts";
import { type RGB, type V3, hexRgb } from "./vec.ts";

type Piece = InteriorScene["furniture"] extends readonly (infer T)[] | undefined ? T : never;

/** Colours (rgb 0 to 1) the builders share. */
const C = {
  woodD: [0.2, 0.12, 0.07],
  wood: [0.36, 0.23, 0.13],
  woodL: [0.55, 0.4, 0.26],
  oak: [0.46, 0.33, 0.2],
  brass: [0.7, 0.52, 0.22],
  iron: [0.18, 0.18, 0.19],
  steel: [0.45, 0.47, 0.5],
  paint: [0.34, 0.38, 0.33],
  cream: [0.82, 0.76, 0.62],
  paper: [0.86, 0.82, 0.7],
  marble: [0.84, 0.82, 0.78],
  plaster: [0.72, 0.69, 0.62],
  sheet: [0.78, 0.76, 0.7],
  leather: [0.3, 0.13, 0.09],
  velvet: [0.36, 0.07, 0.1],
  green: [0.16, 0.26, 0.17],
  black: [0.04, 0.04, 0.045],
  card: [0.55, 0.42, 0.26],
  glass: [0.55, 0.65, 0.68],
  leaf: [0.14, 0.24, 0.1],
  pot: [0.45, 0.22, 0.13],
  rope: [0.5, 0.08, 0.08],
  canvas: [0.16, 0.13, 0.1],
} satisfies Record<string, RGB>;

const BOOKS: RGB[] = [
  [0.4, 0.08, 0.07],
  [0.1, 0.18, 0.3],
  [0.14, 0.26, 0.15],
  [0.45, 0.33, 0.14],
  [0.22, 0.12, 0.2],
  [0.5, 0.45, 0.35],
  [0.12, 0.1, 0.08],
];

/** A seeded random number (0 to 1), so a piece looks the same each time it is built. */
function seeded(seed: number): () => number {
  let s = (Math.floor(Math.abs(seed) * 9973) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** The builder a piece draws with: primitives in the piece's own space. */
export class Shapes {
  readonly lit = emptyMesh();
  readonly glow = emptyMesh();
  /** Glass panes: drawn see-through, as the cases' glass is. */
  readonly glass = emptyMesh();
  constructor(readonly rnd: () => number) {}

  /** A box centred at (x, y, z), w by h by d, turned by (rx, ry, rz) degrees about its centre. */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: RGB,
    kind: SurfaceKind = "painted",
    ry = 0,
    rx = 0,
    rz = 0,
  ): this {
    const into = kind === "glass" ? this.glass : this.lit;
    appendTurned(into, boxMesh(w, h, d, color, kindId(kind)), [x, y, z], rx, ry, rz);
    return this;
  }

  /** A glowing box (a lit screen, a pilot lamp): unshaded, it blooms. */
  glowBox(x: number, y: number, z: number, w: number, h: number, d: number, color: RGB): this {
    appendTurned(this.glow, boxMesh(w, h, d, color, 0), [x, y, z], 0, 0, 0);
    return this;
  }

  /** A cylinder centred at (x, y, z) along `axis`, of radius r and length h. */
  cyl(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: RGB,
    kind: SurfaceKind = "metal",
    seg = 10,
    axis: "x" | "y" | "z" = "y",
    r2 = r,
  ): this {
    const m = cylMesh(r, r2, h, seg, color, kindId(kind));
    const [rx, rz] = axis === "x" ? [0, 90] : axis === "z" ? [90, 0] : [0, 0];
    appendTurned(this.lit, m, [x, y, z], rx, 0, rz);
    return this;
  }

  /** A low ball (a head, a knob, a finial) of radii rx, ry, rz. */
  ball(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color: RGB,
    kind: SurfaceKind = "plaster",
  ): this {
    appendTurned(this.lit, ballMesh(rx, ry, rz, color, kindId(kind)), [x, y, z], 0, 0, 0);
    return this;
  }
}

function appendTurned(
  dst: MeshData,
  m: MeshData,
  at: V3,
  rx: number,
  ry: number,
  rz: number,
): void {
  transformMesh(m, rx || ry || rz ? eulerMatrix(rx, ry, rz) : null, at);
  appendMesh(dst, m);
}

function boxMesh(w: number, h: number, d: number, color: RGB, kind: number): MeshData {
  const m = emptyMesh();
  m.kind = kind;
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const faces: [V3[], V3][] = [
    [
      [
        [-x, y, -z],
        [-x, y, z],
        [x, y, z],
        [x, y, -z],
      ],
      [0, 1, 0],
    ],
    [
      [
        [-x, -y, -z],
        [x, -y, -z],
        [x, -y, z],
        [-x, -y, z],
      ],
      [0, -1, 0],
    ],
    [
      [
        [-x, -y, z],
        [x, -y, z],
        [x, y, z],
        [-x, y, z],
      ],
      [0, 0, 1],
    ],
    [
      [
        [-x, -y, -z],
        [-x, y, -z],
        [x, y, -z],
        [x, -y, -z],
      ],
      [0, 0, -1],
    ],
    [
      [
        [x, -y, -z],
        [x, y, -z],
        [x, y, z],
        [x, -y, z],
      ],
      [1, 0, 0],
    ],
    [
      [
        [-x, -y, -z],
        [-x, -y, z],
        [-x, y, z],
        [-x, y, -z],
      ],
      [-1, 0, 0],
    ],
  ];
  for (const [pts, n] of faces) addFacet(m, pts, color, n);
  return m;
}

function cylMesh(
  r: number,
  r2: number,
  h: number,
  seg: number,
  color: RGB,
  kind: number,
): MeshData {
  const m = emptyMesh();
  m.kind = kind;
  const y0 = -h / 2;
  const y1 = h / 2;
  const ring = (rad: number, y: number): V3[] =>
    Array.from({ length: seg }, (_, i): V3 => {
      const a = (i / seg) * Math.PI * 2;
      return [Math.cos(a) * rad, y, Math.sin(a) * rad];
    });
  const bot = ring(r, y0);
  const top = ring(r2, y1);
  addFacet(m, top, color, [0, 1, 0]);
  addFacet(m, bot, color, [0, -1, 0]);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    const mid = ((i + 0.5) / seg) * Math.PI * 2;
    addFacet(m, [bot[i]!, bot[j]!, top[j]!, top[i]!], color, [Math.cos(mid), 0, Math.sin(mid)]);
  }
  return m;
}

function ballMesh(rx: number, ry: number, rz: number, color: RGB, kind: number): MeshData {
  const m = emptyMesh();
  m.kind = kind;
  const seg = 8;
  const rings = 5;
  const at = (i: number, j: number): V3 => {
    const t = (j / rings) * Math.PI;
    const a = (i / seg) * Math.PI * 2;
    return [Math.sin(t) * Math.cos(a) * rx, Math.cos(t) * ry, Math.sin(t) * Math.sin(a) * rz];
  };
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < seg; i++) {
      const p = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const c = p.reduce<V3>(
        (s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4, s[2] + q[2] / 4],
        [0, 0, 0],
      );
      addFacet(
        m,
        j === 0 ? [p[0]!, p[2]!, p[3]!] : j === rings - 1 ? [p[0]!, p[1]!, p[2]!] : p,
        color,
        c,
      );
    }
  return m;
}

type Build = (s: Shapes, tint: RGB | null) => void;

/** Books along a shelf, from x0 to x1 at height y, set back to z. */
function books(s: Shapes, x0: number, x1: number, y: number, z: number, depth: number): void {
  let x = x0;
  while (x < x1 - 0.05) {
    const w = 0.03 + s.rnd() * 0.05;
    if (s.rnd() < 0.12) {
      x += w * 2;
      continue;
    }
    const h = 0.2 + s.rnd() * 0.12;
    const lean = s.rnd() < 0.08 ? 12 : 0;
    s.box(
      x + w / 2,
      y + h / 2,
      z,
      w,
      h,
      depth,
      BOOKS[Math.floor(s.rnd() * BOOKS.length)]!,
      "leather",
      0,
      0,
      lean,
    );
    x += w + 0.004;
  }
}

/** Boxes and odds on a shelf. */
function stuff(s: Shapes, x0: number, x1: number, y: number, z: number, depth: number): void {
  let x = x0;
  while (x < x1 - 0.1) {
    const w = 0.15 + s.rnd() * 0.25;
    if (s.rnd() < 0.25) {
      x += w;
      continue;
    }
    const h = 0.1 + s.rnd() * 0.22;
    const c = [C.card, C.paper, C.iron, C.woodL][Math.floor(s.rnd() * 4)]!;
    s.box(
      x + w / 2,
      y + h / 2,
      z,
      w * 0.9,
      h,
      depth * (0.6 + s.rnd() * 0.3),
      c,
      c === C.iron ? "metal" : "painted",
      (s.rnd() - 0.5) * 14,
    );
    x += w;
  }
}

const legs = (
  s: Shapes,
  w: number,
  d: number,
  h: number,
  t: number,
  c: RGB,
  kind: SurfaceKind = "wood",
): void => {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      s.box((sx * (w - t)) / 2, h / 2, (sz * (d - t)) / 2, t, h, t, c, kind);
};

/** Every kind's builder. Wall pieces stand on the wall's face and reach out along +z. */
export const FURNITURE: Readonly<Record<InteriorFurnitureKind, Build>> = {
  plinth: (s, t) => {
    s.box(0, 0.05, 0, 0.8, 0.1, 0.8, C.marble, "marble").box(
      0,
      0.55,
      0,
      0.62,
      0.9,
      0.62,
      t ?? C.marble,
      "marble",
    );
    s.box(0, 1.03, 0, 0.74, 0.06, 0.74, C.marble, "marble");
  },
  bust: (s, t) => {
    FURNITURE.plinth(s, null);
    const c = t ?? C.plaster;
    s.box(0, 1.2, 0, 0.42, 0.28, 0.24, c, "plaster").cyl(0, 1.38, 0, 0.07, 0.12, c, "plaster", 8);
    s.ball(0, 1.53, 0.01, 0.12, 0.16, 0.14, c, "plaster");
  },
  statue: (s, t) => {
    const c = t ?? C.marble;
    s.box(0, 0.3, 0, 0.9, 0.6, 0.9, C.marble, "marble");
    s.cyl(0, 0.95, 0, 0.18, 0.7, c, "marble", 10, "y", 0.22).box(
      0,
      1.55,
      0,
      0.5,
      0.55,
      0.28,
      c,
      "marble",
    );
    s.box(-0.32, 1.45, 0.06, 0.12, 0.55, 0.12, c, "marble", 0, -20, 12).box(
      0.32,
      1.62,
      0.1,
      0.12,
      0.5,
      0.12,
      c,
      "marble",
      0,
      -60,
      -10,
    );
    s.ball(0, 1.98, 0, 0.13, 0.16, 0.14, c, "marble");
  },
  mannequin: (s, t) => {
    s.cyl(0, 0.03, 0, 0.25, 0.06, C.woodD, "wood", 10).cyl(
      0,
      0.6,
      0,
      0.025,
      1.1,
      C.brass,
      "metal",
      6,
    );
    const c = t ?? C.cream;
    s.cyl(0, 1.32, 0, 0.17, 0.5, c, "plaster", 10, "y", 0.21).box(
      0,
      1.62,
      0,
      0.44,
      0.12,
      0.22,
      c,
      "plaster",
    );
    s.cyl(0, 1.73, 0, 0.05, 0.12, c, "plaster", 8);
  },
  portrait: (s, t) => {
    s.box(0, 1.75, 0.04, 1.0, 1.3, 0.07, C.brass, "metal").box(
      0,
      1.75,
      0.08,
      0.84,
      1.14,
      0.02,
      t ?? C.canvas,
      "painted",
    );
    s.ball(0, 1.85, 0.09, 0.16, 0.22, 0.02, [0.42, 0.33, 0.26], "painted").box(
      0,
      1.45,
      0.09,
      0.5,
      0.5,
      0.02,
      [0.1, 0.09, 0.08],
      "painted",
    );
    s.box(0, 1.03, 0.04, 0.24, 0.06, 0.02, C.brass, "metal");
  },
  landscape: (s, t) => {
    s.box(0, 1.7, 0.04, 1.6, 0.95, 0.07, C.woodD, "wood").box(
      0,
      1.7,
      0.08,
      1.44,
      0.8,
      0.02,
      t ?? [0.22, 0.26, 0.2],
      "painted",
    );
    s.box(0, 1.55, 0.09, 1.44, 0.3, 0.01, [0.14, 0.16, 0.12], "painted");
  },
  mirror: (s) => {
    s.box(0, 1.6, 0.04, 0.8, 1.4, 0.07, C.brass, "metal").box(
      0,
      1.6,
      0.08,
      0.66,
      1.24,
      0.02,
      C.glass,
      "glass",
    );
  },
  plaque: (s, t) => {
    s.box(0, 1.45, 0.02, 0.4, 0.26, 0.03, t ?? C.brass, "metal").box(
      0,
      1.45,
      0.035,
      0.32,
      0.03,
      0.005,
      C.black,
    );
    s.box(0, 1.39, 0.035, 0.26, 0.02, 0.005, C.black);
  },
  "notice-board": (s) => {
    s.box(0, 1.5, 0.03, 1.3, 0.9, 0.05, C.woodD, "wood").box(
      0,
      1.5,
      0.06,
      1.2,
      0.8,
      0.01,
      C.card,
      "fabric",
    );
    for (let i = 0; i < 6; i++)
      s.box(
        -0.45 + (i % 3) * 0.42 + (s.rnd() - 0.5) * 0.1,
        1.68 - Math.floor(i / 3) * 0.38,
        0.07,
        0.24,
        0.3,
        0.005,
        C.paper,
        "painted",
        0,
        0,
        (s.rnd() - 0.5) * 12,
      );
  },
  "wall-clock": (s) => {
    s.cyl(0, 2.1, 0.04, 0.26, 0.08, C.woodD, "wood", 16, "z").cyl(
      0,
      2.1,
      0.085,
      0.22,
      0.01,
      C.cream,
      "painted",
      16,
      "z",
    );
    s.box(0, 2.15, 0.095, 0.02, 0.12, 0.005, C.black).box(
      0.04,
      2.1,
      0.095,
      0.1,
      0.015,
      0.005,
      C.black,
    );
  },
  "grandfather-clock": (s) => {
    s.box(0, 0.2, 0, 0.56, 0.4, 0.4, C.woodD, "wood").box(
      0,
      1.05,
      0,
      0.44,
      1.3,
      0.32,
      C.wood,
      "wood",
    );
    s.box(0, 1.95, 0, 0.56, 0.5, 0.38, C.woodD, "wood").cyl(
      0,
      1.95,
      0.19,
      0.17,
      0.02,
      C.cream,
      "painted",
      16,
      "z",
    );
    s.box(0, 1.0, 0.165, 0.2, 0.7, 0.01, [0.06, 0.05, 0.04]).cyl(
      0,
      0.85,
      0.17,
      0.07,
      0.01,
      C.brass,
      "metal",
      10,
      "z",
    );
    s.box(0, 2.27, 0, 0.6, 0.08, 0.42, C.woodD, "wood");
  },
  bench: (s, t) => {
    s.box(0, 0.45, 0, 1.8, 0.07, 0.45, t ?? C.oak, "wood");
    for (const x of [-0.8, 0.8]) s.box(x, 0.22, 0, 0.08, 0.44, 0.4, C.woodD, "wood");
    s.box(0, 0.2, 0, 1.6, 0.05, 0.06, C.woodD, "wood");
  },
  chair: (s, t) => {
    legs(s, 0.46, 0.46, 0.45, 0.04, C.woodD);
    s.box(0, 0.47, 0, 0.48, 0.05, 0.48, t ?? C.leather, "leather").box(
      0,
      0.85,
      -0.22,
      0.46,
      0.7,
      0.04,
      C.woodD,
      "wood",
    );
  },
  armchair: (s, t) => {
    const c = t ?? C.velvet;
    s.box(0, 0.25, 0, 0.85, 0.36, 0.8, c, "fabric").box(
      0,
      0.47,
      0.04,
      0.66,
      0.1,
      0.66,
      c,
      "fabric",
    );
    s.box(0, 0.8, -0.33, 0.85, 0.8, 0.16, c, "fabric", 0, -8);
    for (const x of [-0.37, 0.37]) s.box(x, 0.55, 0, 0.12, 0.3, 0.8, c, "fabric");
  },
  sofa: (s, t) => {
    const c = t ?? C.green;
    s.box(0, 0.25, 0, 1.9, 0.36, 0.8, c, "leather").box(
      0,
      0.47,
      0.04,
      1.7,
      0.1,
      0.66,
      c,
      "leather",
    );
    s.box(0, 0.75, -0.33, 1.9, 0.6, 0.16, c, "leather", 0, -8);
    for (const x of [-0.9, 0.9]) s.box(x, 0.55, 0, 0.12, 0.3, 0.8, c, "leather");
  },
  table: (s, t) => {
    legs(s, 1.2, 0.7, 0.72, 0.06, C.woodD);
    s.box(0, 0.75, 0, 1.3, 0.05, 0.8, t ?? C.wood, "wood");
  },
  desk: (s, t) => {
    const c = t ?? C.wood;
    s.box(0, 0.76, 0, 1.6, 0.05, 0.8, c, "wood");
    for (const x of [-0.6, 0.6]) {
      s.box(x, 0.37, 0, 0.4, 0.74, 0.76, C.woodD, "wood");
      for (let i = 0; i < 3; i++)
        s.box(x, 0.15 + i * 0.22, 0.385, 0.32, 0.17, 0.01, c, "wood").box(
          x,
          0.18 + i * 0.22,
          0.395,
          0.08,
          0.02,
          0.02,
          C.brass,
          "metal",
        );
    }
    s.box(0, 0.8, 0.1, 0.4, 0.03, 0.3, C.paper).box(
      0.45,
      0.82,
      -0.1,
      0.25,
      0.06,
      0.18,
      C.leather,
      "leather",
    );
  },
  "lodge-desk": (s) => {
    // the night porter's desk: a long counter, three camera monitors, a phone, the log
    s.box(0, 0.76, 0, 2.6, 0.06, 0.8, C.wood, "wood").box(
      0,
      0.38,
      -0.3,
      2.6,
      0.76,
      0.12,
      C.woodD,
      "wood",
    );
    for (const x of [-1.2, 1.2]) s.box(x, 0.38, 0, 0.12, 0.76, 0.76, C.woodD, "wood");
    for (const [x, yaw] of [
      [-0.75, 12],
      [0, 0],
      [0.75, -12],
    ] as const) {
      s.box(x, 1.03, -0.12, 0.56, 0.46, 0.46, [0.16, 0.15, 0.13], "painted", yaw);
      s.glowBox(
        x + Math.sin((yaw * Math.PI) / 180) * 0.24,
        1.05,
        0.12,
        0.44,
        0.34,
        0.01,
        [0.32, 0.42, 0.36],
      );
    }
    s.box(-1.0, 0.81, 0.22, 0.24, 0.06, 0.18, C.black).box(
      -1.0,
      0.86,
      0.22,
      0.2,
      0.04,
      0.05,
      C.black,
    );
    s.box(0.9, 0.8, 0.22, 0.34, 0.03, 0.24, C.velvet, "leather").box(
      0.9,
      0.82,
      0.22,
      0.3,
      0.01,
      0.2,
      C.paper,
    );
    // the lamp is the building's own fixture (it lights), placed on the desk by the package
  },
  crt: (s) => {
    s.box(0, 0.25, -0.1, 0.5, 0.42, 0.45, [0.16, 0.15, 0.13], "painted").glowBox(
      0,
      0.27,
      0.13,
      0.4,
      0.31,
      0.01,
      [0.3, 0.42, 0.34],
    );
  },
  telephone: (s) => {
    s.box(0, 0.05, 0, 0.22, 0.08, 0.18, C.black)
      .box(0, 0.12, 0, 0.24, 0.04, 0.06, C.black)
      .cyl(0, 0.1, 0.06, 0.05, 0.01, C.cream, "painted", 10, "x");
  },
  bureau: (s) => {
    s.box(0, 0.5, 0, 1.1, 1.0, 0.55, C.wood, "wood").box(
      0,
      1.05,
      -0.05,
      1.1,
      0.12,
      0.45,
      C.woodD,
      "wood",
      0,
      30,
    );
    s.box(0, 1.45, -0.16, 1.1, 0.7, 0.26, C.wood, "wood");
    for (let i = 0; i < 3; i++)
      s.box(0, 0.2 + i * 0.25, 0.28, 0.95, 0.2, 0.01, C.woodD, "wood").box(
        0,
        0.22 + i * 0.25,
        0.29,
        0.1,
        0.02,
        0.02,
        C.brass,
        "metal",
      );
  },
  "filing-cabinet": (s, t) => {
    const c = t ?? C.paint;
    s.box(0, 0.66, 0, 0.5, 1.32, 0.62, c, "metal");
    for (let i = 0; i < 4; i++)
      s.box(0, 0.18 + i * 0.32, 0.315, 0.44, 0.28, 0.01, c, "metal").box(
        0,
        0.26 + i * 0.32,
        0.325,
        0.12,
        0.02,
        0.02,
        C.steel,
        "metal",
      );
  },
  locker: (s, t) => {
    const c = t ?? [0.3, 0.36, 0.38];
    s.box(0, 0.95, 0, 0.9, 1.9, 0.5, c, "metal");
    for (const x of [-0.22, 0.22]) {
      s.box(x, 0.95, 0.255, 0.42, 1.8, 0.01, c, "metal").box(
        x + 0.15,
        1.0,
        0.27,
        0.03,
        0.14,
        0.02,
        C.steel,
        "metal",
      );
      for (let i = 0; i < 4; i++) s.box(x, 1.65 + i * 0.05, 0.262, 0.25, 0.015, 0.005, C.black);
    }
  },
  bookcase: (s, t) => {
    const c = t ?? C.woodD;
    s.box(0, 1.1, -0.15, 1.3, 2.2, 0.04, c, "wood");
    for (const x of [-0.63, 0.63]) s.box(x, 1.1, 0, 0.04, 2.2, 0.34, c, "wood");
    for (let i = 0; i < 5; i++) {
      const y = 0.08 + i * 0.5;
      s.box(0, y, 0, 1.26, 0.03, 0.34, c, "wood");
      if (i < 4) books(s, -0.6, 0.6, y + 0.015, -0.02, 0.24);
    }
    s.box(0, 2.22, 0.01, 1.36, 0.06, 0.38, c, "wood");
  },
  shelves: (s) => {
    for (const x of [-0.58, 0.58])
      for (const z of [-0.22, 0.22]) s.box(x, 1.0, z, 0.04, 2.0, 0.04, C.iron, "metal");
    for (let i = 0; i < 4; i++) {
      const y = 0.12 + i * 0.6;
      s.box(0, y, 0, 1.2, 0.03, 0.48, C.steel, "metal");
      if (i < 3) stuff(s, -0.56, 0.56, y + 0.015, 0, 0.44);
    }
  },
  "archive-boxes": (s) => {
    for (let i = 0; i < 6; i++) {
      const x = -0.5 + (i % 3) * 0.36 + (s.rnd() - 0.5) * 0.05;
      const y = 0.16 + Math.floor(i / 3) * 0.32;
      if (i >= 3 && s.rnd() < 0.3) continue;
      s.box(x, y, (s.rnd() - 0.5) * 0.08, 0.34, 0.3, 0.42, C.card, "painted", (s.rnd() - 0.5) * 8);
      s.box(x, y + 0.02, 0.215, 0.12, 0.07, 0.005, C.paper);
    }
  },
  crate: (s, t) => {
    const c = t ?? C.woodL;
    s.box(0, 0.4, 0, 0.8, 0.8, 0.8, c, "wood");
    for (const y of [0.1, 0.7]) s.box(0, y, 0, 0.82, 0.08, 0.82, C.wood, "wood");
    s.box(0, 0.4, 0.41, 0.08, 0.8, 0.01, C.wood, "wood", 0, 0, 45);
  },
  crates: (s, t) => {
    FURNITURE.crate(s, t);
    const r = s.rnd();
    s.box(0.95, 0.3, 0.05, 0.6, 0.6, 0.6, C.woodL, "wood", 8 + r * 10);
    if (r > 0.3) s.box(0.05, 1.08, -0.02, 0.6, 0.55, 0.6, C.woodL, "wood", -10 + r * 20);
  },
  "dust-sheet": (s, t) => {
    // something under a sheet: soft lumps, a skirt to the floor
    const c = t ?? C.sheet;
    s.box(0, 0.5, 0, 1.2, 1.0, 0.7, c, "fabric").box(
      0.15,
      1.12,
      -0.05,
      0.8,
      0.3,
      0.55,
      c,
      "fabric",
      6,
      0,
      8,
    );
    s.box(-0.3, 1.32, 0, 0.45, 0.25, 0.4, c, "fabric", -12, 4, -10);
    s.box(0, 0.05, 0, 1.4, 0.1, 0.9, c, "fabric", 3);
  },
  "sheeted-figure": (s, t) => {
    const c = t ?? C.sheet;
    s.cyl(0, 0.75, 0, 0.4, 1.5, c, "fabric", 9, "y", 0.24).ball(
      0,
      1.62,
      0,
      0.2,
      0.24,
      0.2,
      c,
      "fabric",
    );
    s.box(0.25, 1.25, 0.05, 0.18, 0.3, 0.2, c, "fabric", 0, 0, -20);
  },
  barrier: (s) => {
    for (const x of [-0.9, 0.9]) {
      s.cyl(x, 0.02, 0, 0.16, 0.04, C.brass, "metal", 10).cyl(
        x,
        0.48,
        0,
        0.03,
        0.92,
        C.brass,
        "metal",
        8,
      );
      s.ball(x, 0.97, 0, 0.05, 0.05, 0.05, C.brass, "metal");
    }
    for (let i = 0; i < 6; i++) {
      const x = -0.75 + i * 0.3;
      const sag = Math.sin(((i + 0.5) / 6) * Math.PI) * 0.12;
      s.box(x, 0.88 - sag, 0, 0.3, 0.04, 0.04, C.rope, "fabric", 0, 0, (i < 3 ? -1 : 1) * 12);
    }
  },
  "sign-stand": (s, t) => {
    s.cyl(0, 0.02, 0, 0.2, 0.04, C.iron, "metal", 10).cyl(
      0,
      0.6,
      0,
      0.025,
      1.2,
      C.brass,
      "metal",
      6,
    );
    s.box(0, 1.3, 0, 0.5, 0.36, 0.03, t ?? C.woodD, "wood", 0, -15).box(
      0,
      1.3,
      0.02,
      0.42,
      0.28,
      0.005,
      C.cream,
      "painted",
      0,
      -15,
    );
  },
  "coat-stand": (s) => {
    s.cyl(0, 0.9, 0, 0.03, 1.8, C.woodD, "wood", 6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * 360;
      s.box(
        Math.sin((a * Math.PI) / 180) * 0.2,
        0.08,
        Math.cos((a * Math.PI) / 180) * 0.2,
        0.04,
        0.04,
        0.4,
        C.woodD,
        "wood",
        a,
        0,
        0,
      );
      s.box(
        Math.sin((a * Math.PI) / 180) * 0.1,
        1.72,
        Math.cos((a * Math.PI) / 180) * 0.1,
        0.03,
        0.03,
        0.22,
        C.woodD,
        "wood",
        a,
        -30,
        0,
      );
    }
    s.box(0.12, 1.2, 0.05, 0.38, 0.8, 0.16, [0.12, 0.11, 0.12], "fabric", 20);
  },
  radiator: (s) => {
    for (let i = 0; i < 10; i++)
      s.box(-0.45 + i * 0.1, 0.42, 0.1, 0.06, 0.64, 0.16, C.iron, "metal");
    s.box(0, 0.12, 0.1, 1.0, 0.04, 0.05, C.iron, "metal").cyl(
      0.55,
      0.15,
      0.1,
      0.03,
      0.18,
      C.brass,
      "metal",
      6,
    );
  },
  pipes: (s) => {
    for (const x of [-0.3, 0, 0.3]) {
      s.cyl(x, 1.6, 0.12, 0.05, 3.2, C.iron, "rust", 8);
      for (const y of [0.6, 1.6, 2.6]) s.cyl(x, y, 0.12, 0.07, 0.08, C.iron, "metal", 8);
    }
    s.cyl(0, 2.9, 0.12, 0.05, 0.9, C.iron, "rust", 8, "x");
  },
  "fuse-box": (s) => {
    s.box(0, 1.4, 0.1, 0.7, 0.9, 0.2, C.paint, "metal").box(
      0,
      1.4,
      0.205,
      0.62,
      0.82,
      0.01,
      [0.24, 0.27, 0.24],
      "metal",
    );
    for (let i = 0; i < 5; i++)
      s.box(-0.24 + i * 0.12, 1.5, 0.22, 0.06, 0.16, 0.04, C.black).box(
        -0.24 + i * 0.12,
        1.25,
        0.22,
        0.08,
        0.05,
        0.03,
        C.cream,
        "painted",
      );
    s.glowBox(0.24, 1.75, 0.215, 0.04, 0.04, 0.01, [1, 0.15, 0.08]);
    s.cyl(0, 2.4, 0.08, 0.04, 1.1, C.iron, "metal", 6);
  },
  "breaker-panel": (s) => {
    s.box(0, 1.35, 0.12, 1.0, 1.3, 0.24, C.paint, "metal");
    for (let i = 0; i < 3; i++) {
      s.box(-0.3 + i * 0.3, 1.45, 0.27, 0.12, 0.3, 0.06, C.black).box(
        -0.3 + i * 0.3,
        1.58,
        0.33,
        0.04,
        0.2,
        0.04,
        C.rope,
        "painted",
        0,
        30,
      );
    }
    s.box(0, 1.05, 0.245, 0.7, 0.18, 0.01, C.cream, "painted").glowBox(
      0.4,
      1.9,
      0.245,
      0.05,
      0.05,
      0.01,
      [1, 0.6, 0.1],
    );
  },
  keypad: (s) => {
    s.box(0, 1.35, 0.03, 0.2, 0.28, 0.06, C.iron, "metal").glowBox(
      0,
      1.44,
      0.065,
      0.14,
      0.05,
      0.005,
      [0.3, 1, 0.5],
    );
    for (let i = 0; i < 9; i++)
      s.box(
        -0.05 + (i % 3) * 0.05,
        1.36 - Math.floor(i / 3) * 0.05,
        0.065,
        0.035,
        0.035,
        0.01,
        C.steel,
        "metal",
      );
  },
  "glass-cabinet": (s) => {
    s.box(0, 0.4, 0, 1.0, 0.8, 0.45, C.woodD, "wood")
      .box(0, 1.3, 0, 1.0, 1.0, 0.45, C.glass, "glass")
      .box(0, 1.83, 0, 1.06, 0.06, 0.5, C.woodD, "wood");
    stuff(s, -0.45, 0.45, 0.82, 0, 0.3);
  },
  vitrine: (s, t) => {
    legs(s, 1.1, 0.6, 0.8, 0.05, C.woodD);
    s.box(0, 0.82, 0, 1.1, 0.04, 0.6, C.woodD, "wood").box(
      0,
      0.94,
      0,
      1.06,
      0.2,
      0.56,
      C.glass,
      "glass",
    );
    s.box(-0.2, 0.86, 0, 0.3, 0.04, 0.2, t ?? C.velvet, "fabric").box(
      0.25,
      0.87,
      0.05,
      0.2,
      0.06,
      0.14,
      C.brass,
      "metal",
    );
  },
  candelabra: (s) => {
    s.cyl(0, 0.03, 0, 0.18, 0.06, C.brass, "metal", 10).cyl(
      0,
      0.75,
      0,
      0.025,
      1.4,
      C.brass,
      "metal",
      6,
    );
    s.box(0, 1.42, 0, 0.6, 0.03, 0.03, C.brass, "metal");
    for (const x of [-0.28, 0, 0.28]) s.cyl(x, 1.52, 0, 0.025, 0.16, C.cream, "painted", 6);
  },
  rug: (s, t) => {
    s.box(0, 0.01, 0, 2.4, 0.02, 1.6, t ?? C.velvet, "carpet").box(
      0,
      0.012,
      0,
      2.0,
      0.02,
      1.2,
      [0.3, 0.2, 0.12],
      "carpet",
    );
  },
  palm: (s) => {
    s.cyl(0, 0.25, 0, 0.22, 0.5, C.pot, "painted", 10, "y", 0.28).cyl(
      0,
      0.85,
      0,
      0.03,
      0.8,
      C.wood,
      "bark",
      6,
    );
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 360 + s.rnd() * 20;
      s.box(
        Math.sin((a * Math.PI) / 180) * 0.3,
        1.25,
        Math.cos((a * Math.PI) / 180) * 0.3,
        0.16,
        0.02,
        0.7,
        C.leaf,
        "grass",
        a,
        30 + s.rnd() * 25,
        0,
      );
    }
  },
  fireplace: (s) => {
    s.box(0, 0.6, 0.2, 1.8, 1.2, 0.4, C.marble, "marble").box(
      0,
      0.45,
      0.41,
      0.9,
      0.8,
      0.02,
      C.black,
    );
    s.box(0, 1.24, 0.25, 2.0, 0.08, 0.5, C.marble, "marble").box(
      0,
      0.05,
      0.5,
      2.0,
      0.1,
      0.4,
      C.marble,
      "marble",
    );
    for (const x of [-0.7, 0.7]) s.cyl(x, 1.38, 0.3, 0.05, 0.2, C.brass, "metal", 8);
  },
  piano: (s) => {
    s.box(0, 0.7, 0, 1.5, 1.3, 0.6, C.black, "wood").box(
      0,
      0.75,
      0.38,
      1.4,
      0.06,
      0.25,
      C.black,
      "wood",
    );
    s.box(0, 0.79, 0.4, 1.3, 0.02, 0.18, C.cream, "painted");
    for (let i = 0; i < 26; i++)
      if (i % 7 !== 2 && i % 7 !== 6) s.box(-0.6 + i * 0.05, 0.81, 0.36, 0.025, 0.02, 0.1, C.black);
  },
  counter: (s, t) => {
    s.box(0, 0.5, 0, 2.2, 1.0, 0.6, t ?? C.woodD, "panelling").box(
      0,
      1.03,
      0.02,
      2.3,
      0.06,
      0.7,
      C.wood,
      "wood",
    );
    s.box(-0.6, 1.1, 0, 0.3, 0.08, 0.2, C.brass, "metal").box(
      0.5,
      1.07,
      0.1,
      0.4,
      0.02,
      0.3,
      C.paper,
    );
  },
  trolley: (s) => {
    for (const y of [0.3, 0.8]) s.box(0, y, 0, 0.9, 0.03, 0.5, C.steel, "metal");
    legs(s, 0.9, 0.5, 0.82, 0.03, C.steel, "metal");
    for (const x of [-0.4, 0.4])
      for (const z of [-0.22, 0.22]) s.cyl(x, 0.05, z, 0.05, 0.03, C.black, "metal", 8, "x");
    stuff(s, -0.4, 0.4, 0.82, 0, 0.4);
  },
  ladder: (s) => {
    for (const x of [-0.22, 0.22]) s.box(x, 1.2, 0.3, 0.05, 2.5, 0.06, C.woodL, "wood", 0, -14);
    for (let i = 0; i < 7; i++)
      s.box(0, 0.25 + i * 0.32, 0.36 - i * 0.08, 0.44, 0.04, 0.05, C.woodL, "wood", 0, -14);
  },
  bucket: (s) => {
    s.cyl(0, 0.15, 0, 0.15, 0.3, C.steel, "metal", 10, "y", 0.18).cyl(
      0.12,
      0.75,
      -0.05,
      0.02,
      1.3,
      C.woodL,
      "wood",
      6,
    );
    s.box(0.12, 0.08, -0.05, 0.25, 0.1, 0.2, C.sheet, "fabric");
  },
  curtains: (s, t) => {
    const c = t ?? C.velvet;
    s.box(0, 3.0, 0.12, 2.4, 0.06, 0.06, C.brass, "metal");
    for (let i = 0; i < 8; i++) {
      const x = -1.05 + i * 0.3;
      s.box(x, 1.5, 0.1 + (i % 2) * 0.05, 0.32, 3.0, 0.06, c, "fabric", (i % 2 ? 1 : -1) * 10);
    }
  },
  easel: (s, t) => {
    s.box(-0.25, 0.85, 0, 0.04, 1.7, 0.04, C.woodL, "wood", 0, -10, 8).box(
      0.25,
      0.85,
      0,
      0.04,
      1.7,
      0.04,
      C.woodL,
      "wood",
      0,
      -10,
      -8,
    );
    s.box(0, 0.8, -0.3, 0.04, 1.6, 0.04, C.woodL, "wood", 0, 20);
    s.box(0, 1.25, 0.1, 0.8, 0.6, 0.03, C.woodD, "wood", 0, -10).box(
      0,
      1.25,
      0.12,
      0.72,
      0.52,
      0.01,
      t ?? C.canvas,
      "painted",
      0,
      -10,
    );
  },
  workbench: (s) => {
    legs(s, 1.8, 0.7, 0.88, 0.08, C.wood);
    s.box(0, 0.9, 0, 1.9, 0.06, 0.75, C.woodL, "wood").box(
      0,
      0.25,
      0,
      1.7,
      0.03,
      0.6,
      C.wood,
      "wood",
    );
    s.box(-0.5, 0.98, 0.1, 0.4, 0.12, 0.2, [0.5, 0.12, 0.08], "metal").box(
      0.4,
      0.94,
      -0.1,
      0.5,
      0.02,
      0.06,
      C.steel,
      "metal",
    );
    s.box(0, 1.6, -0.36, 1.8, 1.0, 0.03, C.card, "wood");
  },
  wardrobe: (s, t) => {
    const c = t ?? C.wood;
    s.box(0, 1.05, 0, 1.2, 2.1, 0.6, c, "wood").box(0, 2.15, 0, 1.3, 0.1, 0.66, C.woodD, "wood");
    for (const x of [-0.3, 0.3])
      s.box(x, 1.1, 0.305, 0.56, 1.8, 0.01, C.woodD, "wood").box(
        x * 0.2,
        1.1,
        0.315,
        0.03,
        0.12,
        0.02,
        C.brass,
        "metal",
      );
  },
  "wax-figure": (s, t) => {
    // a lesser figure on a low stand, behind its rope: the Hall's tableaux
    s.box(0, 0.1, 0, 0.9, 0.2, 0.9, C.woodD, "wood");
    const c = t ?? [0.15, 0.12, 0.14];
    s.cyl(0, 0.62, 0, 0.2, 0.84, c, "fabric", 9, "y", 0.24).box(
      0,
      1.2,
      0,
      0.46,
      0.4,
      0.26,
      c,
      "fabric",
    );
    s.box(-0.27, 1.05, 0.02, 0.1, 0.55, 0.12, c, "fabric", 0, -8, 6).box(
      0.27,
      1.05,
      0.02,
      0.1,
      0.55,
      0.12,
      c,
      "fabric",
      0,
      -8,
      -6,
    );
    s.cyl(0, 1.46, 0, 0.05, 0.1, [0.78, 0.68, 0.58], "plaster", 8).ball(
      0,
      1.6,
      0.01,
      0.1,
      0.13,
      0.11,
      [0.8, 0.7, 0.6],
      "plaster",
    );
  },
  "stairs-up": (s, t) => {
    // a flight rising away from you (toward -z), with a banister each side and a dark landing
    const c = t ?? C.oak;
    for (let i = 0; i < 9; i++) {
      const h = 0.18 * (i + 1);
      s.box(0, h / 2, 0.9 - i * 0.22 - 0.11, 1.7, h, 0.22, i % 2 ? c : C.woodD, "wood");
      s.box(0, h + 0.005, 0.9 - i * 0.22 - 0.11, 1.4, 0.01, 0.2, C.velvet, "carpet");
    }
    for (const x of [-0.9, 0.9]) {
      s.box(x, 1.45, 0, 0.08, 0.08, 2.1, C.woodD, "wood", 0, 40);
      s.box(x, 0.55, 0.95, 0.1, 1.1, 0.1, C.woodD, "wood");
      s.ball(x, 1.14, 0.95, 0.07, 0.07, 0.07, C.brass, "metal");
      for (let k = 0; k < 6; k++)
        s.box(x, 0.6 + k * 0.17, 0.75 - k * 0.3, 0.03, 0.8, 0.03, C.woodD, "wood");
    }
    s.box(0, 1.65, -0.95, 1.7, 0.02, 0.1, C.black);
  },
  "stairs-down": (s, t) => {
    // a stairwell: the opening is dark, the first steps show, and rails stand round three sides
    s.box(0, 0.006, 0, 1.8, 0.01, 1.8, C.black);
    const c = t ?? C.iron;
    for (let i = 0; i < 3; i++)
      s.box(
        0,
        0.012 + i * 0.002,
        0.75 - i * 0.3,
        1.6,
        0.012,
        0.26,
        [0.12 - i * 0.03, 0.1 - i * 0.03, 0.08 - i * 0.025],
        "wood",
      );
    for (const [x, z, w, d] of [
      [-0.92, 0, 0.05, 1.8],
      [0.92, 0, 0.05, 1.8],
      [0, -0.92, 1.8, 0.05],
    ] as const) {
      s.box(x, 0.95, z, w, 0.05, d, c, "metal");
      s.box(x, 0.5, z, w, 0.03, d, c, "metal");
    }
    for (const [x, z] of [
      [-0.92, -0.92],
      [0.92, -0.92],
      [-0.92, 0.9],
      [0.92, 0.9],
    ] as const)
      s.box(x, 0.5, z, 0.06, 1.0, 0.06, c, "metal");
  },
  boiler: (s) => {
    // a riveted boiler on its side, a firebox door, a gauge and a stack into the ceiling
    s.cyl(0, 0.95, 0, 0.75, 2.0, C.iron, "rust", 14, "x").box(
      0,
      0.12,
      0,
      1.9,
      0.24,
      1.2,
      C.iron,
      "metal",
    );
    for (const x of [-0.8, 0, 0.8]) s.cyl(x, 0.95, 0, 0.78, 0.06, C.steel, "metal", 14, "x");
    s.box(1.02, 0.7, 0, 0.06, 0.5, 0.5, C.black).glowBox(
      1.05,
      0.62,
      0,
      0.01,
      0.12,
      0.36,
      [1, 0.35, 0.08],
    );
    s.cyl(0.4, 1.95, 0.3, 0.12, 0.04, C.cream, "painted", 12, "z").cyl(
      -0.5,
      2.6,
      0,
      0.2,
      1.5,
      C.iron,
      "rust",
      10,
    );
  },
  generator: (s) => {
    s.box(0, 0.15, 0, 2.0, 0.3, 1.0, C.iron, "metal").box(
      -0.3,
      0.7,
      0,
      1.2,
      0.8,
      0.8,
      [0.22, 0.3, 0.24],
      "metal",
    );
    s.cyl(0.65, 0.75, 0, 0.32, 0.6, [0.22, 0.3, 0.24], "metal", 12, "x").cyl(
      0.98,
      0.75,
      0,
      0.36,
      0.06,
      C.steel,
      "metal",
      12,
      "x",
    );
    s.box(-0.3, 1.15, 0.2, 0.5, 0.1, 0.3, C.steel, "metal").cyl(
      -0.6,
      1.2,
      -0.2,
      0.15,
      0.3,
      [0.5, 0.12, 0.08],
      "metal",
      10,
    );
    s.box(0.2, 0.9, 0.41, 0.3, 0.2, 0.01, C.cream, "painted").glowBox(
      0.3,
      0.95,
      0.42,
      0.03,
      0.03,
      0.01,
      [0.2, 1, 0.3],
    );
  },
  cage: (s, t) => {
    // a wire store cage, 2 m a side, its door at the front
    const c = t ?? [0.3, 0.3, 0.28];
    for (const x of [-0.95, 0.95])
      for (const z of [-0.95, 0.95]) s.box(x, 1.1, z, 0.05, 2.2, 0.05, c, "metal");
    for (let k = 0; k < 9; k++) {
      const o = -0.85 + k * 0.21;
      s.box(o, 1.1, -0.95, 0.015, 2.2, 0.015, c, "metal").box(
        -0.95,
        1.1,
        o,
        0.015,
        2.2,
        0.015,
        c,
        "metal",
      );
      s.box(0.95, 1.1, o, 0.015, 2.2, 0.015, c, "metal").box(
        o,
        1.1,
        0.95,
        0.015,
        2.2,
        0.015,
        c,
        "metal",
      );
    }
    for (const y of [0.05, 1.1, 2.18]) {
      s.box(0, y, -0.95, 1.9, 0.04, 0.04, c, "metal").box(0, y, 0.95, 1.9, 0.04, 0.04, c, "metal");
      s.box(-0.95, y, 0, 0.04, 0.04, 1.9, c, "metal").box(0.95, y, 0, 0.04, 0.04, 1.9, c, "metal");
    }
    stuff(s, -0.8, 0.8, 0, -0.4, 0.8);
    s.box(0.5, 1.2, 0.98, 0.12, 0.16, 0.03, C.brass, "metal");
  },
  bell: (s) => {
    s.box(0, 0.05, 0, 0.6, 0.1, 0.6, C.woodD, "wood");
    for (const x of [-0.25, 0.25]) s.box(x, 0.8, 0, 0.08, 1.5, 0.08, C.woodD, "wood");
    s.box(0, 1.56, 0, 0.66, 0.1, 0.12, C.woodD, "wood").cyl(
      0,
      1.3,
      0,
      0.14,
      0.32,
      C.brass,
      "metal",
      12,
      "y",
      0.08,
    );
    s.cyl(0, 1.12, 0, 0.17, 0.04, C.brass, "metal", 12).box(
      0,
      1.0,
      0.0,
      0.02,
      0.4,
      0.02,
      C.rope,
      "fabric",
    );
  },
};

/** Every piece of a floor, joined: one lit mesh and one glowing mesh. */
export function buildFurniture(
  pieces: readonly Piece[],
  floor: number,
  level: number,
): { lit: MeshData; glow: MeshData; glass: MeshData } {
  const lit = emptyMesh();
  const glow = emptyMesh();
  const glass = emptyMesh();
  pieces.forEach((p, i) => {
    if (p.floor !== floor) return;
    const build = FURNITURE[p.kind];
    if (!build) return;
    const s = new Shapes(seeded(p.x * 31.7 + p.z * 17.3 + i));
    build(s, p.tint ? hexRgb(p.tint) : null);
    const rot = eulerMatrix(0, p.yaw, 0);
    const at: V3 = [p.x, level, p.z];
    appendMesh(lit, transformMesh(s.lit, rot, at));
    appendMesh(glow, transformMesh(s.glow, rot, at));
    appendMesh(glass, transformMesh(s.glass, rot, at));
  });
  return { lit, glow, glass };
}
