/**
 * A general game's world (session 14b): boxes, ramps and a slab of ground, into plain mesh data
 * in chunks, so far ones can be hidden and near ones cast the sun's shadow. Edges are cut a
 * little (a bevel) so they catch the light. Pure: Babylon turns the data into meshes in world.ts.
 */
import type { SceneBlock, SceneGround, SurfaceKind } from "./lib.ts";
import { type MeshData, addFacet, emptyMesh } from "./mesh-data.ts";
import { kindId } from "./texture-paint.ts";
import { type RGB, type V3, hexRgb } from "./vec.ts";

const CHUNK = 40;
const PLAIN: RGB = [0.78, 0.78, 0.76];
/** What an untinted block of a kind looks like: the surfaces are greyscale, the tint colours them. */
const KIND_TINT: Partial<Record<SurfaceKind, string>> = {
  asphalt: "#55585e",
  dirt: "#8a6a48",
  grass: "#6fae4e",
  sand: "#dcc48c",
  snow: "#eef4fa",
  rock: "#8d8f95",
  wood: "#a87b4e",
  brick: "#a8553f",
  metal: "#9aa4ad",
  water: "#4f9fc8",
  rust: "#8c5a3c",
  cobble: "#85878c",
  gravel: "#9a958b",
  bark: "#6f5440",
  mud: "#5f4a36",
  leather: "#7a4f34",
  parquet: "#b08654",
  marble: "#e6e4e0",
  carpet: "#8c3f48",
  panelling: "#7d5a3c",
};

const tintOf = (tint: string | undefined, surface: SurfaceKind | undefined): RGB => {
  const hex = tint ?? (surface ? KIND_TINT[surface] : undefined);
  return hex ? hexRgb(hex) : PLAIN;
};

/**
 * Whether a world is under a roof: blocks above head height cover at least half of its ground. The
 * sun can't reach in there, so the renderer lights it another way. A `dark` world counts as well
 * when walls fill a good part of it: a maze under a night sky is as black as a cellar.
 */
export function isRoofed(
  blocks: readonly SceneBlock[] | undefined,
  ground: SceneGround | undefined,
  dark = false,
): boolean {
  if (!blocks?.length) return false;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  let over = 0;
  let walls = 0;
  for (const b of blocks) {
    x0 = Math.min(x0, b.x - b.w / 2);
    x1 = Math.max(x1, b.x + b.w / 2);
    z0 = Math.min(z0, b.z - b.d / 2);
    z1 = Math.max(z1, b.z + b.d / 2);
    if (b.y - b.h / 2 >= 1.8) over += b.w * b.d;
    else if (b.h >= 1.8) walls += b.w * b.d;
  }
  const area = ground ? ground.w * ground.d : (x1 - x0) * (z1 - z0);
  return over >= area * 0.5 || (dark && walls >= area * 0.25);
}

export interface BlockChunk {
  readonly lit: MeshData;
  readonly glow: MeshData;
  readonly cx: number;
  readonly cz: number;
  readonly radius: number;
}

/** The eight corners' faces of a box or a ramp, each with the way it looks. */
function addBlock(m: MeshData, b: SceneBlock, color: RGB): void {
  const x0 = b.x - b.w / 2;
  const x1 = b.x + b.w / 2;
  const y0 = b.y - b.h / 2;
  const y1 = b.y + b.h / 2;
  const z0 = b.z - b.d / 2;
  const z1 = b.z + b.d / 2;
  const dark = (k: number): RGB => [color[0] * k, color[1] * k, color[2] * k];
  if (b.ramp) {
    // the top's height at each corner: low on the near side, high on the side it rises to
    const at = (x: number, z: number): number =>
      (b.ramp === "east" && x === x1) ||
      (b.ramp === "west" && x === x0) ||
      (b.ramp === "north" && z === z1) ||
      (b.ramp === "south" && z === z0)
        ? y1
        : y0;
    const top: V3[] = [
      [x0, at(x0, z0), z0],
      [x1, at(x1, z0), z0],
      [x1, at(x1, z1), z1],
      [x0, at(x0, z1), z1],
    ];
    addFacet(m, top, color, [0, 1, 0]);
    const wall = (a: V3, c: V3, out: V3): void => {
      const pts: V3[] = [
        [a[0], y0, a[2]],
        [c[0], y0, c[2]],
      ];
      if (c[1] > y0) pts.push(c);
      if (a[1] > y0) pts.push(a);
      addFacet(m, pts, dark(0.86), out);
    };
    wall(top[0]!, top[1]!, [0, 0, -1]);
    wall(top[1]!, top[2]!, [1, 0, 0]);
    wall(top[2]!, top[3]!, [0, 0, 1]);
    wall(top[3]!, top[0]!, [-1, 0, 0]);
    return;
  }
  const c = Math.min(0.06, b.w / 8, b.h / 8, b.d / 8);
  const yt = y1 - c;
  addFacet(
    m,
    [
      [x0 + c, y1, z0 + c],
      [x1 - c, y1, z0 + c],
      [x1 - c, y1, z1 - c],
      [x0 + c, y1, z1 - c],
    ],
    color,
    [0, 1, 0],
  );
  const side = (p: V3, q: V3, p2: V3, q2: V3, out: V3): void => {
    addFacet(m, [[p[0], y0, p[2]], [q[0], y0, q[2]], q, p], dark(0.9), out);
    addFacet(m, [p, q, q2, p2], dark(1.12), [out[0], 1, out[2]]);
  };
  side([x0, yt, z0], [x1, yt, z0], [x0 + c, y1, z0 + c], [x1 - c, y1, z0 + c], [0, 0, -1]);
  side([x1, yt, z0], [x1, yt, z1], [x1 - c, y1, z0 + c], [x1 - c, y1, z1 - c], [1, 0, 0]);
  side([x1, yt, z1], [x0, yt, z1], [x1 - c, y1, z1 - c], [x0 + c, y1, z1 - c], [0, 0, 1]);
  side([x0, yt, z1], [x0, yt, z0], [x0 + c, y1, z1 - c], [x0 + c, y1, z0 + c], [-1, 0, 0]);
  addFacet(
    m,
    [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y0, z1],
      [x0, y0, z1],
    ],
    dark(0.7),
    [0, -1, 0],
  );
}

/** The blocks of a level in chunks, each lit and glowing part on its own. */
export function buildBlocks(blocks: readonly SceneBlock[]): BlockChunk[] {
  const chunks = new Map<string, { lit: MeshData; glow: MeshData; list: SceneBlock[] }>();
  for (const b of blocks) {
    const key = `${Math.floor(b.x / CHUNK)},${Math.floor(b.z / CHUNK)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { lit: emptyMesh(), glow: emptyMesh(), list: [] }));
    const m = b.glow ? c.glow : c.lit;
    m.kind = !b.glow && b.surface ? kindId(b.surface) : 0;
    addBlock(m, b, tintOf(b.tint, b.surface));
    c.list.push(b);
  }
  return [...chunks.values()].map((c) => {
    const cx = c.list.reduce((a, b) => a + b.x, 0) / c.list.length;
    const cz = c.list.reduce((a, b) => a + b.z, 0) / c.list.length;
    const radius = Math.max(
      ...c.list.map((b) => Math.hypot(b.x - cx, b.z - cz) + Math.hypot(b.w, b.d) / 2),
    );
    return { lit: c.lit, glow: c.glow, cx, cz, radius };
  });
}

/** The ground slab: its top at y 0, one colour or a grid of cells, with sides a metre deep. */
export function buildGround(g: SceneGround): MeshData {
  const m = emptyMesh();
  const x0 = -g.w / 2;
  const z1 = g.d / 2;
  const base = tintOf(g.tint, g.surface);
  const sides: [V3, V3, V3][] = [
    [
      [x0, 0, -z1],
      [-x0, 0, -z1],
      [0, 0, -1],
    ],
    [
      [-x0, 0, -z1],
      [-x0, 0, z1],
      [1, 0, 0],
    ],
    [
      [-x0, 0, z1],
      [x0, 0, z1],
      [0, 0, 1],
    ],
    [
      [x0, 0, z1],
      [x0, 0, -z1],
      [-1, 0, 0],
    ],
  ];
  const cols = g.cols ?? 0;
  if (!g.cells || !g.palette || cols < 1) {
    m.kind = g.surface ? kindId(g.surface) : 0;
    // in squares, so a big slab is lit evenly and its far part can fog on its own
    const n = Math.max(1, Math.min(24, Math.ceil(Math.max(g.w, g.d) / 30)));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = x0 + (g.w * i) / n;
        const b = x0 + (g.w * (i + 1)) / n;
        const c = -z1 + (g.d * j) / n;
        const d = -z1 + (g.d * (j + 1)) / n;
        addFacet(
          m,
          [
            [a, 0, c],
            [b, 0, c],
            [b, 0, d],
            [a, 0, d],
          ],
          base,
          [0, 1, 0],
        );
      }
  } else {
    const rows = g.cells.length / cols;
    const cw = g.w / cols;
    const cd = g.d / rows;
    g.cells.forEach((code, i) => {
      const p = g.palette![code];
      if (!p) return;
      const x = x0 + (i % cols) * cw;
      const z = z1 - Math.floor(i / cols) * cd;
      const surface = p.surface ?? g.surface;
      m.kind = surface ? kindId(surface) : 0;
      addFacet(
        m,
        [
          [x, 0, z],
          [x + cw, 0, z],
          [x + cw, 0, z - cd],
          [x, 0, z - cd],
        ],
        tintOf(p.tint, surface),
        [0, 1, 0],
      );
    });
  }
  m.kind = kindId("dirt");
  const edge: RGB = [base[0] * 0.6, base[1] * 0.55, base[2] * 0.5];
  for (const [a, b, out] of sides)
    addFacet(m, [a, b, [b[0], -1, b[2]], [a[0], -1, a[2]]], edge, out);
  return m;
}
