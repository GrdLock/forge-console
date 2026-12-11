/**
 * Kart controller: A accelerates, B brakes then reverses, the stick steers. Steering grows
 * with speed, so a standing kart can't spin on the spot.
 */
import { z } from "zod";
import { type GameInput, NO_INPUT } from "../input.ts";
import { clamp, forwardFromYaw, moveToward, scale } from "../math/vec3.ts";
import type { MoveContext, MoveResult } from "../kit/context.ts";
import { definePlayer } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";

export const kartSettings = z.strictObject({
  part: z.literal("player.kart"),
  topSpeed: setting(18, 2, 60, "Top forward speed, m/s"),
  acceleration: setting(12, 1, 100, "Speed gained per second while holding A, m/s²"),
  braking: setting(25, 1, 200, "Speed lost per second while holding B, m/s²"),
  reverseSpeed: setting(5, 0, 20, "Top reverse speed, m/s"),
  coastDrag: setting(4, 0, 50, "Speed lost per second with no pedal held, m/s²"),
  steering: setting(110, 20, 360, "Turn rate at speed, degrees per second"),
});
export type KartSettings = z.output<typeof kartSettings>;

export interface KartState {
  /** Signed speed along the heading, m/s (negative = reversing). */
  readonly speed: number;
  readonly heading: number;
  readonly prevInput: GameInput;
}

export const initialKartState = (heading = 0): KartState => ({
  speed: 0,
  heading,
  prevInput: NO_INPUT,
});

/** Speed (as a share of top speed) at which steering reaches full strength. */
const FULL_STEER_AT = 0.3;

export function stepKart(
  settings: KartSettings,
  state: KartState,
  input: GameInput,
  ctx: MoveContext,
  dt: number,
): MoveResult<KartState> {
  const top = settings.topSpeed * ctx.speedMultiplier;
  let speed = state.speed;

  if (input.a && !input.b) {
    if (speed < 0) speed = moveToward(speed, 0, settings.braking * dt);
    else if (speed < top) speed = Math.min(top, speed + settings.acceleration * dt);
  } else if (input.b && !input.a) {
    speed =
      speed > 0
        ? Math.max(0, speed - settings.braking * dt)
        : Math.max(-settings.reverseSpeed, speed - settings.acceleration * dt);
  } else {
    speed = moveToward(speed, 0, settings.coastDrag * dt);
  }
  // A boost ending must not leave the kart above its normal top speed for long.
  if (speed > top) speed = moveToward(speed, top, settings.braking * dt);

  const steerStrength = clamp(Math.abs(speed) / (settings.topSpeed * FULL_STEER_AT), 0, 1);
  const heading =
    state.heading +
    clamp(input.stick.x, -1, 1) * settings.steering * steerStrength * Math.sign(speed) * dt;

  let vy = ctx.velocity[1];
  if (ctx.grounded) vy = Math.max(0, vy);
  else vy -= ctx.gravity * dt;

  const horizontal = scale(forwardFromYaw(heading), speed);
  return {
    state: { speed, heading, prevInput: input },
    velocity: [horizontal[0], vy, horizontal[2]],
    facingYaw: heading,
    jumped: false,
  };
}

export const kartPart = definePlayer({
  settings: kartSettings,
  description: "Drive: A accelerates, B brakes and reverses, the stick steers",
  canAttack: false,
  movement: (s) => ({ speed: s.topSpeed, jumpHeight: 0 }),
  init: initialKartState,
  step: stepKart,
});
