/**
 * Checks that need the whole recipe: unique ids, references that resolve, goals that can be
 * met on paper, size limits after `repeat`, and (format 2) variables, levels, menus and
 * scripts. Runs after the structural (Zod) check. Each part and action adds its own checks
 * through its definition.
 */
import type { RecipeView, ReportError } from "../kit/context.ts";
import type { Registry } from "../kit/registry.ts";
import { recipeView } from "../kit/view.ts";
import { MAIN_LEVEL, type LevelContent, allLevels } from "../runtime/levels.ts";
import { parseScript, ScriptSyntaxError } from "../script/parse.ts";
import type { RecipeError } from "./errors.ts";
import { type ExpandedRecipe, expandRecipeWith, expandedCounts } from "./expand.ts";
import { conditionVars, recipeItems } from "./items.ts";
import { LIMITS, RESERVED_NAMES, type Recipe } from "./schema.ts";

export function checkRecipeWith(recipe: Recipe, registry: Registry): RecipeError[] {
  const errors: RecipeError[] = [];
  const err: ReportError = (path, code, message) => errors.push({ path, code, message });

  // Limits first: expanding a huge recipe would waste time.
  const written = [
    { at: "", level: recipe.level, entities: recipe.entities },
    ...(recipe.levels ?? []).map((l, i) => ({ at: `levels[${i}].`, ...l })),
  ];
  for (const l of written) {
    const counts = expandedCounts(l);
    if (counts.level > LIMITS.levelObjects)
      err(
        `${l.at}level`,
        "too_many",
        `${l.at}level makes ${counts.level} objects after repeat; the max is ${LIMITS.levelObjects}`,
      );
    if (counts.entities > LIMITS.entities)
      err(
        `${l.at}entities`,
        "too_many",
        `${l.at}entities makes ${counts.entities} things after repeat; the max is ${LIMITS.entities}`,
      );
  }
  if (errors.length) return errors;

  const game = expandRecipeWith(recipe, registry);
  const view = recipeView(game, registry);
  const levels = allLevels(game);
  checkIds(levels, err);
  checkVariables(game, err);
  checkLevels(game, levels, err);

  for (const level of levels) {
    const scoped = recipeView(game, registry, level.id);
    if (level.goal)
      registry.goals
        .get(level.goal.part)
        ?.check?.(level.goal as never, scoped, prefixed(err, level));
    const checked = new Set<string>();
    for (const e of level.entities) {
      if (checked.has(e.source)) continue;
      checked.add(e.source);
      registry.entities.get(e.part)?.check?.(e as never, scoped, err);
    }
    const spawn = level.source === "" ? "player.spawn" : `${level.source}spawn`;
    if (level.spawn[1] <= game.world.killY)
      err(
        spawn,
        "below_kill_height",
        `${spawn} is at or below world.killY (${game.world.killY}); the player would lose a life at once`,
      );
  }

  checkRules(game, view, err);
  checkMenus(game, err);
  checkActions(game, registry, view, err);
  checkScripts(game, err);

  const counter = game.hud.counter;
  if (
    counter &&
    !levels.some((l) => recipeView(game, registry, l.id).collectables(counter.target).length)
  )
    err(
      "hud.counter.target",
      "unknown_target",
      `hud.counter.target "${counter.target}" matches no pickup`,
    );
  game.hud.variables?.forEach((v, i) => {
    if (!view.variable(v.var))
      err(
        `hud.variables[${i}].var`,
        "unknown_variable",
        `hud.variables[${i}].var "${v.var}" isn't in variables`,
      );
  });

  return errors;
}

/** Goal errors of another level point at that level's goal. */
const prefixed =
  (err: ReportError, level: LevelContent): ReportError =>
  (path, code, message) =>
    level.source === ""
      ? err(path, code, message)
      : err(`${level.source}${path}`, code, `${level.source}${message}`);

function checkIds(levels: readonly LevelContent[], err: ReportError) {
  const seen = new Map<string, string>();
  for (const thing of levels.flatMap((l) => [...l.level, ...l.entities])) {
    const first = seen.get(thing.id);
    if (first !== undefined) {
      err(
        `${thing.source}.id`,
        "duplicate_id",
        `id "${thing.id}" is used more than once (also at ${first}); ids must be unique in the whole game`,
      );
    } else {
      seen.set(thing.id, thing.source);
    }
  }
}

function checkVariables(game: ExpandedRecipe, err: ReportError) {
  const vars = Object.entries(game.variables ?? {});
  if (vars.length > LIMITS.variables)
    err(
      "variables",
      "too_many",
      `variables has ${vars.length} names; the max is ${LIMITS.variables}`,
    );
  for (const [name, v] of vars) {
    const at = `variables.${name}`;
    if (RESERVED_NAMES.includes(name))
      err(at, "reserved_name", `${at}: "${name}" is a built-in name; pick another`);
    if (v.min !== undefined && v.max !== undefined && v.min > v.max)
      err(at, "bad_range", `${at}: min is more than max`);
    if ((v.min !== undefined && v.initial < v.min) || (v.max !== undefined && v.initial > v.max))
      err(`${at}.initial`, "out_of_range", `${at}.initial is outside its min and max`);
  }
}

function checkLevels(game: ExpandedRecipe, levels: readonly LevelContent[], err: ReportError) {
  const ids = new Set<string>([MAIN_LEVEL]);
  game.levels.forEach((l, i) => {
    if (ids.has(l.id))
      err(
        `levels[${i}].id`,
        "duplicate_level",
        l.id === MAIN_LEVEL
          ? `levels[${i}].id: "main" is the top-level level; pick another id`
          : `levels[${i}].id "${l.id}" is used by another level`,
      );
    ids.add(l.id);
  });
  for (const level of levels) {
    const at = level.source === "" ? "next" : `${level.source}next`;
    if (level.next !== undefined && !ids.has(level.next))
      err(at, "unknown_level", `${at} "${level.next}" isn't a level`);
  }
}

function checkCondition(vars: readonly string[], at: string, view: RecipeView, err: ReportError) {
  for (const name of vars)
    if (!view.readable(name))
      err(at, "unknown_variable", `${at} reads "${name}", which isn't in variables or built in`);
}

function checkRules(game: ExpandedRecipe, view: RecipeView, err: ReportError) {
  game.rules.forEach((rule, i) => {
    const at = `rules[${i}]`;
    const { when } = rule;
    if (
      when.target !== undefined &&
      !view.known(when.target) &&
      !view.levelIds.includes(when.target)
    )
      err(
        `${at}.when.target`,
        "unknown_target",
        `${at}.when.target "${when.target}" matches no id, tag or level`,
      );
    if (when.event === "timer.elapsed" && when.seconds === undefined)
      err(`${at}.when.seconds`, "missing_seconds", `${at}: timer.elapsed needs when.seconds`);
    if (when.event !== "timer.elapsed" && when.seconds !== undefined)
      err(
        `${at}.when.seconds`,
        "unused_seconds",
        `${at}: when.seconds only works with the timer.elapsed event`,
      );
    if (when.event === "condition" && when.if === undefined)
      err(`${at}.when.if`, "missing_condition", `${at}: the condition event needs when.if`);
    if (when.level !== undefined && !view.levelIds.includes(when.level))
      err(`${at}.when.level`, "unknown_level", `${at}.when.level "${when.level}" isn't a level`);
  });
}

function checkMenus(game: ExpandedRecipe, err: ReportError) {
  const seen = new Set<string>();
  game.menus?.forEach((m, i) => {
    if (seen.has(m.id))
      err(`menus[${i}].id`, "duplicate_menu", `menus[${i}].id "${m.id}" is used by another menu`);
    seen.add(m.id);
  });
}

/** Targets, variables, levels and menus named by actions and conditions, wherever they are. */
function checkActions(
  game: ExpandedRecipe,
  registry: Registry,
  view: RecipeView,
  err: ReportError,
) {
  const { actions, conditions } = recipeItems(game);
  for (const { condition, at } of conditions)
    checkCondition(conditionVars(condition), at, view, err);
  for (const { action, at } of actions) {
    const def = registry.actions.get(action.action);
    for (const field of def?.targets ?? []) {
      const target = (action as unknown as Record<string, unknown>)[field];
      if (typeof target === "string" && !view.known(target))
        err(`${at}.${field}`, "unknown_target", `${at}.${field} "${target}" matches no id or tag`);
    }
    def?.check?.(action as never, view, at, err);
  }
}

function checkScripts(game: ExpandedRecipe, err: ReportError) {
  const scripts = Object.entries(game.scripts ?? {});
  if (scripts.length > LIMITS.scripts)
    err(
      "scripts",
      "too_many",
      `scripts has ${scripts.length} scripts; the max is ${LIMITS.scripts}`,
    );
  for (const [name, source] of scripts) {
    try {
      parseScript(source);
    } catch (e) {
      if (!(e instanceof ScriptSyntaxError)) throw e;
      err(`scripts.${name}`, "script_syntax", `scripts.${name}: ${e.message}`);
    }
  }
}
