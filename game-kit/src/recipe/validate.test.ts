import { describe, expect, it } from "vitest";
import type { RecipeError } from "./errors.ts";
import { defaultKit, expandRecipe } from "../kit/builtin.ts";
import { recipeView } from "../kit/view.ts";
import { minimalRecipe } from "./fixtures.ts";
import { formatErrors, validateRecipe } from "./validate.ts";

/** Validate and return the errors (expects failure). */
function errorsFor(recipe: unknown): RecipeError[] {
  const r = validateRecipe(recipe);
  if (r.ok) throw new Error("expected the recipe to be rejected");
  return r.errors;
}

/** A minimal recipe changed by `edit`. */
function edited(edit: (r: ReturnType<typeof minimalRecipe>) => void) {
  const r = minimalRecipe();
  edit(r);
  return r;
}

describe("validateRecipe: structure", () => {
  it("accepts a minimal recipe and fills in defaults", () => {
    const r = validateRecipe(minimalRecipe());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.recipe.world.gravity).toBe(20);
    expect(r.recipe.world.killY).toBe(-20);
    expect(r.recipe.player.lives).toBe(3);
    expect(r.recipe.player.controller).toMatchObject({
      part: "player.platformer",
      jumpHeight: 2.5,
    });
    expect(r.recipe.hud.score).toBe(true);
    expect(r.recipe.rules).toEqual([]);
    expect(r.recipe.level[0]!.role).toBe("solid");
    expect(r.recipe.meta.template).toBe("custom");
  });

  it("rejects something that isn't an object", () => {
    expect(errorsFor("make me a game")[0]!.code).toBe("not_an_object");
    expect(errorsFor([1, 2])[0]!.code).toBe("not_an_object");
  });

  it("rejects unknown fields, naming them", () => {
    const [e] = errorsFor(edited((r) => ((r.player as Record<string, unknown>).wings = true)));
    expect(e!.path).toBe("player");
    expect(e!.message).toContain("unknown field wings");
  });

  it("rejects values out of range with the limit in the message", () => {
    const [e] = errorsFor(
      edited((r) => (r.player.controller = { part: "player.platformer", jumpHeight: 40 })),
    );
    expect(e!.path).toBe("player.controller.jumpHeight");
    expect(e!.message).toBe("player.controller.jumpHeight is 40, above the max of 12");
  });

  it("rejects an unknown part, listing the real ones", () => {
    const [e] = errorsFor(edited((r) => (r.camera = { part: "camera.drone" } as never)));
    expect(e!.message).toContain('"camera.follow"');
    expect(e!.message).toContain('"camera.drone"');
  });

  it("rejects a missing required field", () => {
    const [e] = errorsFor(edited((r) => delete (r as Record<string, unknown>).goal));
    expect(e!.path).toBe("goal");
    expect(e!.message).toContain("missing");
  });

  it("rejects bad ids and asset references", () => {
    const errors = errorsFor(
      edited((r) => {
        r.level![0]!.id = "Big Rock";
        r.player.model = "https://example.com/cat.glb";
      }),
    );
    expect(errors.map((e) => e.path).sort()).toEqual(["level[0].id", "player.model"]);
    expect(errors.find((e) => e.path === "player.model")!.message).toContain('"lib:<name>"');
  });

  it("rejects points that aren't 3 numbers", () => {
    const [e] = errorsFor(edited((r) => (r.level![0]!.position = [1, 2] as never)));
    expect(e!.path).toBe("level[0].position");
  });

  it("rejects text that is too long", () => {
    const [e] = errorsFor(edited((r) => (r.meta.title = "x".repeat(41))));
    expect(e!.message).toBe("meta.title is too long; the max is 40 characters");
  });

  it("rejects too many items in a list", () => {
    const rule = { when: { event: "game.start" }, do: [{ action: "addScore", amount: 1 }] };
    const [e] = errorsFor(
      edited((r) => (r.rules = Array.from({ length: 51 }, () => rule) as never)),
    );
    expect(e!.path).toBe("rules");
    expect(e!.message).toContain("the max is 50");
  });

  it("returns at most 20 errors", () => {
    const errors = errorsFor(
      edited(
        (r) => (r.level = Array.from({ length: 30 }, (_, i) => ({ id: `Bad ${i}` })) as never),
      ),
    );
    expect(errors).toHaveLength(20);
  });

  it("formats errors one per line for the AI", () => {
    const text = formatErrors(errorsFor(edited((r) => (r.meta.title = ""))));
    expect(text.startsWith("- meta.title")).toBe(true);
  });
});

describe("validateRecipe: meaning", () => {
  const codes = (recipe: unknown) => errorsFor(recipe).map((e) => e.code);

  it("rejects duplicate ids, including ones made by repeat", () => {
    expect(codes(edited((r) => r.level!.push({ id: "ground" })))).toEqual(["duplicate_id"]);
    const clash = edited((r) => r.level!.push({ id: "coin-2", position: [9, 9, 9] }));
    const [e] = errorsFor(clash);
    expect(e!.code).toBe("duplicate_id");
    expect(e!.message).toContain('"coin-2"');
  });

  it("checks limits after repeat", () => {
    const many = edited((r) =>
      r.entities!.push({
        id: "gem",
        part: "pickup.collectible",
        position: [0, 1, 0],
        repeat: { count: 50, step: [1, 0, 0] },
      }),
    );
    expect(validateRecipe(many).ok).toBe(true);
    const tooMany = edited((r) => {
      for (let i = 0; i < 5; i++)
        r.entities!.push({
          id: `gem${i}`,
          part: "pickup.collectible",
          position: [0, 1, 0],
          repeat: { count: 50, step: [1, 0, 0] },
        });
    });
    const [e] = errorsFor(tooMany);
    expect(e!.code).toBe("too_many");
    expect(e!.message).toContain("max is 200");
  });

  it("goal.reach needs a zone", () => {
    expect(codes(edited((r) => (r.goal = { part: "goal.reach", target: "nowhere" })))).toEqual([
      "unknown_zone",
    ]);
    expect(codes(edited((r) => (r.goal = { part: "goal.reach", target: "ground" })))).toEqual([
      "unknown_zone",
    ]);
  });

  it("goal.collect needs enough matching pickups", () => {
    expect(
      validateRecipe(edited((r) => (r.goal = { part: "goal.collect", target: "coin", count: 3 }))),
    ).toMatchObject({ ok: true });
    expect(
      codes(edited((r) => (r.goal = { part: "goal.collect", target: "coin", count: 4 }))),
    ).toEqual(["not_enough"]);
    expect(codes(edited((r) => (r.goal = { part: "goal.collect", target: "fish" })))).toEqual([
      "unknown_target",
    ]);
  });

  it("goal.defeat needs an enemy that can be defeated", () => {
    expect(validateRecipe(edited((r) => (r.goal = { part: "goal.defeat" })))).toMatchObject({
      ok: true,
    });
    const unbeatable = edited((r) => {
      r.goal = { part: "goal.defeat" };
      (r.entities![1] as Record<string, unknown>).defeatBy = "none";
    });
    expect(codes(unbeatable)).toEqual(["nothing_to_defeat"]);
  });

  it("goal.race needs known, unique checkpoint zones", () => {
    const race = (checkpoints: string[]) =>
      edited((r) => {
        r.level!.push({ id: "cp1", role: "zone", position: [0, 0, 20] });
        r.goal = { part: "goal.race", checkpoints };
      });
    expect(validateRecipe(race(["flag", "cp1"])).ok).toBe(true);
    expect(codes(race(["flag", "cp9"]))).toEqual(["unknown_zone"]);
    expect(codes(race(["flag", "cp1", "flag"]))).toEqual(["duplicate_checkpoint"]);
  });

  it("enemies need a path to patrol, a position otherwise, and sensible radii", () => {
    expect(codes(edited((r) => delete (r.entities![1] as Record<string, unknown>).path))).toEqual([
      "missing_path",
    ]);
    expect(
      codes(edited((r) => (r.entities![1] = { id: "slime", part: "enemy", behaviour: "chase" }))),
    ).toEqual(["missing_position"]);
    expect(
      codes(
        edited(
          (r) =>
            (r.entities![1] = {
              id: "slime",
              part: "enemy",
              behaviour: "chase",
              position: [0, 0, 0],
              aggroRadius: 10,
              giveUpRadius: 5,
            }),
        ),
      ),
    ).toEqual(["radius_order"]);
  });

  it("rule targets must exist; timers need seconds", () => {
    const rule = (when: object, action: object = { action: "addScore", amount: 1 }) =>
      edited((r) => (r.rules = [{ when, do: [action] }] as never));
    expect(
      validateRecipe(
        rule(
          { event: "pickup.collected", target: "coin", count: 3 },
          { action: "show", target: "flag" },
        ),
      ).ok,
    ).toBe(true);
    expect(validateRecipe(rule({ event: "pickup.collected", target: "coin-2" })).ok).toBe(true);
    expect(codes(rule({ event: "pickup.collected", target: "fish" }))).toEqual(["unknown_target"]);
    expect(codes(rule({ event: "game.start" }, { action: "despawn", target: "gate" }))).toEqual([
      "unknown_target",
    ]);
    expect(codes(rule({ event: "timer.elapsed" }))).toEqual(["missing_seconds"]);
    expect(codes(rule({ event: "game.start", seconds: 3 }))).toEqual(["unused_seconds"]);
  });

  it("hud counter must count pickups", () => {
    expect(codes(edited((r) => (r.hud = { counter: { target: "crab", label: "Crabs" } })))).toEqual(
      ["unknown_target"],
    );
  });

  it("the player can't start below the fall-out height", () => {
    expect(codes(edited((r) => (r.player.spawn = [0, -30, 0])))).toEqual(["below_kill_height"]);
  });
});

describe("expandRecipe", () => {
  it("makes numbered copies along the step, sharing the tag", () => {
    const r = validateRecipe(minimalRecipe());
    if (!r.ok) throw new Error("fixture invalid");
    const game = expandRecipe(r.recipe);
    const coins = game.entities.filter((e) => e.tag === "coin");
    expect(coins.map((c) => c.id)).toEqual(["coin-1", "coin-2", "coin-3"]);
    expect(coins.map((c) => c.position)).toEqual([
      [0, 1, 2],
      [1, 1, 2],
      [2, 1, 2],
    ]);
    expect(coins[2]!.source).toBe("entities[0]");
    expect(game.entities.find((e) => e.id === "crab")!.tag).toBe("crab");
  });

  it("moves repeated paths along with their copies", () => {
    const r = validateRecipe(
      edited((rec) => {
        (rec.entities![1] as Record<string, unknown>).repeat = { count: 2, step: [0, 0, 10] };
        rec.level!.push({
          id: "lift",
          motion: {
            path: [
              [0, 0, 0],
              [0, 5, 0],
            ],
          },
          repeat: { count: 2, step: [10, 0, 0] },
        });
      }),
    );
    if (!r.ok) throw new Error(formatErrors(r.errors));
    const game = expandRecipe(r.recipe);
    const crab2 = game.entities.find((e) => e.id === "crab-2");
    expect(crab2).toMatchObject({ part: "enemy" });
    expect((crab2 as { path?: unknown }).path).toEqual([
      [3, 0, 14],
      [-3, 0, 14],
    ]);
    expect(game.level.find((o) => o.id === "lift-2")!.motion!.path).toEqual([
      [10, 0, 0],
      [10, 5, 0],
    ]);
  });

  it("counts what 'all' means for the goal", () => {
    const r = validateRecipe(
      edited((rec) => (rec.goal = { part: "goal.collect", target: "coin" })),
    );
    if (!r.ok) throw new Error(formatErrors(r.errors));
    const view = recipeView(expandRecipe(r.recipe), defaultKit.registry);
    expect(view.collectables("coin")).toHaveLength(3);
    expect(view.defeatables()).toHaveLength(1);
  });
});
