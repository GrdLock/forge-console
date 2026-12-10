import { describe, expect, it } from "vitest";
import { ruleSchema } from "../recipe/schema.ts";
import type { GameEvent } from "./commands.ts";
import { initialRuleState, matchEvent, matchTimers } from "./rules.ts";

const rule = (when: object, ...actions: object[]) =>
  ruleSchema.parse({ when, do: actions.length ? actions : [{ action: "addScore", amount: 1 }] });

function feed(rules: ReturnType<typeof rule>[], events: GameEvent[]) {
  let state = initialRuleState(rules);
  const fired: string[] = [];
  for (const e of events) {
    const m = matchEvent(rules, state, e);
    state = m.state;
    fired.push(...m.actions.map((a) => a.action));
  }
  return fired;
}

const coin: GameEvent = { type: "pickup.collected", id: "coin-1", tag: "coin" };
const gem: GameEvent = { type: "pickup.collected", id: "gem", tag: "gem" };

describe("rules", () => {
  it("fires on every matching event by default", () => {
    expect(feed([rule({ event: "pickup.collected" })], [coin, gem, coin])).toHaveLength(3);
  });

  it("filters by id or tag", () => {
    expect(feed([rule({ event: "pickup.collected", target: "coin" })], [coin, gem])).toHaveLength(
      1,
    );
    expect(feed([rule({ event: "pickup.collected", target: "coin-1" })], [coin, gem])).toHaveLength(
      1,
    );
    expect(feed([rule({ event: "pickup.collected", target: "star" })], [coin, gem])).toHaveLength(
      0,
    );
  });

  it("ignores other event types", () => {
    expect(feed([rule({ event: "enemy.defeated" })], [coin])).toHaveLength(0);
  });

  it("count fires exactly once, on the nth match", () => {
    const rules = [rule({ event: "pickup.collected", target: "coin", count: 3 })];
    expect(feed(rules, [coin, coin])).toHaveLength(0);
    expect(feed(rules, [coin, coin, coin])).toHaveLength(1);
    expect(feed(rules, [coin, coin, coin, coin, coin])).toHaveLength(1);
  });

  it("once fires only the first time", () => {
    expect(feed([rule({ event: "pickup.collected", once: true })], [coin, coin])).toHaveLength(1);
  });

  it("returns actions in rule order, all of each rule's actions", () => {
    const rules = [
      rule(
        { event: "game.start" },
        { action: "message", text: "Go!" },
        { action: "sound", sound: "lib:go" },
      ),
      rule({ event: "game.start" }, { action: "win" }),
    ];
    expect(feed(rules, [{ type: "game.start" }])).toEqual(["message", "sound", "win"]);
  });

  it("timers fire once when their time comes", () => {
    const rules = [rule({ event: "timer.elapsed", seconds: 10 }, { action: "lose" })];
    let state = initialRuleState(rules);
    let m = matchTimers(rules, state, 9.9);
    expect(m.actions).toEqual([]);
    state = m.state;
    m = matchTimers(rules, state, 10);
    expect(m.actions).toEqual([{ action: "lose" }]);
    m = matchTimers(rules, m.state, 11);
    expect(m.actions).toEqual([]);
  });

  it("timer rules never fire from ordinary events", () => {
    expect(feed([rule({ event: "timer.elapsed", seconds: 1 })], [coin])).toHaveLength(0);
  });
});
