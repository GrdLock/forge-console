import { describe, expect, it } from "vitest";
import { type GameInput, NO_INPUT, makeInput } from "../input.ts";
import type { Vec3 } from "../math/vec3.ts";
import {
  type MoveContext,
  type PlatformerState,
  initialPlatformerState,
  jumpSpeed,
  platformerSettings,
  stepPlatformer,
} from "./player-platformer.ts";

const DT = 1 / 60;
const GRAVITY = 20;
const settings = platformerSettings.parse({ part: "player.platformer" });

const ctx = (over: Partial<MoveContext> = {}): MoveContext => ({
  velocity: [0, 0, 0],
  grounded: true,
  gravity: GRAVITY,
  cameraYaw: 0,
  speedMultiplier: 1,
  jumpMultiplier: 1,
  ...over,
});

/** Run the controller with a tiny integrator: flat ground at y = 0. */
function simulate(
  inputs: (frame: number) => GameInput,
  frames: number,
  s = settings,
  start: { y?: number; grounded?: boolean } = {},
) {
  let state: PlatformerState = initialPlatformerState();
  let velocity: Vec3 = [0, 0, 0];
  let position: Vec3 = [0, start.y ?? 0, 0];
  let grounded = start.grounded ?? true;
  let maxY = position[1];
  let jumps = 0;
  for (let f = 0; f < frames; f++) {
    const r = stepPlatformer(s, state, inputs(f), ctx({ velocity, grounded }), DT);
    state = r.state;
    velocity = r.velocity;
    if (r.jumped) jumps++;
    position = [
      position[0] + velocity[0] * DT,
      position[1] + velocity[1] * DT,
      position[2] + velocity[2] * DT,
    ];
    if (position[1] <= 0 && start.y === undefined) {
      position = [position[0], 0, position[2]];
      grounded = velocity[1] <= 0;
    } else {
      grounded = false;
    }
    maxY = Math.max(maxY, position[1]);
  }
  return { state, velocity, position, maxY, jumps };
}

describe("player.platformer", () => {
  it("fills in defaults and rejects values outside the limits", () => {
    expect(settings.jumpHeight).toBe(2.5);
    expect(settings.doubleJump).toBe(false);
    expect(
      platformerSettings.safeParse({ part: "player.platformer", jumpHeight: 40 }).success,
    ).toBe(false);
    expect(platformerSettings.safeParse({ part: "player.platformer", wings: true }).success).toBe(
      false,
    );
  });

  it("accelerates up to max speed and no further", () => {
    const forward = makeInput({ stick: { x: 0, y: 1 } });
    const early = simulate(() => forward, 3);
    expect(early.velocity[2]).toBeGreaterThan(0);
    expect(early.velocity[2]).toBeLessThan(settings.maxSpeed);
    const later = simulate(() => forward, 120);
    expect(later.velocity[2]).toBeCloseTo(settings.maxSpeed, 5);
  });

  it("moves relative to the camera", () => {
    const r = stepPlatformer(
      settings,
      initialPlatformerState(),
      makeInput({ stick: { x: 0, y: 1 } }),
      ctx({ cameraYaw: 90 }),
      1,
    );
    expect(r.velocity[0]).toBeCloseTo(settings.maxSpeed);
    expect(r.velocity[2]).toBeCloseTo(0);
    expect(r.facingYaw).toBeCloseTo(90);
  });

  it("does not move diagonally faster than straight", () => {
    const r = stepPlatformer(
      settings,
      initialPlatformerState(),
      makeInput({ stick: { x: 1, y: 1 } }),
      ctx(),
      1,
    );
    expect(Math.hypot(r.velocity[0], r.velocity[2])).toBeCloseTo(settings.maxSpeed);
  });

  it("jumps to the configured height", () => {
    const { maxY } = simulate((f) => makeInput({ a: f < 200 }), 200);
    expect(maxY).toBeGreaterThan(settings.jumpHeight * 0.95);
    expect(maxY).toBeLessThan(settings.jumpHeight * 1.05);
    expect(jumpSpeed(2.5, 20)).toBeCloseTo(10);
  });

  it("makes a short hop when jump is released early", () => {
    const full = simulate((f) => makeInput({ a: f < 200 }), 200);
    const short = simulate((f) => makeInput({ a: f < 3 }), 200);
    expect(short.maxY).toBeLessThan(full.maxY * 0.6);
  });

  it("only jumps once per press while held", () => {
    const { jumps } = simulate(() => makeInput({ a: true }), 240);
    expect(jumps).toBe(1);
  });

  it("can't jump in the air without double jump", () => {
    const state: PlatformerState = { ...initialPlatformerState(), coyote: 0 };
    const r = stepPlatformer(settings, state, makeInput({ a: true }), ctx({ grounded: false }), DT);
    expect(r.jumped).toBe(false);
  });

  it("still jumps just after walking off a ledge (coyote time)", () => {
    const left = stepPlatformer(settings, initialPlatformerState(), NO_INPUT, ctx(), DT);
    // Two frames in the air, well inside 0.1 s of coyote time.
    const air1 = stepPlatformer(settings, left.state, NO_INPUT, ctx({ grounded: false }), DT);
    const air2 = stepPlatformer(
      settings,
      air1.state,
      makeInput({ a: true }),
      ctx({ grounded: false }),
      DT,
    );
    expect(air2.jumped).toBe(true);
  });

  it("remembers a jump pressed just before landing (jump buffer)", () => {
    const pressedInAir = stepPlatformer(
      settings,
      initialPlatformerState(),
      makeInput({ a: true }),
      ctx({ grounded: false, velocity: [0, -5, 0] }),
      DT,
    );
    expect(pressedInAir.jumped).toBe(false);
    const landed = stepPlatformer(
      settings,
      pressedInAir.state,
      makeInput({ a: true }),
      ctx({ grounded: true }),
      DT,
    );
    expect(landed.jumped).toBe(true);
  });

  it("forgets a jump pressed too long before landing", () => {
    let r = stepPlatformer(
      settings,
      initialPlatformerState(),
      makeInput({ a: true }),
      ctx({ grounded: false }),
      DT,
    );
    for (let i = 0; i < 20; i++)
      r = stepPlatformer(settings, r.state, makeInput({ a: true }), ctx({ grounded: false }), DT);
    const landed = stepPlatformer(
      settings,
      r.state,
      makeInput({ a: true }),
      ctx({ grounded: true }),
      DT,
    );
    expect(landed.jumped).toBe(false);
  });

  it("double jumps once when enabled", () => {
    const dbl = platformerSettings.parse({ part: "player.platformer", doubleJump: true });
    // Tap, then tap again while still in the air.
    const twoTaps = (f: number) => makeInput({ a: f < 5 || (f >= 15 && f < 20) });
    expect(simulate(twoTaps, 30, dbl).jumps).toBe(2);
    expect(simulate(twoTaps, 30, settings).jumps).toBe(1);
  });

  it("has less control in the air", () => {
    const right = makeInput({ stick: { x: 1, y: 0 } });
    const ground = stepPlatformer(settings, initialPlatformerState(), right, ctx(), DT);
    const air = stepPlatformer(
      settings,
      initialPlatformerState(),
      right,
      ctx({ grounded: false }),
      DT,
    );
    expect(air.velocity[0]).toBeCloseTo(ground.velocity[0] * settings.airControl);
  });

  it("applies boosts", () => {
    const r = stepPlatformer(
      settings,
      initialPlatformerState(),
      makeInput({ stick: { x: 0, y: 1 }, a: true }),
      ctx({ speedMultiplier: 2, jumpMultiplier: 2 }),
      1,
    );
    expect(r.velocity[2]).toBeCloseTo(settings.maxSpeed * 2);
    expect(r.velocity[1]).toBeCloseTo(jumpSpeed(settings.jumpHeight * 2, GRAVITY));
  });
});
