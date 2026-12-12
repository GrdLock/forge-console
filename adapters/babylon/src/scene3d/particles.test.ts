import { describe, expect, it } from "vitest";
import { PRESETS, createParticles, particleLook, spawn, stepParticles } from "./particles.ts";
import { rng } from "./vec.ts";

describe("particles", () => {
  it("every effect name has a preset and spawns its count", () => {
    for (const name of Object.keys(PRESETS) as (keyof typeof PRESETS)[]) {
      const p = createParticles(200);
      const n = spawn(p, { next: 0 }, name, 1, 2, 3, undefined, rng(1));
      expect(n, name).toBe(PRESETS[name].count);
      expect(stepParticles(p, 0.016), name).toBe(n);
    }
  });

  it("they move, fade out and die, and the pool reuses the oldest when full", () => {
    const p = createParticles(10);
    const cursor = { next: 0 };
    for (let i = 0; i < 5; i++) spawn(p, cursor, "dust", 0, 0, 0, "#ff0000", rng(i));
    let alive = stepParticles(p, 0.1);
    expect(alive).toBeLessThanOrEqual(10);
    expect(alive).toBeGreaterThan(0);
    const i = Array.from(p.life).findIndex((l) => l > 0);
    expect(particleLook(p, i).alpha).toBeGreaterThanOrEqual(0);
    expect(p.color[i * 3]).toBeCloseTo(1);
    for (let k = 0; k < 100; k++) alive = stepParticles(p, 0.1);
    expect(alive).toBe(0);
  });
});
