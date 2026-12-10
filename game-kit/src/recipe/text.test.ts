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
      "meta.description",
      "meta.title",
      "rules.do.text",
    ]);
  });
});
