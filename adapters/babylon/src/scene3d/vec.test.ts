import { describe, expect, it } from "vitest";
import {
  basisQuat,
  fbm,
  hexRgb,
  mixRgb,
  norm3,
  rgbHex,
  rng,
  rotateByQuat,
  valueNoise,
} from "./vec.ts";

describe("basisQuat", () => {
  it("maps local x, y and z to side, up and forward", () => {
    const f: [number, number, number] = [1, 0, 0];
    const u: [number, number, number] = [0, 1, 0];
    const q = basisQuat(f, u, [0, 0, 0, 1]);
    const z = rotateByQuat(q, [0, 0, 1]);
    const y = rotateByQuat(q, [0, 1, 0]);
    const x = rotateByQuat(q, [1, 0, 0]);
    expect(z[0]).toBeCloseTo(1);
    expect(y[1]).toBeCloseTo(1);
    // side = up x forward = (0,1,0) x (1,0,0) = (0,0,-1)
    expect(x[2]).toBeCloseTo(-1);
  });

  it("is the identity for the default frame and stays a unit quaternion for a banked one", () => {
    const id = basisQuat([0, 0, 1], [0, 1, 0], [0, 0, 0, 1]);
    expect(id[3]).toBeCloseTo(1);
    const q = basisQuat(norm3([0.3, 0.2, 1]), norm3([0.1, 1, 0.2]), [0, 0, 0, 1]);
    expect(Math.hypot(...q)).toBeCloseTo(1, 5);
  });
});

describe("colours and noise", () => {
  it("round-trips hex and mixes", () => {
    expect(rgbHex(hexRgb("#ff8000"))).toBe("#ff8000");
    expect(mixRgb([0, 0, 0], [1, 1, 1], 0.5)).toEqual([0.5, 0.5, 0.5]);
  });

  it("is deterministic and stays in range", () => {
    const a = rng(5);
    const b = rng(5);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    for (let i = 0; i < 50; i++) {
      const v = fbm(i * 13.7, i * 3.1, 3);
      expect(v).toBeGreaterThanOrEqual(-1.01);
      expect(v).toBeLessThanOrEqual(1.01);
      expect(valueNoise(i, i, 1)).toBe(valueNoise(i, i, 1));
    }
  });
});
