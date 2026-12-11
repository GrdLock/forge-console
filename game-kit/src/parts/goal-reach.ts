/** Reach goal: get to a zone. */
import { z } from "zod";
import { defineGoal } from "../kit/define.ts";
import { idSchema } from "../schema-helpers.ts";
import { timeLimitField, timeLimitLeft, withTimeLimit } from "./goal-base.ts";

export const reachGoalSettings = z.strictObject({
  part: z.literal("goal.reach"),
  target: idSchema.describe("Id of the zone (a level object with role zone) to reach"),
  timeLimit: timeLimitField,
});

export const reachGoal = defineGoal({
  settings: reachGoalSettings,
  description: "Win by reaching a zone (a flag, an exit)",
  check(goal, view, err) {
    if (!view.zone(goal.target))
      err(
        "goal.target",
        "unknown_zone",
        `goal.target "${goal.target}" must be the id of a level object with role "zone"`,
      );
  },
  needs: (goal) => ({ things: [goal.target], timeLimit: goal.timeLimit }),
  create(goal) {
    let reached = false;
    return {
      onEvent(event) {
        if (event.type === "zone.entered" && event.id === goal.target) reached = true;
      },
      evaluate: (elapsed) => withTimeLimit(reached, goal.timeLimit, elapsed),
      timeLeft: (elapsed) => timeLimitLeft(goal.timeLimit, elapsed),
    };
  },
});
