/**
 * A turtle for Whizzwood's tracks: a closed road is written as straights and arcs, a height
 * profile and banks, and the builder turns it into the control points `racing.track` wants.
 * Two straights marked `flex` stretch or shrink so that the road comes back to where it started.
 *
 * Headings: 0 faces +Z (forward), turning right turns towards +X. Lengths are metres.
 */
type Pt = [number, number, number];

export type Seg =
  | { k: "S"; len: number; flex?: boolean }
  /** An arc: `deg` positive turns right, negative left; `r` is the radius; `bank` in degrees. */
  | { k: "T"; deg: number; r: number; bank?: number }
  /** A vertical loop of radius `r` that ends `shift` metres to the right of where it began. */
  | { k: "L"; r: number; shift: number };

export const S = (len: number, flex = false): Seg => ({ k: "S", len, flex });
export const T = (deg: number, r: number, bank = 0): Seg => ({ k: "T", deg, r, bank });
export const L = (r: number, shift: number): Seg => ({ k: "L", r, shift });

export interface CoursePlan {
  segs: Seg[];
  /** [share of the lap 0 to 1, height] key points; the profile wraps back to the first one. */
  heights?: [number, number][];
  /** Control points per straight metre (default one per 28 m). */
  spacing?: number;
}

interface Sample {
  s: number;
  x: number;
  z: number;
  heading: number;
  bank: number;
  /** Height above the road profile at the loop's start, for loop samples. */
  dy?: number;
  /** Distance the profile is read at (the loop reads it at its start). */
  sh?: number;
}

export interface Course {
  readonly length: number;
  readonly points: Pt[];
  readonly banks: [number, number][];
  /** A world point at distance `s` along the road and `lat` to the right (metres), at height y. */
  at(s: number, lat?: number, y?: number): Pt;
  /** The height of the road at `s`. */
  heightAt(s: number): number;
  /** Where each segment starts (distance), for placing things by bend. */
  readonly starts: number[];
}

const rad = (d: number) => (d * Math.PI) / 180;
const smooth = (t: number) => t * t * (3 - 2 * t);

function walk(
  segs: Seg[],
  spacing: number,
): { samples: Sample[]; length: number; endX: number; endZ: number } {
  const samples: Sample[] = [];
  let x = 0;
  let z = 0;
  let h = 0;
  let s = 0;
  for (const seg of segs) {
    if (seg.k === "S") {
      const n = Math.max(1, Math.round(seg.len / spacing));
      for (let i = 0; i < n; i++) {
        const d = (seg.len * i) / n;
        samples.push({
          s: s + d,
          x: x + Math.sin(h) * d,
          z: z + Math.cos(h) * d,
          heading: h,
          bank: 0,
        });
      }
      x += Math.sin(h) * seg.len;
      z += Math.cos(h) * seg.len;
      s += seg.len;
    } else if (seg.k === "L") {
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        const f = Math.sin(a) * seg.r;
        const lat = (seg.shift * i) / n;
        samples.push({
          s: s + (Math.PI * 2 * seg.r * i) / n,
          x: x + Math.sin(h) * f + Math.cos(h) * lat,
          z: z + Math.cos(h) * f - Math.sin(h) * lat,
          heading: h,
          bank: 0,
          dy: seg.r * (1 - Math.cos(a)),
          sh: s,
        });
      }
      x += Math.cos(h) * seg.shift;
      z -= Math.sin(h) * seg.shift;
      s += Math.PI * 2 * seg.r;
    } else {
      const sign = seg.deg >= 0 ? 1 : -1;
      const total = rad(Math.abs(seg.deg));
      const arc = total * seg.r;
      const n = Math.max(2, Math.ceil(Math.abs(seg.deg) / 11));
      // centre of the arc: to the right of the heading for a right turn
      const cx = x + Math.cos(h) * seg.r * sign;
      const cz = z - Math.sin(h) * seg.r * sign;
      for (let i = 0; i < n; i++) {
        const a = (total * i) / n;
        const hh = h + sign * a;
        // the point at angle a on the circle
        const px = cx - Math.cos(hh) * seg.r * sign;
        const pz = cz + Math.sin(hh) * seg.r * sign;
        // bank ramps in over the first and last fifth of the arc
        const u = i / (n - 1);
        const ramp = Math.min(1, u / 0.25, (1 - u) / 0.25);
        samples.push({
          s: s + (arc * i) / n,
          x: px,
          z: pz,
          heading: hh,
          bank: (seg.bank ?? 0) * sign * smooth(Math.max(0, ramp)),
        });
      }
      const he = h + sign * total;
      x = cx - Math.cos(he) * seg.r * sign;
      z = cz + Math.sin(he) * seg.r * sign;
      h = he;
      s += arc;
    }
  }
  return { samples, length: s, endX: x, endZ: z };
}

export function course(plan: CoursePlan): Course {
  const spacing = plan.spacing ?? 28;
  // close the loop: straights stretch and arcs widen or tighten a little (straights first), by
  // the smallest change that brings the road back to where it began (a Newton step on the two
  // numbers that miss: east and north)
  const segs: Seg[] = plan.segs.map((s) => ({ ...s }));
  // the turns must add to a whole number of full turns: 360 for a loop, 0 for a figure-8 (the road
  // then crosses itself, and the height profile has to lift one pass over the other)
  let heading = 0;
  for (const seg of segs) if (seg.k === "T") heading += rad(seg.deg);
  if (Math.abs(heading - Math.round(heading / (Math.PI * 2)) * Math.PI * 2) > 1e-6)
    throw new Error(
      `the turns add to ${((heading * 180) / Math.PI).toFixed(1)} degrees, not a whole turn`,
    );
  type Knob = {
    seg: { len?: number; r?: number };
    key: "len" | "r";
    lo: number;
    hi: number;
    w: number;
  };
  const knobs: Knob[] = [];
  for (const seg of segs) {
    if (seg.k === "S") knobs.push({ seg, key: "len", lo: 20, hi: seg.len * 2.5, w: 1 });
    else if (seg.k === "T") knobs.push({ seg, key: "r", lo: seg.r * 0.88, hi: seg.r * 1.12, w: 3 });
  }
  const miss = (): [number, number] => {
    const e = walk(segs, spacing);
    return [e.endX, e.endZ];
  };
  for (let it = 0; it < 60; it++) {
    const [fx, fz] = miss();
    if (Math.hypot(fx, fz) < 0.05) break;
    // Jacobian by finite differences
    const jx: number[] = [];
    const jz: number[] = [];
    for (const k of knobs) {
      const v = k.seg[k.key]!;
      k.seg[k.key] = v + 0.5;
      const [ax, az] = miss();
      k.seg[k.key] = v;
      jx.push((ax - fx) / 0.5);
      jz.push((az - fz) / 0.5);
    }
    // only knobs that can still move in the useful direction take part
    let mxx = 0;
    let mxz = 0;
    let mzz = 0;
    knobs.forEach((k, n) => {
      const v = k.seg[k.key]!;
      const free = v > k.lo + 0.01 && v < k.hi - 0.01;
      if (!free) return;
      mxx += (jx[n]! * jx[n]!) / k.w;
      mxz += (jx[n]! * jz[n]!) / k.w;
      mzz += (jz[n]! * jz[n]!) / k.w;
    });
    const det = mxx * mzz - mxz * mxz;
    if (Math.abs(det) < 1e-9) break;
    const lx = (-fx * mzz + fz * mxz) / det;
    const lz = (mxx * -fz - mxz * -fx) / det;
    knobs.forEach((k, n) => {
      const v = k.seg[k.key]!;
      const free = v > k.lo + 0.01 && v < k.hi - 0.01;
      if (!free) return;
      const step = (jx[n]! * lx + jz[n]! * lz) / k.w;
      k.seg[k.key] = Math.min(k.hi, Math.max(k.lo, v + step * 0.9));
    });
  }
  const [rx, rz] = miss();
  const residual = Math.hypot(rx, rz);
  if (residual > 0.5)
    throw new Error(
      `the loop will not close (${residual.toFixed(0)} m off): change the turns or the straights`,
    );
  const { samples, length } = walk(segs, spacing);

  const keys = [...(plan.heights ?? [[0, 0]])]
    .map(([t, y]) => [t * length, y] as [number, number])
    .sort((p, q) => p[0] - q[0]);
  if (keys[0]![0] > 0) keys.unshift([0, keys[keys.length - 1]![1]]);
  keys.push([length, keys[0]![1]]);
  const heightAt = (s: number): number => {
    const d = ((s % length) + length) % length;
    for (let i = 0; i < keys.length - 1; i++) {
      const [d0, y0] = keys[i]!;
      const [d1, y1] = keys[i + 1]!;
      if (d >= d0 && d <= d1) return d1 === d0 ? y0 : y0 + (y1 - y0) * smooth((d - d0) / (d1 - d0));
    }
    return keys[0]![1];
  };

  const points: Pt[] = samples.map((p) => [
    round(p.x),
    round(p.z),
    round(heightAt(p.sh ?? p.s) + (p.dy ?? 0)),
  ]);
  // a road's banks ease from one listed control point to the next, so a banked arc is listed with
  // a zero on each side of it and the straights between stay level
  const banks: [number, number][] = [];
  samples.forEach((p, i) => {
    const near = [-1, 0, 1].some((d) => Math.abs(samples[i + d]?.bank ?? 0) > 0.5);
    if (near) banks.push([i, round(p.bank)]);
  });
  if (banks.length > 80) throw new Error(`${banks.length} banked control points (80 at most)`);

  const starts: number[] = [];
  {
    let d = 0;
    for (const sg of segs) {
      starts.push(d);
      d += sg.k === "S" ? sg.len : sg.k === "L" ? Math.PI * 2 * sg.r : rad(Math.abs(sg.deg)) * sg.r;
    }
  }
  const at = (s: number, lat = 0, y?: number): Pt => {
    const d = ((s % length) + length) % length;
    let i = 0;
    while (i < samples.length - 1 && samples[i + 1]!.s <= d) i++;
    const p = samples[i]!;
    const q = samples[(i + 1) % samples.length]!;
    const qs = i + 1 < samples.length ? q.s : length;
    const t = qs === p.s ? 0 : (d - p.s) / (qs - p.s);
    const qx = i + 1 < samples.length ? q.x : samples[0]!.x;
    const qz = i + 1 < samples.length ? q.z : samples[0]!.z;
    const x = p.x + (qx - p.x) * t;
    const z = p.z + (qz - p.z) * t;
    let dh = q.heading - p.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const hd = p.heading + dh * t;
    // right of the heading
    return [round(x + Math.cos(hd) * lat), round(z - Math.sin(hd) * lat), round(y ?? heightAt(d))];
  };
  return { length, points, banks, at, heightAt, starts };
}

const round = (v: number): number => Math.round(v * 10) / 10;
