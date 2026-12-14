/**
 * How a kart, car or runner moves, in the road's own frame: distance along the road `s`, side
 * offset `lat` (positive right), world height `y`, speed `u`, a heading `phi` and a direction
 * of travel `theta` (both relative to the road, positive right, so a drift is the two parting).
 * Hills, banks, jumps and loops come from the road's frame, not from a physics engine. Nothing
 * here is random and nothing hurts: a hit is a spin, a fall is a lift back to the road.
 */
import { clamp } from "../core/math.ts";
import {
  EDGE,
  FLAG,
  type Frame,
  type Road,
  SURFACE_CODE,
  SURFACE_PROPS,
  frameAt,
  isHardEdge,
} from "./track.ts";
import { SURFACES } from "../world3d/schema.ts";
import type { RacerKind, Tuning } from "./data.ts";

export const DT = 1 / 60;

export interface Stats {
  speed: number;
  accel: number;
  handling: number;
  drift: number;
  offroad: number;
  /** 1 light … 5 heavy. */
  weight: number;
}

export interface Handling {
  readonly top: number;
  readonly accel: number;
  readonly brake: number;
  readonly turn: number;
  readonly grip: number;
  readonly driftTurn: number;
  readonly driftRate: number;
  readonly driftBoost: number;
  readonly offroad: number;
  readonly weight: number;
  readonly radius: number;
  readonly gravity: number;
  readonly boostMult: number;
}

/** Tuning with every number present. */
export type FullTuning = { [K in keyof Tuning]-?: number };

export const DEFAULT_TUNING: FullTuning = {
  topSpeed: 26,
  accel: 14,
  brake: 32,
  turnRate: 1.9,
  grip: 7,
  driftTurn: 2.3,
  gravity: 22,
  boost: 1.35,
  cameraBack: 8,
  cameraUp: 3.6,
  fov: 68,
  countdown: 3,
};

/** The tuning with the library's defaults filled in. */
export function resolveTuning(tuning: Tuning): FullTuning {
  const out: FullTuning = { ...DEFAULT_TUNING };
  for (const k of Object.keys(DEFAULT_TUNING) as (keyof Tuning)[]) {
    const v = tuning[k];
    if (typeof v === "number") out[k] = v;
  }
  return out;
}

const KIND_SCALE: Record<RacerKind, { top: number; accel: number; turn: number; radius: number }> =
  {
    kart: { top: 1, accel: 1, turn: 1, radius: 1.2 },
    car: { top: 1.22, accel: 0.8, turn: 0.62, radius: 1.7 },
    runner: { top: 0.82, accel: 1.25, turn: 1.35, radius: 0.9 },
    boat: { top: 0.95, accel: 0.85, turn: 0.8, radius: 1.5 },
  };

/** The numbers a kart drives with, from its stats, its kind, the tuning and the class's speed scale. */
export function handlingFor(
  stats: Stats,
  kind: RacerKind,
  tuning: Tuning,
  classSpeed: number,
): Handling {
  const t = resolveTuning(tuning);
  const k = KIND_SCALE[kind];
  const d = (v: number) => v - 3;
  return {
    top: t.topSpeed * k.top * classSpeed * (1 + 0.06 * d(stats.speed) + 0.012 * d(stats.weight)),
    accel: t.accel * k.accel * (1 + 0.12 * d(stats.accel) - 0.05 * d(stats.weight)),
    brake: t.brake,
    turn: t.turnRate * k.turn * (1 + 0.08 * d(stats.handling) - 0.03 * d(stats.weight)),
    grip: t.grip,
    driftTurn: t.driftTurn * k.turn * (1 + 0.05 * d(stats.handling)),
    driftRate: 1 + 0.15 * d(stats.drift),
    driftBoost: 0.85 + 0.1 * d(stats.drift) + 0.15,
    offroad: clamp(0.5 + 0.12 * d(stats.offroad) + 0.1, 0.2, 1),
    weight: stats.weight,
    radius: k.radius,
    gravity: t.gravity,
    boostMult: t.boost,
  };
}

export type VehicleEvent =
  | "bump"
  | "wall"
  | "land"
  | "drift-start"
  | "drift-level"
  | "boost"
  | "trick"
  | "spin"
  | "rescue"
  | "rescued"
  | "splash";

export interface Controls {
  /** -1 left … 1 right. */
  readonly steer: number;
  readonly gas: number;
  readonly brake: number;
  readonly drift: boolean;
}
export const NO_CONTROLS: Controls = { steer: 0, gas: 0, brake: 0, drift: false };

export interface Vehicle {
  road: number;
  s: number;
  lat: number;
  /** World height of the kart's base. */
  y: number;
  vy: number;
  grounded: boolean;
  u: number;
  phi: number;
  theta: number;
  steer: number;
  driftDir: -1 | 0 | 1;
  driftT: number;
  driftLevel: number;
  hop: number;
  boost: number;
  boostPower: number;
  spin: number;
  spinAngle: number;
  tricking: number;
  tricked: boolean;
  slip: number;
  slipping: boolean;
  rescue: number;
  safeRoad: number;
  safeS: number;
  safeT: number;
  invuln: number;
  /** Which surface it is on now (index in SURFACES). */
  surface: number;
  prevDrift: boolean;
  prevTrick: boolean;
  /** Speed on the last step along the road, for the camera and effects. */
  vs: number;
  /** Shield from a bubble. */
  shield: boolean;
}

export function newVehicle(road: number, s: number, lat: number, y: number): Vehicle {
  return {
    road,
    s,
    lat,
    y,
    vy: 0,
    grounded: true,
    u: 0,
    phi: 0,
    theta: 0,
    steer: 0,
    driftDir: 0,
    driftT: 0,
    driftLevel: 0,
    hop: 0,
    boost: 0,
    boostPower: 1,
    spin: 0,
    spinAngle: 0,
    tricking: 0,
    tricked: false,
    slip: 0,
    slipping: false,
    rescue: 0,
    safeRoad: road,
    safeS: s,
    safeT: 0,
    invuln: 0,
    surface: 0,
    prevDrift: false,
    prevTrick: false,
    vs: 0,
    shield: false,
  };
}

export interface StepContext {
  readonly roads: readonly Road[];
  readonly handling: Handling;
  /** Sideways push from wind at this place, m/s. */
  readonly wind: number;
  /** True where a lowered drawbridge (or the like) holds the kart up over a gap in the road. */
  readonly solid: (road: number, s: number) => boolean;
  readonly assist: { readonly steering: boolean };
  readonly emit: (event: VehicleEvent) => void;
}

const DRIFT_LEVELS = [0.9, 1.9, 3.0] as const;
const DRIFT_BOOST = [0.7, 1.2, 1.8] as const;
const DRIFT_POWER = [1.2, 1.3, 1.4] as const;

/** World height of the road surface under (s, lat). */
export function groundY(f: Frame, lat: number): number {
  return f.pos[1] + f.side[1] * lat;
}

const surfaceOf = (f: Frame, lat: number): number => {
  const half = f.width / 2;
  return Math.abs(lat) > half ? f.vergeSurf : f.surf;
};

export function startBoost(v: Vehicle, seconds: number, power: number): void {
  if (seconds > v.boost || power > v.boostPower)
    v.boostPower = Math.max(power, v.boost > 0 ? v.boostPower : 1);
  v.boost = Math.max(v.boost, seconds);
}

export function startSpin(v: Vehicle, ctx: StepContext, seconds = 0.8): void {
  if (v.spin > 0 || v.invuln > 0 || v.rescue > 0) return;
  if (v.shield) {
    v.shield = false;
    ctx.emit("bump");
    return;
  }
  v.spin = seconds;
  v.u *= 0.45;
  v.driftDir = 0;
  v.driftT = 0;
  v.driftLevel = 0;
  ctx.emit("spin");
}

/** Fastest a kart may leave the ground upwards, m/s. */
const MAX_LAUNCH = 40;

/** One fixed step of a vehicle. */
export function stepVehicle(v: Vehicle, c: Controls, ctx: StepContext): void {
  const h = ctx.handling;
  const road = ctx.roads[v.road]!;
  const dt = DT;
  const f = frameAt(road, v.s);

  // ---- being carried back to the road ------------------------------------------------------
  if (v.rescue > 0) {
    v.rescue -= dt;
    v.y += 6 * dt;
    v.vy = 0;
    if (v.rescue <= 0) {
      const safe = ctx.roads[v.safeRoad] ?? road;
      const rf = frameAt(safe, v.safeS);
      v.road = v.safeRoad;
      v.s = v.safeS;
      v.lat = 0;
      v.phi = 0;
      v.theta = 0;
      v.u = h.top * 0.3;
      v.y = rf.pos[1];
      v.vy = 0;
      v.grounded = true;
      v.invuln = 1.6;
      v.boost = 0;
      ctx.emit("rescued");
    }
    return;
  }
  if (v.invuln > 0) v.invuln -= dt;

  // ---- controls ----------------------------------------------------------------------------
  const sticky = (f.flags & FLAG.sticky) !== 0;
  const surfName = SURFACES[surfaceOf(f, v.lat)] ?? "road";
  const sp = SURFACE_PROPS[surfName] ?? SURFACE_PROPS.road!;
  v.surface = surfaceOf(f, v.lat);
  const offroadAmount = 1 - sp.top;
  const topHere = h.top * (1 - offroadAmount * (1 - h.offroad * 0.8));
  let steerIn = clamp(c.steer, -1, 1);
  const half = f.width / 2;
  if (ctx.assist.steering && v.grounded) {
    // gently back toward the road when near an edge or pointing off it
    const edge = Math.abs(v.lat) / half;
    if (edge > 0.7 || Math.abs(v.theta) > 0.45) {
      const want =
        -Math.sign(v.lat) * clamp((edge - 0.55) * 1.6, 0, 1) - clamp(v.theta, -1, 1) * 0.4;
      steerIn = clamp(steerIn + want * 0.6, -1, 1);
    }
  }
  const rate =
    Math.abs(steerIn) > Math.abs(v.steer) || Math.sign(steerIn) !== Math.sign(v.steer) ? 9 : 14;
  v.steer += (steerIn - v.steer) * Math.min(1, dt * rate);

  // ---- drift -------------------------------------------------------------------------------
  const driftPress = c.drift && !v.prevDrift;
  v.prevDrift = c.drift;
  if (v.grounded && v.spin <= 0) {
    if (driftPress && v.driftDir === 0 && v.u > h.top * 0.45 && Math.abs(steerIn) > 0.25) {
      v.driftDir = steerIn > 0 ? 1 : -1;
      v.driftT = 0;
      v.driftLevel = 0;
      v.hop = 0.22;
      v.vy = 2.2;
      v.grounded = !sticky;
      ctx.emit("drift-start");
    }
    if (v.driftDir !== 0) {
      if (!c.drift || v.u < h.top * 0.3) {
        if (v.driftLevel > 0) {
          const i = v.driftLevel - 1;
          startBoost(v, DRIFT_BOOST[i]! * h.driftBoost, DRIFT_POWER[i]!);
          ctx.emit("boost");
        }
        v.driftDir = 0;
        v.driftT = 0;
        v.driftLevel = 0;
      } else {
        const into = v.steer * v.driftDir;
        v.driftT += dt * h.driftRate * (0.75 + 0.35 * into);
        const level = DRIFT_LEVELS.filter((t) => v.driftT >= t).length;
        if (level > v.driftLevel) {
          v.driftLevel = level;
          ctx.emit("drift-level");
        }
      }
    }
  } else if (!c.drift && v.driftDir !== 0) {
    v.driftDir = 0;
    v.driftT = 0;
    v.driftLevel = 0;
  }
  if (v.hop > 0) v.hop -= dt;

  // ---- speed -------------------------------------------------------------------------------
  const boosting = v.boost > 0;
  const top = topHere * (boosting ? v.boostPower * (h.boostMult / 1.35) : 1);
  if (v.spin > 0) {
    v.spin -= dt;
    v.spinAngle = (v.spinAngle + dt * 11) % (Math.PI * 2);
    v.u = Math.max(0, v.u - 14 * dt);
    if (v.spin <= 0) v.spinAngle = 0;
  } else {
    const gas = boosting ? 1 : clamp(c.gas, 0, 1);
    if (c.brake > 0 && !boosting) {
      v.u = v.u > 0.5 ? v.u - h.brake * c.brake * dt : Math.max(-6, v.u - 7 * dt);
    } else if (gas > 0) {
      v.u += h.accel * gas * (boosting ? 2.6 : 1) * dt * (v.grounded ? 1 : 0.2);
    } else {
      v.u -= Math.sign(v.u) * Math.min(Math.abs(v.u), 4.5 * dt);
    }
    if (v.u > top) v.u = Math.max(top, v.u - (boosting ? 8 : 26) * dt);
    if (v.driftDir !== 0) v.u = Math.max(0, v.u - 0.6 * dt);
  }
  if (v.boost > 0) {
    v.boost -= dt;
    if (v.boost <= 0) v.boostPower = 1;
  }

  // ---- steering ----------------------------------------------------------------------------
  const speedFactor = 1 / (1 + (Math.abs(v.u) / h.top) * 0.9);
  let omega = 0;
  if (v.spin <= 0) {
    if (v.driftDir !== 0) {
      omega = h.driftTurn * v.driftDir * (0.85 + 0.35 * v.steer * v.driftDir);
    } else {
      omega = v.steer * h.turn * (0.45 + 0.9 * speedFactor) * (v.grounded ? 1 : 0.35);
    }
    if (v.u < 0) omega = -omega;
    omega *= clamp(Math.abs(v.u) / 3, 0, 1) * clamp(0.5 + sp.grip, 0.6, 1.4);
  }
  // wind pushes sideways
  const windLat = ctx.wind * 0.35;

  // ---- heading, direction of travel, position ---------------------------------------------
  const kappa = f.curv;
  const along = Math.max(0.3, 1 - kappa * v.lat);
  const sDot = (v.u * Math.cos(v.theta)) / along;
  v.phi += omega * dt - kappa * sDot * dt;
  v.theta -= kappa * sDot * dt;
  const gripRate = (v.driftDir !== 0 ? 2.4 : h.grip) * sp.grip * (v.grounded ? 1 : 0.1);
  v.theta += (v.phi - v.theta) * Math.min(1, gripRate * dt);
  v.phi = clamp(v.phi, -1.9, 1.9);
  v.theta = clamp(v.theta, -1.9, 1.9);

  const prevY = v.y;
  v.vs = sDot;
  v.s += sDot * dt;
  v.lat += (v.u * Math.sin(v.theta) + windLat) * dt;
  if (road.closed) v.s = ((v.s % road.length) + road.length) % road.length;
  else v.s = clamp(v.s, 0, road.length);

  // ---- edges: walls bounce, verges slow, cliffs drop ---------------------------------------
  const f2 = frameAt(road, v.s);
  const half2 = f2.width / 2;
  const inGap = (f2.flags & FLAG.gap) !== 0 && !ctx.solid(v.road, v.s);
  const side = v.lat > 0 ? 1 : -1;
  const edge = side > 0 ? f2.edgeR : f2.edgeL;
  const lowToRoad = v.y - groundY(f2, v.lat) < 1.2;
  const cliff = edge === EDGE.cliff;
  const limit = half2 + (isHardEdge(edge) ? 0.55 : cliff ? 0.35 : f2.verge);
  if (!inGap && Math.abs(v.lat) > limit && !sticky && (lowToRoad || !v.grounded)) {
    if (cliff) {
      if (v.grounded) {
        v.grounded = false;
        v.vy = 0;
        v.y = groundY(f2, v.lat);
      }
    } else {
      v.lat = side * limit;
      const into = Math.max(0, Math.sin(v.theta) * side);
      if (isHardEdge(edge) && into > 0.05) {
        v.u *= 1 - Math.min(0.45, 0.06 + 0.45 * into);
        ctx.emit("wall");
        v.theta = -v.theta * 0.25;
        v.phi *= 0.6;
        v.driftDir = 0;
        v.driftT = 0;
        v.driftLevel = 0;
      } else {
        v.theta *= 0.7;
        v.phi *= 0.85;
        v.u *= 0.995;
      }
    }
  }

  // ---- ground, air, landing ----------------------------------------------------------------
  const yg = groundY(f2, v.lat);
  const supported =
    !inGap &&
    (Math.abs(v.lat) <= half2 + (cliff ? 0.35 : isHardEdge(edge) ? 0.7 : f2.verge + 0.2) || sticky);
  if (sticky) {
    v.grounded = true;
    v.y = yg;
    v.vy = 0;
  } else if (v.grounded) {
    if (supported) {
      const yb = prevY + (v.vy - h.gravity * dt) * dt;
      if (yb > yg + 0.012 && v.hop <= 0) {
        v.grounded = false;
        v.vy -= h.gravity * dt;
        v.y = yb;
      } else if (v.hop > 0 && v.vy > 0) {
        v.grounded = false;
        v.vy -= h.gravity * dt;
        v.y = Math.max(yg, prevY + v.vy * dt);
      } else {
        v.y = yg;
        // the climb rate the kart leaves a crest with; a boosted kart on a steep step must not be
        // thrown out of the world (it once flew at a thousand metres a second for a whole race)
        v.vy = clamp((yg - prevY) / dt, -MAX_LAUNCH, MAX_LAUNCH);
      }
    } else {
      v.grounded = false;
      v.vy = Math.min(v.vy, 0);
      v.y = prevY;
    }
  }
  if (!v.grounded && !sticky) {
    v.vy -= h.gravity * dt;
    v.y += v.vy * dt;
    // a trick in the air
    const trickPress = c.drift && !v.prevTrick;
    v.prevTrick = c.drift;
    if (trickPress && v.tricking <= 0 && v.y - yg > 0.6) {
      v.tricking = 0.7;
      v.tricked = true;
      ctx.emit("trick");
    }
    if (v.tricking > 0) v.tricking -= dt;
    const gap = v.y - yg;
    if (supported && gap <= 0 && v.vy <= 0.5) {
      if (gap > -1.6 || v.hop > 0 || v.vy > -2) {
        v.y = yg;
        const impact = -v.vy;
        v.grounded = true;
        v.vy = 0;
        v.hop = 0;
        if (impact > 5) ctx.emit("land");
        if (v.tricked) {
          startBoost(v, 0.9, 1.25);
          ctx.emit("boost");
        }
        v.tricked = false;
        v.tricking = 0;
      } else {
        // hit the far lip of a gap
        beginRescue(v, ctx);
      }
    } else if (v.y < yg - 14 || v.y < f2.pos[1] - 40 || v.y > yg + 90) {
      beginRescue(v, ctx);
    }
  } else {
    v.prevTrick = c.drift;
    v.tricked = false;
  }

  // ---- remember a safe place to come back to -----------------------------------------------
  if (v.grounded && !inGap && Math.abs(v.lat) < half2 - 1 && v.spin <= 0) {
    v.safeT += dt;
    if (v.safeT > 0.5) {
      v.safeT = 0;
      v.safeRoad = v.road;
      v.safeS = Math.max(0, v.s - 4);
    }
  }
  if (surfName === "shallow-water" && v.grounded && v.u > 6) ctx.emit("splash");
}

function beginRescue(v: Vehicle, ctx: StepContext): void {
  if (v.rescue > 0) return;
  v.rescue = 1.4;
  v.driftDir = 0;
  v.driftT = 0;
  v.driftLevel = 0;
  v.spin = 0;
  v.boost = 0;
  v.tricked = false;
  v.tricking = 0;
  ctx.emit("rescue");
}

export const surfaceCode = (name: string): number => SURFACE_CODE[name] ?? 0;
