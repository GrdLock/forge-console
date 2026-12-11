import { describe, expect, it } from "vitest";
import { minimalRecipe } from "../recipe/fixtures.ts";
import { formatErrors, validateRecipe } from "../recipe/validate.ts";
import { MAIN_LEVEL, levelContent, levelIds } from "./levels.ts";
import { createSession } from "./session.ts";

function game() {
  const v = validateRecipe(minimalRecipe());
  if (!v.ok) throw new Error(formatErrors(v.errors));
  return createSession(v.recipe).game;
}

describe("levels", () => {
  it("a v1 recipe is one level, main, holding the whole recipe", () => {
    const g = game();
    expect(levelIds(g)).toEqual([MAIN_LEVEL]);
    const main = levelContent(g, MAIN_LEVEL)!;
    expect(main.level).toBe(g.level);
    expect(main.entities).toBe(g.entities);
    expect(main.spawn).toEqual(g.player.spawn);
    expect(main.yaw).toBe(g.player.yaw);
  });

  it("an unknown level is undefined", () => {
    expect(levelContent(game(), "castle")).toBeUndefined();
  });
});
