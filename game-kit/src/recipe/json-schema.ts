/**
 * The default kit's recipe JSON Schema, generated from the Zod schema. The committed copy is
 * game-kit/schema/recipe.v1.schema.json; regenerate it with `pnpm schema`.
 */
import { defaultKit } from "../kit/builtin.ts";

export { RECIPE_SCHEMA_ID } from "./schema.ts";

export const recipeJsonSchema = (): Record<string, unknown> => defaultKit.jsonSchema();
