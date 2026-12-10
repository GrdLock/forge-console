/**
 * Checks that need the whole recipe: unique ids, references that resolve, goals that can be
 * met on paper, and size limits after `repeat`. Runs after the structural (Zod) check.
 */
import type { RecipeError } from "./errors.ts";
import {
  type ExpandedRecipe,
  expandRecipe,
  expandedCounts,
  goalTotals,
  isEnemy,
  isPickup,
  matchesTarget,
} from "./expand.ts";
import { LIMITS, type Recipe } from "./schema.ts";

export function checkRecipe(recipe: Recipe): RecipeError[] {
  const errors: RecipeError[] = [];
  const err = (path: string, code: string, message: string) => errors.push({ path, code, message });

  // Limits first: expanding a huge recipe would waste time.
  const counts = expandedCounts(recipe);
  if (counts.level > LIMITS.levelObjects)
    err(
      "level",
      "too_many",
      `level makes ${counts.level} objects after repeat; the max is ${LIMITS.levelObjects}`,
    );
  if (counts.entities > LIMITS.entities)
    err(
      "entities",
      "too_many",
      `entities makes ${counts.entities} things after repeat; the max is ${LIMITS.entities}`,
    );
  if (errors.length) return errors;

  const game = expandRecipe(recipe);
  checkIds(game, err);
  checkGoal(game, err);
  checkEnemies(game, err);
  checkRules(game, err);

  const counter = game.hud.counter;
  if (counter && !game.entities.some((e) => isPickup(e) && matchesTarget(e, counter.target)))
    err(
      "hud.counter.target",
      "unknown_target",
      `hud.counter.target "${counter.target}" matches no pickup`,
    );

  if (game.player.spawn[1] <= game.world.killY)
    err(
      "player.spawn",
      "below_kill_height",
      `player.spawn is at or below world.killY (${game.world.killY}); the player would lose a life at once`,
    );

  return errors;
}

type Err = (path: string, code: string, message: string) => void;

function checkIds(game: ExpandedRecipe, err: Err) {
  const seen = new Map<string, string>();
  for (const thing of [...game.level, ...game.entities]) {
    const first = seen.get(thing.id);
    if (first !== undefined) {
      err(
        `${thing.source}.id`,
        "duplicate_id",
        `id "${thing.id}" is used more than once (also at ${first}); ids must be unique`,
      );
    } else {
      seen.set(thing.id, thing.source);
    }
  }
}

function checkGoal(game: ExpandedRecipe, err: Err) {
  const goal = game.goal;
  const zone = (id: string) => game.level.find((o) => o.id === id && o.role === "zone");
  switch (goal.part) {
    case "goal.reach":
      if (!zone(goal.target))
        err(
          "goal.target",
          "unknown_zone",
          `goal.target "${goal.target}" must be the id of a level object with role "zone"`,
        );
      break;
    case "goal.collect": {
      const available = goalTotals(game).collect;
      if (available === 0)
        err("goal.target", "unknown_target", `goal.target "${goal.target}" matches no pickup`);
      else if (goal.count !== undefined && goal.count > available)
        err(
          "goal.count",
          "not_enough",
          `goal.count is ${goal.count}, but only ${available} pickups match "${goal.target}"`,
        );
      break;
    }
    case "goal.defeat":
      if (goalTotals(game).defeat === 0)
        err(
          "goal.target",
          "nothing_to_defeat",
          goal.target === undefined
            ? `goal.defeat needs at least one enemy whose defeatBy is not "none"`
            : `goal.target "${goal.target}" matches no enemy that can be defeated`,
        );
      break;
    case "goal.race": {
      const seen = new Set<string>();
      goal.checkpoints.forEach((id, i) => {
        if (!zone(id))
          err(
            `goal.checkpoints[${i}]`,
            "unknown_zone",
            `checkpoint "${id}" must be the id of a level object with role "zone"`,
          );
        if (seen.has(id))
          err(
            `goal.checkpoints[${i}]`,
            "duplicate_checkpoint",
            `checkpoint "${id}" is listed twice`,
          );
        seen.add(id);
      });
      break;
    }
    case "goal.survive":
      break;
  }
}

function checkEnemies(game: ExpandedRecipe, err: Err) {
  const done = new Set<string>();
  for (const e of game.entities) {
    if (!isEnemy(e) || done.has(e.source)) continue;
    done.add(e.source);
    if (e.behaviour === "patrol" && !e.path)
      err(
        `${e.source}.path`,
        "missing_path",
        `${e.source} patrols, so it needs a path of at least 2 points`,
      );
    if (e.behaviour !== "patrol" && !e.position)
      err(`${e.source}.position`, "missing_position", `${e.source} needs a position`);
    if (e.giveUpRadius < e.aggroRadius)
      err(
        `${e.source}.giveUpRadius`,
        "radius_order",
        `${e.source}.giveUpRadius (${e.giveUpRadius}) must be at least aggroRadius (${e.aggroRadius})`,
      );
  }
}

function checkRules(game: ExpandedRecipe, err: Err) {
  const things = [...game.level, ...game.entities];
  const known = (target: string) => things.some((t) => matchesTarget(t, target));

  game.rules.forEach((rule, i) => {
    const at = `rules[${i}]`;
    const { when } = rule;
    if (when.target !== undefined && !known(when.target))
      err(
        `${at}.when.target`,
        "unknown_target",
        `${at}.when.target "${when.target}" matches no id or tag`,
      );
    if (when.event === "timer.elapsed" && when.seconds === undefined)
      err(`${at}.when.seconds`, "missing_seconds", `${at}: timer.elapsed needs when.seconds`);
    if (when.event !== "timer.elapsed" && when.seconds !== undefined)
      err(
        `${at}.when.seconds`,
        "unused_seconds",
        `${at}: when.seconds only works with the timer.elapsed event`,
      );
    rule.do.forEach((action, j) => {
      if ("target" in action && !known(action.target))
        err(
          `${at}.do[${j}].target`,
          "unknown_target",
          `${at}.do[${j}].target "${action.target}" matches no id or tag`,
        );
    });
  });
}
