import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BUILT_IN } from "../kit/builtin.ts";
import { createKit } from "../kit/create-kit.ts";
import { defineEntity } from "../kit/define.ts";
import { minimalRecipe } from "../recipe/fixtures.ts";
import type { Recipe } from "../recipe/schema.ts";
import { formatErrors } from "../recipe/validate.ts";
import { SAMPLES, TEMPLATES } from "../templates.ts";
import { type BotReport, autoTest } from "./bot.ts";

const ALL = { ...TEMPLATES, ...SAMPLES };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
type Json = Record<string, any>;

function recipe(json: unknown, kit = createKit(BUILT_IN)): Recipe {
  const v = kit.validate(json);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  return v.recipe;
}

const edit = (base: unknown, change: (json: Json) => void): Recipe => {
  const json = JSON.parse(JSON.stringify(base)) as Json;
  change(json);
  return recipe(json);
};

const kinds = (r: BotReport) => r.findings.map((f) => f.kind);
const text = (r: BotReport) => r.findings.map((f) => f.message).join("\n");

describe("autoTest on the templates and samples", () => {
  it.each(Object.keys(ALL))("%s passes and is won", (name) => {
    const r = autoTest(recipe(ALL[name]));
    expect(r.findings).toEqual([]);
    expect(r.notes).toEqual([]);
    expect(r.stats.outcome).toBe("won");
  });

  it("is deterministic", () => {
    const game = recipe(TEMPLATES["topdown-adventure"]);
    expect(autoTest(game)).toEqual(autoTest(game));
  });

  it("the minimal fixture passes", () => {
    expect(autoTest(recipe(minimalRecipe())).ok).toBe(true);
  });
});

describe("unsafe starts", () => {
  it("a spawn over nothing", () => {
    const r = autoTest(edit(TEMPLATES["platformer-3d"], (j) => (j.player.spawn = [40, 1, 40])));
    expect(kinds(r)).toEqual(["unsafe-start"]);
    expect(text(r)).toMatch(/doesn't land on anything solid/);
  });

  it("a game lost while standing still", () => {
    const r = autoTest(edit(SAMPLES["cat-cloud-jump"], (j) => (j.goal.timeLimit = 5)));
    expect(kinds(r)).toEqual(["unsafe-start"]);
    expect(text(r)).toMatch(/lost within 10 seconds/);
  });

  it("a game won while standing still", () => {
    const r = autoTest(edit(minimalRecipe(), (j) => (j.player.spawn = [0, 1, 8])));
    expect(kinds(r)).toEqual(["unsafe-start"]);
    expect(text(r)).toMatch(/won within 10 seconds/);
  });
});

describe("unwinnable", () => {
  it("a flag on an island too far to jump to", () => {
    const r = autoTest(
      edit(minimalRecipe(), (j) => {
        j.level.push({ id: "island", size: [4, 1, 4], position: [0, 4, 40] });
        j.level[1].position = [0, 6, 40];
      }),
    );
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/can't reach flag at \[0, 6, 40\].*nearest place.*m away/);
  });

  it("the same island is fine when it is within a jump", () => {
    const r = autoTest(
      edit(minimalRecipe(), (j) => {
        j.level.push({ id: "island", size: [4, 1, 4], position: [0, 0.5, 13] });
        j.level[1].position = [0, 2.5, 13];
      }),
    );
    expect(r.findings).toEqual([]);
  });

  it("a walker can't climb a ledge a jumper can", () => {
    const up = (part: string) =>
      autoTest(
        edit(minimalRecipe(), (j) => {
          j.player.controller = { part };
          j.camera = { part: "camera.topdown" };
          j.level.push({ id: "ledge", size: [6, 1.5, 6], position: [0, 0.75, 12] });
          j.level[1].position = [0, 2.5, 12];
        }),
      );
    expect(up("player.platformer").findings).toEqual([]);
    expect(kinds(up("player.topdown"))).toEqual(["unwinnable"]);
  });

  it("a needed pickup that starts hidden and is never shown", () => {
    const r = autoTest(
      edit(TEMPLATES["platformer-3d"], (j) => {
        j.entities.push({
          id: "secret-star",
          tag: "star",
          part: "pickup.collectible",
          position: [0, 1, 2],
          hidden: true,
        });
        j.goal = { part: "goal.collect", target: "star" };
      }),
    );
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/secret-star starts hidden and no rule shows it/);
  });

  it("a gate with no rule to open it", () => {
    const r = autoTest(edit(TEMPLATES["topdown-adventure"], (j) => (j.rules = [])));
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/can't reach exit/);
  });

  it("a gate whose rule can never fire", () => {
    const r = autoTest(edit(TEMPLATES["topdown-adventure"], (j) => (j.rules[1].when.count = 4)));
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/couldn't get to exit.*rule never ran/);
  });

  it("a time limit too short for the route", () => {
    const r = autoTest(
      edit(minimalRecipe(), (j) => {
        j.level[0].size = [20, 1, 400];
        j.level[0].position = [0, -0.5, 190];
        j.level[1].position = [0, 1.5, 380];
        j.goal.timeLimit = 15;
      }),
    );
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/time limit is 15 s.*about 380 m/);
  });
});

describe("softlocks", () => {
  it("a rule that removes a needed pickup", () => {
    const r = autoTest(
      edit(TEMPLATES["platformer-3d"], (j) => {
        j.goal = { part: "goal.collect", target: "star" };
        j.rules.push({
          when: { event: "pickup.collected", once: true },
          do: [{ action: "despawn", target: "star" }],
        });
      }),
    );
    expect(kinds(r)).toEqual(["softlock"]);
    expect(text(r)).toMatch(/removed by a rule before the player got/);
  });

  it("a pit with walls and no way out", () => {
    const r = autoTest(
      edit(minimalRecipe(), (j) => {
        // The ground with a 4 x 4 hole at z = 4, 6 m deep, with a floor at the bottom.
        j.level[0] = { id: "ground-south", size: [20, 6, 12], position: [0, -3, -4] };
        j.level.push(
          { id: "ground-north", size: [20, 6, 6], position: [0, -3, 9] },
          { id: "ground-west", size: [8, 6, 4], position: [-6, -3, 4] },
          { id: "ground-east", size: [8, 6, 4], position: [6, -3, 4] },
          { id: "pit-floor", size: [4, 1, 4], position: [0, -6.5, 4] },
        );
        j.entities = [];
      }),
    );
    expect(kinds(r)).toEqual(["softlock"]);
    expect(text(r)).toMatch(/can get stuck around \[0, -6, 4\]/);
  });
});

describe("crashes", () => {
  const brokenKit = (update: (ctx: { command: (c: never) => void }) => void) =>
    createKit([
      ...BUILT_IN,
      defineEntity({
        settings: z.strictObject({ part: z.literal("test.broken") }),
        description: "Breaks",
        init: () => null,
        update: (_thing, ctx) => update(ctx as never),
      }),
    ]);
  const withBroken = (kit: ReturnType<typeof brokenKit>) =>
    recipe(
      {
        ...minimalRecipe(),
        entities: [{ id: "bad", part: "test.broken", position: [5, 0, 5] }],
      },
      kit,
    );

  it("a part that throws", () => {
    const kit = brokenKit(() => {
      throw new Error("boom");
    });
    const r = autoTest(withBroken(kit), { kit });
    expect(kinds(r)).toEqual(["crash"]);
    expect(text(r)).toMatch(/crashed: boom/);
  });

  it("a command with a broken number", () => {
    const kit = brokenKit((ctx) =>
      ctx.command({ type: "move", id: "bad", position: [NaN, 0, 0], yaw: 0 } as never),
    );
    const r = autoTest(withBroken(kit), { kit });
    expect(kinds(r)).toEqual(["crash"]);
    expect(text(r)).toMatch(/broken number in a move command/);
  });
});

describe("format 2 games", () => {
  /** Main's flag leads to a cave whose exit opens once its gem is taken; a shop opens at the start. */
  const adventure = (change: (json: Json) => void = () => {}) =>
    edit(minimalRecipe(), (j) => {
      j.variables = { coins: { initial: 0 } };
      j.next = "cave";
      j.levels = [
        {
          id: "cave",
          spawn: [0, 1, -4],
          level: [
            { id: "cave-floor", size: [10, 1, 10], position: [0, -0.5, 0] },
            { id: "cave-exit", role: "zone", size: [2, 3, 2], position: [0, 1.5, 4], hidden: true },
          ],
          entities: [{ id: "gem", part: "pickup.collectible", position: [0, 0, 0] }],
          goal: { part: "goal.reach", target: "cave-exit" },
        },
      ];
      j.menus = [
        {
          id: "welcome",
          title: "Welcome",
          options: [{ label: "Play", do: [{ action: "set", var: "coins", value: 1 }] }],
        },
      ];
      j.scripts = { open: 'if (level == "cave") show("cave-exit");' };
      j.rules = [
        { when: { event: "game.start" }, do: [{ action: "menu", menu: "welcome" }] },
        {
          when: { event: "pickup.collected", target: "gem" },
          do: [{ action: "run", script: "open" }],
        },
      ];
      change(j);
    });

  it("plays through a menu and two levels to a win", () => {
    const r = autoTest(adventure());
    expect(r.findings).toEqual([]);
    expect(r.stats.outcome).toBe("won");
  });

  it("a script that fails is a crash", () => {
    const r = autoTest(adventure((j) => (j.scripts.open = 'show("cave-exit"); while (true) {}')));
    expect(kinds(r)).toEqual(["crash"]);
    expect(text(r)).toMatch(
      /a script failed: open: line 1, column \d+: the script ran out of steps/,
    );
  });

  it("a menu with nothing to pick is a softlock", () => {
    const r = autoTest(
      adventure((j) => (j.menus[0].options[0].if = { var: "coins", op: ">", value: 5 })),
    );
    expect(kinds(r)).toEqual(["softlock"]);
    expect(text(r)).toMatch(/menu "welcome" can't be left/);
  });

  it("checks every level on paper", () => {
    const r = autoTest(adventure((j) => (j.levels[0].level[1].position = [0, 30, 4])));
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/can't reach cave-exit/);
  });

  it("a level with no goal and no way on", () => {
    const r = autoTest(adventure((j) => delete j.levels[0].goal));
    expect(kinds(r)).toEqual(["unwinnable"]);
    expect(text(r)).toMatch(/stuck in level "cave"/);
  });
});
