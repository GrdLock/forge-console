/**
 * A sculpture made into one model: skin and hard pieces, the weights that let bones move them,
 * a texture painted from the surface in the game's medium, and clips as keys. Each face has its
 * own patch of the texture, and a patch's colours are worked out from places in space, so two
 * faces that touch always agree where they meet.
 */
import type { Material } from "../paint/materials.ts";
import type { Picture } from "../render/media.ts";
import type { Medium } from "../render/media.ts";
import type { Bone, ClipPlan } from "./plans.ts";
import type { Sculpture } from "./sculptor.ts";
import { type Patch, paintFaces } from "./surface.ts";
import { nearest, skin, weights } from "./skin.ts";
import { posed } from "./view.ts";
import { type Quat, type V3, add, cross, euler, len, scale, sub, unit } from "./vec.ts";

export interface SculptStyle {
  readonly medium: Medium | "lowpoly";
  readonly ink: string;
  readonly seed: number;
}
/** What a face is made of: one draw call each. */
export const SURFACE_GROUPS = ["matte", "shiny", "glow", "tint", "tint2", "line"] as const;
export type SurfaceGroup = (typeof SURFACE_GROUPS)[number];

export interface SolidClip {
  readonly name: string;
  readonly times: readonly number[];
  readonly turns: ReadonlyMap<number, readonly Quat[]>;
  readonly lift?: readonly number[];
  readonly squash?: readonly V3[];
}
export interface Solid {
  readonly pos: Float32Array;
  readonly nor: Float32Array;
  readonly uv: Float32Array;
  readonly joints: Uint8Array;
  readonly weights: Uint8Array;
  readonly index: Readonly<Partial<Record<SurfaceGroup, Uint32Array>>>;
  readonly bones: readonly Bone[];
  readonly clips: readonly SolidClip[];
  readonly texture: Picture;
  /** Half width, height and half length. */
  readonly size: V3;
  /** How high above the ground its lowest place is. */
  readonly foot: number;
  readonly triangles: number;
  /** For each face (four corners), the hard piece it belongs to, or -1 for skin. */
  readonly piece: Int32Array;
}
const SHINY: ReadonlySet<Material> = new Set(["metal", "glass", "ice", "water"]);

export interface Face {
  readonly p: readonly V3[];
  readonly n: readonly V3[];
  readonly group: SurfaceGroup;
  readonly joint: readonly (readonly [number[], number[]])[];
  /** Colour and material of a hard piece; skin works them out place by place. */
  readonly hard?: { readonly color: string; readonly material: Material };
  /** A triangle: its last corner is said twice. */
  readonly tri: boolean;
  readonly piece: number;
}

/** What it must fill: half width, height, half length, and how high it starts. */
export interface Fit {
  readonly size: V3;
  readonly foot?: number;
}

/** `side` is the texture's. */
export function build(s: Sculpture, style: SculptStyle, fit: Fit, side: number): Solid {
  const { size, foot = 0 } = fit;
  const pts = [
    ...s.masses.flatMap((m) => m.pts.map((p): V3 => [p[0], p[1], p[2]])),
    ...s.pieces.flatMap((p) => p.mesh.p),
  ];
  const tall = Math.max(0.01, ...extent(pts).map(([lo, hi]) => hi - lo));
  const faces = facesOf(s, style.medium === "lowpoly", tall);

  // fit it to the size the game knows: standing on the ground, in the middle
  // as it stands or sits in the game, which for a rider is not how it was sculpted
  const clips = clipsOf(s.clips, s.bones, 1);
  const loose = geometry(faces, undefined, side, (p) => p, 0);
  const { pos } = posed({ ...loose, bones: s.bones, clips }, { clip: "idle", at: 0 });
  const [ex, ey, ez] = extent(
    Array.from({ length: pos.length / 3 }, (_, i): V3 => [
      pos[i * 3]!,
      pos[i * 3 + 1]!,
      pos[i * 3 + 2]!,
    ]),
  ) as [Span, Span, Span];
  const ground = extent(faces.flatMap((f) => f.p))[1]![0];
  const room = (want: number, [lo, hi]: Span) => (want * 1.06) / Math.max(1e-6, hi - lo);
  const k = Math.min(room(size[0] * 2, ex), room(size[1], ey), room(size[2] * 2, ez));
  const move = (p: V3): V3 => [p[0] * k, (p[1] - ey[0]) * k + foot, p[2] * k];

  const patches = layout(faces, side, style.medium === "lowpoly");
  const line = style.medium === "cel" ? tall * 0.0065 : style.medium === "ink" ? tall * 0.0085 : 0;
  return {
    ...geometry(faces, patches, side, move, line),
    bones: s.bones.map((b) => ({ ...b, at: b.name === "root" ? [0, 0, 0] : move(b.at) })),
    clips: clipsOf(s.clips, s.bones, k),
    texture: paintFaces(faces, patches, s, style, tall, ground, side),
    foot,
    piece: Int32Array.from(faces, (f) => f.piece),
    size: [((ex[1] - ex[0]) * k) / 2, (ey[1] - ey[0]) * k, ((ez[1] - ez[0]) * k) / 2],
  };
}

type Span = readonly [number, number];
const extent = (pts: readonly V3[]): Span[] =>
  [0, 1, 2].map((i) => [
    pts.reduce((m, p) => Math.min(m, p[i]!), Infinity),
    pts.reduce((m, p) => Math.max(m, p[i]!), -Infinity),
  ]);

/** Masses no thinner than the grid can catch, or they would fall apart. */
const caught = (masses: Sculpture["masses"], cell: number): Sculpture["masses"] =>
  masses.map((m) => {
    const pts = m.pts.map((p) => [p[0], p[1], p[2], Math.max(p[3], cell * 0.6)] as const);
    const thick = Math.max(...pts.map((p) => p[3]));
    const least = (k: number) => Math.max(k, (cell * 0.75) / thick);
    return { ...m, pts, squash: [least(m.squash[0]), least(m.squash[1]), least(m.squash[2])] };
  });

function facesOf(s: Sculpture, low: boolean, tall: number): Face[] {
  const faces: Face[] = [];
  const groupOf = (color: string, material: Material, glow = false): SurfaceGroup =>
    color === "tint" || color === "tint2"
      ? color
      : glow
        ? "glow"
        : SHINY.has(material)
          ? "shiny"
          : "matte";
  if (s.masses.length) {
    const thin = Math.min(
      ...s.masses.map((m) => Math.max(...m.pts.map((p) => p[3])) * Math.min(...m.squash)),
    );
    const cell = low ? tall / 30 : Math.max(tall / 62, Math.min(tall / 40, thin * 0.8));
    let m = skin(caught(s.masses, cell), cell);
    // a broad body has more surface than a lean one: a coarser grid shows it as well
    const most = low ? 1600 : 4500;
    if (m.q.length > most) {
      const wider = cell * Math.sqrt(m.q.length / most);
      m = skin(caught(s.masses, wider), wider);
    }
    const joint = m.p.map((p) => weights(s.masses, p));
    for (const q of m.q) {
      const p = q.map((i) => m.p[i]!);
      const mid = scale(
        p.reduce((a, b) => add(a, b)),
        0.25,
      );
      const own = nearest(s.masses, mid);
      const flat = unit(cross(sub(p[2]!, p[0]!), sub(p[3]!, p[1]!)));
      faces.push({
        p,
        n: low ? [flat, flat, flat, flat] : q.map((i) => m.n[i]!),
        group: groupOf(own.color, own.material),
        joint: q.map((i) => joint[i]!),
        tri: q[2] === q[3],
        piece: -1,
      });
    }
  }
  for (const [n, piece] of s.pieces.entries()) {
    const j: [number[], number[]] = [
      [piece.bone, 0, 0, 0],
      [1, 0, 0, 0],
    ];
    for (const q of piece.mesh.q) {
      const p = q.map((i) => piece.mesh.p[i]!);
      const f = cross(sub(p[2]!, p[0]!), sub(p[3]!, p[1]!));
      const flat = len(f) > 1e-12 ? unit(f) : piece.mesh.n[q[0]]!;
      faces.push({
        p,
        n: low ? [flat, flat, flat, flat] : q.map((i) => piece.mesh.n[i]!),
        group: groupOf(piece.color, piece.material, piece.glow),
        joint: [j, j, j, j],
        hard: piece,
        tri: q[2] === q[3] || len(sub(p[2]!, p[3]!)) < 1e-7,
        piece: n,
      });
    }
  }
  return faces;
}

function geometry(
  faces: readonly Face[],
  patches: readonly Patch[] | undefined,
  side: number,
  move: (p: V3) => V3,
  line: number,
) {
  const n = faces.length * 4;
  const total = line ? n * 2 : n;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const joints = new Uint8Array(total * 4);
  const wts = new Uint8Array(total * 4);
  const index: Partial<Record<SurfaceGroup, number[]>> = {};
  let triangles = 0;
  // one direction for every place, so the line round a hard corner doesn't split
  const round = new Map<string, V3>();
  const keyOf = (p: V3) => `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`;
  if (line)
    for (const f of faces)
      f.p.forEach((p, i) => round.set(keyOf(p), add(round.get(keyOf(p)) ?? [0, 0, 0], f.n[i]!)));
  const put = (v: number, f: Face, c: number, push: number) => {
    const out = push ? unit(round.get(keyOf(f.p[c]!))!) : f.n[c]!;
    pos.set(move(push ? add(f.p[c]!, scale(out, push)) : f.p[c]!), v * 3);
    nor.set(out, v * 3);
    const [j, w] = f.joint[c]!;
    joints.set(j, v * 4);
    const b = w.map((x) => Math.round(x * 255));
    b[0] = b[0]! + 255 - b.reduce((a, x) => a + x, 0);
    wts.set(b, v * 4);
  };
  const add4 = (g: SurfaceGroup, f: Face, o: number, back: boolean) => {
    const l = (index[g] ??= []);
    l.push(...(back ? [o, o + 2, o + 1] : [o, o + 1, o + 2]));
    if (!f.tri) l.push(...(back ? [o, o + 3, o + 2] : [o, o + 2, o + 3]));
    triangles += f.tri ? 1 : 2;
  };
  faces.forEach((f, i) => {
    const at = patches?.[i] ?? { x: 0, y: 0, s: 4 };
    const v = i * 4;
    const [a, b] = [0.5 / side, (at.s - 0.5) / side];
    const corners = [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
    ] as const;
    corners.forEach(([du, dv], c) => {
      put(v + c, f, c, 0);
      uv.set([at.x / side + du, at.y / side + dv], (v + c) * 2);
    });
    add4(f.group, f, v, false);
    if (!line || f.group === "glow") return;
    for (let c = 0; c < 4; c++) put(n + v + c, f, c, line);
    add4("line", f, n + v, true);
  });
  return {
    pos,
    nor,
    uv,
    joints,
    weights: wts,
    index: Object.fromEntries(Object.entries(index).map(([g, l]) => [g, Uint32Array.from(l)])),
    triangles,
  };
}

/** Keys of every clip; loose bones swing in all of them. */
const KEYS = 12;
function clipsOf(plans: readonly ClipPlan[], bones: readonly Bone[], k: number): SolidClip[] {
  const still: ClipPlan = { name: "idle", seconds: 2.4, pose: () => ({ turn: {} }) };
  const use = plans.length ? plans : bones.some((b) => b.sway) ? [still] : [];
  const rolls = bones.some((b) => b.name === "wheelFL");
  return use.map((c) => {
    const times = Array.from({ length: KEYS + 1 }, (_, i) => (c.seconds * i) / KEYS);
    // the last key is the first again (a wheel has gone all the way round by then)
    const poses = times.map((_, i) => c.pose(i === KEYS && !rolls ? 0 : i / KEYS));
    const turns = new Map<number, Quat[]>();
    bones.forEach((b, i) => {
      if (!b.sway && !poses.some((p) => p.turn[b.name])) return;
      let last: Quat | undefined;
      turns.set(
        i,
        poses.map((p, t) => {
          const v = p.turn[b.name] ?? [0, 0, 0];
          const at = (t / KEYS) * (b.rate ?? 1) + (b.at[0] > 0 ? 0.1 : 0);
          const w = (b.sway ?? 0) * Math.sin(at * Math.PI * 2);
          let q = euler(v[0] + w, v[1], v[2] + w * 0.4);
          if (last && q[0] * last[0] + q[1] * last[1] + q[2] * last[2] + q[3] * last[3] < 0)
            q = [-q[0], -q[1], -q[2], -q[3]];
          last = q;
          return q;
        }),
      );
    });
    return {
      name: c.name,
      times,
      turns,
      ...(poses.some((p) => p.lift) ? { lift: poses.map((p) => (p.lift ?? 0) * k) } : {}),
      ...(poses.some((p) => p.squash)
        ? { squash: poses.map((p): V3 => p.squash ?? [1, 1, 1]) }
        : {}),
    };
  });
}

/** A square of the texture for every face, bigger for bigger faces, neighbours near each other. */
function layout(faces: readonly Face[], side: number, low: boolean): Patch[] {
  const edge = faces.map((f) =>
    Math.max(...[0, 1, 2, 3].map((i) => len(sub(f.p[(i + 1) % 4]!, f.p[i]!)))),
  );
  const area = edge.reduce((n, e) => n + e * e, 0) || 1;
  const room = side * side;
  let dense = low ? 0 : Math.sqrt(room / area);
  const sizes = () =>
    edge.map((e) => {
      const p = Math.round(Math.log2(Math.max(4, e * dense)));
      return 2 ** Math.max(2, Math.min(7, p));
    });
  const used = (l: readonly number[]) => l.reduce((n, v) => n + v * v, 0);
  let s = sizes();
  for (let i = 0; i < 80 && used(s) > room; i++) {
    dense *= 0.93;
    s = sizes();
  }
  if (used(s) > room) throw new Error("too many faces for its texture: use fewer pieces");
  const order = faces
    .map((f, i) => ({
      i,
      s: s[i]!,
      at: `${f.group}${f.hard?.color ?? ""}`,
      y: f.p[0]![1],
      x: f.p[0]![0],
    }))
    .sort(
      (a, b) => b.s - a.s || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) || a.y - b.y || a.x - b.x,
    );
  const out = new Array<Patch>(faces.length);
  let next = 0;
  for (const o of order) {
    // a walk along a Z-shaped curve packs falling powers of two without gaps
    let [x, y] = [0, 0];
    for (let b = 0; b < 12; b++) {
      x |= ((next >> (b * 2)) & 1) << b;
      y |= ((next >> (b * 2 + 1)) & 1) << b;
    }
    out[o.i] = { x: x * 4, y: y * 4, s: o.s };
    next += (o.s / 4) ** 2;
  }
  return out;
}
