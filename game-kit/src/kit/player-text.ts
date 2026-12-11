/**
 * Every piece of text a player will see in a game, so the safety filter can screen it
 * (strictly in kid mode) before the game can be played. Parts and actions declare their text
 * fields (`playerText`), and the registry refuses any free-text field they don't declare.
 */
import { recipeItems } from "../recipe/items.ts";
import type { Recipe } from "../recipe/schema.ts";
import { parseScript, stringLiterals } from "../script/parse.ts";
import type { Registry } from "./registry.ts";

export interface PlayerText {
  readonly path: string;
  readonly text: string;
}

const read = (obj: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (o, key) =>
        typeof o === "object" && o !== null ? (o as Record<string, unknown>)[key] : undefined,
      obj,
    );

export function collectPlayerTextWith(recipe: Recipe, registry: Registry): PlayerText[] {
  const out: PlayerText[] = [{ path: "meta.title", text: recipe.meta.title }];
  if (recipe.meta.description !== undefined)
    out.push({ path: "meta.description", text: recipe.meta.description });
  if (recipe.hud.counter) out.push({ path: "hud.counter.label", text: recipe.hud.counter.label });

  const take = (at: string, settings: object, fields: readonly string[] | undefined) => {
    for (const field of fields ?? []) {
      const text = read(settings, field);
      if (typeof text === "string") out.push({ path: `${at}.${field}`, text });
    }
  };
  recipe.hud.variables?.forEach((v, i) =>
    out.push({ path: `hud.variables[${i}].label`, text: v.label }),
  );
  const { controller } = recipe.player;
  take("player.controller", controller, registry.players.get(controller.part)?.playerText);
  take("camera", recipe.camera, registry.cameras.get(recipe.camera.part)?.playerText);
  recipe.entities.forEach((e, i) =>
    take(`entities[${i}]`, e, registry.entities.get(e.part)?.playerText),
  );
  take("goal", recipe.goal, registry.goals.get(recipe.goal.part)?.playerText);
  recipe.levels?.forEach((level, n) => {
    if (level.title !== undefined) out.push({ path: `levels[${n}].title`, text: level.title });
    level.entities.forEach((e, i) =>
      take(`levels[${n}].entities[${i}]`, e, registry.entities.get(e.part)?.playerText),
    );
    if (level.goal)
      take(`levels[${n}].goal`, level.goal, registry.goals.get(level.goal.part)?.playerText);
  });
  recipe.menus?.forEach((menu, m) => {
    out.push({ path: `menus[${m}].title`, text: menu.title });
    if (menu.text !== undefined) out.push({ path: `menus[${m}].text`, text: menu.text });
    menu.options.forEach((o, i) =>
      out.push({ path: `menus[${m}].options[${i}].label`, text: o.label }),
    );
  });
  // Actions wherever they are: rules, if items and menu options.
  for (const { action, at } of recipeItems(recipe).actions)
    take(at, action, registry.actions.get(action.action)?.playerText);
  // A script can only show text written in it (see runtime/script-host.ts), so screening its
  // text literals screens everything it could show.
  for (const [name, source] of Object.entries(recipe.scripts ?? {})) {
    let literals: string[];
    try {
      literals = stringLiterals(parseScript(source));
    } catch {
      // Unparseable scripts fail validation; screen the whole source to be safe.
      literals = [source];
    }
    literals.forEach((text, i) => out.push({ path: `scripts.${name}[${i}]`, text }));
  }
  return out;
}
