/**
 * The recipe's JSON Schema, generated from the Zod schema. The committed copy is
 * game-kit/schema/recipe.v1.schema.json; regenerate it with `pnpm schema`.
 */
import { z } from "zod";
import { RECIPE_FORMAT_VERSION, recipeSchema } from "./schema.ts";

export const RECIPE_SCHEMA_ID = `https://github.com/GrdLock/forge-console/blob/main/game-kit/schema/recipe.v${RECIPE_FORMAT_VERSION}.schema.json`;

export function recipeJsonSchema(): Record<string, unknown> {
  // "input" describes the recipe as written: fields with defaults are optional.
  const schema = z.toJSONSchema(recipeSchema, { io: "input", target: "draft-2020-12" });
  return {
    $schema: schema.$schema,
    $id: RECIPE_SCHEMA_ID,
    title: `Forge game recipe, format ${RECIPE_FORMAT_VERSION}`,
    ...schema,
  };
}
