/** Retro games (RetroArch): what each mode sees, who may play, time, and the launch hand-off. */
import { describe, expect, it } from "vitest";
import { data, fakeRoms, testShell } from "./testing.ts";

const ROMS = ["snes/Super Mario World.sfc", "gb/Tetris.gb", "n64/Mario Kart.z64"];

/** An adult with a PIN and three ROMs, one of them approved. */
async function setup(opts: { unplayable?: string[]; minutes?: number } = {}) {
  const retro = fakeRoms(ROMS, opts.unplayable);
  const t = await testShell({ retro });
  data(await t.call("pin.set", { pin: "1234" }));
  data(await t.call("approvals.set", { kind: "roms", id: ROMS[1]!, approved: true }));
  if (opts.minutes !== undefined) await t.setLimit(opts.minutes);
  return { ...t, retro };
}
const kidMode = async (t: Awaited<ReturnType<typeof setup>>) => data(await t.call("mode.enterKid"));
const ids = async (t: Awaited<ReturnType<typeof setup>>) =>
  data(await t.call("retro.list")).roms.map((r) => r.id);

describe("retro games: what each mode sees", () => {
  it("shows an adult every ROM, with which ones are approved", async () => {
    const t = await setup();
    const list = data(await t.call("retro.list"));
    expect(list.available).toBe(true);
    expect(list.roms.map((r) => [r.id, r.approved])).toEqual([
      [ROMS[0], false],
      [ROMS[1], true],
      [ROMS[2], false],
    ]);
  });

  it("shows a kid only approved ROMs", async () => {
    const t = await setup();
    await kidMode(t);
    expect(await ids(t)).toEqual([ROMS[1]]);
  });

  it("never sends a file path to the launcher", async () => {
    const t = await setup();
    expect(JSON.stringify(data(await t.call("retro.list")))).not.toContain("/roms/");
  });

  it("hides a ROM again when its approval is removed", async () => {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "roms", id: ROMS[1]!, approved: false }));
    await kidMode(t);
    expect(await ids(t)).toEqual([]);
  });

  it("shows a kid nothing when the approved list is damaged", async () => {
    const t = await setup();
    t.platform.stores.adult.data.set(`child/${await t.childId()}/approved/roms`, "garbage");
    await kidMode(t);
    expect(await ids(t)).toEqual([]);
  });

  it("is empty and unavailable when the device has no ROM catalog", async () => {
    const t = await testShell();
    expect(data(await t.call("retro.list"))).toEqual({ available: false, roms: [] });
    expect(await t.call("retro.play", { id: ROMS[0]! })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });
});

describe("retro games: who may play", () => {
  it("lets a kid play an approved ROM, and counts it in the activity history", async () => {
    const t = await setup();
    await kidMode(t);
    const out = data(await t.call("retro.play", { id: ROMS[1]! }));
    expect(out.title).toBe("Tetris");
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    expect(data(await t.call("history.list")).entries[0]).toMatchObject({
      kind: "played",
      text: "Tetris",
      ok: true,
    });
  });

  it("refuses an unapproved ROM exactly as it refuses one that doesn't exist", async () => {
    const t = await setup();
    await kidMode(t);
    const hidden = await t.call("retro.play", { id: ROMS[0]! });
    const missing = await t.call("retro.play", { id: "snes/Nothing.sfc" });
    expect(hidden).toMatchObject({ ok: false, code: "not-found" });
    expect(hidden).toEqual(missing);
  });

  it("lets an adult play any ROM, and records nothing in the history", async () => {
    const t = await setup();
    data(await t.call("retro.play", { id: ROMS[0]! }));
    expect(data(await t.call("history.list")).entries).toEqual([]);
  });

  it("refuses a ROM that can't run here, in both modes", async () => {
    const t = await setup({ unplayable: [ROMS[1]!, ROMS[2]!] });
    expect(await t.call("retro.play", { id: ROMS[2]! })).toMatchObject({ code: "unavailable" });
    await kidMode(t);
    expect(await t.call("retro.play", { id: ROMS[1]! })).toMatchObject({ code: "unavailable" });
  });

  it("takes only a text id", async () => {
    const t = await setup();
    for (const id of [undefined, 7, "", "x".repeat(201)])
      expect(await t.shell.handle({ type: "retro.play", id })).toMatchObject({
        ok: false,
        code: "invalid",
      });
  });

  it("only lets an adult approve a ROM, and only one that exists", async () => {
    const t = await setup();
    expect(
      await t.call("approvals.set", { kind: "roms", id: "snes/Ghost.sfc", approved: true }),
    ).toMatchObject({ code: "not-found" });
    await kidMode(t);
    expect(
      await t.shell.handle({ type: "approvals.set", kind: "roms", id: ROMS[0], approved: true }),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(await ids(t)).toEqual([ROMS[1]]);
  });

  it("leaves a stale approval in place without letting a missing ROM be played", async () => {
    const t = await setup();
    t.retro.remove(ROMS[1]!);
    await kidMode(t);
    expect(await ids(t)).toEqual([]);
    expect(await t.call("retro.play", { id: ROMS[1]! })).toMatchObject({ code: "not-found" });
  });
});

describe("retro games: time limits and the play lifecycle", () => {
  const minute = 60_000;

  it("counts kid play time through play.check and stops play at the limit", async () => {
    const t = await setup({ minutes: 2 });
    await kidMode(t);
    const { playId } = data(await t.call("retro.play", { id: ROMS[1]! }));
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId }))).toMatchObject({
      allowed: true,
      time: { usedMinutes: 1, remainingMinutes: 1 },
    });
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId })).allowed).toBe(false);
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
    expect(await t.call("retro.play", { id: ROMS[1]! })).toMatchObject({ code: "time-limit" });
  });

  it("gives a kid with no time left no retro play", async () => {
    const t = await setup({ minutes: 0 });
    await kidMode(t);
    expect(await t.call("retro.play", { id: ROMS[1]! })).toMatchObject({ code: "time-limit" });
  });

  it("ends the play when the mode changes", async () => {
    const t = await setup();
    const { playId } = data(await t.call("retro.play", { id: ROMS[0]! }));
    await kidMode(t);
    expect(await t.call("play.check", { playId })).toMatchObject({ code: "not-found" });
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
  });

  it("starts a new play in place of the old one", async () => {
    const t = await setup();
    const first = data(await t.call("retro.play", { id: ROMS[0]! }));
    const second = data(await t.call("retro.play", { id: ROMS[2]! }));
    expect(await t.shell.retroLaunch(first.playId)).toBeUndefined();
    expect((await t.shell.retroLaunch(second.playId))?.rom.id).toBe(ROMS[2]);
  });
});

describe("retro games: handing the launch to the host", () => {
  it("gives the ROM and the mode for the active retro play", async () => {
    const t = await setup();
    await kidMode(t);
    const { playId } = data(await t.call("retro.play", { id: ROMS[1]! }));
    const launch = await t.shell.retroLaunch(playId);
    expect(launch?.mode).toBe("kid");
    expect(launch?.rom).toMatchObject({ id: ROMS[1], path: `/roms/${ROMS[1]}` });
  });

  it("gives nothing for an unknown, malformed or finished play id", async () => {
    const t = await setup();
    const { playId } = data(await t.call("retro.play", { id: ROMS[0]! }));
    for (const bad of [undefined, 5, "", "nope", {}])
      expect(await t.shell.retroLaunch(bad)).toBeUndefined();
    data(await t.call("play.stop", { playId }));
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
  });

  it("gives nothing for a recipe game's play id", async () => {
    const t = await setup();
    const plan = data(await t.call("make.plan", { request: "a cat game" }));
    const game = data(await t.call("make.build", { planId: plan.planId })).game;
    const { playId } = data(await t.call("game.play", { id: game.id }));
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
  });

  it("re-checks a kid's approval at launch", async () => {
    const t = await setup();
    await kidMode(t);
    const { playId } = data(await t.call("retro.play", { id: ROMS[1]! }));
    // An adult takes the approval away behind the shell's back (another device, a file edit).
    t.platform.stores.adult.data.set(`child/${await t.childId()}/approved/roms`, "[]");
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
  });

  it("gives nothing when the ROM has been removed since", async () => {
    const t = await setup();
    const { playId } = data(await t.call("retro.play", { id: ROMS[0]! }));
    t.retro.remove(ROMS[0]!);
    expect(await t.shell.retroLaunch(playId)).toBeUndefined();
  });

  it("keeps the save-data door shut for retro plays", async () => {
    const t = await setup();
    const { playId } = data(await t.call("retro.play", { id: ROMS[0]! }));
    expect(await t.shell.saveGame(playId, { coins: 3 })).toBe(false);
  });
});
