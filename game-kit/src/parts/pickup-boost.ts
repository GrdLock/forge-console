/** Boost pickup: runs faster or jumps higher for a while. */
import { z } from "zod";
import { boostKind, setting } from "../schema-helpers.ts";
import { definePickup, pickupFields } from "./pickup-base.ts";

export const boostPickupSettings = z.strictObject({
  part: z.literal("pickup.boost"),
  kind: boostKind.default("speed").describe("What the boost makes stronger"),
  multiplier: setting(1.5, 1, 3, "How much stronger, e.g. 1.5 = 50% more"),
  seconds: setting(3, 0.5, 30, "How long the boost lasts, seconds"),
  ...pickupFields,
});

export const boostPickupPart = definePickup({
  settings: boostPickupSettings,
  description: "Speed or jump boost for a few seconds (boost pads, power-ups)",
  collect: (p, ctx) => ctx.boost(p.kind, p.multiplier, p.seconds),
  boost: (p) => (p.kind === "speed" ? { speed: p.multiplier } : { jump: p.multiplier }),
});
