import { describe, expect, it } from "vitest";
import type { PlayContext } from "../kit/context.ts";
import { boostPickupPart, boostPickupSettings } from "./pickup-boost.ts";
import { collectiblePart, collectibleSettings } from "./pickup-collectible.ts";
import { healthPickupPart, healthPickupSettings } from "./pickup-health.ts";
import { lifePickupPart, lifePickupSettings } from "./pickup-life.ts";
import { collectPickup, initialPickupState, tickPickup } from "./pickup-base.ts";
import type { AnyEntityPart } from "../kit/define.ts";

/** Touch a pickup standing where the player is; returns the context calls it made. */
function touch(part: AnyEntityPart, settings: object) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args]);
  const ctx = new Proxy(
    { player: { position: [0, 0, 0], velocity: [0, 0, 0], grounded: true } },
    { get: (target, key: string) => (key in target ? target[key as "player"] : record(key)) },
  ) as unknown as PlayContext;
  const entity = {
    ...settings,
    id: "p",
    tag: "p",
    source: "entities[0]",
    position: [0, 0, 0],
    scale: 1,
  };
  const thing = {
    id: "p",
    tag: "p",
    visible: true,
    removed: false,
    entity,
    state: part.init(entity),
  };
  part.touch!(thing, ctx);
  return calls;
}

describe("pickups", () => {
  it("collectible adds score, counts as collected and is gone for good by default", () => {
    const s = collectibleSettings.parse({ part: "pickup.collectible", value: 25 });
    const calls = touch(collectiblePart, s);
    expect(calls.map((c) => c[0])).toEqual(["addScore", "collected", "remove"]);
    expect(calls[0]).toEqual(["addScore", 25]);
  });

  it("a zero-value collectible adds nothing but still counts as collected", () => {
    const s = collectibleSettings.parse({ part: "pickup.collectible", value: 0 });
    expect(touch(collectiblePart, s).map((c) => c[0])).toEqual(["collected", "remove"]);
  });

  it("can't be collected twice", () => {
    const once = collectPickup({ respawn: 0 }, initialPickupState());
    expect(once.collected).toBe(true);
    expect(collectPickup({ respawn: 0 }, once.state).collected).toBe(false);
  });

  it("health, life and boost pickups give their effects", () => {
    expect(
      touch(healthPickupPart, healthPickupSettings.parse({ part: "pickup.health", amount: 2 }))[0],
    ).toEqual(["heal", 2]);
    expect(touch(lifePickupPart, lifePickupSettings.parse({ part: "pickup.life" }))[0]).toEqual([
      "addLives",
      1,
    ]);
    const boost = boostPickupSettings.parse({
      part: "pickup.boost",
      kind: "jump",
      multiplier: 2,
      seconds: 4,
      respawn: 5,
    });
    const calls = touch(boostPickupPart, boost);
    expect(calls[0]).toEqual(["boost", "jump", 2, 4]);
    expect(calls[2]).toEqual(["command", { type: "visible", id: "p", visible: false }]);
  });

  it("comes back after its respawn time", () => {
    const s = { respawn: 2 };
    const got = collectPickup(s, initialPickupState());
    expect(got.gone).toBe(false);
    const half = tickPickup(s, got.state, 1);
    expect(half.respawned).toBe(false);
    expect(half.state.available).toBe(false);
    const back = tickPickup(s, half.state, 1);
    expect(back.respawned).toBe(true);
    expect(back.state.available).toBe(true);
  });

  it("never comes back when respawn is 0", () => {
    const got = collectPickup({ respawn: 0 }, initialPickupState());
    expect(tickPickup({ respawn: 0 }, got.state, 1000).state.available).toBe(false);
  });

  it("rejects silly values", () => {
    expect(boostPickupSettings.safeParse({ part: "pickup.boost", multiplier: 50 }).success).toBe(
      false,
    );
    expect(collectibleSettings.safeParse({ part: "pickup.collectible", value: 1.5 }).success).toBe(
      false,
    );
  });
});
