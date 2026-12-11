import { describe, expect, it } from "vitest";
import { memoryPlatform } from "@forge/platform";
import { createShell, fakeAi } from "@forge/shell";
import { createShellDoor } from "./ipc.ts";
import { createPlayRegistry } from "./plays.ts";

async function setup() {
  const ai = fakeAi();
  const shell = await createShell({
    platform: memoryPlatform(new Uint8Array(32).fill(3)),
    createAi: () => ai.service,
    pinIterations: 2,
  });
  const plays = createPlayRegistry();
  const door = createShellDoor(shell, plays);
  const call = (request: unknown) => door(true, request) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { shell, plays, door, call };
}

describe("shell door", () => {
  it("refuses any window but the launcher", async () => {
    const { door, plays } = await setup();
    expect(await door(false, { type: "state" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(plays.ids().size).toBe(0);
  });

  it("keeps kid mode strict: adult-only requests and unknown types are refused", async () => {
    const { call } = await setup();
    expect((await call({ type: "pin.set", pin: "1234" })).ok).toBe(true);
    expect((await call({ type: "mode.enterKid" })).ok).toBe(true);
    for (const type of ["settings.get", "accounts.get", "history.list", "pin.set", "nope"]) {
      expect(await call({ type })).toMatchObject({ ok: false, code: "forbidden" });
    }
    // The mode can't be smuggled in through a request.
    expect(await call({ type: "settings.get", mode: "adult" })).toMatchObject({ ok: false });
  });

  it("opens a game window only for a play the shell issued", async () => {
    const { call, plays } = await setup();
    const planned = await call({ type: "make.plan", request: "a cat game" });
    const built = await call({ type: "make.build", planId: planned.data.planId });
    expect(plays.has("made-up")).toBe(false);
    const play = await call({ type: "game.play", id: built.data.game.id });
    expect(play.ok).toBe(true);
    expect(plays.has(play.data.playId)).toBe(true);
    await call({ type: "play.stop", playId: play.data.playId });
    expect(plays.has(play.data.playId)).toBe(false);
  });

  it("does not register a play the shell refused", async () => {
    const { call, plays } = await setup();
    expect(await call({ type: "game.play", id: "nope" })).toMatchObject({ ok: false });
    expect(plays.ids().size).toBe(0);
  });
});
