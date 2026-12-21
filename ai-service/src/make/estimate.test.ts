import { describe, expect, it } from "vitest";
import { P90_USD, coverage, estimateBuild, perGameCap } from "./estimate.ts";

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

  it("raises the per-game cap to the 90th percentile and checks it against what is left", () => {
    // $5 a month can't pay for a Quick game at the 90th percentile; $20 can
    expect(coverage("quick", 5, 5, 0).covered).toBe(false);
    const twenty = coverage("quick", 20, 5, 0);
    expect(twenty.covered).toBe(true);
    expect(twenty.perGameUsd).toBe(P90_USD.quick);
    // spread over few games the cap is the bigger one
    expect(coverage("quick", 50, 2, 0).perGameUsd).toBe(25);
    // spending uses the month up
    expect(coverage("quick", 20, 5, 14).covered).toBe(false);
    expect(coverage("quick", 20, 5, 13).covered).toBe(true);
    expect(coverage("quick", 20, 5, 99).leftUsd).toBe(0);
    expect(coverage("standard", 20, 5, 0).covered).toBe(false);
    expect(coverage("standard", 50, 5, 0).covered).toBe(true);
  });

  it("the default settings ($20 a month, 5 games) cover a Quick build of every family", () => {
    for (const f of ["platformer", "racing", "adventure", "shooter", "horror", "custom"]) {
      expect(estimateBuild("quick", f).usdLow).toBeGreaterThan(0);
      expect(coverage("quick", 20, 5, 0).covered).toBe(true);
    }
  });
});
