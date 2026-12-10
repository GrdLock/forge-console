import { describe, expect, it } from "vitest";
import {
  type GoalProgress,
  type GoalSettings,
  evaluateGoal,
  goalSettings,
  initialRaceState,
  passZone,
  timeLeft,
} from "./goal.ts";

const progress = (over: Partial<GoalProgress> = {}): GoalProgress => ({
  elapsed: 0,
  zonesEntered: new Set(),
  collected: 0,
  defeated: 0,
  laps: 0,
  ...over,
});
const totals = { collect: 5, defeat: 2 };
const goal = (g: object): GoalSettings => goalSettings.parse(g);

describe("goals", () => {
  it("reach: won when the target zone is entered", () => {
    const g = goal({ part: "goal.reach", target: "flag" });
    expect(evaluateGoal(g, progress(), totals)).toBe("running");
    expect(evaluateGoal(g, progress({ zonesEntered: new Set(["other"]) }), totals)).toBe("running");
    expect(evaluateGoal(g, progress({ zonesEntered: new Set(["flag"]) }), totals)).toBe("won");
  });

  it("collect: a set count, or all of them", () => {
    const three = goal({ part: "goal.collect", target: "gem", count: 3 });
    expect(evaluateGoal(three, progress({ collected: 2 }), totals)).toBe("running");
    expect(evaluateGoal(three, progress({ collected: 3 }), totals)).toBe("won");
    const all = goal({ part: "goal.collect", target: "gem" });
    expect(evaluateGoal(all, progress({ collected: 4 }), totals)).toBe("running");
    expect(evaluateGoal(all, progress({ collected: 5 }), totals)).toBe("won");
  });

  it("defeat: every matching enemy", () => {
    const g = goal({ part: "goal.defeat" });
    expect(evaluateGoal(g, progress({ defeated: 1 }), totals)).toBe("running");
    expect(evaluateGoal(g, progress({ defeated: 2 }), totals)).toBe("won");
  });

  it("survive: won when the time is up", () => {
    const g = goal({ part: "goal.survive", seconds: 30 });
    expect(evaluateGoal(g, progress({ elapsed: 29 }), totals)).toBe("running");
    expect(evaluateGoal(g, progress({ elapsed: 30 }), totals)).toBe("won");
    expect(timeLeft(g, 10)).toBe(20);
  });

  it("a time limit loses the game, unless it was won in the same frame", () => {
    const g = goal({ part: "goal.reach", target: "flag", timeLimit: 60 });
    expect(evaluateGoal(g, progress({ elapsed: 60 }), totals)).toBe("lost");
    expect(
      evaluateGoal(g, progress({ elapsed: 60, zonesEntered: new Set(["flag"]) }), totals),
    ).toBe("won");
    expect(timeLeft(g, 45)).toBe(15);
    expect(timeLeft(goal({ part: "goal.reach", target: "flag" }), 45)).toBeNull();
  });

  it("race: counts laps through checkpoints in order", () => {
    const cps = ["start", "a", "b"];
    let race = initialRaceState();
    const enter = (zone: string) => {
      const r = passZone(cps, race, zone);
      race = r.race;
      return r;
    };
    expect(enter("start").passed).toBe(false); // already on the line
    expect(enter("b").passed).toBe(false); // skipping a doesn't count
    expect(enter("a").passed).toBe(true);
    expect(enter("b").passed).toBe(true);
    const lap = enter("start");
    expect(lap.lapCompleted).toBe(true);
    expect(race.laps).toBe(1);
    expect(race.lastCheckpoint).toBe("start");

    const g = goal({ part: "goal.race", checkpoints: cps, laps: 1 });
    expect(evaluateGoal(g, progress({ laps: race.laps }), totals)).toBe("won");
  });

  it("race needs at least two checkpoints", () => {
    expect(goalSettings.safeParse({ part: "goal.race", checkpoints: ["start"] }).success).toBe(
      false,
    );
  });
});
