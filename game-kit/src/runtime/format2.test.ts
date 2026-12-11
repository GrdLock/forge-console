/** Format 2 in the running game: variables, conditions, levels, menus, save data and scripts. */
import { describe, expect, it } from "vitest";
import { type GameInput, NO_INPUT, makeInput } from "../input.ts";
import { minimalRecipe } from "../recipe/fixtures.ts";
import { formatErrors, validateRecipe } from "../recipe/validate.ts";
import { createFakeWorld, play } from "../testing/fake-world.ts";
import type { FrameResult, KitCommand } from "./commands.ts";
import { createSession } from "./session.ts";
import { SCRIPT_STEPS_PER_RUN, type SessionOptions } from "./engine.ts";

type Draft = ReturnType<typeof minimalRecipe>;

function start(edit: (r: Draft) => void, options?: SessionOptions) {
  const draft = minimalRecipe();
  edit(draft);
  const v = validateRecipe(draft);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  const session = createSession(v.recipe, options);
  const world = createFakeWorld(session.game);
  return { session, world };
}

function errorsOf(edit: (r: Draft) => void): string[] {
  const draft = minimalRecipe();
  edit(draft);
  const v = validateRecipe(draft);
  return v.ok ? [] : v.errors.map((e) => `${e.path}: ${e.message}`);
}

const commandsOf = <T extends KitCommand["type"]>(results: FrameResult[], type: T) =>
  results
    .flatMap((r) => r.commands)
    .filter((c): c is Extract<KitCommand, { type: T }> => c.type === type);
const eventsOf = (results: FrameResult[]) => results.flatMap((r) => r.events.map((e) => e.type));

/** Coins 3 m apart (x = 0, 3, 6), so standing on one picks up only that one. */
const spreadCoins = (r: Draft) => {
  r.entities![0] = {
    id: "coin",
    part: "pickup.collectible",
    position: [0, 1, 2],
    repeat: { count: 3, step: [3, 0, 0] },
  };
};

/** One frame with this input. */
const press = (
  session: ReturnType<typeof start>["session"],
  world: ReturnType<typeof start>["world"],
  input: GameInput,
) => play(session, world, 1, () => input);

describe("variables and conditions", () => {
  it("set, add, min and max, if items, condition rules, messages and the HUD", () => {
    const { session, world } = start((r) => {
      r.variables = { keys: { initial: 0, max: 2 }, opened: { initial: 0 } };
      r.hud = { variables: [{ var: "keys", label: "Keys" }] };
      r.rules = [
        // Each coin is a key, but you can carry two at most.
        {
          when: { event: "pickup.collected", target: "coin" },
          do: [{ action: "add", var: "keys" }],
        },
        {
          when: { event: "condition", if: { var: "keys", op: ">=", value: 2 } },
          do: [
            { action: "message", text: "You have {keys} keys" },
            {
              action: "if",
              test: {
                all: [{ var: "opened", value: 0 }, { not: { var: "lives", op: "<", value: 1 } }],
              },
              then: [{ action: "set", var: "opened", value: 1 }],
              else: [{ action: "addScore", amount: 100 }],
            },
          ],
        },
      ];
    });
    const results = play(session, world, 5);
    for (let i = 1; i <= 3; i++) {
      world.place([i - 1, 0.5, 2]);
      results.push(...play(session, world, 10));
    }
    expect(session.snapshot().variables).toEqual({ keys: 2, opened: 1 });
    expect(commandsOf(results, "message").map((m) => m.text)).toEqual(["You have 2 keys"]);
    expect(commandsOf(results, "hud").at(-1)!.hud.variables).toEqual([{ label: "Keys", value: 2 }]);
    expect(eventsOf(results)).not.toContain("condition");
  });

  it("when.if gates a rule, and its event doesn't count while it is false", () => {
    const { session, world } = start((r) => {
      spreadCoins(r);
      r.variables = { armed: { initial: 0 }, hits: { initial: 0 } };
      r.rules = [
        {
          when: { event: "pickup.collected", target: "coin", if: { var: "armed", value: 1 } },
          do: [{ action: "add", var: "hits" }],
        },
        {
          when: { event: "pickup.collected", target: "coin-1" },
          do: [{ action: "set", var: "armed", value: 1 }],
        },
      ];
    });
    play(session, world, 5);
    for (let i = 0; i < 3; i++) {
      world.place([i * 3, 0.5, 2]);
      play(session, world, 10);
    }
    expect(session.snapshot().variables.hits).toBe(2);
  });

  it("a format 1 game sends no new HUD fields and no new events", () => {
    const { session, world } = start(() => {});
    const results = play(session, world, 30);
    expect("variables" in commandsOf(results, "hud")[0]!.hud).toBe(false);
    expect(eventsOf(results)).toEqual(["game.start"]);
    expect(session.snapshot()).toMatchObject({ level: "main", menu: null, variables: {} });
  });
});

describe("levels", () => {
  const twoLevels = (r: Draft) => {
    r.next = "cave";
    r.variables = { visits: { initial: 0 } };
    r.levels = [
      {
        id: "cave",
        title: "The Cave",
        spawn: [0, 1, -4],
        level: [
          { id: "cave-floor", size: [10, 1, 10], position: [0, -0.5, 0] },
          { id: "cave-exit", role: "zone", size: [2, 3, 2], position: [0, 1.5, 4], hidden: true },
        ],
        entities: [{ id: "gem", part: "pickup.collectible", position: [0, 0, 0] }],
        goal: { part: "goal.reach", target: "cave-exit" },
      },
    ];
    r.rules = [
      { when: { event: "level.started", target: "cave" }, do: [{ action: "add", var: "visits" }] },
      {
        when: { event: "pickup.collected", level: "cave" },
        do: [{ action: "show", target: "cave-exit" }],
      },
      // Never fires: there are no pickups collected in main in this test.
      {
        when: { event: "pickup.collected", level: "main" },
        do: [{ action: "addScore", amount: 1000 }],
      },
    ];
  };

  it("meeting main's goal goes to the next level; meeting the last level's goal wins", () => {
    const { session, world } = start(twoLevels);
    const results = play(session, world, 5);
    expect(eventsOf(results)).toEqual(["game.start", "level.started"]);
    world.place([0, 0.5, 8]);
    results.push(...play(session, world, 3));
    expect(commandsOf(results, "level.unload")).toEqual([{ type: "level.unload", id: "main" }]);
    expect(commandsOf(results, "level.load")).toEqual([{ type: "level.load", id: "cave" }]);
    expect(commandsOf(results, "player.teleport").at(-1)!.position).toEqual([0, 1, -4]);
    expect(world.level).toBe("cave");
    expect(session.snapshot()).toMatchObject({
      level: "cave",
      outcome: "running",
      variables: { visits: 1 },
    });
    expect(eventsOf(results)).toContain("level.completed");

    // The exit is hidden until the gem is taken.
    world.place([0, 0.5, 4]);
    results.push(...play(session, world, 5));
    expect(session.snapshot().outcome).toBe("running");
    world.place([0, 0.5, 0]);
    results.push(...play(session, world, 5));
    world.place([0, 0.5, 4]);
    results.push(...play(session, world, 5));
    // The gem is worth 10; the main-level rule worth 1000 never fired in the cave.
    expect(session.snapshot()).toMatchObject({ outcome: "won", reason: "goal reached", score: 10 });
  });

  it("goto changes level, and a level keeps what rules did to it when you come back", () => {
    const { session, world } = start((r) => {
      twoLevels(r);
      r.rules = [
        {
          when: { event: "pickup.collected", target: "coin-1" },
          do: [
            { action: "despawn", target: "crab" },
            { action: "goto", level: "cave" },
          ],
        },
        {
          when: { event: "pickup.collected", target: "gem" },
          do: [{ action: "goto", level: "main" }],
        },
      ];
    });
    play(session, world, 5);
    world.place([0, 0.5, 2]);
    play(session, world, 3);
    expect(world.level).toBe("cave");
    world.place([0, 0.5, 0]);
    const back = play(session, world, 3);
    expect(world.level).toBe("main");
    // Back in main, the adapter rebuilt the level as written: the session removes the crab
    // and the coin taken before.
    expect(commandsOf(back, "remove").map((c) => c.id)).toEqual(
      expect.arrayContaining(["crab", "coin-1"]),
    );
  });

  it("checks levels: ids, next, when.level and spawns", () => {
    expect(
      errorsOf((r) => {
        twoLevels(r);
        r.next = "attic";
        r.levels![0]!.level!.push({ id: "flag", size: [1, 1, 1] });
        r.levels!.push({ id: "main", spawn: [0, -100, 0] });
        r.rules![0]!.when!.level = "basement";
      }),
    ).toEqual([
      'levels[0].level[2].id: id "flag" is used more than once (also at level[1]); ids must be unique in the whole game',
      'levels[1].id: levels[1].id: "main" is the top-level level; pick another id',
      'next: next "attic" isn\'t a level',
      "levels[1].spawn: levels[1].spawn is at or below world.killY (-20); the player would lose a life at once",
      'rules[0].when.level: rules[0].when.level "basement" isn\'t a level',
    ]);
  });
});

describe("menus", () => {
  const withMenu = (r: Draft) => {
    r.variables = { coins: { initial: 5 }, swords: { initial: 0 } };
    r.menus = [
      {
        id: "shop",
        title: "Shop",
        text: "You have {coins} coins",
        options: [
          {
            label: "Shield (9)",
            if: { var: "coins", op: ">=", value: 9 },
            do: [{ action: "add", var: "coins", amount: -9 }],
          },
          {
            label: "Sword (3)",
            if: { var: "coins", op: ">=", value: 3 },
            do: [
              { action: "add", var: "coins", amount: -3 },
              { action: "add", var: "swords" },
            ],
          },
          { label: "Leave" },
        ],
      },
    ];
    r.rules = [{ when: { event: "game.start" }, do: [{ action: "menu", menu: "shop" }] }];
  };

  it("pauses the game, moves past greyed-out options, and runs the chosen one", () => {
    const { session, world } = start(withMenu);
    const results = play(session, world, 1);
    const shown = commandsOf(results, "menu")[0]!;
    expect(shown).toEqual({
      type: "menu",
      id: "shop",
      title: "Shop",
      text: "You have 5 coins",
      options: [
        { label: "Shield (9)", enabled: false },
        { label: "Sword (3)", enabled: true },
        { label: "Leave", enabled: true },
      ],
      selected: 1,
    });
    const paused = play(session, world, 30);
    expect(session.snapshot().elapsed).toBeCloseTo(1 / 60);
    expect(
      commandsOf(paused, "player.velocity").every((c) => c.velocity.every((v) => v === 0)),
    ).toBe(true);
    // Up from Sword skips the greyed-out Shield and wraps to Leave; down comes back to Sword.
    expect(commandsOf(paused, "menu").map((m) => m.selected)).toEqual([]);
    press(session, world, NO_INPUT);
    expect(
      commandsOf(press(session, world, makeInput({ stick: { x: 0, y: 1 } })), "menu")[0]!.selected,
    ).toBe(2);
    press(session, world, NO_INPUT);
    expect(
      commandsOf(press(session, world, makeInput({ stick: { x: 0, y: -1 } })), "menu")[0]!.selected,
    ).toBe(1);
    const chose = press(session, world, makeInput({ a: true }));
    expect(commandsOf(chose, "menu.close")).toHaveLength(1);
    expect(session.snapshot()).toMatchObject({ menu: null, variables: { coins: 2, swords: 1 } });
    play(session, world, 10);
    expect(session.snapshot().elapsed).toBeGreaterThan(0.1);
  });

  it("checks menus and the actions in them", () => {
    expect(
      errorsOf((r) => {
        withMenu(r);
        r.menus![0]!.options[2]!.do = [
          { action: "menu", menu: "inn" },
          { action: "set", var: "gold", value: 1 },
        ];
        r.menus!.push({
          ...r.menus![0]!,
          options: [{ label: "x", if: { var: "mana", value: 1 } }],
        });
      }),
    ).toEqual([
      'menus[1].id: menus[1].id "shop" is used by another menu',
      'menus[1].options[0].if: menus[1].options[0].if reads "mana", which isn\'t in variables or built in',
      'menus[0].options[2].do[0].menu: menus[0].options[2].do[0].menu "inn" isn\'t in menus',
      'menus[0].options[2].do[1].var: menus[0].options[2].do[1].var "gold" isn\'t in variables',
    ]);
  });
});

describe("save data", () => {
  const saving = (r: Draft) => {
    spreadCoins(r);
    r.variables = { gold: { initial: 0, max: 50, save: true }, temp: { initial: 0 } };
    r.save = { bestScore: true };
    r.rules = [
      {
        when: { event: "pickup.collected" },
        do: [
          { action: "add", var: "gold", amount: 10 },
          { action: "addScore", amount: 7 },
          { action: "save" },
        ],
      },
    ];
  };

  it("sends save data, and a new play starts from it", () => {
    const first = start(saving);
    play(first.session, first.world, 5);
    first.world.place([0, 0.5, 2]);
    const results = play(first.session, first.world, 5);
    expect(commandsOf(results, "save")[0]).toEqual({ type: "save", data: { gold: 10, best: 17 } });

    const again = start(saving, { saved: { gold: 99, best: 40, temp: 5, junk: 3 } });
    expect(again.session.snapshot()).toMatchObject({ variables: { gold: 50, temp: 0 }, best: 40 });
    expect(again.session.saveData()).toEqual({ gold: 50, best: 40 });
  });

  it("ignores broken save data and starts fresh", () => {
    for (const saved of [
      null,
      "gold",
      [1],
      { gold: "lots" },
      { gold: Infinity },
      { "bad key": 1 },
      Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i])),
    ]) {
      const { session } = start(saving, { saved });
      expect(session.snapshot()).toMatchObject({ variables: { gold: 0 }, best: 0 });
    }
  });

  it("saves at the end of the game, and a format 1 game never saves", () => {
    const { session, world } = start(saving);
    play(session, world, 5);
    world.place([0, 0.5, 8]);
    const end = play(session, world, 5);
    expect(commandsOf(end, "save")).toEqual([{ type: "save", data: { gold: 0, best: 0 } }]);

    const v1 = start(() => {});
    play(v1.session, v1.world, 5);
    v1.world.place([0, 0.5, 8]);
    expect(commandsOf(play(v1.session, v1.world, 5), "save")).toEqual([]);
  });

  it("remembers the furthest level and starts there next time", () => {
    const levels = (r: Draft) => {
      r.save = { level: true };
      r.next = "two";
      r.levels = [
        {
          id: "two",
          spawn: [0, 1, 0],
          level: [{ id: "floor-two", size: [10, 1, 10], position: [0, -0.5, 0] }],
        },
      ];
    };
    const first = start(levels);
    play(first.session, first.world, 5);
    first.world.place([0, 0.5, 8]);
    expect(commandsOf(play(first.session, first.world, 3), "save")).toEqual([
      { type: "save", data: { level: 1 } },
    ]);

    const again = start(levels, { saved: { level: 1 } });
    play(again.session, again.world, 3);
    expect(again.world.level).toBe("two");
    expect(again.session.snapshot().level).toBe("two");
  });
});

describe("scripts", () => {
  it("run with the game's numbers, variables, the event and every action", () => {
    const { session, world } = start((r) => {
      r.variables = { combo: { initial: 0 } };
      r.scripts = {
        onCoin: `
          vars.combo = vars.combo + 1;
          if (event.id == "coin-2") { addScore(vars.combo * 10); message({ text: "Combo!" }); }
          if (score >= 30) despawn("crab");`,
      };
      r.rules = [
        { when: { event: "pickup.collected" }, do: [{ action: "run", script: "onCoin" }] },
      ];
    });
    play(session, world, 5);
    const results = [];
    for (let i = 0; i < 3; i++) {
      world.place([i, 0.5, 2]);
      results.push(...play(session, world, 5));
    }
    // Each coin is worth 10, and the second coin adds the combo so far (2) × 10.
    expect(session.snapshot()).toMatchObject({
      score: 50,
      variables: { combo: 3 },
      scriptErrors: [],
    });
    expect(commandsOf(results, "message").map((m) => m.text)).toEqual(["Combo!"]);
    expect(session.snapshot().removed).toContain("crab");
  });

  it("an endless loop runs out of steps: the script stops, the game goes on", () => {
    const { session, world } = start((r) => {
      r.scripts = { spin: "let n = 0; while (true) { n++; }" };
      r.rules = [{ when: { event: "game.start" }, do: [{ action: "run", script: "spin" }] }];
    });
    const started = Date.now();
    const results = play(session, world, 30);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(eventsOf(results)).toContain("script.error");
    expect(session.snapshot().scriptErrors).toEqual([
      expect.stringMatching(/^spin: line 1, column \d+: the script ran out of steps/),
    ]);
    expect(session.snapshot().outcome).toBe("running");
    expect(SCRIPT_STEPS_PER_RUN).toBe(5000);
  });

  it("text a script shows must be written in it; bad action values are errors", () => {
    const { session, world } = start((r) => {
      r.scripts = {
        sneaky: "message(level);",
        wrong: "damage(99);",
        unknown: "goto('nowhere');",
      };
      r.rules = [
        {
          when: { event: "game.start" },
          do: [
            { action: "run", script: "sneaky" },
            { action: "run", script: "wrong" },
            { action: "run", script: "unknown" },
          ],
        },
      ];
    });
    const results = play(session, world, 2);
    expect(commandsOf(results, "message")).toEqual([]);
    expect(session.snapshot().scriptErrors).toEqual([
      "sneaky: line 1, column 8: message: text a player sees must be written in the script",
      expect.stringMatching(/^wrong: line 1, column 7: damage: amount: /),
      'unknown: line 1, column 5: goto.level "nowhere" isn\'t a level',
    ]);
    expect(session.snapshot().health).toBe(3);
  });

  it("is deterministic, random() included", () => {
    const run = () => {
      const { session, world } = start((r) => {
        r.variables = { roll: { initial: 0 } };
        r.scripts = { dice: "vars.roll = floor(random() * 6) + 1; addScore(vars.roll);" };
        r.rules = [{ when: { event: "player.hurt" }, do: [{ action: "run", script: "dice" }] }];
      });
      play(session, world, 300, (f) => makeInput({ stick: { x: 0, y: f < 150 ? 1 : -1 } }));
      return session.snapshot();
    };
    expect(run()).toEqual(run());
  });

  it("syntax errors come back from validation with the line and column", () => {
    expect(
      errorsOf((r) => {
        r.scripts = { broken: "let a = 1;\nif (a > { }" };
        r.rules = [{ when: { event: "game.start" }, do: [{ action: "run", script: "missing" }] }];
      }),
    ).toEqual([
      'rules[0].do[0].script: rules[0].do[0].script "missing" isn\'t in scripts',
      expect.stringMatching(/^scripts\.broken: scripts\.broken: line 2, column \d+: /),
    ]);
  });
});

describe("variable checks", () => {
  it("reserved names, ranges, unknown variables in conditions and actions", () => {
    expect(
      errorsOf((r) => {
        r.variables = { score: { initial: 0 }, hp: { initial: 9, min: 0, max: 5 } };
        r.hud = { variables: [{ var: "mana", label: "Mana" }] };
        r.rules = [
          { when: { event: "condition" }, do: [{ action: "add", var: "gold" }] },
          { when: { event: "game.start", if: { var: "xp", value: 1 } }, do: [{ action: "win" }] },
        ];
      }),
    ).toEqual([
      'variables.score: variables.score: "score" is a built-in name; pick another',
      "variables.hp.initial: variables.hp.initial is outside its min and max",
      "rules[0].when.if: rules[0]: the condition event needs when.if",
      'rules[1].when.if: rules[1].when.if reads "xp", which isn\'t in variables or built in',
      'rules[0].do[0].var: rules[0].do[0].var "gold" isn\'t in variables',
      'hud.variables[0].var: hud.variables[0].var "mana" isn\'t in variables',
    ]);
  });
});
