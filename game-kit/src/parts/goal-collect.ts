/** Collect goal: collect some (or all) of the matching pickups. */
import { z } from "zod";
import { defineGoal } from "../kit/define.ts";
import { matchesTarget } from "../recipe/expand.ts";
import { idSchema } from "../schema-helpers.ts";
import { timeLimitField, timeLimitLeft, withTimeLimit } from "./goal-base.ts";

export const collectGoalSettings = z.strictObject({
  part: z.literal("goal.collect"),
  target: idSchema.describe("Id or tag of the pickups to collect"),
  count: z
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("How many to collect; leave out to collect them all"),
  timeLimit: timeLimitField,
});

export const collectGoal = defineGoal({
  settings: collectGoalSettings,
  description: "Win by collecting pickups matching target (count of them, or all)",
  check(goal, view, err) {
    const available = view.collectables(goal.target).length;
    if (available === 0)
      err("goal.target", "unknown_target", `goal.target "${goal.target}" matches no pickup`);
    else if (goal.count !== undefined && goal.count > available)
      err(
        "goal.count",
        "not_enough",
        `goal.count is ${goal.count}, but only ${available} pickups match "${goal.target}"`,
      );
  },
  needs: (goal, view) => ({
    things: view.collectables(goal.target).map((e) => e.id),
    ...(goal.count === undefined ? {} : { count: goal.count }),
    timeLimit: goal.timeLimit,
  }),
  create(goal, view) {
    const needed = goal.count ?? view.collectables(goal.target).length;
    let collected = 0;
    return {
      onEvent(event) {
        if (event.type === "pickup.collected" && matchesTarget(event, goal.target)) collected++;
      },
      evaluate: (elapsed) => withTimeLimit(collected >= needed, goal.timeLimit, elapsed),
      timeLeft: (elapsed) => timeLimitLeft(goal.timeLimit, elapsed),
    };
  },
});
