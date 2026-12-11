import { describe, expect, it } from "vitest";
import { SAMPLES, TEMPLATES } from "../templates.ts";
import { ASSET_CATALOG, libraryRefs, unknownLibraryRefs } from "./catalog.ts";

const ALL = { ...TEMPLATES, ...SAMPLES };

describe("asset catalog", () => {
  it("has every lib: name the templates and samples use", () => {
    expect(unknownLibraryRefs(ALL)).toEqual([]);
    expect(libraryRefs(ALL).length).toBeGreaterThan(20);
  });

  it("names are unique and valid", () => {
    const names = ASSET_CATALOG.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
  });

  it("finds unknown names", () => {
    expect(unknownLibraryRefs({ a: "lib:dragon", b: ["lib:cat", "gen:x1"] })).toEqual([
      "lib:dragon",
    ]);
  });
});

describe("default feedback", () => {
  it("only uses sounds the library has", async () => {
    const { ANIMATION_FEEDBACK, EVENT_FEEDBACK, OUTCOME_FEEDBACK } = await import("./feedback.ts");
    expect(unknownLibraryRefs([EVENT_FEEDBACK, ANIMATION_FEEDBACK, OUTCOME_FEEDBACK])).toEqual([]);
  });
});
