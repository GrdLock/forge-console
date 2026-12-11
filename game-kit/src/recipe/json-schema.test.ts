import { describe, expect, it } from "vitest";
import committed from "../../schema/recipe.v2.schema.json" with { type: "json" };
import { recipeJsonSchema } from "./json-schema.ts";

describe("recipe JSON Schema", () => {
  it("the committed file matches the Zod source (run `pnpm schema` if this fails)", () => {
    expect(committed).toEqual(recipeJsonSchema());
  });

  it("is strict and lists the required top-level fields", () => {
    const schema = recipeJsonSchema();
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["formatVersion", "meta", "player", "camera", "goal"]);
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });
});
