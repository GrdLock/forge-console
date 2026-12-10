/**
 * Checks that need the whole recipe: unique ids, references that resolve, goals that can be
 * met on paper, and size limits after `repeat`. Runs after the structural (Zod) check. Each
 * part adds its own checks through its definition.
 */
import type { ReportError } from "../kit/context.ts";
import type { Registry } from "../kit/registry.ts";
import { recipeView } from "../kit/view.ts";
import type { RecipeError } from "./errors.ts";
import { type ExpandedRecipe, expandRecipeWith, expandedCounts } from "./expand.ts";
import { LIMITS, type Recipe } from "./schema.ts";

export function checkRecipeWith(recipe: Recipe, registry: Registry): RecipeError[] {
  const errors: RecipeError[] = [];
  const err: ReportError = (path, code, message) => errors.push({ path, code, message });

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

  const game = expandRecipeWith(recipe, registry);
  const view = recipeView(game, registry);
  checkIds(game, err);
  registry.goals.get(game.goal.part)?.check?.(game.goal as never, view, err);

  const checked = new Set<string>();
  for (const e of game.entities) {
    if (checked.has(e.source)) continue;
    checked.add(e.source);
    registry.entities.get(e.part)?.check?.(e as never, view, err);
  }

  checkRules(game, registry, view.known, err);

  const counter = game.hud.counter;
  if (counter && view.collectables(counter.target).length === 0)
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

function checkIds(game: ExpandedRecipe, err: ReportError) {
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

function checkRules(
  game: ExpandedRecipe,
  registry: Registry,
  known: (target: string) => boolean,
  err: ReportError,
) {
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
      for (const field of registry.actions.get(action.action)?.targets ?? []) {
        const target = (action as unknown as Record<string, unknown>)[field];
        if (typeof target === "string" && !known(target))
          err(
            `${at}.do[${j}].${field}`,
            "unknown_target",
            `${at}.do[${j}].${field} "${target}" matches no id or tag`,
          );
      }
    });
  });
}
