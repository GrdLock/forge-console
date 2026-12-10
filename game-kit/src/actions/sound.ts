import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { assetRefSchema } from "../schema-helpers.ts";

export const soundAction = defineAction({
  schema: z.strictObject({ action: z.literal("sound"), sound: assetRefSchema }),
  description: "Play a sound",
  run: (a, ctx) => ctx.command({ type: "sound", sound: a.sound }),
});
