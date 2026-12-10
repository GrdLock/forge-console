/** Goals: how a game is won (and, with a time limit, lost). */
import { z } from "zod";
import { idSchema, intSetting } from "../schema-helpers.ts";

const timeLimit = z
  .number()
  .min(5)
  .max(3600)
  .optional()
  .describe("Lose when this many seconds pass without winning");

export const reachGoal = z.strictObject({
  part: z.literal("goal.reach"),
  target: idSchema.describe("Id of the zone (a level object with role zone) to reach"),
  timeLimit,
});

export const collectGoal = z.strictObject({
  part: z.literal("goal.collect"),
  target: idSchema.describe("Id or tag of the pickups to collect"),
  count: z
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("How many to collect; leave out to collect them all"),
  timeLimit,
});

export const defeatGoal = z.strictObject({
  part: z.literal("goal.defeat"),
  target: idSchema
    .optional()
    .describe("Id or tag of the enemies to defeat; leave out for every enemy that can be defeated"),
  timeLimit,
});

export const surviveGoal = z.strictObject({
  part: z.literal("goal.survive"),
  seconds: z.number().min(5).max(3600).describe("Stay alive this long to win"),
});

export const raceGoal = z.strictObject({
  part: z.literal("goal.race"),
  checkpoints: z
    .array(idSchema)
    .min(2)
    .max(20)
    .describe("Zone ids in driving order. The first one is the start and finish line"),
  laps: intSetting(3, 1, 10, "Laps to finish"),
  timeLimit,
});

export const goalSettings = z.discriminatedUnion("part", [
  reachGoal,
  collectGoal,
  defeatGoal,
  surviveGoal,
  raceGoal,
]);
export type GoalSettings = z.output<typeof goalSettings>;

export type Outcome = "running" | "won" | "lost";

export interface GoalProgress {
  readonly elapsed: number;
  readonly zonesEntered: ReadonlySet<string>;
  /** Pickups matching the goal's target collected so far. */
  readonly collected: number;
  /** Enemies matching the goal's target defeated so far. */
  readonly defeated: number;
  readonly laps: number;
}

/** What "all" means for this level: counted once when the game loads. */
export interface GoalTotals {
  readonly collect: number;
  readonly defeat: number;
}

export function evaluateGoal(
  goal: GoalSettings,
  progress: GoalProgress,
  totals: GoalTotals,
): Outcome {
  let won: boolean;
  switch (goal.part) {
    case "goal.reach":
      won = progress.zonesEntered.has(goal.target);
      break;
    case "goal.collect":
      won = progress.collected >= (goal.count ?? totals.collect);
      break;
    case "goal.defeat":
      won = progress.defeated >= totals.defeat;
      break;
    case "goal.survive":
      won = progress.elapsed >= goal.seconds;
      break;
    case "goal.race":
      won = progress.laps >= goal.laps;
      break;
  }
  if (won) return "won";
  if ("timeLimit" in goal && goal.timeLimit !== undefined && progress.elapsed >= goal.timeLimit) {
    return "lost";
  }
  return "running";
}

/** Seconds left before a time limit runs out, or null when there is none. */
export function timeLeft(goal: GoalSettings, elapsed: number): number | null {
  if (goal.part === "goal.survive") return Math.max(0, goal.seconds - elapsed);
  return goal.timeLimit === undefined ? null : Math.max(0, goal.timeLimit - elapsed);
}

export interface RaceState {
  /** Index of the next checkpoint to pass. */
  readonly next: number;
  readonly laps: number;
  readonly lastCheckpoint: string | null;
}

/** The player starts on the start line (checkpoint 0), so checkpoint 1 is next. */
export const initialRaceState = (): RaceState => ({ next: 1, laps: 0, lastCheckpoint: null });

/** Update race progress when the player enters a zone. Out-of-order checkpoints are ignored. */
export function passZone(
  checkpoints: readonly string[],
  race: RaceState,
  zoneId: string,
): { race: RaceState; passed: boolean; lapCompleted: boolean } {
  if (checkpoints[race.next] !== zoneId) return { race, passed: false, lapCompleted: false };
  const lapCompleted = race.next === 0;
  return {
    race: {
      next: (race.next + 1) % checkpoints.length,
      laps: race.laps + (lapCompleted ? 1 : 0),
      lastCheckpoint: zoneId,
    },
    passed: true,
    lapCompleted,
  };
}
