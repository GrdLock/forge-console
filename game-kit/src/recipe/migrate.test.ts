import { describe, expect, it } from "vitest";
import { minimalRecipe } from "./fixtures.ts";
import { migrateRecipe } from "./migrate.ts";
import { validateRecipe } from "./validate.ts";

describe("recipe format versions", () => {
  it("passes a current recipe through unchanged", () => {
    const recipe = minimalRecipe();
    expect(migrateRecipe(recipe)).toEqual({ ok: true, recipe, from: 2 });
  });

  it("turns format 1 into format 2 by changing only the version and the schema link", () => {
    const v1 = {
      ...minimalRecipe(),
      formatVersion: 1,
      $schema: "https://example.org/game-kit/schema/recipe.v1.schema.json",
    };
    expect(migrateRecipe(v1)).toEqual({
      ok: true,
      from: 1,
      recipe: {
        ...v1,
        formatVersion: 2,
        $schema: "https://example.org/game-kit/schema/recipe.v2.schema.json",
      },
    });
  });

  it("explains a missing version", () => {
    const noVersion: Record<string, unknown> = minimalRecipe();
    delete noVersion.formatVersion;
    const r = validateRecipe(noVersion);
    expect(r).toMatchObject({
      ok: false,
      errors: [{ code: "missing_version", path: "formatVersion" }],
    });
  });

  it("rejects a recipe from a newer Forge with a clear message", () => {
    const r = validateRecipe({ ...minimalRecipe(), formatVersion: 7 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toContain("newer Forge");
  });

  it("rejects nonsense versions", () => {
    for (const formatVersion of ["1", 0, 1.5])
      expect(validateRecipe({ ...minimalRecipe(), formatVersion })).toMatchObject({
        ok: false,
        errors: [{ code: "bad_version" }],
      });
  });

  it("runs each step from old to current, in order", () => {
    const migrations = {
      1: (r: Record<string, unknown>) => ({ ...r, steps: ["1→2"] }),
      2: (r: Record<string, unknown>) => ({ ...r, steps: [...(r.steps as string[]), "2→3"] }),
    };
    const r = migrateRecipe({ formatVersion: 1 }, migrations, 3);
    expect(r).toEqual({ ok: true, from: 1, recipe: { formatVersion: 3, steps: ["1→2", "2→3"] } });
  });

  it("fails cleanly when a step is missing", () => {
    expect(migrateRecipe({ formatVersion: 1 }, {}, 2)).toMatchObject({
      ok: false,
      error: { code: "no_migration" },
    });
  });
});
