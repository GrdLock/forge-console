/** Defeat goal: defeat every matching enemy. */
import { z } from "zod";
import { defineGoal } from "../kit/define.ts";
import { matchesTarget } from "../recipe/expand.ts";
import { idSchema } from "../schema-helpers.ts";
import { timeLimitField, timeLimitLeft, withTimeLimit } from "./goal-base.ts";

export const defeatGoalSettings = z.strictObject({
  part: z.literal("goal.defeat"),
  target: idSchema
    .optional()
    .describe("Id or tag of the enemies to defeat; leave out for every enemy that can be defeated"),
  timeLimit: timeLimitField,
});

export const defeatGoal = defineGoal({
  settings: defeatGoalSettings,
  description: "Win by defeating every enemy (or every one matching target)",
  check(goal, view, err) {
    if (view.defeatables(goal.target).length === 0)
      err(
        "goal.target",
        "nothing_to_defeat",
        goal.target === undefined
          ? `goal.defeat needs at least one enemy whose defeatBy is not "none"`
          : `goal.target "${goal.target}" matches no enemy that can be defeated`,
      );
  },
  needs: (goal, view) => ({
    things: view.defeatables(goal.target).map((e) => e.id),
    timeLimit: goal.timeLimit,
  }),
  create(goal, view) {
    const needed = view.defeatables(goal.target).length;
    let defeated = 0;
    return {
      onEvent(event) {
        if (
          event.type === "enemy.defeated" &&
          (goal.target === undefined || matchesTarget(event, goal.target))
        )
          defeated++;
      },
      evaluate: (elapsed) => withTimeLimit(defeated >= needed, goal.timeLimit, elapsed),
      timeLeft: (elapsed) => timeLimitLeft(goal.timeLimit, elapsed),
    };
  },
});
