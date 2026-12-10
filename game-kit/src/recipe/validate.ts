/**
 * The recipe validator for the default kit: version migration, then the structural check
 * (Zod), then the semantic checks. Used by the AI service before accepting a recipe, by the
 * adapter before running one, and by the shell before saving one.
 */
import { defaultKit } from "../kit/builtin.ts";
import type { ValidationResult } from "../kit/create-kit.ts";
import type { RecipeError } from "./errors.ts";

export { MAX_ERRORS, type ValidationResult } from "../kit/create-kit.ts";

export const validateRecipe = (json: unknown): ValidationResult => defaultKit.validate(json);

/** One error per line, ready to send back to the AI. */
export const formatErrors = (errors: readonly RecipeError[]): string =>
  errors.map((e) => `- ${e.message}`).join("\n");
