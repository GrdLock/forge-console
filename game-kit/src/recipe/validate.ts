/**
 * The recipe validator: version migration, then the structural check (Zod), then the
 * semantic checks. Used by the AI service before accepting a recipe, by the adapter before
 * running one, and by the shell before saving one.
 */
import { type RecipeError, fromZodIssues } from "./errors.ts";
import { migrateRecipe } from "./migrate.ts";
import { type Recipe, recipeSchema } from "./schema.ts";
import { checkRecipe } from "./semantic.ts";

export type ValidationResult =
  | { readonly ok: true; readonly recipe: Recipe }
  | { readonly ok: false; readonly errors: RecipeError[] };

/** At most this many errors are returned, so a badly broken recipe gives a short, useful list. */
export const MAX_ERRORS = 20;

export function validateRecipe(json: unknown): ValidationResult {
  const migrated = migrateRecipe(json);
  if (!migrated.ok) return { ok: false, errors: [migrated.error] };

  const parsed = recipeSchema.safeParse(migrated.recipe, { reportInput: true });
  if (!parsed.success)
    return { ok: false, errors: fromZodIssues(parsed.error.issues).slice(0, MAX_ERRORS) };

  const errors = checkRecipe(parsed.data);
  if (errors.length) return { ok: false, errors: errors.slice(0, MAX_ERRORS) };
  return { ok: true, recipe: parsed.data };
}

/** One error per line, ready to send back to the AI. */
export const formatErrors = (errors: readonly RecipeError[]): string =>
  errors.map((e) => `- ${e.message}`).join("\n");
