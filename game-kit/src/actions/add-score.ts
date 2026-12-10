import { z } from "zod";
import { defineAction } from "../kit/define.ts";

export const addScoreAction = defineAction({
  schema: z.strictObject({ action: z.literal("addScore"), amount: z.int().min(-1000).max(1000) }),
  description: "Add points (negative takes them away)",
  run: (a, ctx) => ctx.addScore(a.amount),
});
