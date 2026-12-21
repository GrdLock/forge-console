import { DESIGN_FAMILIES, familyAllowed } from "@forge/ai-service";
import type { RemoteMaker } from "@forge/ai-service/remote";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { GAME_TYPES, STYLE_CHOICES, resolvePick, typesFor } from "./game-types.ts";
import { createShell } from "./shell.ts";
import { fakeMaker } from "./testing.ts";

/** A shell whose maker records what it was asked. */
async function spyShell() {
  const base = fakeMaker();
  const asked: { op: string; pick: unknown }[] = [];
  const maker: RemoteMaker = {
    ...base,
    async questions(request, mode, profile, pick) {
      asked.push({ op: "questions", pick });
      return base.questions(request, mode, profile, pick);
    },
    async design(request, mode, options) {
      asked.push({ op: "design", pick: options?.pick });
      return base.design(request, mode, options);
    },
  };
  const shell = await createShell({
    platform: memoryPlatform(new Uint8Array(32).fill(7)),
    maker,
    buildWait: async () => undefined,
    pinIterations: 2,
  });
  const call = async (type: string, fields: Record<string, unknown> = {}) =>
    (await shell.handle({ type, ...fields })) as {
      ok: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test reads its own fields
      data?: any;
      code?: string;
    };
  return { call, asked };
}

describe("the chosen kind of game (session 17b)", () => {
  it("has a chip for each of the owner's kinds, 'Something else' last in each list", () => {
    expect(typesFor("2d").map((t) => t.label)).toEqual([
      "Platformer",
      "Adventure",
      "Racing",
      "Shooter",
      "Puzzle",
      "Runner",
      "Fighting",
      "Pet & farm",
      "Rhythm",
      "Something else",
    ]);
    expect(typesFor("3d").map((t) => t.label)).toEqual([
      "Racing",
      "Platformer",
      "Explorer",
      "Kart battle",
      "Obstacle course",
      "Something else",
    ]);
  });

  it("maps every chip to a family of the library or to a game of its own, with the right dimension", () => {
    for (const t of GAME_TYPES) {
      expect(DESIGN_FAMILIES).toContain(t.family);
      if (t.family !== "custom") expect(t.hint === undefined || t.family === "racing").toBe(true);
      expect(resolvePick({ type: t.id })?.dimension).toBe(t.dimension);
    }
    // no chip leads to horror: it stays reachable only through describing the game
    expect(GAME_TYPES.some((t) => t.family === "horror")).toBe(false);
  });

  it("never lists cartoon first or by default among the looks", () => {
    expect(STYLE_CHOICES[0]!.id).toBe("auto");
    expect(STYLE_CHOICES.at(-1)!.id).toBe("cartoon");
    expect(resolvePick({ type: "2d-platformer" })).not.toHaveProperty("style");
    expect(resolvePick({ type: "2d-platformer", style: "auto" })).not.toHaveProperty("style");
    expect(resolvePick({ type: "2d-platformer", style: "pixel" })?.style).toBe("pixel");
    expect(resolvePick({ type: "2d-platformer", style: "neon" })).toBeUndefined();
    expect(resolvePick({ type: "nope" })).toBeUndefined();
  });

  it("hands the choice to the AI service for the questions and the design", async () => {
    const t = await spyShell();
    const pick = { type: "3d-kart", style: "realistic" };
    expect((await t.call("make.questions", { request: "karts", pick })).ok).toBe(true);
    expect((await t.call("make.design", { request: "karts", pick })).ok).toBe(true);
    const expected = {
      dimension: "3d",
      family: "racing",
      hint: expect.stringContaining("kart battle"),
      style: "realistic",
    };
    expect(t.asked).toEqual([
      { op: "questions", pick: expected },
      { op: "design", pick: expected },
    ]);
  });

  it("asks nothing of the AI service about the kind when none was chosen (a spoken request)", async () => {
    const t = await spyShell();
    expect((await t.call("make.design", { request: "a game" })).ok).toBe(true);
    expect(t.asked).toEqual([{ op: "design", pick: undefined }]);
  });

  it("refuses a choice that is not one of the kinds, in both modes", async () => {
    const t = await spyShell();
    for (const bad of [
      { type: "3d-horror" },
      { type: "2d-puzzle", style: "neon" },
      "x",
      { type: 5 },
    ]) {
      const r = await t.call("make.design", { request: "a game", pick: bad });
      expect(r).toMatchObject({ ok: false, code: "invalid" });
    }
    await t.call("pin.set", { pin: "1234" });
    await t.call("mode.enterKid");
    const r = await t.call("make.questions", { request: "a game", pick: { type: "3d-horror" } });
    expect(r).toMatchObject({ ok: false, code: "invalid" });
    expect(t.asked).toEqual([]);
  });

  it("offers a child exactly the kinds the AI service allows for the child's levels", async () => {
    const t = await spyShell();
    const adult = (await t.call("make.types")).data.types as { id: string }[];
    expect(adult.map((x) => x.id)).toEqual(GAME_TYPES.map((x) => x.id));
    await t.call("pin.set", { pin: "1234" });
    await t.call("mode.enterKid");
    const kid = (await t.call("make.types")).data.types as { id: string }[];
    // the same rule, asked straight of the AI service with a strict child's levels
    const strict = { scary: 0, violence: 0 } as never;
    const allowed = GAME_TYPES.filter((x) =>
      familyAllowed(x.family, "kid", DESIGN_FAMILIES, strict),
    );
    expect(kid.map((x) => x.id)).toEqual(allowed.map((x) => x.id));
    // and horror is exactly the family that follows the levels: refused at 0 and 1, allowed from 2
    for (const scary of [0, 1, 2, 3])
      expect(familyAllowed("horror", "kid", DESIGN_FAMILIES, { scary } as never)).toBe(scary >= 2);
    expect(familyAllowed("horror", "adult", DESIGN_FAMILIES)).toBe(true);
  });
});
