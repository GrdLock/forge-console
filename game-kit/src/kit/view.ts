/** Lookups over an expanded recipe, shared by the semantic checks and goals. */
import { type ExpandedRecipe, matchesTarget } from "../recipe/expand.ts";
import type { RecipeView } from "./context.ts";
import type { Registry } from "./registry.ts";

export function recipeView(game: ExpandedRecipe, registry: Registry): RecipeView {
  const things = [...game.level, ...game.entities];
  const traits = (part: string) => registry.entities.get(part)?.traits;
  const matches = (thing: { id: string; tag: string }, target: string | undefined) =>
    target === undefined || matchesTarget(thing, target);
  return {
    game,
    zone: (id) => game.level.find((o) => o.id === id && o.role === "zone"),
    known: (target) => things.some((t) => matchesTarget(t, target)),
    collectables: (target) =>
      game.entities.filter((e) => traits(e.part)?.collectable === true && matches(e, target)),
    defeatables: (target) =>
      game.entities.filter(
        (e) => traits(e.part)?.defeatable?.(e as never) === true && matches(e, target),
      ),
  };
}
