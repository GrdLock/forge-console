/** win and lose: end the game from a rule. */
import { z } from "zod";
import { defineAction } from "../kit/define.ts";

export const winAction = defineAction({
  schema: z.strictObject({ action: z.literal("win") }),
  description: "Win the game now",
  run: (_, ctx) => ctx.end("won", "a rule"),
});

export const loseAction = defineAction({
  schema: z.strictObject({ action: z.literal("lose") }),
  description: "Lose the game now",
  run: (_, ctx) => ctx.end("lost", "a rule"),
});
