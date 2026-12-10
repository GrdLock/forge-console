import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { intSetting } from "../schema-helpers.ts";

export const damageAction = defineAction({
  schema: z.strictObject({
    action: z.literal("damage"),
    amount: intSetting(1, 1, 10, "Health lost"),
  }),
  description: "Take health from the player",
  run: (a, ctx) => ctx.damage(a.amount),
});
