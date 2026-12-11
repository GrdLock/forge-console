/**
 * Every action in a recipe, wherever it is written: in rules, inside `if` items, and in menu
 * options. Checks, kid-mode text screening and the auto-test bot all walk them the same way.
 */
import type { ExpandedRecipe } from "./expand.ts";
import { type ActionSettings, type Condition, type Recipe, isIf } from "./schema.ts";

export interface ActionVisit {
  readonly action: ActionSettings;
  /** Its path in the recipe, e.g. `rules[2].do[0].then[1]`. */
  readonly at: string;
}

export interface ConditionVisit {
  readonly condition: Condition;
  readonly at: string;
}

type Source = Pick<Recipe | ExpandedRecipe, "rules" | "menus">;

function walkItems(
  items: readonly ActionSettings[],
  at: string,
  actions: ActionVisit[],
  conditions: ConditionVisit[],
) {
  items.forEach((item, i) => {
    const here = `${at}[${i}]`;
    if (isIf(item)) {
      conditions.push({ condition: item.test, at: `${here}.test` });
      walkItems(item.then, `${here}.then`, actions, conditions);
      walkItems(item.else ?? [], `${here}.else`, actions, conditions);
    } else {
      actions.push({ action: item, at: here });
    }
  });
}

/** Every registered action (not `if` items themselves) and every condition, in recipe order. */
export function recipeItems(recipe: Source): {
  actions: ActionVisit[];
  conditions: ConditionVisit[];
} {
  const actions: ActionVisit[] = [];
  const conditions: ConditionVisit[] = [];
  recipe.rules.forEach((rule, i) => {
    if (rule.when.if) conditions.push({ condition: rule.when.if, at: `rules[${i}].when.if` });
    walkItems(rule.do, `rules[${i}].do`, actions, conditions);
  });
  recipe.menus?.forEach((menu, m) =>
    menu.options.forEach((option, o) => {
      const at = `menus[${m}].options[${o}]`;
      if (option.if) conditions.push({ condition: option.if, at: `${at}.if` });
      walkItems(option.do, `${at}.do`, actions, conditions);
    }),
  );
  return { actions, conditions };
}

/** The comparisons in a condition. */
export const comparisons = (c: Condition) => ("all" in c ? c.all : "any" in c ? c.any : [c]);

/** The variable names a condition reads. */
export const conditionVars = (c: Condition): string[] =>
  comparisons(c).map((t) => ("not" in t ? t.not.var : t.var));
