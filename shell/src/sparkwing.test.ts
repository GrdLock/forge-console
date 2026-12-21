import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../../scripts/game-folder.ts";
import { data, testShell } from "./testing.ts";

async function sparkwing() {
  const r = await buildBundle(readGameFolder(resolve("games/sparkwing")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

describe("Sparkwing in the shell", () => {
  async function setup() {
    const t = await testShell({ builtinGames: [await sparkwing()] });
    data(await t.call("pin.set", { pin: "1234" }));
    return t;
  }
  const id = "builtin-sparkwing";

  it("is an adult built-in that kid mode sees only once approved", async () => {
    const t = await setup();
    const adultList = data(await t.call("games.list")).games;
    expect(adultList.find((g) => g.id === id)).toMatchObject({
      kind: "package",
      builtin: true,
      madeIn: "adult",
    });
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("games.list")).games.map((g) => g.id)).not.toContain(id);
    expect(await t.call("game.play", { id })).toMatchObject({ ok: false, code: "not-found" });

    data(await t.call("mode.enterAdult", { pin: "1234" }));
    data(await t.call("approvals.set", { kind: "games", id, approved: true }));
    // approved, but a Strict child still doesn't meet realistic fighting: approval never beats levels
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("games.list")).games.map((g) => g.id)).not.toContain(id);
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    await t.setPreset("age10");
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("games.list")).games.map((g) => g.id)).toContain(id);
    const play = data(await t.call("game.play", { id }));
    expect(play).toMatchObject({ kind: "package" });
    data(await t.call("play.stop", { playId: play.playId }));

    data(await t.call("mode.enterAdult", { pin: "1234" }));
    data(await t.call("approvals.set", { kind: "games", id, approved: false }));
    data(await t.call("mode.enterKid"));
    expect(await t.call("game.play", { id })).toMatchObject({ code: "not-found" });
  });
});
