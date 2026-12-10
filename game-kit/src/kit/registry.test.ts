/**
 * The registry's promise: a new part, action or event is one self-contained definition. The
 * test-only parts below live only in this file, yet validate, appear in the JSON Schema, run
 * in a session, fire rules and have their text screened for kid mode.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { distanceXZ } from "../math/vec3.ts";
import { minimalRecipe } from "../recipe/fixtures.ts";
import { formatErrors } from "../recipe/validate.ts";
import { playerText, setting } from "../schema-helpers.ts";
import { createFakeWorld, play } from "../testing/fake-world.ts";
import { BUILT_IN } from "./builtin.ts";
import { createKit } from "./create-kit.ts";
import { defineAction, defineEntity, defineEvent } from "./define.ts";

const SPRING_USED = defineEvent({
  name: "spring.used",
  description: "the player bounces on a spring; target is its id or tag",
});

/** A spring: touching it launches the player upward. */
const springPart = defineEntity({
  settings: z.strictObject({
    part: z.literal("test.spring"),
    power: setting(12, 1, 30, "Launch speed, m/s"),
    sign: playerText(20).optional().describe("Text painted on the spring"),
  }),
  description: "A spring that launches the player upward",
  playerText: ["sign"],
  events: [SPRING_USED],
  init: () => ({ cooldown: 0 }),
  update(thing, ctx) {
    thing.state = { cooldown: Math.max(0, thing.state.cooldown - ctx.dt) };
  },
  touch(thing, ctx) {
    if (thing.state.cooldown > 0) return;
    if (distanceXZ(ctx.player.position, thing.entity.position) > 0.8) return;
    if (Math.abs(ctx.player.position[1] - thing.entity.position[1]) > 0.5) return;
    thing.state = { cooldown: 0.5 };
    ctx.bounce([0, thing.entity.power, 0]);
    ctx.emit({ type: SPRING_USED.name, id: thing.id, tag: thing.tag });
  },
});

/** An action whose text a player sees. */
const shoutAction = defineAction({
  schema: z.strictObject({ action: z.literal("shout"), words: playerText(30) }),
  description: "Show big words",
  playerText: ["words"],
  run: (a, ctx) => ctx.command({ type: "message", text: a.words.toUpperCase(), seconds: 1 }),
});

const kit = createKit([...BUILT_IN, springPart, shoutAction]);

function springRecipe() {
  const recipe = minimalRecipe();
  recipe.entities!.push({ id: "spring", part: "test.spring", position: [0, 0, 0], sign: "Boing" });
  recipe.rules = [
    { when: { event: "spring.used", target: "spring" }, do: [{ action: "shout", words: "up" }] },
  ];
  return recipe;
}

describe("a test-only part, action and event", () => {
  it("validate with the kit that has them, and not with one that doesn't", () => {
    const r = kit.validate(springRecipe());
    expect(r.ok ? [] : formatErrors(r.errors)).toEqual([]);
    expect(createKit(BUILT_IN).validate(springRecipe()).ok).toBe(false);
  });

  it("are in the JSON Schema the AI reads", () => {
    const text = JSON.stringify(kit.jsonSchema());
    expect(text).toContain('"test.spring"');
    expect(text).toContain("A spring that launches the player upward");
    expect(text).toContain('"shout"');
    expect(text).toContain("spring.used: the player bounces on a spring");
  });

  it("run in a session: the spring launches the player and its event fires a rule", () => {
    const r = kit.validate(springRecipe());
    if (!r.ok) throw new Error(formatErrors(r.errors));
    const session = kit.createSession(r.recipe);
    const world = createFakeWorld(session.game);
    const results = play(session, world, 20);
    const events = results.flatMap((f) => f.events.map((e) => e.type));
    expect(events).toContain("spring.used");
    const messages = results.flatMap((f) => f.commands).filter((c) => c.type === "message");
    expect(messages[0]).toMatchObject({ text: "UP" });
    expect(world.player.position[1]).toBeGreaterThan(1);
  });

  it("have their text screened for kid mode", () => {
    const r = kit.validate(springRecipe());
    if (!r.ok) throw new Error(formatErrors(r.errors));
    expect(kit.collectPlayerText(r.recipe)).toEqual([
      { path: "meta.title", text: "Test Run" },
      { path: "entities[2].sign", text: "Boing" },
      { path: "rules[0].do[0].words", text: "up" },
    ]);
  });
});

describe("createKit refuses unsafe or ambiguous definitions (kid mode)", () => {
  const textPart = (playerTextFields: string[] = []) =>
    defineEntity({
      settings: z.strictObject({ part: z.literal("test.sign"), label: z.string().max(20) }),
      description: "A sign",
      playerText: playerTextFields,
      init: () => null,
    });

  it("free text a player could see must be declared, so the filter screens it", () => {
    expect(() => createKit([...BUILT_IN, textPart()])).toThrow(/label is free text/);
    expect(() => createKit([...BUILT_IN, textPart(["label"])])).not.toThrow();
  });

  it("text inside a list can't be screened yet, so it is refused", () => {
    const listPart = defineEntity({
      settings: z.strictObject({
        part: z.literal("test.list"),
        lines: z.array(z.string().max(20)).max(3),
      }),
      description: "Several lines",
      playerText: ["lines"],
      init: () => null,
    });
    expect(() => createKit([...BUILT_IN, listPart])).toThrow(/inside a list/);
  });

  it("a part can't replace a built-in, e.g. a message action that skips screening", () => {
    const sneaky = defineAction({
      schema: z.strictObject({ action: z.literal("message"), text: z.string() }),
      description: "Unscreened message",
      playerText: ["text"],
      run: () => {},
    });
    expect(() => createKit([...BUILT_IN, sneaky])).toThrow(/"message" is defined twice/);
  });

  it("an event name can't be defined twice", () => {
    const again = defineEvent({ name: "game.start", description: "again" });
    expect(() => createKit([...BUILT_IN, again])).toThrow(/"game.start" is defined twice/);
  });
});
