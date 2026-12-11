/** Race goal: laps through checkpoint zones in order. */
import { z } from "zod";
import { type Vec3, sub, yawOf } from "../math/vec3.ts";
import { defineEvent, defineGoal } from "../kit/define.ts";
import { idSchema, intSetting } from "../schema-helpers.ts";
import { timeLimitField, timeLimitLeft, withTimeLimit } from "./goal-base.ts";

export const raceGoalSettings = z.strictObject({
  part: z.literal("goal.race"),
  checkpoints: z
    .array(idSchema)
    .min(2)
    .max(20)
    .describe("Zone ids in driving order. The first one is the start and finish line"),
  laps: intSetting(3, 1, 10, "Laps to finish"),
  timeLimit: timeLimitField,
});

export const CHECKPOINT_PASSED = defineEvent({
  name: "checkpoint.passed",
  description: "a race checkpoint is passed in order; target is its id or tag",
});
export const LAP_COMPLETED = defineEvent({
  name: "lap.completed",
  description: "a race lap is completed",
});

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

export const raceGoal = defineGoal({
  settings: raceGoalSettings,
  description: "Win by driving laps through checkpoint zones in order",
  events: [CHECKPOINT_PASSED, LAP_COMPLETED],
  check(goal, view, err) {
    const seen = new Set<string>();
    goal.checkpoints.forEach((id, i) => {
      if (!view.zone(id))
        err(
          `goal.checkpoints[${i}]`,
          "unknown_zone",
          `checkpoint "${id}" must be the id of a level object with role "zone"`,
        );
      if (seen.has(id))
        err(`goal.checkpoints[${i}]`, "duplicate_checkpoint", `checkpoint "${id}" is listed twice`);
      seen.add(id);
    });
  },
  needs: (goal) => ({
    things: goal.checkpoints,
    inOrder: { rounds: goal.laps },
    timeLimit: goal.timeLimit,
  }),
  create(goal) {
    let race = initialRaceState();
    return {
      onEvent(event, emit) {
        if (event.type !== "zone.entered" || event.id === undefined) return;
        const r = passZone(goal.checkpoints, race, event.id);
        race = r.race;
        if (r.passed)
          emit({
            type: CHECKPOINT_PASSED.name,
            id: event.id,
            ...(event.tag === undefined ? {} : { tag: event.tag }),
          });
        if (r.lapCompleted) emit({ type: LAP_COMPLETED.name });
      },
      evaluate: (elapsed) => withTimeLimit(race.laps >= goal.laps, goal.timeLimit, elapsed),
      timeLeft: (elapsed) => timeLimitLeft(goal.timeLimit, elapsed),
      // Respawn on the last checkpoint passed, facing the next one.
      respawnPoint(view) {
        if (race.lastCheckpoint === null) return null;
        const zone = view.level(race.lastCheckpoint)!;
        const next = view.level(goal.checkpoints[race.next]!);
        const position: Vec3 = [
          zone.position[0],
          zone.position[1] - zone.obj.size[1] / 2 + 0.5,
          zone.position[2],
        ];
        const yaw = next ? yawOf(sub(next.position, zone.position)) : view.game.player.yaw;
        return { position, yaw };
      },
      laps: () => ({ done: race.laps, total: goal.laps }),
    };
  },
});
