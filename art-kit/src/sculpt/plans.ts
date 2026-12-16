/**
 * Body plans: the bones of a kind of creature, some plain flesh on them, and how it moves. An
 * artist picks one, sets its proportions and sculpts on top; the clips come from here, so every
 * creature can stand, walk, run and jump without anyone drawing it.
 *
 * Bones rest unturned. Turning about +X swings what hangs down backwards, so a step forward and
 * an elbow's bend are negative, a knee's bend positive.
 */
import type { V3 } from "./vec.ts";

export interface Bone {
  readonly name: string;
  readonly parent: string;
  readonly at: V3;
  /** A loose thing (an ear, a cape): it swings a little in every clip, degrees. */
  readonly sway?: number;
  readonly rate?: number;
}
/** Degrees by bone; `lift` moves the whole body up, `squash` scales the body bone. */
export interface Pose {
  readonly turn: Readonly<Record<string, V3>>;
  readonly lift?: number;
  readonly squash?: V3;
}
export interface ClipPlan {
  readonly name: string;
  readonly seconds: number;
  readonly pose: (u: number) => Pose;
}
export interface Flesh {
  readonly bone: string;
  readonly pts: readonly (readonly [number, number, number, number])[];
  readonly squash?: V3;
  readonly under?: boolean;
}
export interface Body {
  readonly bones: readonly Bone[];
  readonly flesh: readonly Flesh[];
  readonly clips: readonly ClipPlan[];
}
export const PLANS = [
  "biped",
  "quadruped",
  "bird",
  "fish",
  "insect",
  "serpent",
  "blob",
  "vehicle",
  "thing",
] as const;
export type PlanName = (typeof PLANS)[number];
export type BodyOptions = Readonly<Record<string, number | string | boolean | undefined>>;

const S = (u: number, k = 1, at = 0) => Math.sin((u * k + at) * Math.PI * 2);
/** Both sides of a pair of bones, half a step apart. */
const pair = (name: string, f: (u: number) => V3, u: number, apart = 0.5) => ({
  [`${name}L`]: f(u),
  [`${name}R`]: mirrored(f((u + apart) % 1)),
});
const mirrored = (v: V3): V3 => [v[0], -v[1], -v[2]];
const bone = (name: string, parent: string, x: number, y: number, z: number): Bone => ({
  name,
  parent,
  at: [x, y, z],
});
const sides = (f: (s: 1 | -1, k: "L" | "R") => Bone[]): Bone[] => [...f(1, "L"), ...f(-1, "R")];

export function bodyOf(plan: PlanName, o: BodyOptions): Body {
  const v = (name: string, usual: number, lo = 0, hi = 100): number => {
    const got = o[name];
    if (got === undefined) return usual;
    if (typeof got !== "number" || !Number.isFinite(got)) throw new Error(`${name} is a number`);
    return Math.max(lo, Math.min(hi, got));
  };
  switch (plan) {
    case "biped":
      return biped(v, o.pose === "sit");
    case "quadruped":
      return quadruped(v);
    case "bird":
      return bird(v);
    case "fish":
      return fish(v);
    case "insect":
      return insect(v);
    case "serpent":
      return serpent(v);
    case "blob":
      return blob(v);
    case "vehicle":
      return vehicle(v);
    case "thing":
      return { bones: [], flesh: [], clips: [] };
  }
}
type Get = (name: string, usual: number, lo?: number, hi?: number) => number;

function biped(v: Get, sit: boolean): Body {
  const H = v("height", 1.6, 0.1, 20);
  const head = H * v("head", 0.16, 0.08, 0.55);
  const build = v("build", 1, 0.4, 3);
  const hip = H * v("legs", 0.47, 0.12, 0.62);
  const neckY = H - head * 1.12;
  const wide = H * v("shoulders", 0.115, 0.04, 0.3);
  const arm = H * v("arms", 0.4, 0.1, 0.7);
  const hipW = H * v("hips", 0.055, 0.02, 0.2);
  const chest = hip + (neckY - hip) * 0.6;
  const shoulder = hip + (neckY - hip) * 0.88;
  const r = (k: number) => H * k * build;
  const bones = [
    bone("hips", "root", 0, hip, 0),
    bone("spine", "hips", 0, hip + (chest - hip) * 0.45, 0),
    bone("chest", "spine", 0, chest, 0),
    bone("neck", "chest", 0, neckY - H * 0.01, 0),
    bone("head", "neck", 0, neckY + head * 0.12, 0),
    ...sides((s, k) => [
      bone(`arm${k}`, "chest", s * wide, shoulder, 0),
      bone(`fore${k}`, `arm${k}`, s * (wide + arm * 0.11), shoulder - arm * 0.45, 0),
      bone(`hand${k}`, `fore${k}`, s * (wide + arm * 0.17), shoulder - arm * 0.86, arm * 0.03),
      bone(`thigh${k}`, "hips", s * hipW, hip - H * 0.01, 0),
      bone(`shin${k}`, `thigh${k}`, s * hipW * 1.1, hip * 0.52, H * 0.006),
      bone(`foot${k}`, `shin${k}`, s * hipW * 1.15, hip * 0.085, -H * 0.006),
    ]),
  ];
  const flesh: Flesh[] = [
    { bone: "hips", pts: [[0, hip, 0, r(0.072)]], squash: [1.12, 1, 0.86] },
    { bone: "spine", pts: [[0, hip + (chest - hip) * 0.5, 0, r(0.066)]], squash: [1.1, 1.2, 0.82] },
    {
      bone: "chest",
      pts: [[0, chest + (shoulder - chest) * 0.4, 0, r(0.084)]],
      squash: [Math.max(0.9, wide / r(0.095)), 1.05, 0.8],
    },
    {
      bone: "neck",
      pts: [
        [0, shoulder, 0, r(0.034)],
        [0, neckY + head * 0.1, H * 0.005, r(0.028)],
      ],
    },
    ...[1, -1].flatMap((s): Flesh[] => {
      const k = s > 0 ? "L" : "R";
      const x = (a: number) => s * (wide + arm * a);
      return [
        // from the neck out to the shoulder, and the side of the chest under it
        {
          bone: "chest",
          pts: [
            [s * wide * 0.2, shoulder + r(0.016), -r(0.006), r(0.03)],
            [s * wide * 0.8, shoulder - r(0.014), -r(0.004), r(0.033)],
            [s * wide * 0.62, chest, 0, r(0.05)],
          ],
        },
        {
          bone: `arm${k}`,
          pts: [
            [x(-0.03), shoulder - r(0.018), 0, r(0.033)],
            [x(0.11), shoulder - arm * 0.45, 0, r(0.026)],
          ],
        },
        {
          bone: `fore${k}`,
          pts: [
            [x(0.11), shoulder - arm * 0.45, 0, r(0.027)],
            [x(0.17), shoulder - arm * 0.84, arm * 0.03, r(0.019)],
          ],
        },
        {
          bone: `thigh${k}`,
          pts: [
            [s * hipW, hip - H * 0.02, 0, r(0.052)],
            [s * hipW * 1.1, hip * 0.54, H * 0.006, r(0.036)],
          ],
        },
        {
          bone: `shin${k}`,
          pts: [
            [s * hipW * 1.1, hip * 0.52, H * 0.004, r(0.036)],
            [s * hipW * 1.15, hip * 0.1, -H * 0.006, r(0.022)],
          ],
        },
      ];
    }),
  ];
  const breathe = (u: number): Record<string, V3> => ({
    spine: [S(u) * 1.2, 0, 0],
    head: [-S(u, 1, 0.1) * 1.5, S(u, 1, 0.3) * 3, 0],
    ...pair("arm", () => [S(u, 1, 0.2) * 2, 0, 1 + S(u) * 1], u, 0),
  });
  if (sit) {
    const seat: Record<string, V3> = {
      ...pair("thigh", () => [-82, 6, 0], 0),
      ...pair("shin", () => [70, 0, 0], 0),
    };
    const hold = (u: number, k: number): Pose => ({
      turn: {
        ...seat,
        spine: [4 + S(u) * k, 0, S(u, 1, 0.2) * k],
        head: [-4, S(u, 1, 0.3) * 4, 0],
        ...pair("arm", () => [-48 + S(u, 2) * k, 0, 0], u, 0),
        ...pair("fore", () => [-34, 0, 0], u, 0),
      },
      lift: -(hip - hip * 0.16),
    });
    return {
      bones,
      flesh,
      clips: [
        { name: "idle", seconds: 2.4, pose: (u) => hold(u, 1) },
        { name: "walk", seconds: 0.8, pose: (u) => hold(u, 2.5) },
      ],
    };
  }
  const gait =
    (reach: number, bend: number, swing: number, lean: number, bounce: number) =>
    (u: number): Pose => ({
      turn: {
        hips: [0, S(u) * 5, 0],
        spine: [lean, -S(u) * 5, 0],
        chest: [lean * 0.5, -S(u) * 4, 0],
        head: [-lean * 1.3, S(u) * 3, 0],
        ...pair("thigh", (w) => [-S(w) * reach - lean * 0.3, 0, 0], u),
        ...pair("shin", (w) => [4 + Math.max(0, S(w, 1, 0.22)) * bend, 0, 0], u),
        ...pair("foot", (w) => [-S(w, 1, 0.12) * 12, 0, 0], u),
        ...pair("arm", (w) => [S(w) * swing, 0, 3], u),
        ...pair("fore", (w) => [-14 - swing * 0.6 - S(w, 1, 0.5) * 12, 0, 0], u),
      },
      lift: Math.abs(S(u)) * H * bounce - H * bounce * 0.5,
    });
  return {
    bones,
    flesh,
    clips: [
      { name: "idle", seconds: 3, pose: (u) => ({ turn: breathe(u), lift: S(u) * H * 0.002 }) },
      { name: "walk", seconds: 0.95, pose: gait(26, 42, 22, 3, 0.02) },
      { name: "run", seconds: 0.62, pose: gait(46, 88, 48, 13, 0.05) },
      {
        name: "jump",
        seconds: 0.8,
        pose: (u) => ({
          turn: {
            spine: [6, 0, 0],
            thighL: [-58, 0, 0],
            shinL: [66, 0, 0],
            thighR: [14, 0, 0],
            shinR: [34, 0, 0],
            ...pair("arm", () => [-30 + S(u) * 6, 0, 48], u, 0),
            ...pair("fore", () => [-24, 0, 0], u, 0),
          },
        }),
      },
      {
        name: "hit",
        seconds: 0.5,
        pose: (u) => ({
          turn: {
            spine: [-16 * Math.abs(S(u, 0.5)), 0, 0],
            head: [-14 * Math.abs(S(u, 0.5)), 0, 0],
            ...pair("arm", () => [-30 * Math.abs(S(u, 0.5)), 0, 20], u, 0),
          },
        }),
      },
      {
        name: "attack",
        seconds: 0.55,
        pose: (u) => {
          const k = u < 0.35 ? -u / 0.35 : Math.max(0, 1 - (u - 0.35) / 0.65);
          return {
            turn: {
              spine: [k * 8, k * 24, 0],
              armR: [k < 0 ? 30 * -k : -86 * k, 0, 0],
              foreR: [k < 0 ? -80 : -10, 0, 0],
              armL: [-20, 0, 0],
              foreL: [-60, 0, 0],
            },
          };
        },
      },
    ],
  };
}

function quadruped(v: Get): Body {
  const H = v("height", 0.6, 0.05, 20);
  const L = v("length", H * 1.35, 0.05, 40);
  const build = v("build", 1, 0.4, 3);
  const wide = H * v("width", 0.17, 0.05, 0.6);
  const neck = H * v("neck", 0.42, 0.05, 3);
  const up = v("neckUp", 50, -40, 90) * (Math.PI / 180);
  const tail = L * v("tail", 0.6, 0, 2);
  const tailUp = v("tailUp", 15, -80, 90) * (Math.PI / 180);
  const belly = H * v("belly", 0.2, 0.06, 0.5) * build;
  const leg = H * v("leg", 0.065, 0.02, 0.3) * build;
  const back = H - belly;
  const [zf, zb] = [L * 0.36, -L * 0.36];
  const headAt: V3 = [0, back + belly * 0.4 + Math.sin(up) * neck, zf + Math.cos(up) * neck];
  const legBones = (
    name: string,
    s: number,
    k: string,
    z: number,
    parent: string,
    hind: boolean,
  ) => [
    bone(`${name}${k}`, parent, s * wide, back * 0.94, z),
    bone(`${name}Low${k}`, `${name}${k}`, s * wide, back * 0.5, z + (hind ? H * 0.05 : -H * 0.015)),
    bone(`${name}Paw${k}`, `${name}Low${k}`, s * wide, back * 0.11, z + (hind ? -H * 0.05 : 0)),
  ];
  const bones = [
    bone("hips", "root", 0, back, zb),
    bone("spine", "hips", 0, back, 0),
    bone("chest", "spine", 0, back, zf * 0.75),
    bone("neck", "chest", 0, back + belly * 0.35, zf),
    bone("head", "neck", ...headAt),
    ...[0, 1, 2].map((i) =>
      bone(
        `tail${i + 1}`,
        i ? `tail${i}` : "hips",
        0,
        back + belly * 0.35 + (Math.sin(tailUp) * tail * i) / 3,
        zb - belly * 0.6 - (Math.cos(tailUp) * tail * i) / 3,
      ),
    ),
    ...sides((s, k) => [
      ...legBones("front", s, k, zf, "chest", false),
      ...legBones("hind", s, k, zb, "hips", true),
    ]),
  ];
  const tailPt = (t: number, r: number) =>
    [
      0,
      back + belly * 0.35 + Math.sin(tailUp) * tail * t,
      zb - belly * 0.6 - Math.cos(tailUp) * tail * t,
      r,
    ] as const;
  const bushy = v("bushy", 0.35, 0.1, 2);
  const flesh: Flesh[] = [
    {
      bone: "hips",
      pts: [
        [0, back, zb, belly * 0.9],
        [0, back, zb * 0.4, belly * 0.86],
      ],
    },
    { bone: "spine", pts: [[0, back - belly * 0.06, 0, belly * 0.9]], squash: [1, 1, 1.4] },
    {
      bone: "chest",
      pts: [
        [0, back - belly * 0.04, zf * 0.5, belly * 0.98],
        [0, back, zf, belly * 0.94],
      ],
    },
    {
      bone: "neck",
      pts: [
        [0, back + belly * 0.2, zf * 0.95, belly * 0.72],
        [0, headAt[1], headAt[2], belly * 0.46],
      ],
    },
    ...(tail > 0.01
      ? [0, 1, 2].map((i): Flesh => ({
          bone: `tail${i + 1}`,
          pts: [
            tailPt(i / 3, belly * bushy * (i === 0 ? 0.7 : 1)),
            tailPt((i + 1) / 3, belly * bushy * (i === 2 ? 0.35 : 1.05)),
          ],
        }))
      : []),
    ...[1, -1].flatMap((s): Flesh[] => {
      const k = s > 0 ? "L" : "R";
      const x = s * wide;
      return [
        {
          bone: `front${k}`,
          pts: [
            [x * 0.85, back * 0.96, zf, leg * 1.7],
            [x, back * 0.5, zf - H * 0.015, leg * 1.05],
          ],
        },
        {
          bone: `frontLow${k}`,
          pts: [
            [x, back * 0.5, zf - H * 0.015, leg],
            [x, back * 0.12, zf, leg * 0.78],
          ],
        },
        {
          bone: `frontPaw${k}`,
          pts: [
            [x, leg * 0.8, zf, leg * 0.95],
            [x, leg * 0.7, zf + leg * 1.1, leg * 0.8],
          ],
        },
        {
          bone: `hind${k}`,
          pts: [
            [x * 0.8, back * 0.94, zb, leg * 2.3],
            [x, back * 0.5, zb + H * 0.05, leg * 1.2],
          ],
        },
        {
          bone: `hindLow${k}`,
          pts: [
            [x, back * 0.5, zb + H * 0.05, leg * 1.05],
            [x, back * 0.14, zb - H * 0.05, leg * 0.75],
          ],
        },
        {
          bone: `hindPaw${k}`,
          pts: [
            [x, leg * 0.8, zb - H * 0.05, leg * 0.95],
            [x, leg * 0.7, zb - H * 0.05 + leg * 1.3, leg * 0.8],
          ],
        },
      ];
    }),
  ];
  const tailSway = (u: number, k: number): Record<string, V3> => ({
    tail1: [0, S(u) * k, 0],
    tail2: [0, S(u, 1, -0.12) * k, 0],
    tail3: [0, S(u, 1, -0.24) * k, 0],
  });
  const step =
    (reach: number, bend: number) =>
    (w: number): [V3, V3, V3] => [
      [-S(w) * reach, 0, 0],
      [Math.max(0, S(w, 1, 0.2)) * bend, 0, 0],
      [-Math.max(0, S(w, 1, 0.2)) * bend * 0.4, 0, 0],
    ];
  const legs = (u: number, reach: number, bend: number, at: Record<string, number>) => {
    const out: Record<string, V3> = {};
    for (const [name, w] of Object.entries(at)) {
      const [a, b, c] = step(reach, bend)((u + w) % 1);
      const hind = name.startsWith("hind");
      const [base, k] = [name.slice(0, -1), name.slice(-1)];
      out[name] = a;
      // a front knee folds back, a hind hock the other way
      out[`${base}Low${k}`] = hind ? [-b[0] * 0.7, 0, 0] : b;
      out[`${base}Paw${k}`] = hind ? [b[0] * 0.5, 0, 0] : c;
    }
    return out;
  };
  return {
    bones,
    flesh,
    clips: [
      {
        name: "idle",
        seconds: 2.6,
        pose: (u) => ({
          turn: {
            neck: [S(u) * 2, 0, 0],
            head: [-S(u, 1, 0.1) * 3, S(u, 1, 0.35) * 5, 0],
            ...tailSway(u, 9),
          },
          lift: S(u) * H * 0.003,
        }),
      },
      {
        name: "walk",
        seconds: 0.85,
        pose: (u) => ({
          turn: {
            ...legs(u, 24, 46, { frontL: 0, hindR: 0.08, frontR: 0.5, hindL: 0.58 }),
            neck: [S(u, 2) * 3, 0, 0],
            head: [-S(u, 2) * 3, 0, 0],
            spine: [0, S(u) * 3, 0],
            ...tailSway(u, 14),
          },
          lift: Math.abs(S(u)) * H * 0.018,
        }),
      },
      {
        name: "run",
        seconds: 0.46,
        pose: (u) => ({
          turn: {
            ...legs(u, 46, 72, { frontL: 0, frontR: 0.1, hindL: 0.5, hindR: 0.6 }),
            hips: [S(u, 1, 0.1) * 8, 0, 0],
            spine: [-S(u, 1, 0.1) * 12, 0, 0],
            neck: [8 + S(u) * 6, 0, 0],
            head: [-8 - S(u) * 6, 0, 0],
            tail1: [S(u) * 14, 0, 0],
            tail2: [S(u, 1, -0.15) * 14, 0, 0],
            tail3: [S(u, 1, -0.3) * 14, 0, 0],
          },
          lift: Math.max(0, S(u, 1, 0.15)) * H * 0.12,
        }),
      },
      {
        name: "jump",
        seconds: 0.8,
        pose: (u) => ({
          turn: {
            ...pair("front", () => [-52, 0, 0], u, 0),
            ...pair("frontLow", () => [34, 0, 0], u, 0),
            ...pair("hind", () => [44, 0, 0], u, 0),
            ...pair("hindLow", () => [-20, 0, 0], u, 0),
            hips: [-10, 0, 0],
            neck: [8, 0, 0],
            ...tailSway(u, 6),
          },
        }),
      },
      {
        name: "hit",
        seconds: 0.5,
        pose: (u) => ({
          turn: { spine: [0, S(u, 1) * 12, 0], head: [10 * Math.abs(S(u, 0.5)), -S(u) * 18, 0] },
        }),
      },
    ],
  };
}

function bird(v: Get): Body {
  const H = v("height", 0.5, 0.05, 10);
  const fat = H * v("belly", 0.24, 0.08, 0.5);
  const legs = H * v("legs", 0.28, 0.04, 0.7);
  const neck = H * v("neck", 0.12, 0, 2);
  const wing = H * v("wing", 0.85, 0.2, 4);
  const wide = H * v("wingWidth", 0.3, 0.1, 1.5);
  const y = legs + fat;
  const head: V3 = [0, y + fat * 0.7 + neck, fat * 0.75 + neck * 0.3];
  const bones = [
    bone("body", "root", 0, y, 0),
    bone("neck", "body", 0, y + fat * 0.6, fat * 0.5),
    bone("head", "neck", ...head),
    bone("tail", "body", 0, y, -fat * 1.1),
    ...sides((s, k) => [
      bone(`wing${k}`, "body", s * fat * 0.75, y + fat * 0.45, fat * 0.1),
      bone(`tip${k}`, `wing${k}`, s * (fat * 0.75 + wing * 0.45), y + fat * 0.45, fat * 0.1),
      bone(`leg${k}`, "body", s * fat * 0.4, legs, 0),
      bone(`foot${k}`, `leg${k}`, s * fat * 0.4, H * 0.03, 0),
    ]),
  ];
  const flesh: Flesh[] = [
    {
      bone: "body",
      pts: [
        [0, y, fat * 0.35, fat],
        [0, y - fat * 0.05, -fat * 0.75, fat * 0.6],
      ],
    },
    {
      bone: "neck",
      pts: [
        [0, y + fat * 0.4, fat * 0.45, fat * 0.6],
        [...head, fat * 0.42],
      ],
    },
    {
      bone: "tail",
      pts: [
        [0, y, -fat * 1.1, fat * 0.4],
        [0, y - fat * 0.1, -fat * 2.3, fat * 0.3],
      ],
      squash: [1.3, 0.3, 1],
    },
    ...[1, -1].flatMap((s): Flesh[] => {
      const k = s > 0 ? "L" : "R";
      const at = (t: number, r: number) =>
        [s * (fat * 0.6 + wing * t), y + fat * 0.45, fat * 0.1 - wide * t * 0.4, r] as const;
      return [
        { bone: `wing${k}`, pts: [at(0, wide * 0.5), at(0.5, wide * 0.52)], squash: [1, 0.16, 1] },
        { bone: `tip${k}`, pts: [at(0.45, wide * 0.5), at(1, wide * 0.18)], squash: [1, 0.14, 1] },
        {
          bone: `leg${k}`,
          pts: [
            [s * fat * 0.4, legs * 1.1, 0, H * 0.035],
            [s * fat * 0.4, H * 0.03, 0, H * 0.018],
          ],
        },
        {
          bone: `foot${k}`,
          pts: [
            [s * fat * 0.4, H * 0.02, 0, H * 0.02],
            [s * fat * 0.45, H * 0.015, H * 0.09, H * 0.014],
          ],
        },
      ];
    }),
  ];
  const fold = (k: number): Record<string, V3> => ({
    wingL: [0, 62, -68 + k],
    wingR: [0, -62, 68 - k],
    tipL: [0, 12, -8],
    tipR: [0, -12, 8],
  });
  const hop = (reach: number) => (u: number) => ({
    ...pair("leg", (w): V3 => [-S(w) * reach, 0, 0], u),
  });
  return {
    bones,
    flesh,
    clips: [
      {
        name: "idle",
        seconds: 2.2,
        pose: (u) => ({
          turn: {
            ...fold(S(u) * 2),
            head: [S(u) * 4, S(u, 1, 0.3) * 14, 0],
            tail: [S(u) * 4, 0, 0],
          },
        }),
      },
      {
        name: "walk",
        seconds: 0.6,
        pose: (u) => ({
          turn: { ...fold(S(u, 2) * 4), ...hop(30)(u), neck: [S(u, 2) * 9, 0, 0] },
          lift: Math.abs(S(u)) * H * 0.03,
        }),
      },
      {
        name: "fly",
        seconds: 0.5,
        pose: (u) => ({
          turn: {
            wingL: [0, 0, S(u) * 42],
            wingR: [0, 0, -S(u) * 42],
            tipL: [0, 0, S(u, 1, -0.15) * 30],
            tipR: [0, 0, -S(u, 1, -0.15) * 30],
            legL: [60, 0, 0],
            legR: [60, 0, 0],
            body: [8, 0, 0],
            head: [-8, 0, 0],
          },
          lift: -S(u) * H * 0.06,
        }),
      },
    ],
  };
}

function fish(v: Get): Body {
  const L = v("length", 0.8, 0.05, 30);
  const fat = L * v("belly", 0.18, 0.05, 0.5);
  const thin = v("thin", 0.6, 0.2, 1.2);
  const y = fat * 1.1;
  const at = (t: number) => L * (0.5 - t);
  const bones = [
    bone("head", "root", 0, y, at(0.25)),
    bone("body", "head", 0, y, at(0.4)),
    bone("mid", "body", 0, y, at(0.6)),
    bone("tail", "mid", 0, y, at(0.78)),
    bone("fin", "tail", 0, y, at(0.88)),
    ...sides((s, k) => [bone(`fin${k}`, "body", s * fat * thin * 0.8, y - fat * 0.3, at(0.36))]),
  ];
  const seg = (b: string, t: number, r: number, t2: number, r2: number): Flesh => ({
    bone: b,
    pts: [
      [0, y, at(t), fat * r],
      [0, y, at(t2), fat * r2],
    ],
    squash: [thin, 1, 1],
  });
  const wave =
    (k: number) =>
    (u: number): Pose => ({
      turn: {
        head: [0, S(u) * k * 0.35, 0],
        body: [0, S(u, 1, -0.12) * k * 0.6, 0],
        mid: [0, S(u, 1, -0.24) * k, 0],
        tail: [0, S(u, 1, -0.36) * k * 1.3, 0],
        fin: [0, S(u, 1, -0.48) * k * 1.4, 0],
        finL: [0, 0, S(u, 1) * 18],
        finR: [0, 0, -S(u, 1) * 18],
      },
    });
  return {
    bones,
    flesh: [
      seg("head", 0.1, 0.62, 0.3, 0.95),
      seg("body", 0.3, 0.95, 0.5, 0.95),
      seg("mid", 0.5, 0.95, 0.7, 0.6),
      seg("tail", 0.7, 0.6, 0.86, 0.26),
    ],
    clips: [
      { name: "idle", seconds: 2, pose: wave(6) },
      { name: "walk", seconds: 0.9, pose: wave(14) },
      { name: "run", seconds: 0.45, pose: wave(20) },
    ],
  };
}

function insect(v: Get): Body {
  const L = v("length", 0.6, 0.05, 20);
  const fat = L * v("belly", 0.2, 0.06, 0.5);
  const high = L * v("height", 0.28, 0.05, 1);
  const reach = L * v("reach", 0.42, 0.1, 1.5);
  const thick = L * v("leg", 0.025, 0.008, 0.1);
  const spots = [L * 0.14, 0, -L * 0.14];
  const bones = [
    bone("body", "root", 0, high, 0),
    bone("head", "body", 0, high, L * 0.28),
    bone("abdomen", "body", 0, high, -L * 0.12),
    ...sides((s, k) => [
      bone(`wing${k}`, "body", s * fat * 0.3, high + fat * 0.6, 0),
      ...spots.flatMap((z, i) => [
        bone(`leg${i + 1}${k}`, "body", s * fat * 0.5, high * 0.9, z),
        bone(`shin${i + 1}${k}`, `leg${i + 1}${k}`, s * reach * 0.62, high * 1.25, z * 2),
      ]),
    ]),
  ];
  const flesh: Flesh[] = [
    { bone: "body", pts: [[0, high, 0, fat * 0.75]], squash: [1, 0.9, 1.1] },
    {
      bone: "abdomen",
      pts: [
        [0, high, -L * 0.18, fat * 0.8],
        [0, high * 0.95, -L * 0.36, fat * 0.6],
      ],
    },
    ...[1, -1].flatMap((s) =>
      spots.flatMap((z, i): Flesh[] => {
        const k = `${i + 1}${s > 0 ? "L" : "R"}`;
        return [
          {
            bone: `leg${k}`,
            pts: [
              [s * fat * 0.5, high * 0.9, z, thick * 1.3],
              [s * reach * 0.62, high * 1.25, z * 2, thick],
            ],
          },
          {
            bone: `shin${k}`,
            pts: [
              [s * reach * 0.62, high * 1.25, z * 2, thick],
              [s * reach, thick, z * 2.6, thick * 0.6],
            ],
          },
        ];
      }),
    ),
  ];
  const scuttle =
    (k: number) =>
    (u: number): Pose => ({
      turn: {
        ...Object.fromEntries(
          [1, 2, 3].flatMap((i) =>
            (["L", "R"] as const).map((side) => {
              const w = u + (i % 2 === (side === "L" ? 0 : 1) ? 0.5 : 0);
              const up = Math.max(0, S(w, 1, 0.25)) * k * 0.7;
              const s = side === "L" ? 1 : -1;
              return [`leg${i}${side}`, [0, -s * S(w) * k, s * up] as V3];
            }),
          ),
        ),
        wingL: [0, 0, S(u, 2) * k * 0.4],
        wingR: [0, 0, -S(u, 2) * k * 0.4],
        head: [S(u) * k * 0.15, 0, 0],
      },
    });
  return {
    bones,
    flesh,
    clips: [
      { name: "idle", seconds: 2, pose: scuttle(3) },
      { name: "walk", seconds: 0.5, pose: scuttle(22) },
      {
        name: "fly",
        seconds: 0.16,
        pose: (u) => ({
          turn: { wingL: [0, 0, 15 + S(u) * 45], wingR: [0, 0, -15 - S(u) * 45] },
          lift: S(u) * high * 0.05,
        }),
      },
    ],
  };
}

function serpent(v: Get): Body {
  const L = v("length", 1.6, 0.1, 40);
  const r = L * v("belly", 0.045, 0.01, 0.2);
  const N = 8;
  const z = (i: number) => L * (0.5 - i / N);
  const bones = Array.from({ length: N }, (_, i) =>
    bone(i ? `s${i}` : "head", i ? (i > 1 ? `s${i - 1}` : "head") : "root", 0, r, z(i)),
  );
  const slither =
    (k: number) =>
    (u: number): Pose => ({
      turn: Object.fromEntries(
        bones.map((b, i) => [b.name, [0, S(u, 1, -i / N) * k * (i ? 1 : 0.5), 0] as V3]),
      ),
    });
  return {
    bones,
    flesh: bones.slice(1).map((b, i) => ({
      bone: b.name,
      pts: [
        [0, r, z(i + 0.6), r * (i > 4 ? 1 - (i - 4) * 0.28 : 1)],
        [0, r, z(i + 1.8), r * (i > 3 ? Math.max(0.1, 1 - (i - 3) * 0.28) : 1)],
      ] as const,
    })),
    clips: [
      { name: "idle", seconds: 2.6, pose: slither(8) },
      { name: "walk", seconds: 1.1, pose: slither(24) },
    ],
  };
}

function blob(v: Get): Body {
  const H = v("height", 0.6, 0.05, 20);
  const w = v("width", 1.1, 0.4, 3);
  const wobble =
    (k: number) =>
    (u: number): Pose => {
      const s = S(u) * k;
      return {
        turn: { body: [0, 0, S(u, 1, 0.25) * k * 12] },
        squash: [1 - s * 0.6, 1 + s, 1 - s * 0.6],
      };
    };
  return {
    bones: [bone("body", "root", 0, 0, 0)],
    flesh: [
      {
        bone: "body",
        pts: [
          [0, H * 0.4, 0, H * 0.4],
          [0, H * 0.6, 0, H * 0.4],
        ],
        squash: [w, 1, w],
      },
    ],
    clips: [
      { name: "idle", seconds: 1.8, pose: wobble(0.05) },
      {
        name: "walk",
        seconds: 0.6,
        pose: (u) => ({ ...wobble(0.16)(u), lift: Math.max(0, S(u)) * H * 0.35 }),
      },
      { name: "jump", seconds: 0.7, pose: (u) => ({ ...wobble(0.12)(u) }) },
    ],
  };
}

function vehicle(v: Get): Body {
  const L = v("length", 2.4, 0.1, 60);
  const W = v("width", L * 0.5, 0.05, 60);
  const r = v("wheel", L * 0.13, 0.01, 10);
  const base = L * v("wheelbase", 0.62, 0.2, 0.95);
  const bones = [
    bone("body", "root", 0, r, 0),
    ...sides((s, k) => [
      bone(`wheelF${k}`, "root", s * W * 0.46, r, base / 2),
      bone(`wheelB${k}`, "root", s * W * 0.46, r, -base / 2),
    ]),
  ];
  const roll =
    (k: number, shake: number) =>
    (u: number): Pose => ({
      turn: {
        body: [S(u, 2) * shake, 0, S(u) * shake],
        wheelFL: [360 * k * u, 0, 0],
        wheelFR: [360 * k * u, 0, 0],
        wheelBL: [360 * k * u, 0, 0],
        wheelBR: [360 * k * u, 0, 0],
      },
    });
  return {
    bones,
    flesh: [],
    clips: [
      { name: "idle", seconds: 0.8, pose: roll(0, 0.25) },
      { name: "walk", seconds: 0.5, pose: roll(1, 0.6) },
    ],
  };
}
