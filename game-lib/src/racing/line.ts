/**
 * The racing line: for each road, the side offset a good driver aims for and the speed it can
 * hold there. Minimum-curvature by relaxation (the chord through each bend, clamped inside the
 * road), then a speed profile from the corner limit, braking back from each corner and
 * accelerating out of it. Computed once per road and shared by every rival and the pilot.
 */
import { clamp } from "../core/math.ts";
import { FLAG, type Road, SURFACE_PROPS } from "./track.ts";
import { SURFACES } from "../world3d/schema.ts";

export interface RacingLine {
  /** Samples every `step` metres (a multiple of the road's own sample spacing). */
  readonly step: number;
  readonly n: number;
  readonly lat: Float32Array;
  /** Metres a second the line can hold at each sample at class speed 1 (clamped to `top`). */
  readonly speed: Float32Array;
  /** The corner-limited curvature (1/m) of the path, for the pilot and the depth report. */
  readonly kappa: Float32Array;
}

export interface LineOptions {
  readonly top: number;
  /** Lateral acceleration the kart can hold, m/s². */
  readonly aLat: number;
  readonly accel: number;
  readonly brake: number;
}

const MARGIN = 2.2;

export function buildLine(road: Road, opt: LineOptions): RacingLine {
  const stride = Math.max(1, Math.round(2 / road.h));
  const step = stride * road.h;
  const n = road.closed ? Math.floor(road.n / stride) : Math.floor((road.n - 1) / stride) + 1;
  const kap = new Float64Array(n);
  const room = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = i * stride;
    kap[i] = road.curv[k]!;
    const half = road.width[k]! / 2;
    const hard = road.edgeL[k] !== road.edgeR[k] ? 0 : 0;
    room[i] = Math.max(0.5, half - MARGIN - hard);
  }
  const lat = new Float64Array(n);
  const at = (i: number): number =>
    road.closed ? lat[((i % n) + n) % n]! : lat[clamp(i, 0, n - 1)]!;
  for (let iter = 0; iter < 260; iter++) {
    for (let i = road.closed ? 0 : 1; i < (road.closed ? n : n - 1); i++) {
      const target = (at(i - 1) + at(i + 1)) / 2 + (kap[i]! * step * step) / 2;
      const r = room[i]!;
      lat[i] = clamp(lat[i]! * 0.2 + target * 0.8, -r, r);
    }
  }
  if (!road.closed) {
    lat[0] = 0;
    lat[n - 1] = 0;
  }
  // path curvature and corner speed
  const kappa = new Float32Array(n);
  const limit = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const second = (at(i + 1) - 2 * lat[i]! + at(i - 1)) / (step * step);
    const kp = kap[i]! + (road.closed || (i > 0 && i < n - 1) ? second : 0);
    kappa[i] = kp;
    const k = i * stride;
    const surfName = SURFACES[road.surf[k]!] ?? "road";
    const sp = SURFACE_PROPS[surfName] ?? SURFACE_PROPS.road!;
    const gripScale = Math.min(1, sp.grip + 0.15);
    const corner = Math.sqrt((opt.aLat * gripScale) / Math.max(1e-4, Math.abs(kp)));
    limit[i] = Math.min(opt.top * sp.top, corner);
    if ((road.flags[k]! & FLAG.gap) !== 0) limit[i] = opt.top;
  }
  const speed = new Float64Array(limit);
  const steps = road.closed ? n * 2 : n;
  const idx = (i: number): number => (road.closed ? ((i % n) + n) % n : clamp(i, 0, n - 1));
  // backward: braking before corners
  for (let pass = 0; pass < steps; pass++) {
    const i = n - 1 - (pass % n);
    const next = speed[idx(i + 1)]!;
    const can = Math.sqrt(next * next + 2 * opt.brake * 0.7 * step);
    if (can < speed[i]!) speed[i] = can;
  }
  // forward: acceleration out of corners
  for (let pass = 0; pass < steps; pass++) {
    const i = pass % n;
    const prev = speed[idx(i - 1)]!;
    const can = Math.sqrt(prev * prev + 2 * opt.accel * step);
    if (can < speed[i]!) speed[i] = can;
  }
  return { step, n, lat: Float32Array.from(lat), speed: Float32Array.from(speed), kappa };
}

const wrapIndex = (line: RacingLine, road: Road, s: number): number => {
  const f = s / line.step;
  return road.closed ? ((f % line.n) + line.n) % line.n : clamp(f, 0, line.n - 1);
};

function sample(arr: Float32Array, line: RacingLine, road: Road, s: number): number {
  const f = wrapIndex(line, road, s);
  const i = Math.floor(f);
  const j = road.closed ? (i + 1) % line.n : Math.min(line.n - 1, i + 1);
  const t = f - i;
  return arr[i]! + (arr[j]! - arr[i]!) * t;
}

export const lineLat = (line: RacingLine, road: Road, s: number): number =>
  sample(line.lat, line, road, s);
export const lineSpeed = (line: RacingLine, road: Road, s: number): number =>
  sample(line.speed, line, road, s);
export const lineKappa = (line: RacingLine, road: Road, s: number): number =>
  sample(line.kappa, line, road, s);
