/**
 * The gentle setting (session 13c): kid mode plays a frightening game only gently, and never one
 * with sudden frights that has no gentle setting. The request can't change either.
 */
import { tinyBundle, tinyFolder } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { createPlayRegistry } from "./host/plays.ts";
import { routeGameRequest } from "./host/game-paths.ts";
import { data, testShell } from "./testing.ts";

type Content = {
  scary: number;
  violence: number;
  jumpScares?: number;
  cartoonViolence?: number;
  realisticViolence?: number;
  blood?: number;
  darkThemes?: number;
  language?: number;
  gentle?: { scary: number; jumpScares: number };
};

async function setup(given: Content) {
  const base = tinyFolder();
  // every level declared (a game made now must), the ones a test doesn't care about at zero
  const content = {
    jumpScares: 0,
    cartoonViolence: given.violence,
    realisticViolence: 0,
    blood: 0,
    darkThemes: 0,
    language: 0,
    ...given,
  };
  const bundle = await tinyBundle({ manifest: { ...base.manifest, content } });
  const t = await testShell({ builtinGames: [bundle] });
  data(await t.call("pin.set", { pin: "1234" }));
  data(await t.call("approvals.set", { kind: "games", id: "builtin-tiny", approved: true }));
  return t;
}

const FRIGHTS: Content = {
  scary: 3,
  violence: 1,
  jumpScares: 3,
  gentle: { scary: 1, jumpScares: 0 },
};

describe("the gentle setting", () => {
  it("plays the full game for an adult", async () => {
    const t = await setup(FRIGHTS);
    expect(data(await t.call("game.play", { id: "builtin-tiny" })).gentle).toBe(false);
  });

  it("always plays gently in kid mode, whatever the request asks", async () => {
    const t = await setup(FRIGHTS);
    data(await t.call("mode.enterKid"));
    const play = data(
      await t.call("game.play", { id: "builtin-tiny", gentle: false } as { id: string }),
    );
    expect(play.gentle).toBe(true);
  });

  it("won't play a game with sudden frights and no gentle setting for a child with none allowed", async () => {
    const t = await setup({ scary: 1, violence: 0, jumpScares: 2 });
    expect((await t.call("game.play", { id: "builtin-tiny" })).ok).toBe(true);
    data(await t.call("mode.enterKid"));
    // Strict allows no sudden frights: the game is simply not there
    expect(await t.call("game.play", { id: "builtin-tiny" })).toMatchObject({
      ok: false,
      code: "not-found",
    });
    // a 13-year-old's levels allow frights up to 2 (and scary 1 here)
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    await t.setPreset("age13");
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("game.play", { id: "builtin-tiny" })).gentle).toBe(false);
  });

  it("plays a game with no frights as it is in kid mode", async () => {
    const t = await setup({ scary: 0, violence: 0 });
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("game.play", { id: "builtin-tiny" })).gentle).toBe(false);
  });

  it("refuses a gentle setting stronger than the full game", async () => {
    const base = tinyFolder();
    await expect(
      tinyBundle({
        manifest: {
          ...base.manifest,
          content: { scary: 1, violence: 0, jumpScares: 0, gentle: { scary: 2, jumpScares: 0 } },
        },
      }),
    ).rejects.toThrow(/gentle/);
  });

  it("hands the setting to the game page, gentle when the play is unknown", () => {
    const r = createPlayRegistry();
    r.observe(
      { type: "game.play" },
      { ok: true, data: { playId: "p1", kind: "package", package: {}, gentle: true } },
    );
    expect(r.settingsFor("p1")).toEqual({ gentle: true });
    r.observe(
      { type: "game.play" },
      { ok: true, data: { playId: "p2", kind: "package", package: {}, gentle: false } },
    );
    expect(r.settingsFor("p2")).toEqual({ gentle: false });
    expect(r.settingsFor("p1")).toEqual({ gentle: true });
    expect(routeGameRequest("/settings.json")).toEqual({ kind: "settings" });
  });
});
