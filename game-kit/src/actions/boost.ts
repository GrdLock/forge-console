import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { boostKind, setting } from "../schema-helpers.ts";

export const boostAction = defineAction({
  schema: z.strictObject({
    action: z.literal("boost"),
    kind: boostKind.default("speed"),
    multiplier: setting(1.5, 1, 3, "How much stronger"),
    seconds: setting(3, 0.5, 30, "How long, seconds"),
  }),
  description: "Give the player a speed or jump boost for a while",
  run: (a, ctx) => ctx.boost(a.kind, a.multiplier, a.seconds),
});
