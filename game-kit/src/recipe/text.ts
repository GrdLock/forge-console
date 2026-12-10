/**
 * Every piece of text a player will see in a game, so the safety filter can screen it
 * (strictly in kid mode) before the game can be played. If a new field shows text to the
 * player, it must be added here; the test in text.test.ts walks the schema to make sure.
 */
import type { Recipe } from "./schema.ts";

export interface PlayerText {
  readonly path: string;
  readonly text: string;
}

export function collectPlayerText(recipe: Recipe): PlayerText[] {
  const out: PlayerText[] = [{ path: "meta.title", text: recipe.meta.title }];
  if (recipe.meta.description !== undefined)
    out.push({ path: "meta.description", text: recipe.meta.description });
  if (recipe.hud.counter) out.push({ path: "hud.counter.label", text: recipe.hud.counter.label });
  recipe.rules.forEach((rule, i) =>
    rule.do.forEach((action, j) => {
      if (action.action === "message")
        out.push({ path: `rules[${i}].do[${j}].text`, text: action.text });
    }),
  );
  return out;
}
