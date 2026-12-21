import { PRESETS } from "@forge/game-lib/content";
import { describe, expect, it } from "vitest";
import {
  badgeBuild,
  badgeText,
  cardActions,
  coverHue,
  elapsedText,
  minutesText,
  money,
  planAdvice,
  canRaise,
  gameNote,
  levelWords,
  limitText,
  presetFor,
  stepLevel,
  stepOf,
} from "./ui-logic.ts";
import type { BuildEstimate, BuildView } from "./protocol.ts";

const build = (over: Partial<BuildView>): BuildView => ({
  id: "b1",
  title: "Tower Knight",
  state: "running",
  stage: "Laying the foundations",
  startedAt: 0,
  ...over,
});

const estimate = (over: Partial<BuildEstimate> = {}): BuildEstimate => ({
  family: "racing",
  profile: "quick",
  usdLow: 2.3,
  usdHigh: 4.6,
  minutesLow: 4,
  minutesHigh: 6,
  minutes: 5,
  measured: true,
  perGameUsd: 6.97,
  leftUsd: 14,
  spentUsd: 6,
  monthlyCapUsd: 20,
  covered: true,
  ...over,
});

describe("progress steps", () => {
  it("reads the step from the stage line", () => {
    expect(stepOf(build({ stage: "Laying the foundations" }))).toBe(0);
    expect(stepOf(build({ stage: "Building level 3 of 6: The Flooded Hall" }))).toBe(1);
    expect(stepOf(build({ stage: "Painting the knight" }))).toBe(1);
    expect(stepOf(build({ stage: "Checking the whole game" }))).toBe(2);
    expect(stepOf(build({ stage: "Fixing problems (round 1)" }))).toBe(2);
    expect(stepOf(build({ state: "ready", stage: "Ready to play" }))).toBe(3);
    expect(stepOf(build({ state: "queued", stage: "Waiting to start" }))).toBe(-1);
    expect(stepOf(build({ state: "held", stage: "Waiting for a grown-up to say yes" }))).toBe(-1);
  });
});

describe("saying things plainly", () => {
  it("times", () => {
    expect(minutesText(10)).toBe("about 10 minutes");
    expect(elapsedText(0, 20_000)).toBe("under a minute");
    expect(elapsedText(0, 60_000)).toBe("1 minute");
    expect(elapsedText(0, 5 * 60_000)).toBe("5 minutes");
    expect(elapsedText(0, 65 * 60_000)).toBe("1 hour 5 min");
  });
  it("money", () => {
    expect(money(4)).toBe("$4");
    expect(money(6.97)).toBe("$6.97");
    expect(money(20)).toBe("$20");
    expect(money(250)).toBe("$250");
  });
});

describe("the plan screen's advice (adult)", () => {
  it("gives the range and the limit when the month covers it", () => {
    const a = planAdvice(estimate());
    expect(a.range).toBe("About $2.30 to $4.60 and 4 to 6 minutes");
    expect(a.limit).toContain("$6.97");
    expect(a.limit).toContain("$14 of $20");
    expect(a.warning).toBeNull();
    expect(a.unmeasured).toBeNull();
    expect(a.covered).toBe(true);
  });
  it("says when a kind of game was never measured", () => {
    const a = planAdvice(estimate({ family: "horror", measured: false }));
    expect(a.unmeasured).toMatch(/No night-survival game has been measured in Quick/);
  });
  it("warns in plain words when the limit can't cover the build", () => {
    const low = planAdvice(estimate({ covered: false, leftUsd: 3, perGameUsd: 6.97 }));
    expect(low.warning).toMatch(/doesn't cover a Quick game/);
    expect(low.covered).toBe(false);
    expect(planAdvice(estimate({ covered: false, leftUsd: 0 })).warning).toMatch(/used up/);
  });
});

describe("the badge", () => {
  it("shows the build that is going, then one waiting or done", () => {
    const running = build({ id: "r", state: "running" });
    const queued = build({ id: "q", state: "queued", stage: "Waiting to start" });
    const ready = build({ id: "d", state: "ready", stage: "Ready to play" });
    expect(badgeBuild([ready, queued, running])?.id).toBe("r");
    expect(badgeBuild([ready, queued])?.id).toBe("q");
    expect(badgeBuild([ready])?.id).toBe("d");
    expect(badgeBuild([build({ state: "cancelled" })])).toBeUndefined();
    expect(badgeText(ready)).toBe("Tower Knight is ready!");
    expect(badgeText(build({ state: "held" }))).toBe("Tower Knight: waiting for a grown-up");
    expect(badgeText(running)).toBe("Tower Knight: Laying the foundations");
  });
  it("never mentions money", () => {
    for (const state of ["queued", "held", "running", "needs-approval", "ready", "failed"] as const)
      expect(badgeText(build({ state }))).not.toMatch(/\$|limit|cost/i);
  });
});

describe("covers", () => {
  it("are the same colour for the same title, and differ between titles", () => {
    expect(coverHue("Tower Knight")).toBe(coverHue("Tower Knight"));
    expect(coverHue("Tower Knight")).not.toBe(coverHue("Lumi"));
    expect(coverHue("")).toBeGreaterThanOrEqual(0);
  });
});

describe("a game card's X and Y", () => {
  it("lets a kid change only a game the shell says is theirs, and never delete", () => {
    expect(cardActions({ canRefine: true, builtin: false }, "kid")).toEqual({
      change: true,
      remove: false,
    });
    expect(cardActions({ canRefine: false, builtin: false }, "kid")).toEqual({
      change: false,
      remove: false,
    });
    expect(cardActions({ canRefine: false, builtin: true }, "kid").remove).toBe(false);
  });
  it("lets an adult delete what is theirs to delete, not what ships with Forge", () => {
    expect(cardActions({ canRefine: true, builtin: false }, "adult").remove).toBe(true);
    expect(cardActions({ canRefine: false, builtin: true }, "adult").remove).toBe(false);
  });
});

describe("children and content levels", () => {
  const strict = PRESETS[0]!.levels;
  it("steps a level and holds it between 0 and the hard maximum", () => {
    expect(stepLevel(strict, "scary", 1).scary).toBe(2);
    expect(stepLevel(stepLevel(strict, "scary", 1), "scary", 1).scary).toBe(2);
    expect(stepLevel(strict, "scary", -1).scary).toBe(0);
    expect(stepLevel(strict, "scary", -1).scary).toBe(0);
    // blood can never be raised, and the others stop at their hard maximum
    expect(canRaise(strict, "blood")).toBe(false);
    expect(stepLevel(strict, "blood", 1).blood).toBe(0);
    expect(stepLevel(strict, "realisticViolence", 1).realisticViolence).toBe(1);
    expect(canRaise(stepLevel(strict, "realisticViolence", 1), "realisticViolence")).toBe(false);
    expect(stepLevel(strict, "language", 1).language).toBe(1);
    expect(stepLevel(stepLevel(strict, "language", 1), "language", 1).language).toBe(1);
  });

  it("names a level in plain words and finds a preset", () => {
    expect(levelWords("scary", 1)).toBe("a little spooky");
    expect(levelWords("language", 9)).toBe("strong language");
    expect(presetFor(strict)).toBe("strict");
    expect(presetFor(PRESETS[2]!.levels)).toBe("age10");
    expect(presetFor(stepLevel(PRESETS[2]!.levels, "scary", -1))).toBe("custom");
  });

  it("tells an adult why a game is not for a child", () => {
    const loud = { ...strict, scary: 2, language: 1 };
    expect(gameNote(strict, strict, "Sam")).toBe("");
    expect(gameNote(undefined, strict, "Sam")).toBe("");
    expect(gameNote(null, strict, "Sam")).toBe(
      "Made before content ratings; can't be given to a child yet.",
    );
    expect(gameNote(loud, strict, "Sam")).toBe(
      "Hidden from Sam: scary 2, language 1 is above their levels.",
    );
    expect(gameNote(loud, PRESETS[2]!.levels, "Sam")).toBe("");
  });

  it("says a limit in words", () => {
    expect(limitText(0)).toBe("no play time");
    expect(limitText(45)).toBe("45 minutes a day");
  });
});
