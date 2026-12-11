import { SAMPLES, TEMPLATES, autoTest, formatErrors, validateRecipe } from "@forge/game-kit";
import { describe, expect, it } from "vitest";
import { babylonBotDriver } from "./bot-driver.ts";
import { testHavok } from "./testing/harness.ts";

const ALL = { ...TEMPLATES, ...SAMPLES };

describe("the auto-test bot on Babylon and Havok", () => {
  it.each(Object.keys(ALL))("%s passes on real physics", async (name) => {
    const v = validateRecipe(ALL[name]);
    if (!v.ok) throw new Error(formatErrors(v.errors));
    const report = autoTest(v.recipe, { driver: babylonBotDriver(await testHavok()) });
    expect(report.findings).toEqual([]);
    expect(report.stats.outcome).toBe("won");
  });
});
