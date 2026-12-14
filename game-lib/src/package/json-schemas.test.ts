import { describe, expect, it } from "vitest";
import { DATA_SCHEMAS } from "./data-schemas.ts";
import { dataJsonSchema, dataJsonSchemas } from "./json-schemas.ts";

describe("data schemas as JSON Schema", () => {
  it("turns every data schema into a JSON Schema object", () => {
    const all = dataJsonSchemas();
    expect(Object.keys(all).sort()).toEqual(Object.keys(DATA_SCHEMAS).sort());
    for (const [name, json] of Object.entries(all)) {
      expect(typeof json, name).toBe("object");
      expect(JSON.stringify(json).length, name).toBeGreaterThan(20);
    }
  });

  it("keeps the level's fields", () => {
    const level = JSON.stringify(dataJsonSchema("platformer.level"));
    for (const field of ["rows", "layout", "theme", "challenge", "signature"])
      expect(level).toContain(`"${field}"`);
  });

  it("refuses an unknown name", () => {
    expect(() => dataJsonSchema("nope")).toThrow(/no data schema/);
  });
});
