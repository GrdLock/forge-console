import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { playerText, setting } from "../schema-helpers.ts";

export const messageAction = defineAction({
  schema: z.strictObject({
    action: z.literal("message"),
    text: playerText(80).describe(
      "Short text shown on screen. {name} shows a variable or score, health, lives, best",
    ),
    seconds: setting(3, 0.5, 15, "How long it stays up, seconds"),
  }),
  description: "Show a short message on screen",
  playerText: ["text"],
  run: (a, ctx) => ctx.command({ type: "message", text: ctx.fill(a.text), seconds: a.seconds }),
});
