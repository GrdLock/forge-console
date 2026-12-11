/** Lookups over an expanded recipe, shared by the semantic checks and goals. */
import { type ExpandedRecipe, matchesTarget } from "../recipe/expand.ts";
import { BUILT_IN_NUMBERS } from "../recipe/schema.ts";
import { MAIN_LEVEL, allLevels, scopedGame } from "../runtime/levels.ts";
import type { RecipeView } from "./context.ts";
import type { Registry } from "./registry.ts";

/**
 * A view of one level (main unless `levelId` says otherwise): `game`, zones, collectables and
 * defeatables are that level's, while `known`, variables, levels, menus and scripts are the
 * whole game's.
 */
export function recipeView(
  game: ExpandedRecipe,
  registry: Registry,
  levelId: string = MAIN_LEVEL,
): RecipeView {
  const levels = allLevels(game);
  const here = levels.find((l) => l.id === levelId) ?? levels[0]!;
  const everything = levels.flatMap((l) => [...l.level, ...l.entities]);
  const traits = (part: string) => registry.entities.get(part)?.traits;
  const matches = (thing: { id: string; tag: string }, target: string | undefined) =>
    target === undefined || matchesTarget(thing, target);
  const variables = game.variables ?? {};
  return {
    game: scopedGame(game, here),
    levelId: here.id,
    zone: (id) => here.level.find((o) => o.id === id && o.role === "zone"),
    known: (target) => everything.some((t) => matchesTarget(t, target)),
    collectables: (target) =>
      here.entities.filter((e) => traits(e.part)?.collectable === true && matches(e, target)),
    defeatables: (target) =>
      here.entities.filter(
        (e) => traits(e.part)?.defeatable?.(e as never) === true && matches(e, target),
      ),
    variable: (name) => (Object.hasOwn(variables, name) ? variables[name] : undefined),
    readable: (name) =>
      Object.hasOwn(variables, name) || (BUILT_IN_NUMBERS as readonly string[]).includes(name),
    levelIds: levels.map((l) => l.id),
    menu: (id) => game.menus?.find((m) => m.id === id),
    script: (name) =>
      game.scripts && Object.hasOwn(game.scripts, name) ? game.scripts[name] : undefined,
  };
}
