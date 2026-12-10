import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { intSetting } from "../schema-helpers.ts";

export const healAction = defineAction({
  schema: z.strictObject({
    action: z.literal("heal"),
    amount: intSetting(1, 1, 10, "Health restored"),
  }),
  description: "Restore the player's health, up to the maximum",
  run: (a, ctx) => ctx.heal(a.amount),
});
