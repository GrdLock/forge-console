/**
 * A kit: the recipe format and runtime for a set of parts, actions and events. The default
 * kit (builtin.ts) has every built-in part; tests and experiments build their own with
 * `createKit([...BUILT_IN, myPart])`. There is no global registry to change at run time.
 */
import { z } from "zod";
import { type RecipeError, fromZodIssues } from "../recipe/errors.ts";
import { type ExpandedRecipe, expandRecipeWith } from "../recipe/expand.ts";
import { migrateRecipe } from "../recipe/migrate.ts";
import {
  RECIPE_FORMAT_VERSION,
  RECIPE_SCHEMA_ID,
  type Recipe,
  type RecipeSchema,
  type RuleSchema,
  buildRecipeSchemas,
} from "../recipe/schema.ts";
import { checkRecipeWith } from "../recipe/semantic.ts";
import { type GameSession, type SessionOptions, startSession } from "../runtime/engine.ts";
import type { KitDefinition } from "./define.ts";
import { type PlayerText, collectPlayerTextWith } from "./player-text.ts";
import { type Registry, buildRegistry } from "./registry.ts";

export type ValidationResult =
  | { readonly ok: true; readonly recipe: Recipe }
  | { readonly ok: false; readonly errors: RecipeError[] };

/** At most this many errors are returned, so a badly broken recipe gives a short, useful list. */
export const MAX_ERRORS = 20;

export interface Kit {
  readonly registry: Registry;
  readonly recipeSchema: RecipeSchema;
  readonly ruleSchema: RuleSchema;
  /** The recipe's JSON Schema, which the AI reads. */
  jsonSchema(): Record<string, unknown>;
  /** Version migration, then the structural check (Zod), then the semantic checks. */
  validate(json: unknown): ValidationResult;
  checkRecipe(recipe: Recipe): RecipeError[];
  expand(recipe: Recipe): ExpandedRecipe;
  /** Every string a player will see, for the safety filter. */
  collectPlayerText(recipe: Recipe): PlayerText[];
  /** Start a game from a recipe this kit validated, with save data from an earlier play. */
  createSession(recipe: Recipe, options?: SessionOptions): GameSession;
}

/** Build a kit. Throws if a definition is a duplicate or shows unscreened text. */
export function createKit(definitions: readonly KitDefinition[]): Kit {
  const registry = buildRegistry(definitions);
  const { recipeSchema, ruleSchema } = buildRecipeSchemas(registry);
  return {
    registry,
    recipeSchema,
    ruleSchema,
    jsonSchema() {
      // "input" describes the recipe as written: fields with defaults are optional.
      const schema = z.toJSONSchema(recipeSchema, { io: "input", target: "draft-2020-12" });
      return {
        $schema: schema.$schema,
        $id: RECIPE_SCHEMA_ID,
        title: `Forge game recipe, format ${RECIPE_FORMAT_VERSION}`,
        ...schema,
      };
    },
    validate(json) {
      const migrated = migrateRecipe(json);
      if (!migrated.ok) return { ok: false, errors: [migrated.error] };
      const parsed = recipeSchema.safeParse(migrated.recipe, { reportInput: true });
      if (!parsed.success)
        return { ok: false, errors: fromZodIssues(parsed.error.issues).slice(0, MAX_ERRORS) };
      const errors = checkRecipeWith(parsed.data, registry);
      if (errors.length) return { ok: false, errors: errors.slice(0, MAX_ERRORS) };
      return { ok: true, recipe: parsed.data };
    },
    checkRecipe: (recipe) => checkRecipeWith(recipe, registry),
    expand: (recipe) => expandRecipeWith(recipe, registry),
    collectPlayerText: (recipe) => collectPlayerTextWith(recipe, registry),
    createSession: (recipe, options) => startSession(recipe, registry, options),
  };
}
