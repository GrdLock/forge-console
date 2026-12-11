/**
 * A closed race track: a centripetal Catmull-Rom spline through control points, resampled
 * every `spacing` metres. Distance along the track (`s`) runs from the start line, 0 to
 * `length`. Racers, rivals and the bot all find their way with it.
 */
import { type Vec2, add, clamp, dot, leftOf, normalize, scale, sub, vec } from "./vec.ts";

export interface Track {
  /** Centre line, one point every `spacing` metres; points[0] is on the start line. */
  readonly points: readonly Vec2[];
  /** Direction of travel at each point. */
  readonly directions: readonly Vec2[];
  /** How sharply the track bends at each point (1 / radius, metres). */
  readonly curvature: readonly number[];
  readonly length: number;
  readonly spacing: number;
  /** Road width in metres. */
  readonly width: number;
}

/** Where something is relative to the track. */
export interface TrackPosition {
  /** Distance along the centre line, 0 to length. */
  readonly s: number;
  /** Signed distance from the centre line; positive is left of the direction of travel. */
  readonly lateral: number;
}

export function buildTrack(
  control: readonly (readonly [number, number])[],
  width: number,
  spacing = 1,
): Track {
  if (control.length < 4) throw new Error("a track needs at least 4 control points");
  const pts = control.map(([x, y]) => vec(x, y));
  const at = (i: number): Vec2 => pts[((i % pts.length) + pts.length) % pts.length]!;

  // Dense polyline through the spline.
  const dense: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const segment = catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), 48);
    dense.push(...segment);
  }

  // Resample at an even spacing.
  const cumulative = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1]!;
    const b = dense[i % dense.length]!;
    cumulative.push(cumulative[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cumulative[dense.length]!;
  const count = Math.max(8, Math.round(total / spacing));
  const step = total / count;
  const points: Vec2[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const d = k * step;
    while (cumulative[j + 1]! < d) j++;
    const a = dense[j]!;
    const b = dense[(j + 1) % dense.length]!;
    const t = (d - cumulative[j]!) / Math.max(1e-9, cumulative[j + 1]! - cumulative[j]!);
    points.push(vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
  }

  const n = points.length;
  const directions = points.map((_, i) =>
    normalize(sub(points[(i + 1) % n]!, points[(i - 1 + n) % n]!)),
  );
  const raw = directions.map((_, i) => {
    const a = directions[(i - 1 + n) % n]!;
    const b = directions[(i + 1) % n]!;
    const turn = Math.atan2(a.x * b.y - a.y * b.x, dot(a, b));
    return Math.abs(turn) / (2 * step);
  });
  // Smooth over a few metres so a racer reads the bend, not the sampling.
  const curvature = raw.map((_, i) => {
    let sum = 0;
    for (let o = -3; o <= 3; o++) sum += raw[(i + o + n) % n]!;
    return sum / 7;
  });

  return { points, directions, curvature, length: total, spacing: step, width };
}

/** Centripetal Catmull-Rom from p1 to p2 (Barry and Goldman), `steps` points, p2 left out. */
function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, steps: number): Vec2[] {
  const knot = (a: Vec2, b: Vec2) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const lerp = (a: Vec2, b: Vec2, ta: number, tb: number, t: number): Vec2 =>
    add(scale(a, (tb - t) / (tb - ta)), scale(b, (t - ta) / (tb - ta)));
  const out: Vec2[] = [];
  for (let k = 0; k < steps; k++) {
    const t = t1 + ((t2 - t1) * k) / steps;
    const a1 = lerp(p0, p1, t0, t1, t);
    const a2 = lerp(p1, p2, t1, t2, t);
    const a3 = lerp(p2, p3, t2, t3, t);
    const b1 = lerp(a1, a2, t0, t2, t);
    const b2 = lerp(a2, a3, t1, t3, t);
    out.push(lerp(b1, b2, t1, t2, t));
  }
  return out;
}

/** `s` folded into 0..length. */
export const wrapS = (track: Track, s: number): number =>
  ((s % track.length) + track.length) % track.length;

const indexAt = (track: Track, s: number): number =>
  Math.floor(wrapS(track, s) / track.spacing) % track.points.length;

/** The centre-line point at distance `s`, moved `lateral` metres to the left. */
export function pointAt(track: Track, s: number, lateral = 0): Vec2 {
  const n = track.points.length;
  const w = wrapS(track, s);
  const i = Math.floor(w / track.spacing) % n;
  const t = (w - i * track.spacing) / track.spacing;
  const a = track.points[i]!;
  const b = track.points[(i + 1) % n]!;
  const centre = vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  return lateral === 0 ? centre : add(centre, scale(leftOf(directionAt(track, s)), lateral));
}

export const directionAt = (track: Track, s: number): Vec2 => track.directions[indexAt(track, s)]!;

/** Heading in radians at distance `s`. */
export const headingAt = (track: Track, s: number): number => {
  const d = directionAt(track, s);
  return Math.atan2(d.y, d.x);
};

/** The sharpest bend between `s` and `s + ahead`. */
export function maxCurvature(track: Track, s: number, ahead: number): number {
  let max = 0;
  const steps = Math.max(1, Math.ceil(ahead / track.spacing));
  const start = indexAt(track, s);
  for (let k = 0; k <= steps; k++) {
    max = Math.max(max, track.curvature[(start + k) % track.points.length]!);
  }
  return max;
}

/**
 * Where `p` is on the track, searching only near `hint` (the last known `s`), so a racer
 * can't jump to another part of the track that happens to be close.
 */
export function locate(track: Track, p: Vec2, hint: number, window = 30): TrackPosition {
  const n = track.points.length;
  const reach = Math.ceil(window / track.spacing);
  const centre = indexAt(track, hint);
  let best = centre;
  let bestDist = Infinity;
  for (let o = -reach; o <= reach; o++) {
    const i = (centre + o + n) % n;
    const q = track.points[i]!;
    const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  const q = track.points[best]!;
  const dir = track.directions[best]!;
  const rel = sub(p, q);
  const along = clamp(dot(rel, dir), -track.spacing, track.spacing);
  return { s: wrapS(track, best * track.spacing + along), lateral: dot(rel, leftOf(dir)) };
}
