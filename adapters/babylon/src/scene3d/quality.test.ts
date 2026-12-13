import { describe, expect, it } from "vitest";
import { TIERS, TIER_SETTINGS, TierGovernor, lowerTier, percentile, tierOf } from "./quality.ts";

describe("the look tiers", () => {
  it("get lighter from High to Low: Low has no shadows, bumps or bloom", () => {
    const { low, medium, high } = TIER_SETTINGS;
    expect(low.shadowMap).toBe(0);
    expect(low.bump).toBe(false);
    expect(low.bloom).toBe(false);
    expect(low.lights).toBe(0);
    expect(medium.shadowMap).toBeGreaterThan(0);
    expect(medium.bump && medium.bloom).toBe(true);
    expect(high.shadowMap).toBeGreaterThanOrEqual(medium.shadowMap);
    expect(high.textureSize).toBeGreaterThan(medium.textureSize);
    expect(medium.textureSize).toBeGreaterThan(low.textureSize);
    expect(high.lights).toBeGreaterThanOrEqual(medium.lights);
  });

  it("names: normal means medium, anything else is nothing", () => {
    expect(tierOf("normal")).toBe("medium");
    expect(tierOf("high")).toBe("high");
    expect(tierOf("ultra")).toBeNull();
    expect(tierOf(null)).toBeNull();
    expect(lowerTier("high")).toBe("medium");
    expect(lowerTier("low")).toBe("low");
    expect(TIERS).toEqual(["low", "medium", "high"]);
  });
});

describe("the tier governor", () => {
  const feed = (g: TierGovernor, ms: number, n: number): (string | null)[] =>
    Array.from({ length: n }, () => g.push(ms));

  it("steps down when the 95th percentile is over the budget, once the window is full", () => {
    const g = new TierGovernor("medium", { window: 50, warmup: 5 });
    const out = feed(g, 40, 80);
    expect(out.filter(Boolean)).toEqual(["low"]);
    expect(g.tier).toBe("low");
    // it waits out a new warm-up and a full window before judging again
    expect(out.indexOf("low")).toBe(5 + 50 - 1);
  });

  it("holds the tier when the frames are within the budget", () => {
    const g = new TierGovernor("high", { window: 50, warmup: 5 });
    expect(feed(g, 16.7, 400).filter(Boolean)).toEqual([]);
    expect(g.tier).toBe("high");
  });

  it("is judged by the 95th percentile, not by a few slow frames", () => {
    const g = new TierGovernor("medium", { window: 100, warmup: 0 });
    // 4 slow frames in 100: the percentile is a normal frame
    for (let i = 0; i < 400; i++) expect(g.push(i % 25 === 0 ? 80 : 16)).toBeNull();
    // 10 slow in 100 is over
    const g2 = new TierGovernor("medium", { window: 100, warmup: 0 });
    const out: (string | null)[] = [];
    for (let i = 0; i < 200; i++) out.push(g2.push(i % 10 === 0 ? 80 : 16));
    expect(out.filter(Boolean)).toEqual(["low"]);
  });

  it("steps one tier at a time, down to Low and no further", () => {
    const g = new TierGovernor("high", { window: 20, warmup: 2 });
    const steps = feed(g, 60, 200).filter(Boolean);
    expect(steps).toEqual(["medium", "low"]);
    expect(g.tier).toBe("low");
  });

  it("ignores the warm-up frames and pauses, and forgets on restart", () => {
    const g = new TierGovernor("medium", { window: 20, warmup: 30 });
    expect(feed(g, 200, 30).filter(Boolean)).toEqual([]);
    expect(feed(g, 5000, 100).filter(Boolean)).toEqual([]);
    expect(feed(g, 16, 40).filter(Boolean)).toEqual([]);
    feed(g, 40, 10);
    g.restart();
    expect(feed(g, 40, 30).filter(Boolean)).toEqual([]);
  });

  it("takes percentiles of short and empty lists", () => {
    expect(percentile([], 0.95)).toBe(0);
    expect(percentile([5], 0.95)).toBe(5);
    expect(percentile([1, 2, 3, 4, 100], 0.95)).toBe(100);
  });
});
