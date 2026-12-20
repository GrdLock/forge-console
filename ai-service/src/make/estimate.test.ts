import { describe, expect, it } from "vitest";
import { estimateBuild, perGameCap } from "./estimate.ts";

describe("build estimates", () => {
  it("gives a measured range for a family seen in a profile", () => {
    const e = estimateBuild("quick", "racing");
    expect(e.measured).toBe(true);
    expect(e.usdLow).toBeLessThan(e.usdHigh);
    expect(e.minutesLow).toBeLessThanOrEqual(e.minutesHigh);
  });

  it("takes the whole profile range for a family never measured there, and says so", () => {
    const e = estimateBuild("deep", "shooter");
    expect(e.measured).toBe(false);
    expect(e.usdHigh).toBeGreaterThanOrEqual(estimateBuild("deep", "racing").usdHigh);
  });

  it("never promises less than a heavier family cost", () => {
    for (const p of ["quick", "standard", "deep"] as const)
      for (const f of ["platformer", "racing", "adventure", "shooter", "horror", "custom", "x"]) {
        const e = estimateBuild(p, f);
        const all = estimateBuild(p, "unknown");
        expect(e.usdLow).toBeGreaterThanOrEqual(all.usdLow);
        expect(e.usdHigh).toBeLessThanOrEqual(all.usdHigh);
      }
  });

  it("turns a monthly cap into a per-game cap", () => {
    expect(perGameCap(100, 20)).toBe(5);
    expect(perGameCap(100, 0)).toBe(0);
  });
});
