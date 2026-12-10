/** Collectible: adds points (coins, gems, fish). */
import { z } from "zod";
import { intSetting } from "../schema-helpers.ts";
import { definePickup, pickupFields } from "./pickup-base.ts";

export const collectibleSettings = z.strictObject({
  part: z.literal("pickup.collectible"),
  value: intSetting(10, 0, 1000, "Points added to the score"),
  ...pickupFields,
});

export const collectiblePart = definePickup({
  settings: collectibleSettings,
  description: "Something to collect (coin, gem); adds value points",
  collect: (p, ctx) => {
    if (p.value > 0) ctx.addScore(p.value);
  },
});
