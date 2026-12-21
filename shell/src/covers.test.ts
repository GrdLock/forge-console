import { tinyBundle } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { data, testShell } from "./testing.ts";

// a 1x1 PNG
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHvrQ9QAAAABJRU5ErkJggg==";
const URL = `data:image/png;base64,${PNG}`;

async function setup() {
  const bundle = await tinyBundle();
  const t = await testShell({ builtinGames: [bundle], builtinCovers: { tiny: URL } });
  data(await t.call("pin.set", { pin: "1234" }));
  return { ...t, id: "builtin-tiny" };
}

describe("covers and the 2D/3D tag (session 17b)", () => {
  it("lists every game with its dimension and family", async () => {
    const t = await setup();
    const game = data(await t.call("games.list")).games.find((g) => g.id === t.id);
    expect(game).toMatchObject({ dimension: "2d", family: "custom" });
  });

  it("gives a built-in game its own picture, and nothing for a game without one", async () => {
    const t = await setup();
    expect(data(await t.call("game.cover", { id: t.id }))).toEqual({ cover: URL });
    const plain = await testShell({ builtinGames: [await tinyBundle()] });
    expect(data(await plain.call("game.cover", { id: "builtin-tiny" }))).toEqual({ cover: null });
  });

  it("refuses anything that is not a small image data URL", async () => {
    const t = await testShell({
      builtinGames: [await tinyBundle()],
      builtinCovers: { tiny: "data:text/html;base64,PGI+" },
    });
    expect(data(await t.call("game.cover", { id: "builtin-tiny" }))).toEqual({ cover: null });
  });

  it("keeps kid mode where it was: an unapproved built-in has no cover and is not listed", async () => {
    const t = await setup();
    data(await t.call("mode.enterKid"));
    expect((data(await t.call("games.list")).games as unknown[]).length).toBe(0);
    const r = await t.call("game.cover", { id: t.id });
    expect(r.ok).toBe(false);
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    data(await t.call("approvals.set", { kind: "games", id: t.id, approved: true }));
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("game.cover", { id: t.id }))).toEqual({ cover: URL });
  });
});
