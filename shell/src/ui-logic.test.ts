import { PRESETS } from "@forge/game-lib/content";
import { describe, expect, it } from "vitest";
import {
  badgeBuild,
  badgeText,
  cardActions,
  coverFor,
  gameMeta,
  kidTip,
  makingProgress,
  moveChoice,
  nextTab,
  poseOf,
  poseTransform,
  rowOffset,
  shelfTabs,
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
  importSummary,
  sizeWords,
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

describe("the home shelf (session 17b)", () => {
  it("shows kid mode only its own tabs, and never an approvals shelf or Android", () => {
    expect(shelfTabs("kid")).toEqual(["games", "retro"]);
    expect(shelfTabs("adult")).toEqual(["games", "retro", "approved"]);
    expect(shelfTabs("adult")).not.toContain("android" as never);
  });

  it("switches tabs with L and R, wrapping round", () => {
    const tabs = shelfTabs("adult");
    expect(nextTab(tabs, "games", 1)).toBe("retro");
    expect(nextTab(tabs, "games", -1)).toBe("approved");
    expect(nextTab(shelfTabs("kid"), "retro", 1)).toBe("games");
  });

  it("poses the chosen tile forward and the others turned away, further back the further they are", () => {
    expect(poseOf(3, 3)).toMatchObject({ z: 90, rotY: 0, selected: true });
    expect(poseOf(2, 3)).toMatchObject({ z: -24, rotY: 24, selected: false });
    expect(poseOf(5, 3)).toMatchObject({ z: -48, rotY: -24 });
    expect(poseTransform(poseOf(3, 3))).toBe("translateZ(90px) rotateY(0deg)");
    expect(poseOf(3, 3).reflect && poseOf(5, 3).reflect && !poseOf(6, 3).reflect).toBe(true);
    expect(poseOf(8, 3).near).toBe(false);
  });

  it("slides the row so the chosen tile stays in the first two slots, and stops at the ends", () => {
    expect(rowOffset(0)).toBe(0);
    expect(rowOffset(1)).toBe(0);
    expect(rowOffset(4)).toBe(3 * 256);
    expect(moveChoice(0, -1, 5)).toBe(0);
    expect(moveChoice(4, 1, 5)).toBe(4);
    expect(moveChoice(2, 1, 5)).toBe(3);
    expect(moveChoice(0, 1, 0)).toBe(0);
  });

  it("makes the same cover for the same title, with a scene from the family and a 2D or 3D tag", () => {
    const a = coverFor({ title: "Castle of Cats", dimension: "2d", family: "adventure" });
    expect(a).toEqual(coverFor({ title: "Castle of Cats", dimension: "2d", family: "adventure" }));
    expect(a).toMatchObject({ dim: "2D", scene: "path" });
    expect(coverFor({ title: "Rocket Dog", dimension: "3d", family: "racing" })).toMatchObject({
      dim: "3D",
      scene: "road",
    });
    expect(coverFor({ title: "x", dimension: "3d", family: "horror" }).scene).toBe("night");
    expect(coverFor({ title: "x", dimension: "2d", family: "mystery" }).scene).toBe("hills");
    expect(new Set(Object.values(a)).size).toBeGreaterThan(4);
  });

  it("says what a game is in a short line", () => {
    const g = { family: "racing", builtin: false, madeIn: "adult" as const };
    expect(gameMeta(g, false)).toBe("Racing · made by a grown-up");
    expect(gameMeta({ ...g, builtin: true }, true)).toBe("Racing · comes with Forge · new");
    expect(gameMeta({ ...g, family: "zzz", madeIn: "kid" }, false)).toBe("Game · made in kid mode");
  });
});

describe("makingProgress", () => {
  const base = { state: "running", minutes: 10, startedAt: 0 } as const;
  const names = ["The Hop", "The Leap"];
  it("lists the foundation, each level, the checks, and ticks what is done", () => {
    const p = makingProgress({ ...base, levelNames: names, phase: "levels", levelsDone: 1 }, 60000);
    expect(p.stages.map((s) => s.state)).toEqual(["done", "done", "now", "todo", "todo"]);
    expect(p.stages[2]!.label).toBe("Level 2: The Leap");
    expect(p.count).toBe("3 of 5");
  });
  it("moves on through checking and looking, and fills the bar when ready", () => {
    const at = (phase: "checking" | "looking") =>
      makingProgress({ ...base, levelNames: names, phase, levelsDone: 2 }, 0).stages.map(
        (s) => s.state,
      );
    expect(at("checking")).toEqual(["done", "done", "done", "now", "todo"]);
    expect(at("looking")).toEqual(["done", "done", "done", "done", "now"]);
    const ready = makingProgress({ ...base, state: "ready", levelNames: names }, 0);
    expect(ready.fraction).toBe(1);
    expect(ready.count).toBe("");
    expect(ready.stages.every((s) => s.state === "done")).toBe(true);
  });
  it("has nothing in hand before it starts, and a bar that never reaches the end early", () => {
    const q = makingProgress({ ...base, state: "queued", levelNames: names }, 0);
    expect(q.stages.every((s) => s.state === "todo")).toBe(true);
    expect(q.fraction).toBe(0);
    expect(
      makingProgress({ ...base, levelNames: names, phase: "looking" }, 0).fraction,
    ).toBeLessThan(1);
  });
  it("says the time left from the rough figure, never negative", () => {
    const left = (ms: number) => makingProgress({ ...base, phase: "foundation" }, ms).left;
    expect(left(0)).toBe("About 10 minutes left");
    expect(left(9 * 60000 + 20000)).toBe("About a minute left");
    expect(left(11 * 60000)).toBe("Taking a little longer than usual");
    expect(makingProgress({ state: "running", startedAt: 0, phase: "foundation" }, 0).left).toBe(
      "",
    );
  });
  it("copes with a build that has no level names (counts the preview's levels)", () => {
    const p = makingProgress(
      { ...base, phase: "levels", preview: { levels: 1, of: 3, playable: true } },
      0,
    );
    expect(p.stages).toHaveLength(6);
  });
});

describe("kidTip", () => {
  it("promises 'never scary' only when the child's scary level is at most 1", () => {
    expect(kidTip({ scary: 0 })).not.toMatch(/scare/i);
    expect(kidTip({ scary: 1 })).toContain("never scary");
    expect(kidTip({ scary: 2 })).not.toContain("never scary");
    expect(kidTip({ scary: 3 })).not.toContain("never scary");
  });
});

describe("importing words (session 20)", () => {
  it("says sizes and how an import went", () => {
    expect(sizeWords(10)).toBe("1 KB");
    expect(sizeWords(3 * 1024 * 1024)).toBe("3.0 MB");
    expect(sizeWords(700 * 1024 * 1024)).toBe("700 MB");
    expect(sizeWords(2048 * 1024 * 1024)).toBe("2.0 GB");
    const r = (state: "added" | "here" | "failed") => ({ key: state, name: state, state });
    expect(importSummary([r("added")])).toBe("Added 1 game");
    expect(importSummary([r("added"), r("added"), r("here"), r("failed")])).toBe(
      "Added 2 games · 1 already here · 1 not added",
    );
    expect(importSummary([r("failed")])).toBe("Nothing added · 1 not added");
  });
});
