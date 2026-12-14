/**
 * The five exhibits that move at night: the Lamplighter (wax), the Diver (brass and canvas), the
 * Moth (taxidermy), the Troupe (three marionettes) and the Warden (clockwork and porcelain).
 * Original designs. Each is a node tree of rigid parts with clips: idle, walk, run, reach, scare,
 * and its own (fly, hang, crawl).
 */
import type { ClipSpec, ModelSpec, PartSpec } from "./glb.ts";
import type { PaintJob } from "./paint.ts";
import {
  type Mesh,
  aoByHeight,
  box,
  capsule,
  chain,
  curve,
  cylinder,
  displace,
  ellipsoid,
  extrude,
  flat,
  gearOutline,
  lathe,
  merge,
  quat,
  RX,
  RY,
  RZ,
  S,
  T,
  transform,
  tube,
} from "./mesh.ts";
import { eyeball, eyeSpots, folds, hand, head, limb } from "./parts.ts";
import { clip, restOf, walkKeys, type Pose } from "./rig.ts";

/** The textures the threats use (painted once, shared by id). */
export const THREAT_TEXTURES: PaintJob[] = [
  { id: "wax-face", kind: "wax", size: 512, seed: 11, normal: true },
  { id: "wax-hand", kind: "wax", size: 256, seed: 12, normal: true, p: { color: "#d2bb98" } },
  {
    id: "coat-black",
    kind: "wool",
    size: 256,
    seed: 13,
    normal: true,
    p: { color: "#1f1c1a", holes: 6 },
  },
  {
    id: "coat-green",
    kind: "wool",
    size: 256,
    seed: 14,
    normal: true,
    p: { color: "#23271f", holes: 3 },
  },
  {
    id: "scarf-red",
    kind: "wool",
    size: 256,
    seed: 15,
    normal: true,
    p: { color: "#4a1a17", holes: 4 },
  },
  { id: "felt", kind: "wool", size: 256, seed: 16, normal: true, p: { color: "#191716" } },
  { id: "leather", kind: "rubber", size: 256, seed: 17, normal: true, p: { color: "#231a14" } },
  { id: "brass", kind: "brass", size: 256, seed: 18, normal: true },
  {
    id: "brass-old",
    kind: "brass",
    size: 256,
    seed: 19,
    normal: true,
    p: { color: "#7f6532", verdigris: 0.9 },
  },
  { id: "iron", kind: "iron", size: 256, seed: 20, normal: true },
  { id: "wood-pole", kind: "wood", size: 256, seed: 21, normal: true, p: { color: "#3a2618" } },
  { id: "glass", kind: "glass", size: 256, seed: 22, alpha: true },
  { id: "glass-dark", kind: "glass", size: 256, seed: 23, alpha: true, p: { color: "#2a3230" } },
  { id: "eye-grey", kind: "eye", size: 256, seed: 24, p: { iris: "#5a6460" } },
  { id: "eye-brown", kind: "eye", size: 256, seed: 25, p: { iris: "#4a3222" } },
  { id: "canvas", kind: "canvas", size: 256, seed: 26, normal: true, p: { color: "#7d6a4c" } },
  { id: "rubber", kind: "rubber", size: 256, seed: 27, normal: true },
  { id: "wing-fore", kind: "wing", size: 512, seed: 28, alpha: true, normal: true },
  {
    id: "wing-hind",
    kind: "wing",
    size: 256,
    seed: 29,
    alpha: true,
    normal: true,
    p: { color: "#5e4a3a", band: "#3a2a20", eyeX: 0.45, eyeY: 0.55 },
  },
  { id: "fur", kind: "fur", size: 256, seed: 30, normal: true },
  {
    id: "puppet-skin",
    kind: "chipped",
    size: 512,
    seed: 31,
    normal: true,
    p: { color: "#cbb59a", under: "#6b4a2c", chip: 0.3 },
  },
  { id: "puppet-wood", kind: "wood", size: 256, seed: 32, normal: true, p: { color: "#6b4a2c" } },
  { id: "velvet-red", kind: "velvet", size: 256, seed: 33, normal: true, p: { color: "#4a1418" } },
  {
    id: "velvet-green",
    kind: "velvet",
    size: 256,
    seed: 34,
    normal: true,
    p: { color: "#1e3326" },
  },
  {
    id: "velvet-ochre",
    kind: "velvet",
    size: 256,
    seed: 35,
    normal: true,
    p: { color: "#5e4718" },
  },
  { id: "porcelain", kind: "porcelain", size: 512, seed: 36, normal: true },
  { id: "grime-dark", kind: "grime", size: 256, seed: 37, normal: true, p: { color: "#2c2826" } },
];

// ---------- shared ----------

const mesh = (m: Mesh, material: string) => ({ mesh: m, material });
/** Darker toward the feet and in hollows, as dust and old light leave them. */
const ao = (m: Mesh, y0: number, y1: number, low = 0.6) => aoByHeight(m, y0, y1, low);

const MAT = {
  wax: { base: "wax-face", normal: "wax-face-n", rough: 0.45 },
  waxHand: { base: "wax-hand", normal: "wax-hand-n", rough: 0.5 },
  coat: { base: "coat-black", normal: "coat-black-n", rough: 0.95 },
  felt: { base: "felt", normal: "felt-n", rough: 0.95 },
  scarf: { base: "scarf-red", normal: "scarf-red-n", rough: 0.95 },
  leather: { base: "leather", normal: "leather-n", rough: 0.6 },
  brass: { base: "brass", normal: "brass-n", rough: 0.38, metal: 0.85 },
  brassOld: { base: "brass-old", normal: "brass-old-n", rough: 0.5, metal: 0.75 },
  iron: { base: "iron", normal: "iron-n", rough: 0.7, metal: 0.6 },
  wood: { base: "wood-pole", normal: "wood-pole-n", rough: 0.6 },
  glass: { base: "glass", rough: 0.08, blend: true, double: true },
  glassDark: { base: "glass-dark", rough: 0.05, blend: true },
} as const;

/** A standard figure's joint layout, sized by `h` (1 is 1.8 m). */
function skeleton(h: number) {
  return {
    hipY: 0.95 * h,
    torsoLen: 0.55 * h,
    shoulderX: 0.2 * h,
    upperArm: 0.3 * h,
    foreArm: 0.27 * h,
    hipX: 0.1 * h,
    thigh: 0.45 * h,
    shin: 0.44 * h,
  };
}

interface FigureParts {
  hips?: Mesh[];
  torso: { mesh: Mesh; material: string }[];
  head: { mesh: Mesh; material: string }[];
  upper: { mesh: Mesh; material: string }[];
  fore: { mesh: Mesh; material: string }[];
  hand: { mesh: Mesh; material: string }[];
  thigh: { mesh: Mesh; material: string }[];
  shin: { mesh: Mesh; material: string }[];
  foot: { mesh: Mesh; material: string }[];
  hipsMeshes?: { mesh: Mesh; material: string }[];
  /** Extra parts on joints, by joint name. */
  extra?: Record<string, PartSpec[]>;
  headY?: number;
}

/** A two-legged figure as a node tree: root → hips → torso → head and arms; hips → legs. */
function figure(h: number, f: FigureParts): PartSpec {
  const sk = skeleton(h);
  const mirror = (ms: { mesh: Mesh; material: string }[]) =>
    ms.map((m) => ({ mesh: transform(m.mesh, S(-1, 1, 1)), material: m.material }));
  const arm = (side: "L" | "R"): PartSpec => {
    const sx = side === "L" ? -1 : 1;
    const pick = (ms: { mesh: Mesh; material: string }[]) => (side === "L" ? ms : mirror(ms));
    return {
      name: `arm${side}`,
      t: [sx * sk.shoulderX, sk.torsoLen * 0.9, 0],
      meshes: pick(f.upper),
      children: [
        {
          name: `fore${side}`,
          t: [0, -sk.upperArm, 0],
          meshes: pick(f.fore),
          children: [
            {
              name: `hand${side}`,
              t: [0, -sk.foreArm, 0],
              meshes: pick(f.hand),
              children: f.extra?.[`hand${side}`] ?? [],
            },
          ],
        },
      ],
    };
  };
  const leg = (side: "L" | "R"): PartSpec => {
    const sx = side === "L" ? -1 : 1;
    const pick = (ms: { mesh: Mesh; material: string }[]) => (side === "L" ? ms : mirror(ms));
    return {
      name: `thigh${side}`,
      t: [sx * sk.hipX, 0, 0],
      meshes: pick(f.thigh),
      children: [
        {
          name: `shin${side}`,
          t: [0, -sk.thigh, 0],
          meshes: pick(f.shin),
          children: [{ name: `foot${side}`, t: [0, -sk.shin, 0], meshes: pick(f.foot) }],
        },
      ],
    };
  };
  return {
    name: "root",
    children: [
      {
        name: "hips",
        t: [0, sk.hipY, 0],
        meshes: f.hipsMeshes ?? [],
        children: [
          {
            name: "torso",
            t: [0, 0.02 * h, 0],
            meshes: f.torso,
            children: [
              {
                name: "head",
                t: [0, f.headY ?? sk.torsoLen + 0.04 * h, 0],
                meshes: f.head,
                children: f.extra?.["head"] ?? [],
              },
              arm("L"),
              arm("R"),
              ...(f.extra?.["torso"] ?? []),
            ],
          },
          leg("L"),
          leg("R"),
          ...(f.extra?.["hips"] ?? []),
        ],
      },
    ],
  };
}

/** Standard clips for a figure. `still` keeps idle almost frozen (a waxwork). */
function figureClips(
  root: PartSpec,
  o: { walk: number; run: number; still?: boolean; stiff?: number; reachLean?: number },
): ClipSpec[] {
  const rest = restOf(root);
  const idle: [number, Pose][] = o.still
    ? [
        [0, { rot: { head: [0, 0, 0] } }],
        [3, { rot: { head: [2, 6, 3] } }],
        [6, { rot: { head: [0, 0, 0] } }],
      ]
    : [
        [0, { rot: { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 3], armR: [0, 0, -3] } }],
        [
          1.6,
          {
            rot: { torso: [2, 0, 0], head: [-3, 4, 0], armL: [2, 0, 4], armR: [2, 0, -4] },
            move: [0, 0.005, 0],
          },
        ],
        [3.2, { rot: { torso: [0, 0, 0], head: [0, 0, 0], armL: [0, 0, 3], armR: [0, 0, -3] } }],
      ];
  const lean = o.reachLean ?? 10;
  const reach: [number, Pose][] = [
    [0, { rot: { armL: [0, 0, 3], armR: [0, 0, -3], torso: [0, 0, 0] } }],
    [
      0.5,
      {
        rot: {
          armL: [-80, 8, 6],
          armR: [-85, -8, -6],
          foreL: [-15, 0, 0],
          foreR: [-10, 0, 0],
          torso: [lean, 0, 0],
          head: [-8, 0, 0],
        },
      },
    ],
    [
      1.2,
      {
        rot: {
          armL: [-88, 12, 6],
          armR: [-92, -12, -6],
          foreL: [-5, 0, 0],
          foreR: [-5, 0, 0],
          torso: [lean + 4, 0, 0],
          head: [-12, 0, 6],
        },
      },
    ],
  ];
  const scare: [number, Pose][] = [
    [0, { rot: { torso: [0, 0, 0], head: [0, 0, 0] } }],
    [
      0.18,
      {
        rot: {
          torso: [18, 0, 0],
          head: [-25, 0, 18],
          armL: [-70, 30, 20],
          armR: [-75, -30, -20],
          foreL: [-30, 0, 0],
          foreR: [-30, 0, 0],
        },
        move: [0, -0.06, 0.35],
      },
    ],
    [
      0.6,
      {
        rot: {
          torso: [22, 0, 0],
          head: [-28, 0, 24],
          armL: [-95, 35, 25],
          armR: [-100, -35, -25],
          foreL: [-20, 0, 0],
          foreR: [-20, 0, 0],
        },
        move: [0, -0.08, 0.45],
      },
    ],
    [
      1.2,
      {
        rot: {
          torso: [22, 0, 0],
          head: [-30, 0, 26],
          armL: [-95, 35, 25],
          armR: [-100, -35, -25],
          foreL: [-20, 0, 0],
          foreR: [-20, 0, 0],
        },
        move: [0, -0.08, 0.45],
      },
    ],
  ];
  return [
    clip("idle", idle, "hips", rest),
    clip("walk", walkKeys(o.walk, 1, { stiff: o.stiff ?? 0 }), "hips", rest),
    clip("run", walkKeys(o.run, 1.6, { arms: 30, bob: 0.06, stiff: o.stiff ?? 0 }), "hips", rest),
    clip("reach", reach, "hips", rest),
    clip("scare", scare, "hips", rest),
  ];
}

// ---------- the Lamplighter ----------

/** A waxwork of a lamplighter, 2.1 m with his hat, a pole with a hook and a dead lantern. */
export function lamplighter(): ModelSpec {
  const h = 1.12;
  const sk = skeleton(h);
  const face = head({
    k: 1.05,
    sag: 0.7,
    nose: 1.2,
    brow: 1.1,
    sockets: 1.2,
    mouth: -1.4,
    seed: 3,
  });
  const [eL, eR] = eyeSpots(1.05);
  const eyes = merge(
    transform(eyeball(0.017), chain(T(...eL), RY(-4))),
    transform(eyeball(0.017), chain(T(...eR), RY(9), RX(5))), // one looks a little away
  );
  const hair = transform(
    displace(ellipsoid(0.118, 0.1, 0.126, 24, 12), (p) =>
      p[2] > 0.06 && p[1] < 0.05 ? -0.03 : 0.006,
    ),
    T(0, 0.04, -0.008),
  );
  const ears = merge(
    transform(ellipsoid(0.012, 0.03, 0.02, 10, 6), T(-0.116, 0, 0)),
    transform(ellipsoid(0.012, 0.03, 0.02, 10, 6), T(0.116, 0, 0)),
  );
  const hat = displace(
    lathe(
      [
        [0, 0.075],
        [0.16, 0.075],
        [0.165, 0.082],
        [0.105, 0.09],
        [0.1, 0.25],
        [0.106, 0.28],
        [0, 0.282],
      ],
      28,
    ),
    (p) => (p[1] > 0.2 ? Math.sin(p[0] * 30) * 0.004 : 0),
  );
  const torsoM = displace(
    lathe(
      [
        [0, -0.02],
        [0.17, -0.02],
        [0.19, 0.15],
        [0.21, 0.35],
        [0.23, 0.5],
        [0.2, 0.58],
        [0.08, 0.63],
        [0, 0.64],
      ].map(([r, y]) => [r! * h, y! * h] as [number, number]),
      24,
    ),
    folds(0.006, 5, 1),
  );
  const collar = lathe(
    [
      [0.075, 0.6 * h],
      [0.11, 0.66 * h],
      [0.1, 0.7 * h],
    ],
    20,
    { caps: false },
  );
  const buttons = merge(
    ...[0.12, 0.24, 0.36, 0.48].map((y) =>
      transform(ellipsoid(0.012, 0.012, 0.006, 8, 5), T(0.04, y * h, 0.215 * h)),
    ),
  );
  const skirt = displace(
    lathe(
      [
        [0.19 * h, 0.02],
        [0.24 * h, -0.25],
        [0.29 * h, -0.62],
        [0.3 * h, -0.66],
      ],
      28,
      { caps: false },
    ),
    folds(0.02, 7, 2),
  );
  const scarf = merge(
    tube(
      curve(
        [...Array(9).keys()].map((k) => {
          const a = (k / 8) * Math.PI * 2;
          return [Math.sin(a) * 0.1, 0.64 * h - k * 0.003, Math.cos(a) * 0.1];
        }),
        3,
      ),
      0.028,
      8,
    ),
    tube(
      curve([
        [0.06, 0.63 * h, 0.08],
        [0.09, 0.5 * h, 0.17],
        [0.08, 0.35 * h, 0.2],
        [0.1, 0.22 * h, 0.21],
      ]),
      [0.03, 0.028, 0.026, 0.02],
      8,
    ),
  );
  const pole = merge(
    transform(cylinder(0.017, 0.015, 2.5, 10, 4), T(0, -1.05, 0)),
    // a brass hook and a cap at the top
    transform(cylinder(0.02, 0.02, 0.06, 10), T(0, 1.43, 0)),
  );
  const hook = tube(
    curve([
      [0, 1.48, 0],
      [0, 1.58, 0],
      [0.06, 1.62, 0],
      [0.1, 1.57, 0],
    ]),
    0.008,
    6,
  );
  const lantern = merge(
    // frame: a cap, a base and four posts
    transform(
      lathe(
        [
          [0, 0],
          [0.075, 0],
          [0.08, 0.02],
          [0.05, 0.05],
          [0.02, 0.08],
          [0.015, 0.1],
        ],
        4,
        { start: 45 },
      ),
      T(0, 0.2, 0),
    ),
    transform(cylinder(0.07, 0.07, 0.02, 4), chain(T(0, 0, 0), RY(45))),
    ...[0, 1, 2, 3].map((k) =>
      transform(cylinder(0.006, 0.006, 0.2, 6), chain(RY(45 + k * 90), T(0.07, 0, 0))),
    ),
    tube(
      curve([
        [0, 0.3, 0],
        [0, 0.36, 0],
        [0.03, 0.39, 0],
      ]),
      0.005,
      6,
    ),
  );
  const lanternGlass = transform(cylinder(0.064, 0.064, 0.2, 4), RY(45));
  const wick = transform(cylinder(0.008, 0.004, 0.03, 6), T(0, 0.02, 0));
  const poleNode: PartSpec = {
    name: "pole",
    t: [0, -0.06, 0.02],
    r: quat(50, 0, 0),
    meshes: [mesh(pole, "wood"), mesh(hook, "brass")],
    children: [
      {
        name: "lantern",
        t: [0.1, 1.36, 0],
        meshes: [mesh(lantern, "brassOld"), mesh(lanternGlass, "glass"), mesh(wick, "felt")],
      },
    ],
  };
  const sleeve = displace(limb(0.055 * h, 0.045 * h, sk.upperArm, 12, 0.1), folds(0.004, 4, 3));
  const fore = displace(limb(0.046 * h, 0.042 * h, sk.foreArm, 12, 0.05), folds(0.004, 4, 4));
  const cuff = transform(cylinder(0.05 * h, 0.05 * h, 0.04, 12), T(0, -sk.foreArm, 0));
  const handM = hand(1.1, 22, 1.25);
  const trouser = displace(limb(0.075 * h, 0.06 * h, sk.thigh, 12, 0.06), folds(0.004, 4, 5));
  const shin = limb(0.058 * h, 0.048 * h, sk.shin, 12, 0.05);
  const boot = merge(
    transform(box(0.11, 0.1, 0.28, 0.03), T(0, -0.05, 0.06)),
    transform(cylinder(0.05, 0.055, 0.12, 12), T(0, -0.08, 0)),
  );
  const root = figure(h, {
    torso: [
      mesh(ao(torsoM, 0, 0.6 * h, 0.75), "coat"),
      mesh(collar, "coat"),
      mesh(buttons, "brassOld"),
      mesh(scarf, "scarf"),
    ],
    hipsMeshes: [mesh(ao(skirt, -0.66, 0, 0.6), "coat")],
    head: [
      mesh(transform(face, T(0, 0.12, 0.01)), "wax"),
      mesh(transform(eyes, T(0, 0.12, 0.01)), "eye"),
      mesh(transform(hair, T(0, 0.12, 0.01)), "felt"),
      mesh(transform(ears, T(0, 0.12, 0.01)), "wax"),
      mesh(transform(hat, chain(T(0, 0.185, -0.01), RX(-4))), "felt"),
    ],
    upper: [mesh(sleeve, "coat")],
    fore: [mesh(fore, "coat"), mesh(cuff, "coat")],
    hand: [mesh(handM, "waxHand")],
    thigh: [mesh(trouser, "coat")],
    shin: [mesh(ao(shin, -sk.shin, 0, 0.7), "coat")],
    foot: [mesh(boot, "leather")],
    extra: { handR: [poleNode] },
  });
  const clips = figureClips(root, { walk: 1.25, run: 0.8, still: true, stiff: 10, reachLean: 6 });
  // he holds the pole upright: the right forearm stays raised and the pole leans back to vertical
  // in every clip but reach and scare (where the pole swings with the arm)
  const held = quat(-55, 0, 0);
  for (const c of clips) {
    if (c.name === "reach" || c.name === "scare") continue;
    const times = c.tracks[0]?.times ?? [0];
    c.tracks = c.tracks.filter((t) => !(t.node === "foreR" && t.path === "rotation"));
    c.tracks.push({ node: "foreR", path: "rotation", times, values: times.flatMap(() => held) });
  }
  return {
    id: "lamplighter",
    materials: {
      wax: MAT.wax,
      waxHand: MAT.waxHand,
      eye: { base: "eye-grey", rough: 0.05 },
      coat: MAT.coat,
      felt: MAT.felt,
      scarf: MAT.scarf,
      leather: MAT.leather,
      brass: MAT.brass,
      brassOld: MAT.brassOld,
      wood: MAT.wood,
      glass: MAT.glass,
    },
    root,
    clips,
  };
}

// ---------- the Diver ----------

/** A brass diving helmet over a canvas suit, lead boots and weights, an air hose trailing. */
export function diver(): ModelSpec {
  const h = 1.06;
  const sk = skeleton(h);
  const helmet = lathe(
    [
      [0, -0.02],
      [0.17, -0.02],
      [0.2, 0.05],
      [0.225, 0.15],
      [0.22, 0.25],
      [0.18, 0.34],
      [0.1, 0.39],
      [0, 0.4],
    ],
    32,
  );
  const ring = (r: number, w: number) =>
    lathe(
      [
        [r, -w],
        [r + w, -w * 0.5],
        [r + w, w * 0.5],
        [r, w],
        [r - w * 0.4, 0],
        [r, -w],
      ],
      20,
      { caps: false },
    );
  const port = (r: number, at: [number, number, number], yaw: number) => ({
    frame: transform(ring(r, 0.018), chain(T(...at), RY(yaw), RX(90))),
    glass: transform(cylinder(r, r, 0.01, 20), chain(T(...at), RY(yaw), RX(90), T(0, -0.012, 0))),
    bars: merge(
      ...[-1, 0, 1].map((k) =>
        transform(
          cylinder(0.005, 0.005, r * 2, 6),
          chain(T(...at), RY(yaw), T(k * r * 0.45, -r, 0.012)),
        ),
      ),
    ),
  });
  const front = port(0.085, [0, 0.17, 0.205], 0);
  const left = port(0.055, [-0.2, 0.17, 0.05], -75);
  const right = port(0.055, [0.2, 0.17, 0.05], 75);
  const top = port(0.04, [0, 0.33, 0.1], 0);
  const bolts = merge(
    ...[...Array(12).keys()].map((k) => {
      const a = (k / 12) * Math.PI * 2;
      return transform(
        cylinder(0.012, 0.012, 0.025, 6),
        chain(T(Math.sin(a) * 0.26, -0.035, Math.cos(a) * 0.26), RX(0)),
      );
    }),
  );
  const corselet = lathe(
    [
      [0.17, 0],
      [0.27, -0.03],
      [0.32, -0.09],
      [0.33, -0.14],
      [0.2, -0.16],
    ],
    28,
    { caps: false },
  );
  const hose = tube(
    curve([
      [0.05, 0.2, -0.2],
      [0.12, 0.05, -0.32],
      [0.18, -0.5, -0.35],
      [0.15, -1.0, -0.3],
      [0.3, -1.22, -0.6],
      [0.7, -1.24, -1.0],
    ]),
    0.025,
    10,
  );
  const torsoM = displace(
    lathe(
      [
        [0, 0],
        [0.21, 0],
        [0.25, 0.15],
        [0.27, 0.35],
        [0.26, 0.5],
        [0.16, 0.56],
        [0, 0.57],
      ].map(([r, y]) => [r! * h, y! * h] as [number, number]),
      28,
    ),
    folds(0.012, 6, 7),
  );
  const belt = merge(
    lathe(
      [
        [0.235 * h, 0.08],
        [0.24 * h, 0.14],
      ],
      28,
      { caps: false },
    ),
    ...[-0.12, 0, 0.12].map((x) => transform(box(0.09, 0.11, 0.05, 0.01), T(x, 0.1, 0.25 * h))),
  );
  const sleeve = displace(limb(0.08 * h, 0.07 * h, sk.upperArm, 14, 0.2), folds(0.01, 5, 8));
  const fore = displace(limb(0.07 * h, 0.06 * h, sk.foreArm, 14, 0.15), folds(0.008, 5, 9));
  const glove = merge(
    transform(ellipsoid(0.06, 0.09, 0.04, 14, 8), T(0, -0.08, 0)),
    transform(capsule(0.022, 0.05, 8, 3), chain(T(0.05, -0.04, 0.01), RZ(150))),
  );
  const cuff = transform(cylinder(0.06, 0.06, 0.05, 14), T(0, -0.01, 0));
  const thigh = displace(limb(0.1 * h, 0.085 * h, sk.thigh, 14, 0.12), folds(0.01, 5, 10));
  const shin = displace(limb(0.085 * h, 0.075 * h, sk.shin, 14, 0.1), folds(0.008, 5, 11));
  const boot = merge(
    transform(box(0.15, 0.12, 0.32, 0.02), T(0, -0.04, 0.05)),
    transform(box(0.17, 0.05, 0.34, 0.01), T(0, -0.1, 0.05)),
    transform(cylinder(0.08, 0.085, 0.16, 14), T(0, -0.08, 0)),
  );
  const toe = transform(ellipsoid(0.07, 0.05, 0.05, 12, 6), T(0, -0.06, 0.19));
  const helmetNode: PartSpec = {
    name: "helmet",
    t: [0, -0.03, 0],
    meshes: [
      mesh(helmet, "brass"),
      mesh(merge(front.frame, left.frame, right.frame, top.frame), "brassOld"),
      mesh(merge(front.bars, left.bars, right.bars, top.bars), "brassOld"),
      mesh(merge(front.glass, left.glass, right.glass, top.glass), "glassDark"),
      mesh(bolts, "brassOld"),
      mesh(corselet, "brass"),
      mesh(hose, "rubber"),
    ],
  };
  const root = figure(h, {
    torso: [mesh(ao(torsoM, 0, 0.55 * h, 0.7), "canvas"), mesh(belt, "iron")],
    head: [],
    upper: [mesh(sleeve, "canvas")],
    fore: [mesh(fore, "canvas"), mesh(transform(cuff, T(0, -sk.foreArm + 0.02, 0)), "rubber")],
    hand: [mesh(glove, "rubber")],
    thigh: [mesh(thigh, "canvas")],
    shin: [mesh(ao(shin, -sk.shin, 0, 0.6), "canvas")],
    foot: [mesh(boot, "iron"), mesh(toe, "brassOld")],
    headY: sk.torsoLen + 0.02,
    extra: { head: [helmetNode] },
  });
  return {
    id: "diver",
    materials: {
      brass: MAT.brass,
      brassOld: MAT.brassOld,
      glassDark: MAT.glassDark,
      iron: MAT.iron,
      rubber: { base: "rubber", normal: "rubber-n", rough: 0.7 },
      canvas: { base: "canvas", normal: "canvas-n", rough: 0.95 },
    },
    root,
    clips: figureClips(root, { walk: 1.7, run: 1.1, stiff: 5, reachLean: 4 }),
  };
}

// ---------- the Moth ----------

/** A taxidermy moth 2.4 m across, pinned on brass, wings dusty and frayed. */
export function moth(): ModelSpec {
  const thorax = ellipsoid(0.11, 0.1, 0.15, 18, 10);
  const segs: [number, number][] = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const r =
      0.1 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.12)) * (1 + 0.08 * Math.cos(k * Math.PI));
    segs.push([Math.max(0.001, r), -t * 0.55]);
  }
  segs[0] = [0, 0];
  segs[segs.length - 1] = [0, -0.55];
  const abdomen = transform(
    lathe(segs, 16, { caps: false, uvs: 2 }),
    chain(T(0, 0, -0.1), RX(-90)),
  );
  const headM = ellipsoid(0.07, 0.065, 0.07, 14, 8);
  const eyes = merge(
    transform(ellipsoid(0.045, 0.05, 0.045, 14, 8), T(-0.055, 0.005, 0.035)),
    transform(ellipsoid(0.045, 0.05, 0.045, 14, 8), T(0.055, 0.005, 0.035)),
  );
  const antenna = (side: number) => {
    const path = curve([
      [side * 0.03, 0.05, 0.05],
      [side * 0.1, 0.16, 0.12],
      [side * 0.2, 0.24, 0.16],
      [side * 0.3, 0.27, 0.14],
    ]);
    const stem = tube(path, 0.006, 5, false);
    const combs: Mesh[] = [];
    for (let k = 2; k < path.length - 1; k++) {
      const p = path[k]!;
      const w = 0.05 * Math.sin((Math.PI * k) / path.length);
      combs.push(
        transform(
          flat([
            [0, 0],
            [w, 0.012],
            [w, 0.02],
            [0, 0.008],
          ]),
          chain(T(p[0], p[1], p[2]), RY(side * 70), RZ(-30)),
        ),
      );
      combs.push(
        transform(
          flat([
            [0, 0],
            [-w, 0.012],
            [-w, 0.02],
            [0, 0.008],
          ]),
          chain(T(p[0], p[1], p[2]), RY(side * 70), RZ(30)),
        ),
      );
    }
    return merge(stem, ...combs);
  };
  const legs: Mesh[] = [];
  for (let k = 0; k < 3; k++)
    for (const side of [-1, 1]) {
      const z = 0.06 - k * 0.07;
      legs.push(
        tube(
          curve([
            [side * 0.06, -0.06, z],
            [side * 0.16, -0.1, z + 0.02],
            [side * 0.22, -0.24, z + (k - 1) * 0.06],
            [side * 0.25, -0.3, z + (k - 1) * 0.08],
          ]),
          [0.012, 0.01, 0.007, 0.005],
          6,
        ),
      );
    }
  const pin = merge(
    transform(cylinder(0.006, 0.006, 0.6, 8), T(0, -0.3, 0)),
    transform(ellipsoid(0.02, 0.012, 0.02, 10, 6), T(0, 0.3, 0)),
  );
  // wing outlines in the XY plane, root at x = 0, the wing reaching out along +X
  const fore: [number, number][] = [
    [0, 0.06],
    [0.25, 0.2],
    [0.6, 0.36],
    [0.92, 0.42],
    [1.12, 0.38],
    [1.14, 0.26],
    [1.0, 0.08],
    [0.8, -0.05],
    [0.5, -0.12],
    [0.2, -0.1],
    [0, -0.04],
  ];
  const hind: [number, number][] = [
    [0, -0.02],
    [0.2, 0.02],
    [0.5, -0.02],
    [0.74, -0.14],
    [0.82, -0.32],
    [0.68, -0.5],
    [0.42, -0.55],
    [0.18, -0.4],
    [0, -0.18],
  ];
  const wing = (poly: [number, number][], side: number) => {
    // a slight droop and twist so it isn't a flat card
    const m = displace(flat(poly), (p) => 0.04 * Math.sin(p[0] * 2.5) * (p[0] / 1.1));
    return side < 0 ? transform(m, S(-1, 1, 1)) : m;
  };
  const wingPart = (
    name: string,
    poly: [number, number][],
    side: number,
    tex: string,
    t: [number, number, number],
  ): PartSpec => ({
    name,
    t,
    // lie flat: the XY outline turned to the XZ plane
    meshes: [mesh(transform(wing(poly, side), RX(-90)), tex)],
  });
  const body: PartSpec = {
    name: "body",
    t: [0, 1.4, 0],
    meshes: [
      mesh(thorax, "fur"),
      mesh(abdomen, "fur"),
      mesh(merge(...legs), "furDark"),
      mesh(pin, "brassOld"),
    ],
    children: [
      {
        name: "head",
        t: [0, 0.02, 0.17],
        meshes: [
          mesh(headM, "fur"),
          mesh(eyes, "eyeBlack"),
          mesh(merge(antenna(-1), antenna(1)), "antenna"),
        ],
      },
      wingPart("wingFL", fore, -1, "wingF", [-0.07, 0.04, 0.05]),
      wingPart("wingFR", fore, 1, "wingF", [0.07, 0.04, 0.05]),
      wingPart("wingHL", hind, -1, "wingH", [-0.07, 0.01, -0.04]),
      wingPart("wingHR", hind, 1, "wingH", [0.07, 0.01, -0.04]),
    ],
  };
  const root: PartSpec = { name: "root", children: [body] };
  const rest = restOf(root);
  const flap = (deg: number, z = 0): Record<string, [number, number, number]> => ({
    wingFL: [0, 0, -deg],
    wingFR: [0, 0, deg],
    wingHL: [0, 0, -deg * 0.85 + z],
    wingHR: [0, 0, deg * 0.85 - z],
  });
  const flyKeys: [number, Pose][] = [];
  for (let s = 0; s <= 6; s++) {
    const t = s / 6;
    const a = Math.sin(t * Math.PI * 2);
    flyKeys.push([
      t * 0.36,
      {
        rot: { ...flap(a * 50), body: [8 + a * 4, 0, 0], head: [-a * 5, 0, 0] },
        move: [0, -a * 0.06, 0],
      },
    ]);
  }
  return {
    id: "moth",
    materials: {
      fur: { base: "fur", normal: "fur-n", rough: 1 },
      furDark: { base: "fur", normal: "fur-n", rough: 1, color: [0.4, 0.35, 0.3, 1] },
      eyeBlack: { color: [0.03, 0.025, 0.02, 1], rough: 0.15 },
      antenna: { base: "fur", rough: 1, double: true, color: [0.7, 0.6, 0.5, 1] },
      brassOld: MAT.brassOld,
      wingF: { base: "wing-fore", normal: "wing-fore-n", rough: 1, cutout: true, double: true },
      wingH: { base: "wing-hind", normal: "wing-hind-n", rough: 1, cutout: true, double: true },
    },
    root,
    clips: [
      clip(
        "idle",
        [
          [0, { rot: { ...flap(4) } }],
          [1.4, { rot: { ...flap(9), head: [3, 4, 0] } }],
          [2.8, { rot: { ...flap(4) } }],
        ],
        "body",
        rest,
      ),
      clip("fly", flyKeys, "body", rest),
      clip(
        "hang",
        [
          [0, { rot: { ...flap(-70), body: [-80, 0, 0] } }],
          [2, { rot: { ...flap(-68), body: [-82, 0, 3] } }],
          [4, { rot: { ...flap(-70), body: [-80, 0, 0] } }],
        ],
        "body",
        rest,
      ),
      clip(
        "scare",
        [
          [0, { rot: { ...flap(0) } }],
          [
            0.15,
            { rot: { ...flap(-25), body: [-40, 0, 0], head: [-20, 0, 0] }, move: [0, 0.1, 0.4] },
          ],
          [
            0.5,
            { rot: { ...flap(-35), body: [-55, 0, 0], head: [-25, 0, 0] }, move: [0, 0.15, 0.6] },
          ],
          [
            1.2,
            { rot: { ...flap(-38), body: [-55, 0, 0], head: [-25, 0, 0] }, move: [0, 0.15, 0.6] },
          ],
        ],
        "body",
        rest,
      ),
    ],
  };
}

// ---------- the Troupe ----------

const TROUPE = [
  { id: "troupe-a", costume: "velvet-red", eyeL: true, seed: 41 },
  { id: "troupe-b", costume: "velvet-green", eyeL: false, seed: 42 },
  { id: "troupe-c", costume: "velvet-ochre", eyeL: true, seed: 43 },
] as const;

/** A marionette 1.25 m tall: carved and painted wood, a velvet costume, cut strings hanging. */
export function marionette(which: 0 | 1 | 2): ModelSpec {
  const v = TROUPE[which];
  const h = 0.7;
  const sk = skeleton(h);
  const face = head({
    k: 1.25,
    nose: 1.5,
    brow: 1.6,
    sockets: 1.4,
    cheeks: 1.6,
    chin: 1.4,
    mouth: 1.2,
    rough: 1.5,
    seed: v.seed,
    seg: 32,
  });
  const [eL, eR] = eyeSpots(1.25);
  // painted eyes: one has lost its paint and shows a dark hole
  const eyes = merge(
    ...(v.eyeL ? [transform(eyeball(0.016), T(...eL))] : []),
    transform(eyeball(0.016), T(...eR)),
  );
  const jaw = transform(box(0.1, 0.03, 0.06, 0.01), T(0, 0.12 - 0.12 * 1.25 * 0.75, 0.06));
  const joint = (r: number) => ellipsoid(r, r, r, 10, 6);
  const torsoM = merge(
    displace(
      lathe(
        [
          [0, 0],
          [0.16 * h, 0],
          [0.22 * h, 0.25 * h],
          [0.22 * h, 0.45 * h],
          [0.12 * h, 0.58 * h],
          [0, 0.6 * h],
        ],
        18,
      ),
      folds(0.006, 6, v.seed),
    ),
  );
  const ruff = displace(
    lathe(
      [
        [0.04, 0.58 * h],
        [0.13, 0.6 * h],
        [0.04, 0.62 * h],
      ],
      40,
      { caps: false },
    ),
    (p) => Math.sin(Math.atan2(p[0], p[2]) * 18) * 0.012,
  );
  const skirt = displace(
    lathe(
      [
        [0.16 * h, 0.03],
        [0.22 * h, -0.12],
        [0.25 * h, -0.2],
      ],
      18,
      { caps: false },
    ),
    folds(0.012, 6, v.seed + 1),
  );
  const string = (len: number, bend: number) =>
    tube(
      curve([
        [0, 0, 0],
        [bend * 0.3, len * 0.4, 0.02],
        [bend, len, -0.02],
      ]),
      0.0025,
      4,
      false,
    );
  const upper = merge(capsule(0.025, sk.upperArm - 0.03, 8, 3));
  const root = figure(h, {
    torso: [mesh(ao(torsoM, 0, 0.6 * h, 0.7), "costume"), mesh(ruff, "costume")],
    hipsMeshes: [mesh(skirt, "costume"), mesh(joint(0.04), "wood")],
    head: [
      mesh(transform(face, T(0, 0.12, 0.0)), "skin"),
      mesh(transform(eyes, T(0, 0.12, 0)), "eye"),
      mesh(jaw, "skin"),
      mesh(transform(string(0.45, 0.06), T(0, 0.29, 0)), "string"),
      mesh(transform(joint(0.03), T(0, -0.02, 0)), "wood"),
    ],
    upper: [
      mesh(transform(upper, chain(T(0, -0.01, 0), RX(180))), "wood"),
      mesh(joint(0.03), "wood"),
    ],
    fore: [
      mesh(transform(capsule(0.02, sk.foreArm - 0.03, 8, 3), RX(180)), "wood"),
      mesh(joint(0.026), "wood"),
    ],
    hand: [
      mesh(hand(0.8, 30, 1.2), "skin"),
      mesh(transform(string(0.32, -0.08), T(0, -0.01, 0)), "string"),
    ],
    thigh: [
      mesh(transform(capsule(0.03, sk.thigh - 0.04, 8, 3), RX(180)), "wood"),
      mesh(joint(0.034), "wood"),
    ],
    shin: [
      mesh(transform(capsule(0.025, sk.shin - 0.04, 8, 3), RX(180)), "wood"),
      mesh(joint(0.03), "wood"),
      mesh(transform(string(0.25, 0.05), T(0, 0, 0.02)), "string"),
    ],
    foot: [mesh(transform(box(0.06, 0.05, 0.13, 0.015), T(0, -0.02, 0.03)), "skin")],
  });
  const rest = restOf(root);
  const clips = figureClips(root, { walk: 0.9, run: 0.55, reachLean: 15 });
  // the jerky walk of a puppet with no hand above it: heads loll, knees knock
  const crawl: [number, Pose][] = [];
  for (let s = 0; s <= 8; s++) {
    const a = Math.sin((s / 8) * Math.PI * 2);
    crawl.push([
      (s / 8) * 0.8,
      {
        rot: {
          hips: [70, 0, a * 6],
          torso: [10, 0, 0],
          head: [-70, a * 10, 15],
          armL: [-80 - a * 30, 0, 10],
          armR: [-80 + a * 30, 0, -10],
          thighL: [-60 + a * 30, 0, 0],
          thighR: [-60 - a * 30, 0, 0],
          shinL: [90, 0, 0],
          shinR: [90, 0, 0],
        },
        move: [0, -0.32, 0],
      },
    ]);
  }
  const hang: [number, Pose][] = [
    [
      0,
      {
        rot: {
          head: [35, 0, 20],
          torso: [8, 0, 4],
          armL: [5, 0, 2],
          armR: [3, 0, -2],
          thighL: [-5, 0, 0],
          shinL: [10, 0, 0],
          thighR: [2, 0, 0],
          shinR: [6, 0, 0],
        },
        move: [0, 0.25, 0],
      },
    ],
    [
      2.2,
      {
        rot: {
          head: [38, 6, 24],
          torso: [9, 3, 5],
          armL: [7, 0, 3],
          armR: [4, 0, -3],
          thighL: [-6, 0, 0],
          shinL: [12, 0, 0],
          thighR: [3, 0, 0],
          shinR: [7, 0, 0],
        },
        move: [0, 0.24, 0],
      },
    ],
    [
      4.4,
      {
        rot: {
          head: [35, 0, 20],
          torso: [8, 0, 4],
          armL: [5, 0, 2],
          armR: [3, 0, -2],
          thighL: [-5, 0, 0],
          shinL: [10, 0, 0],
          thighR: [2, 0, 0],
          shinR: [6, 0, 0],
        },
        move: [0, 0.25, 0],
      },
    ],
  ];
  clips.push(clip("crawl", crawl, "hips", rest), clip("hang", hang, "hips", rest));
  // a puppet's head never sits straight
  return {
    id: v.id,
    materials: {
      skin: { base: "puppet-skin", normal: "puppet-skin-n", rough: 0.55 },
      wood: { base: "puppet-wood", normal: "puppet-wood-n", rough: 0.6 },
      eye: { base: "eye-brown", rough: 0.1 },
      costume: { base: v.costume, normal: `${v.costume}-n`, rough: 1 },
      string: { color: [0.55, 0.5, 0.42, 1], rough: 1 },
    },
    root,
    clips,
  };
}

// ---------- the Warden ----------

/** Cornelius's clockwork curator: a frock coat, a porcelain mask, gears behind glass, a key. */
export function warden(): ModelSpec {
  const h = 1.22;
  const sk = skeleton(h);
  const mask = head({
    k: 1.12,
    nose: 0.9,
    brow: 0.8,
    sockets: 1.6,
    cheeks: 1.2,
    mouth: -0.6,
    chin: 1.1,
    seg: 44,
  });
  const [eL, eR] = eyeSpots(1.12);
  const embers = merge(
    transform(ellipsoid(0.004, 0.004, 0.003, 8, 5), T(eL[0], eL[1], eL[2] - 0.012)),
    transform(ellipsoid(0.004, 0.004, 0.003, 8, 5), T(eR[0], eR[1], eR[2] - 0.012)),
  );
  const sockets = merge(
    transform(ellipsoid(0.014, 0.009, 0.004, 12, 6), T(eL[0], eL[1], eL[2] - 0.016)),
    transform(ellipsoid(0.014, 0.009, 0.004, 12, 6), T(eR[0], eR[1], eR[2] - 0.016)),
  );
  const seam = lathe(
    [
      [0.124, 0.02],
      [0.128, 0.025],
      [0.124, 0.03],
    ],
    32,
    { caps: false },
  );
  const collar = displace(
    lathe(
      [
        [0.09, 0.58 * h],
        [0.12, 0.62 * h],
        [0.135, 0.665 * h],
        [0.125, 0.67 * h],
      ],
      24,
      { caps: false, arc: 280, start: 220 },
    ),
    folds(0.003, 3, 2),
  );
  const coat = displace(
    lathe(
      [
        [0, -0.02],
        [0.17 * h, -0.02],
        [0.18 * h, 0.15 * h],
        [0.21 * h, 0.4 * h],
        [0.24 * h, 0.52 * h],
        [0.19 * h, 0.59 * h],
        [0.08 * h, 0.62 * h],
        [0, 0.625 * h],
      ],
      28,
    ),
    folds(0.005, 5, 21),
  );
  // the chest window: a brass ring, glass, and gears behind it
  const winAt: [number, number, number] = [0, 0.36 * h, 0.195 * h];
  const window = transform(
    lathe(
      [
        [0.085, -0.012],
        [0.1, -0.006],
        [0.1, 0.006],
        [0.085, 0.012],
      ],
      28,
      { caps: false },
    ),
    chain(T(...winAt), RX(90)),
  );
  const winGlass = transform(cylinder(0.086, 0.086, 0.004, 28), chain(T(...winAt), RX(90)));
  const gear = (teeth: number, r: number, d = 0.012) => extrude(gearOutline(teeth, r * 0.82, r), d);
  const gears: PartSpec[] = [
    {
      name: "gearA",
      t: [winAt[0] - 0.025, winAt[1] + 0.02, winAt[2] - 0.03],
      meshes: [
        mesh(merge(gear(14, 0.05), transform(cylinder(0.01, 0.01, 0.03, 8), RX(90))), "brass"),
      ],
    },
    {
      name: "gearB",
      t: [winAt[0] + 0.04, winAt[1] - 0.025, winAt[2] - 0.04],
      meshes: [mesh(gear(10, 0.036), "brassOld")],
    },
    {
      name: "gearC",
      t: [winAt[0] + 0.01, winAt[1] - 0.05, winAt[2] - 0.05],
      meshes: [mesh(gear(18, 0.06, 0.008), "brass")],
    },
  ];
  const darkInside = transform(
    cylinder(0.09, 0.09, 0.005, 20),
    chain(T(winAt[0], winAt[1], winAt[2] - 0.06), RX(90)),
  );
  const tails = merge(
    ...[-1, 1].map((sx) =>
      displace(
        lathe(
          [
            [0.17 * h, 0.02],
            [0.21 * h, -0.3],
            [0.23 * h, -0.62],
          ],
          12,
          { caps: false, arc: 70, start: 180 + sx * 40 - 35 },
        ),
        folds(0.008, 6, 22),
      ),
    ),
  );
  const buttons = merge(
    ...[0.12, 0.2, 0.28, 0.46].flatMap((y) =>
      [-0.06, 0.06].map((x) => transform(ellipsoid(0.01, 0.01, 0.005, 8, 5), T(x, y * h, 0.2 * h))),
    ),
  );
  const key = merge(
    transform(cylinder(0.012, 0.012, 0.14, 8), RX(90)),
    transform(
      extrude(
        [...Array(20).keys()].map((k) => {
          const a = (k / 20) * Math.PI * 2;
          const r = 0.06 + 0.02 * Math.cos(a * 2);
          return [Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.6] as [number, number];
        }),
        0.012,
      ),
      chain(T(0, 0, -0.14), RY(90)),
    ),
  );
  const keyNode: PartSpec = {
    name: "key",
    t: [0, 0.35 * h, -0.2 * h],
    meshes: [mesh(key, "brassOld")],
  };
  const sleeve = displace(limb(0.055 * h, 0.045 * h, sk.upperArm, 12, 0.08), folds(0.004, 4, 23));
  const fore = displace(limb(0.046 * h, 0.04 * h, sk.foreArm, 12, 0.05), folds(0.003, 4, 24));
  const cuff = transform(
    lathe(
      [
        [0.045 * h, 0],
        [0.052 * h, 0.04],
        [0.05 * h, 0.06],
      ],
      12,
      { caps: false },
    ),
    T(0, -sk.foreArm, 0),
  );
  const handM = hand(1.15, 25, 1.45);
  const knuckles = merge(
    ...[-0.03, -0.01, 0.01, 0.03].map((x) =>
      transform(ellipsoid(0.01, 0.01, 0.01, 8, 5), T(x * 1.15, -0.12 * 1.15, 0.005)),
    ),
  );
  const trouser = displace(limb(0.07 * h, 0.055 * h, sk.thigh, 12, 0.05), folds(0.003, 4, 25));
  const shin = limb(0.055 * h, 0.045 * h, sk.shin, 12, 0.04);
  const spat = transform(cylinder(0.05 * h, 0.055 * h, 0.12, 12), T(0, -sk.shin + 0.02, 0));
  const shoe = transform(box(0.1, 0.07, 0.27, 0.03), T(0, -sk.shin - 0.035, 0.05));
  const root = figure(h, {
    torso: [
      mesh(ao(coat, 0, 0.62 * h, 0.75), "coat"),
      mesh(collar, "coat"),
      mesh(buttons, "brassOld"),
      mesh(window, "brass"),
      mesh(winGlass, "glass"),
      mesh(darkInside, "dark"),
    ],
    hipsMeshes: [mesh(tails, "coat")],
    head: [
      mesh(transform(mask, T(0, 0.13, 0.01)), "porcelain"),
      mesh(transform(sockets, T(0, 0.13, 0.01)), "dark"),
      mesh(transform(embers, T(0, 0.13, 0.01)), "ember"),
      mesh(transform(seam, T(0, 0.13, 0.01)), "brassOld"),
    ],
    upper: [mesh(sleeve, "coat")],
    fore: [mesh(fore, "coat"), mesh(cuff, "porcelain")],
    hand: [mesh(handM, "porcelain"), mesh(knuckles, "brassOld")],
    thigh: [mesh(trouser, "coat")],
    shin: [mesh(shin, "coat"), mesh(spat, "felt")],
    foot: [mesh(shoe, "leather")],
    extra: { torso: [keyNode, ...gears] },
  });
  const clips = figureClips(root, { walk: 1.4, run: 1.0, stiff: 12, reachLean: 8 });
  // the key and the gears turn in every clip
  for (const c of clips) {
    const end = Math.max(...c.tracks.flatMap((t) => t.times), 1);
    const turn = (node: string, axis: 0 | 1 | 2, turns: number) => {
      const times: number[] = [];
      const values: number[] = [];
      for (let s = 0; s <= 8; s++) {
        times.push((s / 8) * end);
        const deg = (s / 8) * 360 * turns;
        const e: [number, number, number] = [0, 0, 0];
        e[axis] = deg;
        values.push(...quat(...e));
      }
      c.tracks.push({ node, path: "rotation", times, values });
    };
    turn("key", 2, -Math.max(1, Math.round(end / 2)));
    turn("gearA", 2, Math.max(1, Math.round(end)));
    turn("gearB", 2, -Math.max(1, Math.round(end * 1.4)));
    turn("gearC", 2, Math.max(1, Math.round(end * 0.8)));
  }
  return {
    id: "warden",
    materials: {
      porcelain: { base: "porcelain", normal: "porcelain-n", rough: 0.25 },
      coat: { base: "coat-green", normal: "coat-green-n", rough: 0.95 },
      felt: MAT.felt,
      leather: MAT.leather,
      brass: MAT.brass,
      brassOld: MAT.brassOld,
      glass: MAT.glass,
      dark: { color: [0.01, 0.01, 0.01, 1], rough: 1 },
      ember: { color: [0.2, 0.08, 0.02, 1], emissive: [1, 0.45, 0.12], rough: 1 },
    },
    root,
    clips,
  };
}

/** Every threat model, in the order of the catalogue. */
export const THREATS: (() => ModelSpec)[] = [
  lamplighter,
  diver,
  moth,
  () => marionette(0),
  () => marionette(1),
  () => marionette(2),
  warden,
];
