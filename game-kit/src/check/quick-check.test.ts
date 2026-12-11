import { describe, expect, it } from "vitest";
import { ASSET_CATALOG, libraryRefs, unknownLibraryRefs } from "../assets/catalog.ts";
import { formatErrors, validateRecipe } from "../recipe/validate.ts";
import type { Recipe } from "../recipe/schema.ts";
import { SAMPLES, TEMPLATES } from "../templates.ts";
import { quickCheck } from "./quick-check.ts";

const ALL = { ...TEMPLATES, ...SAMPLES };

function recipe(json: unknown): Recipe {
  const v = validateRecipe(json);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  return v.recipe;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
type Json = Record<string, any>;

const edit = (name: string, change: (json: Json) => void): Recipe => {
  const json = JSON.parse(JSON.stringify(ALL[name])) as Json;
  change(json);
  return recipe(json);
};

describe("quickCheck", () => {
  it.each(Object.keys(ALL))("%s passes with no problems or notes", (name) => {
    const report = quickCheck(recipe(ALL[name]));
    expect(report).toEqual({ ok: true, problems: [], notes: [] });
  });

  it("a spawn over nothing is a problem", () => {
    const report = quickCheck(edit("platformer-3d", (j) => (j.player.spawn = [40, 1, 40])));
    expect(report.ok).toBe(false);
    expect(report.problems[0]).toMatch(/doesn't land on anything solid/);
  });

  it("a game lost while standing still is a problem", () => {
    const report = quickCheck(
      edit("cat-cloud-jump", (j) => {
        j.goal.timeLimit = 5;
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.problems[0]).toMatch(/lost within 10 seconds/);
  });

  it("a goal that can't be reached gets a note", () => {
    const report = quickCheck(
      edit("platformer-3d", (j) => {
        j.rules = [];
        j.level.push({
          id: "secret",
          role: "zone",
          size: [1, 1, 1],
          position: [0, 90, 0],
          hidden: true,
        });
        j.goal = { part: "goal.reach", target: "secret" };
      }),
    );
    expect(report.ok).toBe(true);
    expect(report.notes.join()).toMatch(/could not win/);
  });
});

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
    const { ANIMATION_FEEDBACK, EVENT_FEEDBACK, OUTCOME_FEEDBACK } =
      await import("../assets/feedback.ts");
    expect(unknownLibraryRefs([EVENT_FEEDBACK, ANIMATION_FEEDBACK, OUTCOME_FEEDBACK])).toEqual([]);
  });
});
