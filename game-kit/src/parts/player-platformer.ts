/**
 * Platformer player controller: run and jump in 3D (or 2.5D with a side camera).
 * The kit owns how movement feels; the adapter owns collision. Each frame the adapter
 * reports the player's velocity and whether it stands on something, and moves the player
 * with the velocity returned here.
 */
import { z } from "zod";
import { type GameInput, NO_INPUT, pressed, stickVector } from "../input.ts";
import {
  type Vec3,
  add,
  forwardFromYaw,
  moveTowardVec,
  rightFromYaw,
  scale,
  yawOf,
} from "../math/vec3.ts";
import { setting } from "../schema-helpers.ts";

export const platformerSettings = z.strictObject({
  part: z.literal("player.platformer"),
  maxSpeed: setting(6, 1, 20, "Top running speed, m/s"),
  acceleration: setting(40, 1, 200, "How fast the player speeds up and slows down, m/s²"),
  airControl: setting(0.6, 0, 1, "Share of acceleration available in the air (0 to 1)"),
  jumpHeight: setting(2.5, 0.5, 12, "Height of a full jump, metres"),
  coyoteTime: setting(0.1, 0, 0.5, "Seconds after leaving a ledge when a jump still works"),
  jumpBuffer: setting(0.12, 0, 0.5, "Seconds a jump press is remembered before landing"),
  jumpCut: setting(
    0.5,
    0.1,
    1,
    "Share of upward speed kept when jump is released early (1 = no short hops)",
  ),
  doubleJump: z.boolean().default(false).describe("Allow one extra jump in the air"),
});
export type PlatformerSettings = z.output<typeof platformerSettings>;

export interface PlatformerState {
  /** Seconds left in which a ground jump is still allowed. */
  readonly coyote: number;
  /** Seconds left on a remembered jump press. */
  readonly buffer: number;
  /** Jumps used since last touching the ground. */
  readonly jumpsUsed: number;
  /** Rising from a jump and the jump button is still held (jump cut not applied yet). */
  readonly rising: boolean;
  readonly facingYaw: number;
  readonly prevInput: GameInput;
}

export const initialPlatformerState = (facingYaw = 0): PlatformerState => ({
  coyote: 0,
  buffer: 0,
  jumpsUsed: 0,
  rising: false,
  facingYaw,
  prevInput: NO_INPUT,
});

export interface MoveContext {
  /** Velocity the adapter measured after last frame's move. */
  readonly velocity: Vec3;
  readonly grounded: boolean;
  /** World gravity, m/s² (positive number). */
  readonly gravity: number;
  /** Camera yaw in degrees: the stick is read relative to it. */
  readonly cameraYaw: number;
  /** Active boost multipliers (1 = none). */
  readonly speedMultiplier: number;
  readonly jumpMultiplier: number;
}

export interface MoveResult<S> {
  readonly state: S;
  readonly velocity: Vec3;
  readonly facingYaw: number;
  readonly jumped: boolean;
}

/** Upward speed needed to reach `height` under `gravity`. */
export const jumpSpeed = (height: number, gravity: number): number =>
  Math.sqrt(2 * gravity * height);

/** Stick direction on the ground plane, relative to the camera. Length 0 to 1. */
export function cameraRelativeMove(input: GameInput, cameraYaw: number): Vec3 {
  const stick = stickVector(input);
  return add(scale(rightFromYaw(cameraYaw), stick.x), scale(forwardFromYaw(cameraYaw), stick.y));
}

export function stepPlatformer(
  settings: PlatformerSettings,
  state: PlatformerState,
  input: GameInput,
  ctx: MoveContext,
  dt: number,
): MoveResult<PlatformerState> {
  const move = cameraRelativeMove(input, ctx.cameraYaw);

  // Horizontal: accelerate toward the target speed; weaker in the air.
  const target = scale(move, settings.maxSpeed * ctx.speedMultiplier);
  const accel = settings.acceleration * (ctx.grounded ? 1 : settings.airControl);
  const horizontal = moveTowardVec([ctx.velocity[0], 0, ctx.velocity[2]], target, accel * dt);

  // Vertical: gravity, landing, jumps.
  let vy = ctx.velocity[1];
  let { coyote, buffer, jumpsUsed, rising } = state;

  if (ctx.grounded) {
    coyote = settings.coyoteTime;
    jumpsUsed = 0;
    if (vy < 0) vy = 0;
  } else {
    coyote = Math.max(0, coyote - dt);
    vy -= ctx.gravity * dt;
  }

  const jumpPressed = pressed(input, state.prevInput, "a");
  buffer = jumpPressed ? settings.jumpBuffer : Math.max(0, buffer - dt);

  let jumped = false;
  const fullJump = jumpSpeed(settings.jumpHeight * ctx.jumpMultiplier, ctx.gravity);
  if (buffer > 0 && (ctx.grounded || coyote > 0) && jumpsUsed === 0) {
    jumped = true;
    jumpsUsed = 1;
  } else if (jumpPressed && settings.doubleJump && !ctx.grounded && jumpsUsed < 2) {
    jumped = true;
    jumpsUsed = 2;
  }
  if (jumped) {
    vy = fullJump;
    coyote = 0;
    buffer = 0;
    rising = true;
  }

  // Variable jump height: letting go early cuts the rise.
  if (rising && !jumped && !input.a && vy > 0) {
    vy *= settings.jumpCut;
    rising = false;
  }
  if (vy <= 0) rising = false;

  const facingYaw = Math.hypot(move[0], move[2]) > 0.1 ? yawOf(move) : state.facingYaw;

  return {
    state: { coyote, buffer, jumpsUsed, rising, facingYaw, prevInput: input },
    velocity: [horizontal[0], vy, horizontal[2]],
    facingYaw,
    jumped,
  };
}
