import { describe, expect, it } from "vitest";
import { defaultKit } from "../kit/builtin.ts";
import type { GoalRuntime, RecipeView } from "../kit/context.ts";
import type { GameEvent } from "../runtime/commands.ts";
import { initialRaceState, passZone } from "./goal-race.ts";

/** A view with 5 gems to collect and 2 enemies to defeat. */
const view = {
  collectables: () => Array.from({ length: 5 }),
  defeatables: () => Array.from({ length: 2 }),
} as unknown as RecipeView;

/** Start a goal from the default kit; `feed` passes it events, collecting what it emits. */
function goal(settings: { part: string; [field: string]: unknown }) {
  const def = defaultKit.registry.goals.get(settings.part)!;
  const runtime: GoalRuntime = def.create(def.settings.parse(settings) as never, view);
  const emitted: GameEvent[] = [];
  const feed = (...events: GameEvent[]) =>
    events.forEach((e) => runtime.onEvent?.(e, (out) => emitted.push(out)));
  return { runtime, feed, emitted };
}
const zone = (id: string): GameEvent => ({ type: "zone.entered", id, tag: id });
const gem: GameEvent = { type: "pickup.collected", id: "gem-1", tag: "gem" };
const slime: GameEvent = { type: "enemy.defeated", id: "slime", tag: "slime" };

describe("goals", () => {
  it("reach: won when the target zone is entered", () => {
    const g = goal({ part: "goal.reach", target: "flag" });
    expect(g.runtime.evaluate(0)).toBe("running");
    g.feed(zone("other"));
    expect(g.runtime.evaluate(0)).toBe("running");
    g.feed(zone("flag"));
    expect(g.runtime.evaluate(0)).toBe("won");
  });

  it("collect: a set count, or all of them", () => {
    const three = goal({ part: "goal.collect", target: "gem", count: 3 });
    three.feed(gem, gem, { type: "pickup.collected", id: "coin", tag: "coin" });
    expect(three.runtime.evaluate(0)).toBe("running");
    three.feed(gem);
    expect(three.runtime.evaluate(0)).toBe("won");
    const all = goal({ part: "goal.collect", target: "gem" });
    all.feed(gem, gem, gem, gem);
    expect(all.runtime.evaluate(0)).toBe("running");
    all.feed(gem);
    expect(all.runtime.evaluate(0)).toBe("won");
  });

  it("defeat: every matching enemy", () => {
    const g = goal({ part: "goal.defeat" });
    g.feed(slime);
    expect(g.runtime.evaluate(0)).toBe("running");
    g.feed(slime);
    expect(g.runtime.evaluate(0)).toBe("won");
  });

  it("survive: won when the time is up", () => {
    const g = goal({ part: "goal.survive", seconds: 30 });
    expect(g.runtime.evaluate(29)).toBe("running");
    expect(g.runtime.evaluate(30)).toBe("won");
    expect(g.runtime.timeLeft(10)).toBe(20);
  });

  it("a time limit loses the game, unless it was won in the same frame", () => {
    const g = goal({ part: "goal.reach", target: "flag", timeLimit: 60 });
    expect(g.runtime.evaluate(60)).toBe("lost");
    g.feed(zone("flag"));
    expect(g.runtime.evaluate(60)).toBe("won");
    expect(g.runtime.timeLeft(45)).toBe(15);
    expect(goal({ part: "goal.reach", target: "flag" }).runtime.timeLeft(45)).toBeNull();
  });

  it("race: counts laps through checkpoints in order", () => {
    const cps = ["start", "a", "b"];
    let race = initialRaceState();
    const enter = (id: string) => {
      const r = passZone(cps, race, id);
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
  });

  it("race: emits checkpoint and lap events, shows laps and wins after the last", () => {
    const g = goal({ part: "goal.race", checkpoints: ["start", "a"], laps: 1 });
    g.feed(zone("a"));
    expect(g.runtime.laps?.()).toEqual({ done: 0, total: 1 });
    g.feed(zone("start"));
    expect(g.emitted.map((e) => e.type)).toEqual([
      "checkpoint.passed",
      "checkpoint.passed",
      "lap.completed",
    ]);
    expect(g.runtime.laps?.()).toEqual({ done: 1, total: 1 });
    expect(g.runtime.evaluate(0)).toBe("won");
  });

  it("race needs at least two checkpoints", () => {
    const race = defaultKit.registry.goals.get("goal.race")!.settings;
    expect(race.safeParse({ part: "goal.race", checkpoints: ["start"] }).success).toBe(false);
  });
});
