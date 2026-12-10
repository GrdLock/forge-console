/** Life pickup: an extra try. */
import { z } from "zod";
import { intSetting } from "../schema-helpers.ts";
import { definePickup, pickupFields } from "./pickup-base.ts";

export const lifePickupSettings = z.strictObject({
  part: z.literal("pickup.life"),
  amount: intSetting(1, 1, 5, "Extra lives given"),
  ...pickupFields,
});

export const lifePickupPart = definePickup({
  settings: lifePickupSettings,
  description: "Gives extra lives",
  collect: (p, ctx) => ctx.addLives(p.amount),
});
