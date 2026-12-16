/** A small software camera: shows a solid without an engine, for the artist and the judge. */
import { clamp } from "../core/noise.ts";
import { blank } from "../picture.ts";
import type { Picture } from "../render/media.ts";
import type { Solid, SurfaceGroup } from "./build.ts";
import { type Quat, type V3, add, dot, scale, sub, times, turn, unit } from "./vec.ts";

export interface View {
  /** Degrees round it: 0 from the front, 90 from its left side, 180 from behind. */
  readonly yaw: number;
  /** Degrees the camera looks down. */
  readonly pitch: number;
  readonly clip?: string;
  /** How far through the clip, 0 to 1. */
  readonly at?: number;
  readonly tint?: string;
}

/** The corners as the clip has them at that moment. */
export function posed(
  s: Pick<Solid, "pos" | "nor" | "joints" | "weights" | "bones" | "clips">,
  v: Pick<View, "clip" | "at">,
): { pos: Float32Array; nor: Float32Array } {
  const clip = s.clips.find((c) => c.name === v.clip);
  if (!clip) return { pos: s.pos, nor: s.nor };
  const k = Math.round((v.at ?? 0) * (clip.times.length - 1));
  const world: { q: Quat; p: V3; s: V3 }[] = [];
  const body = Math.max(
    1,
    s.bones.findIndex((b) => b.name === "body"),
  );
  s.bones.forEach((b, i) => {
    const up = s.bones.findIndex((c) => c.name === b.parent);
    const own: Quat = clip.turns.get(i)?.[k] ?? [0, 0, 0, 1];
    const squash: V3 = (i === body && clip.squash?.[k]) || [1, 1, 1];
    if (up < 0) {
      world.push({ q: own, p: add(b.at, [0, clip.lift?.[k] ?? 0, 0]), s: squash });
      return;
    }
    const w = world[up]!;
    const d = sub(b.at, s.bones[up]!.at);
    world.push({
      q: times(w.q, own),
      p: add(w.p, turn(w.q, [d[0] * w.s[0], d[1] * w.s[1], d[2] * w.s[2]])),
      s: [w.s[0] * squash[0], w.s[1] * squash[1], w.s[2] * squash[2]],
    });
  });
  const pos = new Float32Array(s.pos.length);
  const nor = new Float32Array(s.nor.length);
  const at = (a: Float32Array, i: number): V3 => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
  for (let i = 0; i < s.pos.length / 3; i++) {
    let p: V3 = [0, 0, 0];
    let n: V3 = [0, 0, 0];
    for (let j = 0; j < 4; j++) {
      const w = s.weights[i * 4 + j]! / 255;
      if (!w) continue;
      const b = s.joints[i * 4 + j]!;
      const o = world[b]!;
      const d = sub(at(s.pos, i), s.bones[b]!.at);
      const moved = add(o.p, turn(o.q, [d[0] * o.s[0], d[1] * o.s[1], d[2] * o.s[2]]));
      p = add(p, scale(moved, w));
      n = add(n, scale(turn(o.q, at(s.nor, i)), w));
    }
    pos.set(p, i * 3);
    nor.set(unit(n), i * 3);
  }
  return { pos, nor };
}

const SUN = unit([0.45, 0.8, 0.5]);

/** `onFace` is told which face each drawn place shows. */
export function viewSolid(
  s: Solid,
  v: View,
  w: number,
  h: number,
  ground: string,
  onFace?: (face: number) => void,
): Picture {
  const { pos, nor } = posed(s, v);
  const out = blank(w, h, ground);
  const deep = new Float32Array(w * h).fill(-Infinity);
  const shown = onFace && new Int32Array(w * h).fill(-1);
  const [yaw, pitch] = [(v.yaw * Math.PI) / 180, (v.pitch * Math.PI) / 180];
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const wide = Math.max(Math.hypot(s.size[0], s.size[2]), 0.01);
  const k = Math.min(
    (w * 0.46) / wide,
    (h * 0.88) / (s.size[1] * cp + wide * 2 * Math.abs(sp) + 1e-6),
  );
  // each corner on the screen, and how near it is
  const scr = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i]!, pos[i + 1]! - s.foot - s.size[1] / 2, pos[i + 2]!];
    const back = x * sy + z * cy;
    scr[i] = w / 2 + (x * cy - z * sy) * k;
    scr[i + 1] = h / 2 - (y * cp - back * sp) * k;
    scr[i + 2] = (y * sp + back * cp) * k;
  }
  const tint = v.tint ?? "#c8c8c8";
  const tone = [1, 3, 5].map((i) => (parseInt(tint.slice(i, i + 2), 16) / 255) * 1.2);
  const T = s.texture;
  for (const [g, list] of Object.entries(s.index) as [SurfaceGroup, Uint32Array][])
    for (let t = 0; t < list.length; t += 3) {
      const [a, b, c] = [list[t]! * 3, list[t + 1]! * 3, list[t + 2]! * 3];
      const [ax, ay] = [scr[a]!, scr[a + 1]!];
      const [bx, by] = [scr[b]!, scr[b + 1]!];
      const [ex, ey] = [scr[c]!, scr[c + 1]!];
      const area = (bx - ax) * (ey - ay) - (by - ay) * (ex - ax);
      // the screen's y runs down, so a face towards us winds the other way
      if (area >= -1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, ex)));
      const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, ex)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, ey)));
      const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, ey)));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const wa = ((bx - px) * (ey - py) - (by - py) * (ex - px)) / area;
          const wb = ((ex - px) * (ay - py) - (ey - py) * (ax - px)) / area;
          const wc = 1 - wa - wb;
          if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
          const z = wa * scr[a + 2]! + wb * scr[b + 2]! + wc * scr[c + 2]!;
          const o = y * w + x;
          if (z <= deep[o]!) continue;
          deep[o] = z;
          if (shown) shown[o] = g === "line" ? -1 : Math.floor(list[t]! / 4);
          if (g === "line") {
            out.rgba.set([24, 20, 28, 255], o * 4);
            continue;
          }
          const uv = (i: number) =>
            wa * s.uv[(a / 3) * 2 + i]! + wb * s.uv[(b / 3) * 2 + i]! + wc * s.uv[(c / 3) * 2 + i]!;
          const n = (i: number) => wa * nor[a + i]! + wb * nor[b + i]! + wc * nor[c + i]!;
          const tx = Math.min(T.w - 1, Math.max(0, Math.floor(uv(0) * T.w)));
          const ty = Math.min(T.h - 1, Math.max(0, Math.floor(uv(1) * T.h)));
          const nn = unit([n(0), n(1), n(2)]);
          const light = g === "glow" ? 1.15 : 0.5 + 0.2 * nn[1] + 0.6 * Math.max(0, dot(nn, SUN));
          for (let i = 0; i < 3; i++) {
            const own = T.rgba[(ty * T.w + tx) * 4 + i]! / 255;
            const c2 = own * light * (g === "tint" || g === "tint2" ? tone[i]! : 1);
            out.rgba[o * 4 + i] = Math.round(clamp(c2) * 255);
          }
          out.rgba[o * 4 + 3] = 255;
        }
    }
  shown?.forEach((f) => f >= 0 && onFace!(f));
  return out;
}
