import { describe, expect, it } from "vitest";
import { WEATHER_SPECS, makeWeather, weatherPosition, wrapAround } from "./weather.ts";

describe("weather", () => {
  it("wrapAround keeps a value within half a box either side", () => {
    for (const v of [-130, -61, 0, 29, 31, 95, 1234.5]) {
      const w = wrapAround(v, 60);
      expect(w).toBeGreaterThanOrEqual(-30);
      expect(w).toBeLessThan(30);
      expect((v - w) % 60).toBeCloseTo(0);
    }
  });

  it("particles stay in a box round the camera and fall as time passes", () => {
    for (const [kind, spec] of Object.entries(WEATHER_SPECS)) {
      const ps = makeWeather(spec, 3);
      expect(ps, kind).toHaveLength(spec.count);
      for (const p of ps.slice(0, 40)) {
        for (const [cx, cz] of [
          [0, 0],
          [500, -300],
        ]) {
          const [x, y, z] = weatherPosition(spec, p, 12.3, cx!, 10, cz!);
          expect(Math.abs(x - cx!), kind).toBeLessThan(spec.box / 2 + spec.sway + 1);
          expect(Math.abs(z - cz!), kind).toBeLessThan(spec.box / 2 + spec.sway + 1);
          expect(y, kind).toBeGreaterThanOrEqual(2);
          expect(y, kind).toBeLessThanOrEqual(10 - 8 + spec.height);
        }
      }
    }
  });
});
