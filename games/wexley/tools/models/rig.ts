/**
 * Rigid-part figures: a jointed body as a node tree, and keyframed clips written as euler angles
 * per joint. The exhibits are wax, brass, wood and clockwork, so rigid parts are honest to them.
 */
import type { ClipSpec, PartSpec, Track } from "./glb.ts";
import { quat } from "./mesh.ts";

export type Euler = [number, number, number];
/** A pose: joint name → rotation in degrees (x, y, z), plus an optional move of the root. */
export interface Pose {
  rot?: Record<string, Euler>;
  /** Root translation (metres). */
  move?: [number, number, number];
}

/** Keys of a clip: time in seconds → pose. Joints missing from a key hold their rest. */
export function clip(
  name: string,
  keys: [number, Pose][],
  root: string,
  rest: Record<string, [number, number, number]> = {},
): ClipSpec {
  const joints = new Set<string>();
  for (const [, p] of keys) for (const j of Object.keys(p.rot ?? {})) joints.add(j);
  const times = keys.map(([t]) => t);
  const tracks: Track[] = [];
  for (const j of [...joints].sort()) {
    const values: number[] = [];
    for (const [, p] of keys) values.push(...quat(...(p.rot?.[j] ?? [0, 0, 0])));
    tracks.push({ node: j, path: "rotation", times, values });
  }
  if (keys.some(([, p]) => p.move)) {
    const base = rest[root] ?? [0, 0, 0];
    const values: number[] = [];
    for (const [, p] of keys) {
      const m = p.move ?? [0, 0, 0];
      values.push(base[0] + m[0], base[1] + m[1], base[2] + m[2]);
    }
    tracks.push({ node: root, path: "translation", times, values });
  }
  return { name, tracks };
}

/** The rest translation of every part in a tree (for root moves in clips). */
export function restOf(p: PartSpec, out: Record<string, [number, number, number]> = {}) {
  out[p.name] = p.t ?? [0, 0, 0];
  for (const c of p.children ?? []) restOf(c, out);
  return out;
}

/** A walk cycle for a two-legged figure, `period` seconds, `amount` 1 for a normal stride. */
export function walkKeys(
  period: number,
  amount: number,
  opts: { arms?: number; bob?: number; stiff?: number } = {},
): [number, Pose][] {
  const a = 24 * amount,
    k = 30 * amount,
    arm = (opts.arms ?? 16) * amount,
    bob = opts.bob ?? 0.03,
    stiff = opts.stiff ?? 0;
  const keys: [number, Pose][] = [];
  for (let s = 0; s <= 8; s++) {
    const t = (s / 8) * period;
    const ph = (s / 8) * Math.PI * 2;
    const l = Math.sin(ph),
      r = -l;
    keys.push([
      t,
      {
        rot: {
          thighL: [-a * l, 0, 0],
          thighR: [-a * r, 0, 0],
          shinL: [k * Math.max(0, Math.cos(ph + 0.6)), 0, 0],
          shinR: [k * Math.max(0, Math.cos(ph + Math.PI + 0.6)), 0, 0],
          armL: [arm * l, 0, 4],
          armR: [arm * r, 0, -4],
          foreL: [-10 - stiff, 0, 0],
          foreR: [-10 - stiff, 0, 0],
          torso: [3, 4 * l * amount, 0],
          head: [0, -3 * l * amount, 0],
        },
        move: [0, -Math.abs(Math.cos(ph)) * bob, 0],
      },
    ]);
  }
  return keys;
}

/**
 * Makes every clip key every joint and root that any clip of the model moves, holding the part's
 * rest where the clip leaves it alone. Without it a player keeps the last clip's pose on joints the
 * new clip does not key (a marionette that crawled would hang lying down).
 */
export function padClips(root: PartSpec, clips: ClipSpec[]): ClipSpec[] {
  const parts = new Map<string, PartSpec>();
  const walk = (p: PartSpec) => {
    parts.set(p.name, p);
    for (const c of p.children ?? []) walk(c);
  };
  walk(root);
  const used = new Map<string, Track["path"]>();
  for (const c of clips) for (const t of c.tracks) used.set(`${t.node}|${t.path}`, t.path);
  for (const c of clips) {
    const have = new Set(c.tracks.map((t) => `${t.node}|${t.path}`));
    const end = Math.max(0, ...c.tracks.flatMap((t) => t.times));
    for (const [key, path] of used) {
      if (have.has(key)) continue;
      const node = key.slice(0, key.lastIndexOf("|"));
      const p = parts.get(node);
      if (!p) throw new Error(`clip ${c.name}: no part ${node}`);
      const v =
        path === "rotation"
          ? [...(p.r ?? [0, 0, 0, 1])]
          : path === "translation"
            ? [...(p.t ?? [0, 0, 0])]
            : [...(p.s ?? [1, 1, 1])];
      c.tracks.push({ node, path, times: [0, end], values: [...v, ...v] });
    }
  }
  return clips;
}
