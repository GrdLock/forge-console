/** Pickups: things the player collects by touching them. */
import { z } from "zod";
import { intSetting, setting } from "../schema-helpers.ts";

const respawn = setting(0, 0, 120, "Seconds until it comes back after being collected (0 = never)");
const visuals = {
  spin: z.boolean().default(true).describe("Spin in place (a hint for the adapter)"),
  bob: z.boolean().default(true).describe("Float up and down (a hint for the adapter)"),
};

export const collectibleSettings = z.strictObject({
  part: z.literal("pickup.collectible"),
  value: intSetting(10, 0, 1000, "Points added to the score"),
  respawn,
  ...visuals,
});

export const healthPickupSettings = z.strictObject({
  part: z.literal("pickup.health"),
  amount: intSetting(1, 1, 10, "Health restored"),
  respawn,
  ...visuals,
});

export const lifePickupSettings = z.strictObject({
  part: z.literal("pickup.life"),
  amount: intSetting(1, 1, 5, "Extra lives given"),
  respawn,
  ...visuals,
});

export const boostKind = z.enum(["speed", "jump"]);

export const boostPickupSettings = z.strictObject({
  part: z.literal("pickup.boost"),
  kind: boostKind.default("speed").describe("What the boost makes stronger"),
  multiplier: setting(1.5, 1, 3, "How much stronger, e.g. 1.5 = 50% more"),
  seconds: setting(3, 0.5, 30, "How long the boost lasts, seconds"),
  respawn,
  ...visuals,
});

export type PickupSettings =
  | z.output<typeof collectibleSettings>
  | z.output<typeof healthPickupSettings>
  | z.output<typeof lifePickupSettings>
  | z.output<typeof boostPickupSettings>;

export type BoostKind = z.output<typeof boostKind>;

/** What collecting a pickup does to the game. */
export type PickupEffect =
  | { readonly type: "score"; readonly amount: number }
  | { readonly type: "heal"; readonly amount: number }
  | { readonly type: "life"; readonly amount: number }
  | {
      readonly type: "boost";
      readonly kind: BoostKind;
      readonly multiplier: number;
      readonly seconds: number;
    };

export function pickupEffects(settings: PickupSettings): PickupEffect[] {
  switch (settings.part) {
    case "pickup.collectible":
      return settings.value > 0 ? [{ type: "score", amount: settings.value }] : [];
    case "pickup.health":
      return [{ type: "heal", amount: settings.amount }];
    case "pickup.life":
      return [{ type: "life", amount: settings.amount }];
    case "pickup.boost":
      return [
        {
          type: "boost",
          kind: settings.kind,
          multiplier: settings.multiplier,
          seconds: settings.seconds,
        },
      ];
  }
}

export interface PickupState {
  readonly available: boolean;
  /** Seconds until it comes back; only counts down while collected. */
  readonly respawnIn: number;
}

export const initialPickupState = (): PickupState => ({ available: true, respawnIn: 0 });

export type PickupCollect = { state: PickupState; effects: PickupEffect[]; gone: boolean };

/** Collect a pickup. `gone` is true when it never comes back (the adapter can remove it). */
export function collectPickup(settings: PickupSettings, state: PickupState): PickupCollect {
  if (!state.available) return { state, effects: [], gone: false };
  return {
    state: { available: false, respawnIn: settings.respawn },
    effects: pickupEffects(settings),
    gone: settings.respawn === 0,
  };
}

/** Count down a collected pickup's respawn. `respawned` is true on the frame it returns. */
export function tickPickup(
  settings: PickupSettings,
  state: PickupState,
  dt: number,
): { state: PickupState; respawned: boolean } {
  if (state.available || settings.respawn === 0) return { state, respawned: false };
  const respawnIn = state.respawnIn - dt;
  if (respawnIn <= 0) return { state: { available: true, respawnIn: 0 }, respawned: true };
  return { state: { available: false, respawnIn }, respawned: false };
}
