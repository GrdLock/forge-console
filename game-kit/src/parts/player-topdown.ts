/**
 * Top-down player controller: walk in 8 directions, optional dash on X. B attacks: the
 * session passes the hit to nearby entities.
 */
import { z } from "zod";
import { type GameInput, NO_INPUT, pressed } from "../input.ts";
import { type Vec3, forwardFromYaw, moveTowardVec, scale, yawOf } from "../math/vec3.ts";
import type { MoveContext, MoveResult } from "../kit/context.ts";
import { definePlayer } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";
import { cameraRelativeMove } from "./player-platformer.ts";

export const topdownSettings = z.strictObject({
  part: z.literal("player.topdown"),
  maxSpeed: setting(5, 1, 20, "Top walking speed, m/s"),
  acceleration: setting(50, 1, 200, "How fast the player speeds up and slows down, m/s²"),
  dash: z.boolean().default(true).describe("Dash with the X button"),
  dashSpeed: setting(14, 2, 40, "Speed during a dash, m/s"),
  dashTime: setting(0.15, 0.05, 1, "How long a dash lasts, seconds"),
  dashCooldown: setting(0.6, 0, 5, "Seconds before the next dash"),
});
export type TopdownSettings = z.output<typeof topdownSettings>;

export interface TopdownState {
  readonly dashLeft: number;
  readonly cooldown: number;
  readonly facingYaw: number;
  readonly prevInput: GameInput;
}

export const initialTopdownState = (facingYaw = 0): TopdownState => ({
  dashLeft: 0,
  cooldown: 0,
  facingYaw,
  prevInput: NO_INPUT,
});

export function stepTopdown(
  settings: TopdownSettings,
  state: TopdownState,
  input: GameInput,
  ctx: MoveContext,
  dt: number,
): MoveResult<TopdownState> {
  const move = cameraRelativeMove(input, ctx.cameraYaw);
  const moving = Math.hypot(move[0], move[2]) > 0.1;
  const facingYaw = moving ? yawOf(move) : state.facingYaw;

  let dashLeft = Math.max(0, state.dashLeft - dt);
  let cooldown = Math.max(0, state.cooldown - dt);
  if (settings.dash && pressed(input, state.prevInput, "x") && cooldown === 0) {
    dashLeft = settings.dashTime;
    cooldown = settings.dashCooldown + settings.dashTime;
  }

  let horizontal: Vec3;
  if (dashLeft > 0) {
    horizontal = scale(forwardFromYaw(facingYaw), settings.dashSpeed * ctx.speedMultiplier);
  } else {
    const target = scale(move, settings.maxSpeed * ctx.speedMultiplier);
    horizontal = moveTowardVec(
      [ctx.velocity[0], 0, ctx.velocity[2]],
      target,
      settings.acceleration * dt,
    );
  }

  let vy = ctx.velocity[1];
  if (ctx.grounded) vy = Math.max(0, vy);
  else vy -= ctx.gravity * dt;

  return {
    state: { dashLeft, cooldown, facingYaw, prevInput: input },
    velocity: [horizontal[0], vy, horizontal[2]],
    facingYaw,
    jumped: false,
  };
}

export const topdownPart = definePlayer({
  settings: topdownSettings,
  description: "Walk in any direction seen from above; X dashes, B attacks",
  canAttack: true,
  movement: (s) => ({ speed: s.maxSpeed, jumpHeight: 0 }),
  init: initialTopdownState,
  step: stepTopdown,
});
