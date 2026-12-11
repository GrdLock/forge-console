/**
 * Recipe format versions. When the format changes, bump RECIPE_FORMAT_VERSION and add a step
 * here that turns version N into N + 1, so games saved by older Forge versions still load.
 */
import type { RecipeError } from "./errors.ts";
import { RECIPE_FORMAT_VERSION } from "./schema.ts";

type JsonObject = Record<string, unknown>;

/** `MIGRATIONS[n]` turns a version-n recipe into version n + 1. */
export type Migrations = Readonly<Record<number, (recipe: JsonObject) => JsonObject>>;
export const MIGRATIONS: Migrations = {
  // Format 2 only adds fields, so a format 1 recipe needs nothing but the new number (set by
  // migrateRecipe) and, if it names one, the new JSON Schema.
  1: (recipe) =>
    typeof recipe.$schema === "string"
      ? {
          ...recipe,
          $schema: recipe.$schema.replace("recipe.v1.schema.json", "recipe.v2.schema.json"),
        }
      : recipe,
};

export type MigrateResult =
  | { readonly ok: true; readonly recipe: JsonObject; readonly from: number }
  | { readonly ok: false; readonly error: RecipeError };

export function migrateRecipe(
  json: unknown,
  migrations: Migrations = MIGRATIONS,
  current: number = RECIPE_FORMAT_VERSION,
): MigrateResult {
  const fail = (code: string, message: string, path = "formatVersion"): MigrateResult => ({
    ok: false,
    error: { path, code, message },
  });

  if (typeof json !== "object" || json === null || Array.isArray(json))
    return fail("not_an_object", "a recipe must be a JSON object", "recipe");
  const version = (json as JsonObject).formatVersion;
  if (version === undefined)
    return fail("missing_version", `formatVersion is missing; use ${current}`);
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
    return fail("bad_version", `formatVersion must be a whole number from 1; use ${current}`);
  if (version > current)
    return fail(
      "newer_version",
      `this recipe uses format ${version}, made by a newer Forge; this Forge reads up to ${current}`,
    );

  let recipe = json as JsonObject;
  for (let v = version; v < current; v++) {
    const step = migrations[v];
    if (!step) return fail("no_migration", `no way to update a format ${v} recipe yet`);
    recipe = { ...step(recipe), formatVersion: v + 1 };
  }
  return { ok: true, recipe, from: version };
}
