import { describe, expect, it } from "vitest";
import { apiEstimate, gameCost, kindOf, median, modelOf, percentile } from "./cost.ts";

const cost = (usd: number, i: number, o: number, c: number) => ({
  usd,
  inputTokens: i,
  outputTokens: o,
  cachedInputTokens: c,
  turns: 2,
  seconds: 10,
});

describe("cost", () => {
  it("names the model and the kind of a step", () => {
    expect(modelOf("claude-subscription:opus")).toBe("opus");
    expect(modelOf(undefined)).toBe("unknown");
    expect(kindOf("level 3")).toBe("level");
    expect(kindOf("fix 2 (retry)")).toBe("fix");
    expect(kindOf("design")).toBe("design");
  });

  it("prices tokens as a range, cached reads at the cached price", () => {
    // opus: 4 in, 20 out, 0.2 cached, 5 cache write per million
    const [lo, hi] = apiEstimate("opus", {
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cachedInputTokens: 800_000,
    });
    expect(lo).toBeCloseTo(0.8 * 0.2 + 0.2 * 4 + 0.1 * 20, 6);
    expect(hi).toBeCloseTo(0.8 * 0.2 + 0.2 * 5 + 0.1 * 20, 6);
    expect(apiEstimate("mystery", cost(0, 5, 5, 0))).toEqual([0, 0]);
  });

  it("adds steps up by kind and by model", () => {
    const g = gameCost([
      { step: "design", seconds: 5, cost: cost(1, 1000, 100, 0), provider: "x:opus" },
      { step: "level 1", seconds: 7, cost: cost(0.5, 2000, 200, 1000), provider: "x:sonnet" },
      { step: "level 2", seconds: 9, cost: cost(0.25, 2000, 200, 1000), provider: "x:sonnet" },
    ]);
    expect(g.total.usd).toBeCloseTo(1.75);
    expect(g.total.turns).toBe(6);
    expect(g.byStep.level?.usd).toBeCloseTo(0.75);
    expect(g.byModel.sonnet?.inputTokens).toBe(4000);
    expect(g.total.apiHigh).toBeGreaterThanOrEqual(g.total.apiLow);
  });

  it("finds a median and a percentile", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });
});
