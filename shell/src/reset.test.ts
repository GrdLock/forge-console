/**
 * Session 22: factory reset and the recovery code, as the shell allows them. An adult's alone,
 * never while a game runs or on a low battery, and the PIN is checked by the guard with its lock.
 */
import { tinyBundle } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { data, testShell } from "./testing.ts";

const PIN = "1234";

async function setup() {
  const platform = memoryPlatform(new Uint8Array(32).fill(7));
  const battery = { percent: 90, charging: false };
  Object.assign(platform, { battery: () => ({ ...battery }) });
  const requests: string[] = [];
  const t = await testShell({
    platform,
    builtinGames: [await tinyBundle()],
    reset: { request: async () => void requests.push("reset") },
  });
  data(await t.call("pin.set", { pin: PIN }));
  return { ...t, battery, requests };
}

describe("factory reset and the recovery code in the shell (session 22)", () => {
  it("are refused in kid mode, and the console stays in kid mode", async () => {
    const t = await setup();
    data(await t.call("mode.enterKid", {}));
    for (const [type, fields] of [
      ["reset.factory", { pin: PIN }],
      ["recovery.code.make", { pin: PIN }],
      ["recovery.code.state", {}],
    ] as const)
      expect(await t.call(type, fields as never), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    expect(t.requests).toEqual([]);
    expect(data(await t.call("state")).mode).toBe("kid");
  });

  it("needs the right PIN to reset", async () => {
    const t = await setup();
    expect(await t.call("reset.factory", { pin: "9999" })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect(await t.call("reset.factory", {})).toMatchObject({ ok: false, code: "pin" });
    expect(t.requests).toEqual([]);
    data(await t.call("reset.factory", { pin: PIN }));
    expect(t.requests).toEqual(["reset"]);
  });

  it("waits for the game to stop and for the charger on a low battery", async () => {
    const t = await setup();
    const [game] = data(await t.call("games.list")).games;
    const { playId } = data(await t.call("game.play", { id: game!.id }));
    expect(await t.call("reset.factory", { pin: PIN })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    data(await t.call("play.stop", { playId }));
    t.battery.percent = 30;
    expect(await t.call("reset.factory", { pin: PIN })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    t.battery.charging = true;
    data(await t.call("reset.factory", { pin: PIN }));
    expect(t.requests).toEqual(["reset"]);
  });

  it("hands the adult a recovery code once, for the PIN", async () => {
    const t = await setup();
    expect(data(await t.call("recovery.code.state"))).toEqual({ made: false });
    expect(await t.call("recovery.code.make", { pin: "0000" })).toMatchObject({ ok: false });
    const { code } = data(await t.call("recovery.code.make", { pin: PIN }));
    expect(code).toMatch(/^\d{16}$/);
    expect(data(await t.call("recovery.code.state"))).toEqual({ made: true });
    // nothing else the adult's launcher can ask shows it again
    expect(JSON.stringify(data(await t.call("state")))).not.toContain(code);
    expect(JSON.stringify(data(await t.call("settings.get")))).not.toContain(code);
  });
});
