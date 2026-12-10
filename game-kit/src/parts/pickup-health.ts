/** Health pickup: restores health, up to the player's maximum. */
import { z } from "zod";
import { intSetting } from "../schema-helpers.ts";
import { definePickup, pickupFields } from "./pickup-base.ts";

export const healthPickupSettings = z.strictObject({
  part: z.literal("pickup.health"),
  amount: intSetting(1, 1, 10, "Health restored"),
  ...pickupFields,
});

export const healthPickupPart = definePickup({
  settings: healthPickupSettings,
  description: "Restores health",
  collect: (p, ctx) => ctx.heal(p.amount),
});
