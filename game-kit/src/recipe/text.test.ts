import { describe, expect, it } from "vitest";
import { minimalRecipe } from "./fixtures.ts";
import { recipeJsonSchema } from "./json-schema.ts";
import { collectPlayerText } from "./text.ts";
import { validateRecipe } from "./validate.ts";

describe("collectPlayerText (kid-mode text screening)", () => {
  it("finds every string a player sees, and nothing else", () => {
    const recipe = minimalRecipe();
    recipe.meta.description = "Run to the flag";
    recipe.hud = { counter: { target: "coin", label: "Coins" } };
    recipe.rules = [
      {
        when: { event: "pickup.collected", target: "coin", count: 3 },
        do: [
          { action: "message", text: "All the coins!" },
          { action: "sound", sound: "lib:ding" },
        ],
      },
    ];
    const r = validateRecipe(recipe);
    if (!r.ok) throw new Error("fixture invalid");
    expect(collectPlayerText(r.recipe)).toEqual([
      { path: "meta.title", text: "Test Run" },
      { path: "meta.description", text: "Run to the flag" },
      { path: "hud.counter.label", text: "Coins" },
      { path: "rules[0].do[0].text", text: "All the coins!" },
    ]);
  });

  it("finds the text in levels, menus, if items, the HUD and scripts (format 2)", () => {
    const recipe = minimalRecipe();
    recipe.variables = { coins: { initial: 0 } };
    recipe.hud = { variables: [{ var: "coins", label: "Coins" }] };
    recipe.levels = [
      {
        id: "cave",
        title: "The Cave",
        level: [{ id: "cave-floor", size: [10, 1, 10], position: [0, -0.5, 0] }],
      },
    ];
    recipe.menus = [
      {
        id: "shop",
        title: "Shop",
        text: "Buy something",
        options: [
          {
            label: "Sword",
            do: [
              {
                action: "if",
                test: { var: "coins", op: ">=", value: 3 },
                then: [{ action: "message", text: "Got it" }],
                else: [{ action: "message", text: "Too poor" }],
              },
            ],
          },
        ],
      },
    ];
    recipe.scripts = { greet: 'message("Hello there"); let x = { a: "inner" };' };
    recipe.rules = [{ when: { event: "game.start" }, do: [{ action: "run", script: "greet" }] }];
    const r = validateRecipe(recipe);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(collectPlayerText(r.recipe)).toEqual([
      { path: "meta.title", text: "Test Run" },
      { path: "hud.variables[0].label", text: "Coins" },
      { path: "levels[0].title", text: "The Cave" },
      { path: "menus[0].title", text: "Shop" },
      { path: "menus[0].text", text: "Buy something" },
      { path: "menus[0].options[0].label", text: "Sword" },
      { path: "menus[0].options[0].do[0].then[0].text", text: "Got it" },
      { path: "menus[0].options[0].do[0].else[0].text", text: "Too poor" },
      { path: "scripts.greet[0]", text: "Hello there" },
      { path: "scripts.greet[1]", text: "inner" },
    ]);
  });

  it("trims text and rejects empty or long text", () => {
    const r = validateRecipe({ ...minimalRecipe(), meta: { title: "  Hi  " } });
    expect(r.ok && r.recipe.meta.title).toBe("Hi");
    expect(validateRecipe({ ...minimalRecipe(), meta: { title: "   " } }).ok).toBe(false);
  });

  /**
   * Guard: every free-text field in the schema (a string with no pattern, enum or const) must
   * be one that collectPlayerText reads. A new free-text field fails here until it is added
   * to collectPlayerText and to this list, so kid mode can't miss it.
   */
  it("covers every free-text field in the schema", () => {
    const free: string[] = [];
    const walk = (node: unknown, path: string) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, path));
      if (typeof node !== "object" || node === null) return;
      const n = node as Record<string, unknown>;
      if (n.type === "string" && !n.pattern && !n.enum && n.const === undefined) free.push(path);
      for (const [key, value] of Object.entries(n)) {
        if (key === "properties" && typeof value === "object" && value !== null) {
          for (const [prop, child] of Object.entries(value))
            walk(child, path ? `${path}.${prop}` : prop);
        } else if (key !== "properties") {
          walk(value, path);
        }
      }
    };
    walk(recipeJsonSchema(), "");
    expect([...new Set(free)].sort()).toEqual([
      "$schema", // editor hint, never shown
      "hud.counter.label",
      "hud.variables.label",
      "levels.title",
      "menus.options.do.else.text",
      "menus.options.do.text",
      "menus.options.do.then.text",
      "menus.options.label",
      "menus.text",
      "menus.title",
      "meta.description",
      "meta.title",
      "rules.do.else.text",
      "rules.do.text",
      "rules.do.then.text",
      "scripts", // screened as the text literals in each script
    ]);
  });
});
