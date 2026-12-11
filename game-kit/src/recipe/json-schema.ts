/**
 * The default kit's recipe JSON Schema, generated from the Zod schema. The committed copy is
 * game-kit/schema/recipe.v2.schema.json (format 1 is kept
 * beside it for old recipes that link to it); regenerate it with `pnpm schema`.
 */
import { defaultKit } from "../kit/builtin.ts";

export { RECIPE_SCHEMA_ID } from "./schema.ts";

export const recipeJsonSchema = (): Record<string, unknown> => defaultKit.jsonSchema();
