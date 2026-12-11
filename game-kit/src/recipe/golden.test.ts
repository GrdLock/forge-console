/**
 * Old games keep playing exactly as they did. The recipes in fixtures/v1 are frozen copies
 * of the format 1 templates and samples; v1-golden.json is the fingerprint of a fixed play of
 * each, recorded before any later format existed. Any runtime or migration change that
 * alters how they play fails here.
 */
import { describe, expect, it } from "vitest";
import golden from "./fixtures/v1-golden.json" with { type: "json" };
import beachKart from "./fixtures/v1/beach-kart-race.json" with { type: "json" };
import catCloud from "./fixtures/v1/cat-cloud-jump.json" with { type: "json" };
import forestGem from "./fixtures/v1/forest-gem-quest.json" with { type: "json" };
import kartRacer from "./fixtures/v1/kart-racer.json" with { type: "json" };
import platformer from "./fixtures/v1/platformer-3d.json" with { type: "json" };
import topdown from "./fixtures/v1/topdown-adventure.json" with { type: "json" };
import { createSession } from "../runtime/session.ts";
import { traceSession } from "../testing/trace.ts";
import { formatErrors, validateRecipe } from "./validate.ts";

const V1_RECIPES: Readonly<Record<string, unknown>> = {
  "beach-kart-race": beachKart,
  "cat-cloud-jump": catCloud,
  "forest-gem-quest": forestGem,
  "kart-racer": kartRacer,
  "platformer-3d": platformer,
  "topdown-adventure": topdown,
};

describe("format 1 recipes play exactly as recorded", () => {
  it.each(Object.keys(V1_RECIPES))("%s", (name) => {
    const v = validateRecipe(V1_RECIPES[name]);
    if (!v.ok) throw new Error(formatErrors(v.errors));
    expect(traceSession(createSession(v.recipe))).toEqual(
      (golden as Record<string, unknown>)[name],
    );
  });
});
