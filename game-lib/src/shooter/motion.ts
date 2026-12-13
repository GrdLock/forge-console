/**
 * Motion scripts: where a flier is a time after it set off, in playfield tiles (0 to 24 across,
 * 0 to 18 down, y down; the playfield moves with the scroll). The path kinds are pure functions
 * of time and their start, so a formation shares one path and every run replays exactly. `dive`
 * and `turn` steer towards the craft step by step (see `steer`); `ground` and `ride` are fixed
 * to the terrain or a mover and never come here.
 */
import type { MoveSpec } from "./data.ts";

export interface Pos {
  x: number;
  y: number;
}

const DEG = Math.PI / 180;
const easeOut = (u: number) => 1 - (1 - u) * (1 - u);

/** Where a kind's own start is: its `x`/`y`, or the wave's column just above the top edge. */
export function startOf(m: MoveSpec, from: number): Pos {
  return { x: m.x ?? from, y: m.y ?? -1.5 };
}

/** A Catmull-Rom curve through points, walked at a steady speed (by chord length). */
function alongPath(
  pts: readonly (readonly [number, number])[],
  speed: number,
  t: number,
  out: Pos,
): void {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    lens.push(l);
    total += l;
  }
  let d = Math.max(0, t) * speed;
  if (d >= total) {
    // past the end it keeps going the way the last stretch went
    const a = pts[pts.length - 2]!;
    const b = pts[pts.length - 1]!;
    const l = Math.max(1e-6, lens[lens.length - 1]!);
    out.x = b[0] + ((b[0] - a[0]) / l) * (d - total);
    out.y = b[1] + ((b[1] - a[1]) / l) * (d - total);
    return;
  }
  let i = 0;
  while (i < lens.length - 1 && d > lens[i]!) d -= lens[i++]!;
  const u = lens[i]! > 0 ? d / lens[i]! : 0;
  const p0 = pts[Math.max(0, i - 1)]!;
  const p1 = pts[i]!;
  const p2 = pts[i + 1]!;
  const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
  const u2 = u * u;
  const u3 = u2 * u;
  for (const k of [0, 1] as const) {
    const v =
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * u +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3);
    if (k === 0) out.x = v;
    else out.y = v;
  }
}

/** The points a swoop flies through: down, a U-turn towards the middle, and back up. */
export function swoopPoints(m: MoveSpec, from: number): [number, number][] {
  const s = startOf(m, from);
  const to = m.to ?? [s.x, 11];
  const side = to[0] < 12 ? 1 : -1;
  return [
    [s.x, s.y],
    [to[0], to[1] - 3],
    [to[0] + side * 1.6, to[1]],
    [to[0] + side * 3.2, to[1] - 3],
    [to[0] + side * 3.2, -4],
  ];
}

/**
 * Where a path kind is `t` seconds after it set off. Returns false for kinds that steer
 * (`dive`, `turn`) or are fixed (`ground`, `ride`): those move in `enemies.ts`.
 */
export function moveAt(m: MoveSpec, from: number, t: number, out: Pos): boolean {
  const s = startOf(m, from);
  const speed = m.speed ?? 4;
  switch (m.kind) {
    case "line": {
      const a = (m.angle ?? 90) * DEG;
      out.x = s.x + Math.cos(a) * speed * t;
      out.y = s.y + Math.sin(a) * speed * t;
      return true;
    }
    case "path": {
      const pts = m.points ?? [
        [s.x, s.y],
        [s.x, 20],
      ];
      alongPath(pts, speed, t, out);
      return true;
    }
    case "swoop":
      alongPath(swoopPoints(m, from), speed, t, out);
      return true;
    case "sine":
    case "snake": {
      const amp = m.amp ?? (m.kind === "snake" ? 5 : 3);
      const freq = m.freq ?? (m.kind === "snake" ? 0.25 : 0.5);
      out.x = s.x + amp * Math.sin(2 * Math.PI * freq * t);
      out.y = s.y + speed * t;
      return true;
    }
    case "hover": {
      const to = m.to ?? [s.x, 5];
      const dist = Math.hypot(to[0] - s.x, to[1] - s.y);
      const tin = Math.max(0.3, dist / speed);
      const hold = m.hold ?? 2.5;
      if (t < tin) {
        const u = easeOut(t / tin);
        out.x = s.x + (to[0] - s.x) * u;
        out.y = s.y + (to[1] - s.y) * u;
      } else if (t < tin + hold) {
        // a little bob while it waits, so it never looks frozen
        out.x = to[0];
        out.y = to[1] + Math.sin((t - tin) * 3) * 0.12;
      } else {
        const k = t - tin - hold;
        const d = speed * 1.4 * k + 2 * k * k;
        const leave = m.leave ?? "up";
        out.x = to[0] + (leave === "left" ? -d : leave === "right" ? d : 0);
        out.y = to[1] + (leave === "up" ? -d : leave === "down" ? d : 0);
      }
      return true;
    }
    case "orbit": {
      const c = m.to ?? [s.x, 6];
      const r = m.r ?? 3;
      const spin = (m.spin ?? 90) * DEG;
      const tin = Math.max(0.3, Math.hypot(c[0] - s.x, c[1] - r - s.y) / speed);
      const hold = m.hold ?? 5;
      if (t < tin) {
        const u = easeOut(t / tin);
        out.x = s.x + (c[0] - s.x) * u;
        out.y = s.y + (c[1] - r - s.y) * u;
        return true;
      }
      const k = Math.min(t - tin, hold);
      const a = -Math.PI / 2 + spin * k;
      out.x = c[0] + Math.cos(a) * r;
      out.y = c[1] + Math.sin(a) * r;
      if (t - tin > hold) out.y += speed * (t - tin - hold);
      return true;
    }
    default:
      return false;
  }
}

/**
 * One step of a steering flier. `dive`: in to its spot, a short wait, a slide onto the craft's
 * column, then straight down fast. `turn`: flies its heading and turns towards the craft at its
 * turn rate for a few seconds, then flies straight on. State lives in `st`.
 */
export interface Steer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  t: number;
  lockX: number;
}

export function newSteer(m: MoveSpec, from: number): Steer {
  const s = startOf(m, from);
  const a = (m.angle ?? 90) * DEG;
  const sp = m.speed ?? 4;
  return { x: s.x, y: s.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, phase: 0, t: 0, lockX: s.x };
}

export function steer(m: MoveSpec, st: Steer, dt: number, craftX: number, craftY: number): void {
  st.t += dt;
  const speed = m.speed ?? 4;
  if (m.kind === "dive") {
    const to = m.to ?? [st.lockX, 4];
    if (st.phase === 0) {
      // in to the spot
      const dx = to[0] - st.x;
      const dy = to[1] - st.y;
      const d = Math.hypot(dx, dy);
      const step = speed * dt;
      if (d <= step) {
        st.x = to[0];
        st.y = to[1];
        st.phase = 1;
        st.t = 0;
      } else {
        st.x += (dx / d) * step;
        st.y += (dy / d) * step;
      }
    } else if (st.phase === 1) {
      // a wait, then it picks the craft's column
      if (st.t > 0.5) {
        st.phase = 2;
        st.t = 0;
        st.lockX = craftX;
      }
    } else if (st.phase === 2) {
      st.x += (st.lockX - st.x) * Math.min(1, dt * 6);
      if (st.t > 0.35) {
        st.phase = 3;
        st.t = 0;
      }
    } else {
      st.vy = Math.min(speed * 3, st.vy + 30 * dt);
      st.y += Math.max(st.vy, speed) * dt;
    }
    return;
  }
  // turn: home for a while, then fly straight
  const turn = (m.turn ?? 90) * DEG;
  if (st.t < 4) {
    const want = Math.atan2(craftY - st.y, craftX - st.x);
    const now = Math.atan2(st.vy, st.vx);
    let d = want - now;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const a = now + Math.max(-turn * dt, Math.min(turn * dt, d));
    st.vx = Math.cos(a) * speed;
    st.vy = Math.sin(a) * speed;
  }
  st.x += st.vx * dt;
  st.y += st.vy * dt;
}
