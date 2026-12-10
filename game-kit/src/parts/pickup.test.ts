import { describe, expect, it } from "vitest";
import {
  boostPickupSettings,
  collectPickup,
  collectibleSettings,
  healthPickupSettings,
  initialPickupState,
  lifePickupSettings,
  tickPickup,
} from "./pickup.ts";

describe("pickups", () => {
  it("collectible adds score and is gone for good by default", () => {
    const s = collectibleSettings.parse({ part: "pickup.collectible", value: 25 });
    const r = collectPickup(s, initialPickupState());
    expect(r.effects).toEqual([{ type: "score", amount: 25 }]);
    expect(r.gone).toBe(true);
    expect(r.state.available).toBe(false);
  });

  it("a zero-value collectible has no effect but still counts as collected", () => {
    const s = collectibleSettings.parse({ part: "pickup.collectible", value: 0 });
    const r = collectPickup(s, initialPickupState());
    expect(r.effects).toEqual([]);
    expect(r.state.available).toBe(false);
  });

  it("can't be collected twice", () => {
    const s = collectibleSettings.parse({ part: "pickup.collectible" });
    const once = collectPickup(s, initialPickupState());
    expect(collectPickup(s, once.state).effects).toEqual([]);
  });

  it("health, life and boost pickups give their effects", () => {
    expect(
      collectPickup(
        healthPickupSettings.parse({ part: "pickup.health", amount: 2 }),
        initialPickupState(),
      ).effects,
    ).toEqual([{ type: "heal", amount: 2 }]);
    expect(
      collectPickup(lifePickupSettings.parse({ part: "pickup.life" }), initialPickupState())
        .effects,
    ).toEqual([{ type: "life", amount: 1 }]);
    expect(
      collectPickup(
        boostPickupSettings.parse({
          part: "pickup.boost",
          kind: "jump",
          multiplier: 2,
          seconds: 4,
        }),
        initialPickupState(),
      ).effects,
    ).toEqual([{ type: "boost", kind: "jump", multiplier: 2, seconds: 4 }]);
  });

  it("comes back after its respawn time", () => {
    const s = boostPickupSettings.parse({ part: "pickup.boost", respawn: 2 });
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
    const s = collectibleSettings.parse({ part: "pickup.collectible" });
    const got = collectPickup(s, initialPickupState());
    expect(tickPickup(s, got.state, 1000).state.available).toBe(false);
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
