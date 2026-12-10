/**
 * Every piece of text a player will see in a game, so the safety filter can screen it
 * (strictly in kid mode) before the game can be played. Parts and actions declare their text
 * fields (`playerText`), and the registry refuses any free-text field they don't declare.
 */
import type { Recipe } from "../recipe/schema.ts";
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
  const { controller } = recipe.player;
  take("player.controller", controller, registry.players.get(controller.part)?.playerText);
  take("camera", recipe.camera, registry.cameras.get(recipe.camera.part)?.playerText);
  recipe.entities.forEach((e, i) =>
    take(`entities[${i}]`, e, registry.entities.get(e.part)?.playerText),
  );
  take("goal", recipe.goal, registry.goals.get(recipe.goal.part)?.playerText);
  recipe.rules.forEach((rule, i) =>
    rule.do.forEach((action, j) =>
      take(`rules[${i}].do[${j}]`, action, registry.actions.get(action.action)?.playerText),
    ),
  );
  return out;
}
