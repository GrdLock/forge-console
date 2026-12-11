/**
 * Racers on the ground plane: how a dog and a car move, and the racing-line driver the rivals
 * use. The player's autopilot for the bot is the same driver, so whatever a rival can do, the
 * bot can test.
 */
import type { TextKey } from "./text.ts";
import { type Track, headingAt, locate, maxCurvature, pointAt } from "./track.ts";
import { type Vec2, add, clamp, fromAngle, scale, wrapAngle } from "./vec.ts";

export type RacerKind = "dog" | "car";

export interface Handling {
  /** m/s on the road. */
  readonly topSpeed: number;
  readonly acceleration: number;
  readonly braking: number;
  /** Fastest turn, radians a second. Also what limits speed in a bend. */
  readonly turnRate: number;
  readonly radius: number;
  /** Share of top speed on the grass. */
  readonly grass: number;
}

/** A dog is nimble; the car is quick on a straight and has to slow right down for a bend. */
export const HANDLING: Readonly<Record<RacerKind, Handling>> = {
  dog: { topSpeed: 15, acceleration: 11, braking: 22, turnRate: 2.8, radius: 1.1, grass: 0.55 },
  car: { topSpeed: 23, acceleration: 7, braking: 20, turnRate: 1.25, radius: 1.8, grass: 0.4 },
};

/** Speed burst from a bone. */
export const BOOST = { seconds: 1.4, factor: 1.3 } as const;

export interface Controls {
  /** -1 (left) to 1 (right). */
  readonly steer: number;
  readonly throttle: number;
  readonly brake: number;
}

export interface Racer {
  readonly id: string;
  readonly kind: RacerKind;
  readonly name: TextKey;
  readonly tint: number;
  readonly player: boolean;
  /** 0 to 1: how well a rival drives (share of top speed it dares). */
  readonly skill: number;
  pos: Vec2;
  heading: number;
  speed: number;
  /** Distance along the track and the side offset. */
  s: number;
  lateral: number;
  /** Times across the start line; -1 on the grid, so crossing it at the start makes 0. */
  lap: number;
  boost: number;
  bones: number;
  /** Rival lane (metres left of the centre line) it is heading for. */
  lane: number;
  /** Rubber band for rivals: a little faster when behind the player, slower when ahead. */
  pace: number;
  finishedAt: number | null;
}

export const progressOf = (r: Racer, track: Track): number => r.lap * track.length + r.s;

export function moveRacer(r: Racer, c: Controls, dt: number, track: Track): void {
  const h = HANDLING[r.kind];
  const offRoad = Math.abs(r.lateral) > track.width / 2;
  const top = h.topSpeed * r.pace * (r.boost > 0 ? BOOST.factor : 1) * (offRoad ? h.grass : 1);

  let speed = r.speed;
  speed += h.acceleration * clamp(c.throttle, 0, 1) * dt;
  if (c.brake > 0) {
    // Brake to a stop, then back up slowly (to get unstuck).
    speed = speed > 0.3 ? speed - h.braking * c.brake * dt : Math.max(-4, speed - 6 * dt);
  } else if (c.throttle <= 0) {
    speed -= Math.sign(speed) * Math.min(Math.abs(speed), 4 * dt);
  }
  if (speed > top) speed = Math.max(top, speed - 20 * dt);

  const grip = clamp(Math.abs(speed) / 4, 0, 1);
  r.heading = wrapAngle(
    r.heading + clamp(c.steer, -1, 1) * h.turnRate * grip * Math.sign(speed || 1) * dt,
  );
  r.speed = speed;
  r.pos = add(r.pos, scale(fromAngle(r.heading), speed * dt));
  r.boost = Math.max(0, r.boost - dt);

  const before = r.s;
  let at = locate(track, r.pos, r.s);
  // A soft wall a little way out from the road: slide back and lose speed.
  const wall = track.width / 2 + 7;
  if (Math.abs(at.lateral) > wall) {
    r.pos = pointAt(track, at.s, Math.sign(at.lateral) * wall);
    r.speed *= 0.85;
    at = locate(track, r.pos, at.s);
  }
  r.s = at.s;
  r.lateral = at.lateral;
  if (r.s - before < -track.length / 2) r.lap += 1;
  else if (r.s - before > track.length / 2) r.lap -= 1;
}

/** The speed a racer can take the track ahead at. */
export function safeSpeed(r: Racer, track: Track): number {
  const h = HANDLING[r.kind];
  const ahead = 6 + Math.max(0, r.speed) * 1.6;
  const bend = maxCurvature(track, r.s, ahead);
  const corner = (h.turnRate * 0.8) / Math.max(bend, 1e-3);
  return Math.min(h.topSpeed * r.pace * r.skill * (r.boost > 0 ? BOOST.factor : 1), corner);
}

/** Follow the racing line: aim a little way ahead in the racer's lane, slow for bends. */
export function drive(r: Racer, track: Track): Controls {
  const look = 5 + Math.max(0, r.speed) * 0.45;
  const lane = clamp(r.lane, -track.width / 2 + 1.5, track.width / 2 - 1.5);
  const target = pointAt(track, r.s + look, lane);
  const want = Math.atan2(target.y - r.pos.y, target.x - r.pos.x);
  const diff = wrapAngle(want - r.heading);
  const limit = safeSpeed(r, track);
  return {
    steer: clamp(diff * 2.5, -1, 1),
    throttle: r.speed < limit ? 1 : 0,
    brake: r.speed > limit + 1.5 ? 1 : 0,
  };
}

export function newRacer(
  fields: Pick<Racer, "id" | "kind" | "name" | "tint" | "player" | "skill"> & {
    readonly s: number;
    readonly lateral: number;
  },
  track: Track,
): Racer {
  return {
    ...fields,
    pos: pointAt(track, fields.s, fields.lateral),
    heading: headingAt(track, fields.s),
    speed: 0,
    lap: -1,
    boost: 0,
    bones: 0,
    lane: fields.lateral,
    pace: 1,
    finishedAt: null,
  };
}
