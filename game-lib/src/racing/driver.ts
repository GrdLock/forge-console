/**
 * The driver: turns a racing line into controls. Rivals and the bot's pilot both use it, so
 * "the pilot can finish" and "a rival drives like this" are the same code. Skill scales how
 * hard it pushes and how early it brakes; a personality changes where on the road it likes to
 * be and whether it takes risks (shortcuts, drifting).
 */
import { clamp } from "../core/math.ts";
import { type RacingLine, lineLat, lineSpeed } from "./line.ts";
import type { Road } from "./track.ts";
import { type Controls, type Vehicle } from "./vehicle.ts";

export interface DriverParams {
  /** 0.5 slow … 1 as fast as the line. */
  readonly skill: number;
  /** Lateral preference (metres) added to the line: a bold driver hugs, a careful one keeps wide. */
  readonly offset: number;
  /** Takes drifts through bends when it can. */
  readonly drifts: boolean;
  /** A fresh pad every step: 0 = never make a mistake, otherwise per-second chance of a wobble. */
  readonly wobble: number;
  /** Fraction of the corner speed it dares (1 = at the limit). */
  readonly nerve: number;
}

export const DEFAULT_DRIVER: DriverParams = {
  skill: 0.9,
  offset: 0,
  drifts: true,
  wobble: 0,
  nerve: 1,
};

export interface DriveInput {
  readonly v: Vehicle;
  readonly road: Road;
  readonly line: RacingLine;
  readonly top: number;
  /** Lateral nudge to dodge things (set by the race), metres. */
  readonly avoid: number;
  /** Extra metres of lateral offset to aim for, for example to head into a branch. */
  readonly aimLat?: number | undefined;
  /** The most speed a closed gate or raised bridge ahead allows, m/s. */
  readonly cap?: number | undefined;
  /** Seconds of noise, 0..1 sample for a wobble. */
  readonly noise: number;
}

export function drive(p: DriverParams, d: DriveInput): Controls {
  const { v, road, line } = d;
  const look = 5 + 0.45 * Math.max(0, v.u);
  const lt = lineLat(line, road, v.s + look) + p.offset + (d.aimLat ?? 0) + d.avoid;
  const half = road.width[Math.min(road.n - 1, Math.floor(v.s / road.h) % road.n)]! / 2;
  const target = clamp(lt, -half + 1.6, half - 1.6);
  const want = Math.atan2(target - v.lat, look);
  const err = want - v.theta * 0.6 - v.phi * 0.4;
  let steer = clamp(err * 3.2, -1, 1);
  steer = clamp(steer + d.noise * p.wobble * 0.6, -1, 1);

  // speed: the slowest the line asks for over the braking distance ahead
  let allowed = Infinity;
  const brakeDist = 8 + (v.u * v.u) / 40;
  for (let k = 0; k <= 6; k++) {
    const ahead = (brakeDist * k) / 6;
    const lim = lineSpeed(line, road, v.s + ahead);
    allowed = Math.min(allowed, lim + ahead * 0.3);
  }
  allowed *= clamp(p.skill, 0.4, 1) * p.nerve;
  allowed = Math.min(allowed, d.top * clamp(p.skill + 0.05, 0.5, 1.05));
  if (d.cap !== undefined) allowed = Math.min(allowed, d.cap);
  const gas = v.u < allowed ? 1 : 0;
  const brake = v.u > allowed * 1.18 + 1.5 ? 1 : 0;
  // drift through a bend that is tight enough to be worth it
  const bend = Math.abs(
    road.curv[Math.min(road.n - 1, Math.floor((v.s + look * 1.5) / road.h) % road.n)]!,
  );
  const dir = Math.sign(
    road.curv[Math.min(road.n - 1, Math.floor((v.s + look) / road.h) % road.n)]!,
  );
  const into = v.driftDir === 0 || v.driftDir === dir;
  const drift =
    p.drifts &&
    v.grounded &&
    v.u > d.top * 0.5 &&
    into &&
    Math.abs(v.lat) < half * 0.75 &&
    (v.driftDir === 0 ? bend > 0.03 : bend > 0.012);
  return { steer: drift && v.driftDir === 0 ? dir * 0.9 : steer, gas, brake, drift };
}
