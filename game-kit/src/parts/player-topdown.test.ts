import { describe, expect, it } from "vitest";
import { NO_INPUT, makeInput } from "../input.ts";
import type { MoveContext } from "./player-platformer.ts";
import { initialTopdownState, stepTopdown, topdownSettings } from "./player-topdown.ts";

const DT = 1 / 60;
const settings = topdownSettings.parse({ part: "player.topdown" });
const ctx = (over: Partial<MoveContext> = {}): MoveContext => ({
  velocity: [0, 0, 0],
  grounded: true,
  gravity: 20,
  cameraYaw: 0,
  speedMultiplier: 1,
  jumpMultiplier: 1,
  ...over,
});

describe("player.topdown", () => {
  it("walks in 8 directions with diagonals no faster than straight lines", () => {
    const straight = stepTopdown(
      settings,
      initialTopdownState(),
      makeInput({ stick: { x: 1, y: 0 } }),
      ctx(),
      1,
    );
    const diagonal = stepTopdown(
      settings,
      initialTopdownState(),
      makeInput({ stick: { x: 1, y: 1 } }),
      ctx(),
      1,
    );
    expect(straight.velocity[0]).toBeCloseTo(settings.maxSpeed);
    expect(Math.hypot(diagonal.velocity[0], diagonal.velocity[2])).toBeCloseTo(settings.maxSpeed);
    expect(diagonal.facingYaw).toBeCloseTo(45);
  });

  it("keeps facing the last direction when stopped", () => {
    const moved = stepTopdown(
      settings,
      initialTopdownState(),
      makeInput({ stick: { x: -1, y: 0 } }),
      ctx(),
      DT,
    );
    const stopped = stepTopdown(settings, moved.state, NO_INPUT, ctx(), DT);
    expect(stopped.facingYaw).toBeCloseTo(-90);
  });

  it("dashes on X, then waits for the cooldown", () => {
    const facing = stepTopdown(
      settings,
      initialTopdownState(),
      makeInput({ stick: { x: 0, y: 1 } }),
      ctx(),
      DT,
    );
    const dash = stepTopdown(settings, facing.state, makeInput({ x: true }), ctx(), DT);
    expect(dash.velocity[2]).toBeCloseTo(settings.dashSpeed);

    // Let the dash end, then press again during the cooldown.
    let r = dash;
    for (let t = 0; t < settings.dashTime + 0.05; t += DT)
      r = stepTopdown(settings, r.state, NO_INPUT, ctx({ velocity: r.velocity }), DT);
    const tooSoon = stepTopdown(
      settings,
      r.state,
      makeInput({ x: true }),
      ctx({ velocity: [0, 0, 0] }),
      DT,
    );
    expect(tooSoon.velocity[2]).toBeLessThan(settings.dashSpeed);

    for (let t = 0; t < settings.dashCooldown + 0.1; t += DT)
      r = stepTopdown(settings, r.state, NO_INPUT, ctx(), DT);
    const again = stepTopdown(settings, r.state, makeInput({ x: true }), ctx(), DT);
    expect(again.velocity[2]).toBeCloseTo(settings.dashSpeed);
  });

  it("does not dash when dash is off", () => {
    const noDash = topdownSettings.parse({ part: "player.topdown", dash: false });
    const r = stepTopdown(noDash, initialTopdownState(), makeInput({ x: true }), ctx(), DT);
    expect(r.velocity[2]).toBe(0);
  });

  it("falls when not on the ground", () => {
    const r = stepTopdown(settings, initialTopdownState(), NO_INPUT, ctx({ grounded: false }), 0.5);
    expect(r.velocity[1]).toBeCloseTo(-10);
  });
});
