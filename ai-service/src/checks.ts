/**
 * Everything a recipe must pass before the AI service hands it back: the kit's validator,
 * known library assets, the safety filter on the text a player sees, and the quick headless
 * check. The report is plain text for the model.
 */
import {
  type Recipe,
  collectPlayerText,
  formatErrors,
  quickCheck,
  unknownLibraryRefs,
  validateRecipe,
} from "@forge/game-kit";
import { screenTexts } from "./safety/filter.ts";
import type { Mode } from "./types.ts";

export interface CheckResult {
  readonly ok: boolean;
  /** The validated recipe with defaults filled in, when it passed. */
  readonly recipe?: Recipe;
  /** What to tell the model. */
  readonly report: string;
  /** Set when the safety filter, not a mistake, stopped it. */
  readonly blocked?: string[];
}

export function checkRecipeJson(json: unknown, mode: Mode): CheckResult {
  const v = validateRecipe(json);
  if (!v.ok) {
    return { ok: false, report: `The recipe is not valid:\n${formatErrors(v.errors)}` };
  }
  const unknown = unknownLibraryRefs(json);
  if (unknown.length > 0) {
    return {
      ok: false,
      report: `These assets are not in the library: ${unknown.join(", ")}. Use only lib: names from the asset list.`,
    };
  }
  const filter = screenTexts(collectPlayerText(v.recipe), mode);
  if (!filter.allowed) {
    return {
      ok: false,
      blocked: filter.reasons,
      report: `Some text a player would see is not allowed in ${mode} mode:\n${filter.reasons.map((r) => `- ${r}`).join("\n")}\nRewrite that text.`,
    };
  }
  const quick = quickCheck(v.recipe);
  if (!quick.ok) {
    return {
      ok: false,
      report: `The game doesn't work yet:\n${quick.problems.map((p) => `- ${p}`).join("\n")}`,
    };
  }
  const notes = quick.notes.length
    ? `\nNotes from the test run (fix them if you can, they don't block):\n${quick.notes.map((n) => `- ${n}`).join("\n")}`
    : "";
  return { ok: true, recipe: v.recipe, report: `All checks passed.${notes}` };
}
