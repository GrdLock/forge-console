/** Survive goal: stay alive for a while. */
import { z } from "zod";
import { defineGoal } from "../kit/define.ts";

export const surviveGoalSettings = z.strictObject({
  part: z.literal("goal.survive"),
  seconds: z.number().min(5).max(3600).describe("Stay alive this long to win"),
});

export const surviveGoal = defineGoal({
  settings: surviveGoalSettings,
  description: "Win by staying alive for seconds",
  needs: (goal) => ({ things: [], waitSeconds: goal.seconds }),
  create: (goal) => ({
    evaluate: (elapsed) => (elapsed >= goal.seconds ? "won" : "running"),
    timeLeft: (elapsed) => Math.max(0, goal.seconds - elapsed),
  }),
});
