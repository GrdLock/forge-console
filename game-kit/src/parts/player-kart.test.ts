import { describe, expect, it } from "vitest";
import { type GameInput, NO_INPUT, makeInput } from "../input.ts";
import { type KartState, initialKartState, kartSettings, stepKart } from "./player-kart.ts";
import type { MoveContext } from "./player-platformer.ts";

const DT = 1 / 60;
const settings = kartSettings.parse({ part: "player.kart" });
const ctx = (over: Partial<MoveContext> = {}): MoveContext => ({
  velocity: [0, 0, 0],
  grounded: true,
  gravity: 20,
  cameraYaw: 0,
  speedMultiplier: 1,
  jumpMultiplier: 1,
  ...over,
});

function drive(
  input: GameInput,
  seconds: number,
  start: KartState = initialKartState(),
  speedMultiplier = 1,
) {
  let state = start;
  for (let t = 0; t < seconds; t += DT)
    state = stepKart(settings, state, input, ctx({ speedMultiplier }), DT).state;
  return state;
}

describe("player.kart", () => {
  it("accelerates with A up to top speed", () => {
    expect(drive(makeInput({ a: true }), 0.5).speed).toBeCloseTo(settings.acceleration * 0.5, 0);
    expect(drive(makeInput({ a: true }), 10).speed).toBeCloseTo(settings.topSpeed);
  });

  it("brakes with B, then reverses to reverse speed", () => {
    const fast = drive(makeInput({ a: true }), 10);
    const braked = drive(makeInput({ b: true }), 0.2, fast);
    expect(braked.speed).toBeLessThan(fast.speed);
    expect(braked.speed).toBeGreaterThan(0);
    expect(drive(makeInput({ b: true }), 10, fast).speed).toBeCloseTo(-settings.reverseSpeed);
  });

  it("coasts to a stop with no pedal", () => {
    const fast = drive(makeInput({ a: true }), 10);
    expect(drive(NO_INPUT, 10, fast).speed).toBe(0);
  });

  it("can't turn when standing still, and turns at full rate at speed", () => {
    const left = makeInput({ stick: { x: -1, y: 0 } });
    expect(drive(left, 1).heading).toBe(0);
    const fast = drive(makeInput({ a: true }), 10);
    const turned = stepKart(
      settings,
      fast,
      makeInput({ a: true, stick: { x: 1, y: 0 } }),
      ctx(),
      0.5,
    );
    expect(turned.state.heading).toBeCloseTo(settings.steering * 0.5);
  });

  it("steers the other way when reversing", () => {
    const back = drive(makeInput({ b: true }), 10);
    const r = stepKart(settings, back, makeInput({ b: true, stick: { x: 1, y: 0 } }), ctx(), 0.1);
    expect(r.state.heading).toBeLessThan(0);
  });

  it("moves along its heading", () => {
    const fast = drive(makeInput({ a: true }), 10, initialKartState(90));
    const r = stepKart(settings, fast, makeInput({ a: true }), ctx(), DT);
    expect(r.velocity[0]).toBeCloseTo(settings.topSpeed);
    expect(r.velocity[2]).toBeCloseTo(0);
  });

  it("goes faster with a boost and settles back afterwards", () => {
    const boosted = drive(makeInput({ a: true }), 10, initialKartState(), 1.5);
    expect(boosted.speed).toBeCloseTo(settings.topSpeed * 1.5);
    expect(drive(makeInput({ a: true }), 3, boosted).speed).toBeCloseTo(settings.topSpeed);
  });
});
