import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { MAX_TRIES } from "./pin.ts";
import { ADULT_ONLY, KID_ALLOWED } from "./shell.ts";
import { data, fakeAi, fakeRoms, sampleRecipe, testShell } from "./testing.ts";

/** An adult with a PIN, one adult game and one kid game, switched into kid mode. */
async function setup(opts: Parameters<typeof testShell>[0] = {}) {
  const t = await testShell(opts);
  data(await t.call("pin.set", { pin: "1234" }));
  const plan = data(await t.call("make.plan", { request: "a cat game" }));
  const adultGame = data(await t.call("make.build", { planId: plan.planId })).game;
  return { ...t, adultGame };
}

const kidMode = async (t: Awaited<ReturnType<typeof setup>>) => data(await t.call("mode.enterKid"));

describe("start-up mode", () => {
  it("starts in adult mode on a fresh device and in kid mode once a PIN exists and the device restarts", async () => {
    const t = await testShell();
    expect(t.shell.mode()).toBe("adult");
    data(await t.call("pin.set", { pin: "1234" }));
    data(await t.call("mode.enterKid"));
    expect((await testShell({ platform: t.platform })).shell.mode()).toBe("kid");
  });

  it("stays in kid mode when the PIN data is damaged", async () => {
    const platform = memoryPlatform();
    platform.stores.adult.data.set("pin", "{not json");
    const t = await testShell({ platform });
    expect(t.shell.mode()).toBe("kid");
    expect((await t.call("mode.enterAdult", { pin: "1234" })).ok).toBe(false);
  });

  it("starts in kid mode when a PIN exists but no mode was saved", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "1234" }));
    t.platform.stores.system.data.delete("mode");
    expect((await testShell({ platform: t.platform })).shell.mode()).toBe("kid");
  });
});

describe("kid mode is default-deny", () => {
  it("refuses every adult-only request, and unknown ones", async () => {
    const t = await setup();
    await kidMode(t);
    for (const type of ADULT_ONLY) {
      const r = await t.shell.handle({ type, id: t.adultGame.id, pin: "1234", kind: "games" });
      expect(r, type).toMatchObject({ ok: false, code: "forbidden" });
    }
    for (const type of ["nope", "constructor", "__proto__", ""]) {
      expect(await t.shell.handle({ type }), type).toMatchObject({ ok: false, code: "forbidden" });
    }
  });

  it("covers every request type exactly once", () => {
    expect(KID_ALLOWED.size + ADULT_ONLY.length).toBe(75);
    for (const t of ADULT_ONLY) expect(KID_ALLOWED.has(t)).toBe(false);
    // session 22: the factory reset and the recovery code are the adult's alone
    for (const t of ["reset.factory", "recovery.code.make", "recovery.code.state"])
      expect(ADULT_ONLY).toContain(t);
    // session 23: signing in to and out of Claude, likewise
    for (const t of ["claude.start", "claude.code", "claude.cancel", "claude.signOut"])
      expect(ADULT_ONLY).toContain(t);
  });

  it("lets a kid make package games but not approve them (session 14)", () => {
    for (const t of ["make.questions", "make.design", "make.start", "make.builds", "make.cancel"])
      expect(KID_ALLOWED.has(t)).toBe(true);
    expect(ADULT_ONLY).toContain("make.approve");
  });

  it("ignores a mode claimed in the request", async () => {
    const t = await setup();
    await kidMode(t);
    const r = await t.shell.handle({ type: "settings.get", mode: "adult", asAdult: true });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
    await t.call("make.plan", { request: "a cat game", mode: "adult" } as never);
    expect(t.calls.modes.at(-1)).toBe("kid");
  });

  it("rejects malformed requests without crashing", async () => {
    const t = await testShell();
    for (const bad of [undefined, null, 5, "state", [], { type: 5 }, {}]) {
      expect(await t.shell.handle(bad)).toMatchObject({ ok: false, code: "invalid" });
    }
  });
});

describe("PIN", () => {
  it("is needed to enter kid mode and to leave it", async () => {
    const t = await testShell();
    expect(await t.call("mode.enterKid")).toMatchObject({ ok: false, code: "pin" });
    data(await t.call("pin.set", { pin: "4321" }));
    data(await t.call("mode.enterKid"));
    expect(await t.call("mode.enterAdult", { pin: "0000" })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect(t.shell.mode()).toBe("kid");
    expect(data(await t.call("mode.enterAdult", { pin: "4321" })).mode).toBe("adult");
  });

  it("rejects non-string and badly shaped PINs", async () => {
    const t = await testShell();
    expect(await t.call("pin.set", { pin: "12" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await t.call("pin.set", { pin: 1234 as never })).toMatchObject({ ok: false });
    data(await t.call("pin.set", { pin: "1234" }));
    data(await t.call("mode.enterKid"));
    expect(await t.call("mode.enterAdult", { pin: 1234 as never })).toMatchObject({ ok: false });
    expect(await t.call("mode.enterAdult", {} as never)).toMatchObject({ ok: false });
    expect(t.shell.mode()).toBe("kid");
  });

  it("changing the PIN needs the old one", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "1234" }));
    expect(await t.call("pin.set", { pin: "5678" })).toMatchObject({ ok: false, code: "pin" });
    expect(await t.call("pin.set", { pin: "5678", oldPin: "9999" })).toMatchObject({ ok: false });
    data(await t.call("pin.set", { pin: "5678", oldPin: "1234" }));
    data(await t.call("mode.enterKid"));
    expect((await t.call("mode.enterAdult", { pin: "1234" })).ok).toBe(false);
    expect((await t.call("mode.enterAdult", { pin: "5678" })).ok).toBe(true);
  });

  it("locks out after too many wrong tries, even for the right PIN, and survives a restart", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "1234" }));
    data(await t.call("mode.enterKid"));
    for (let i = 0; i < MAX_TRIES; i++) await t.call("mode.enterAdult", { pin: "0000" });
    const locked = await t.call("mode.enterAdult", { pin: "1234" });
    expect(locked).toMatchObject({ ok: false, code: "pin" });
    expect(data(await t.call("state")).pinLockedSeconds).toBeGreaterThan(0);

    const restarted = await testShell({ platform: t.platform });
    expect(await restarted.call("mode.enterAdult", { pin: "1234" })).toMatchObject({ ok: false });
    t.platform.clock.advance(31_000);
    expect((await restarted.call("mode.enterAdult", { pin: "1234" })).ok).toBe(true);
  });

  it("makes each lockout longer", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "1234" }));
    data(await t.call("mode.enterKid"));
    for (let i = 0; i < MAX_TRIES; i++) await t.call("mode.enterAdult", { pin: "0000" });
    const first = data(await t.call("state")).pinLockedSeconds;
    t.platform.clock.advance((first + 1) * 1000);
    for (let i = 0; i < MAX_TRIES; i++) await t.call("mode.enterAdult", { pin: "0000" });
    expect(data(await t.call("state")).pinLockedSeconds).toBeGreaterThan(first);
  });

  it("never stores the PIN itself", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "8765" }));
    expect(t.platform.stores.adult.data.get("pin")).not.toContain("8765");
  });
});

describe("library and approvals", () => {
  it("shows kid mode only kid-made and approved games", async () => {
    const t = await setup();
    await kidMode(t);
    expect(data(await t.call("games.list")).games).toEqual([]);
    expect(await t.call("game.play", { id: t.adultGame.id })).toMatchObject({
      ok: false,
      code: "not-found",
    });

    const plan = data(await t.call("make.plan", { request: "a dog game" }));
    const kidGame = data(await t.call("make.build", { planId: plan.planId })).game;
    expect(kidGame.madeIn).toBe("kid");
    expect(data(await t.call("games.list")).games.map((g) => g.id)).toEqual([kidGame.id]);

    data(await t.call("mode.enterAdult", { pin: "1234" }));
    expect(data(await t.call("games.list")).games).toHaveLength(2);
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    data(await t.call("mode.enterKid"));
    const kidView = data(await t.call("games.list")).games;
    expect(kidView.map((g) => g.id).sort()).toEqual([kidGame.id, t.adultGame.id].sort());
    expect(kidView.find((g) => g.id === t.adultGame.id)).toMatchObject({
      approved: true,
      canRefine: false,
      canUndo: false,
    });
    expect((await t.call("game.play", { id: t.adultGame.id })).ok).toBe(true);
  });

  it("revoking an approval hides the game from kid mode again", async () => {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: false }));
    await kidMode(t);
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("only lets kids change games they made", async () => {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    await kidMode(t);
    for (const type of ["game.refine", "game.undo"] as const) {
      const r = await t.shell.handle({ type, id: t.adultGame.id, request: "harder" });
      expect(r, type).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(t.calls.refine).toEqual([]);
  });

  it("keeps lists for ROMs and Android apps and rejects unknown lists", async () => {
    const t = await testShell({ retro: fakeRoms(["gb/tetris.gb"]) });
    data(await t.call("approvals.set", { kind: "roms", id: "gb/tetris.gb", approved: true }));
    data(await t.call("approvals.set", { kind: "apps", id: "com.example.game", approved: true }));
    expect(data(await t.call("approvals.get", { kind: "roms" })).ids).toEqual(["gb/tetris.gb"]);
    expect(data(await t.call("approvals.get", { kind: "apps" })).ids).toEqual(["com.example.game"]);
    expect(await t.call("approvals.get", { kind: "x" as never })).toMatchObject({
      code: "invalid",
    });
    expect(
      await t.call("approvals.set", { kind: "games", id: "ghost", approved: true }),
    ).toMatchObject({ code: "not-found" });
  });

  it("treats damaged approval data as nothing approved", async () => {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    t.platform.stores.adult.data.set(`child/${await t.childId()}/approved/games`, "garbage");
    await kidMode(t);
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("hides a game whose recipe is no longer valid", async () => {
    const t = await setup();
    t.platform.stores.adult.data.set(
      `games/${t.adultGame.id}`,
      JSON.stringify({
        ...JSON.parse(t.platform.stores.adult.data.get(`games/${t.adultGame.id}`)!),
        versions: [{ nope: 1 }],
      }),
    );
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("ignores a game file placed in the wrong profile's store", async () => {
    const t = await setup();
    const raw = t.platform.stores.adult.data.get(`games/${t.adultGame.id}`)!;
    t.platform.stores.kid.data.set(`c/${await t.childId()}/games/${t.adultGame.id}`, raw); // claims madeIn "adult" in the kid store
    await kidMode(t);
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("refines with unlimited undo", async () => {
    const t = await setup();
    const g1 = data(await t.call("game.refine", { id: t.adultGame.id, request: "harder" })).game;
    const g2 = data(await t.call("game.refine", { id: t.adultGame.id, request: "faster" })).game;
    expect([g1.versions, g2.versions]).toEqual([2, 3]);
    expect(data(await t.call("game.undo", { id: t.adultGame.id })).game.canUndo).toBe(true);
    expect(data(await t.call("game.undo", { id: t.adultGame.id })).game.canUndo).toBe(false);
    expect(await t.call("game.undo", { id: t.adultGame.id })).toMatchObject({ ok: false });
  });

  it("only an adult can delete", async () => {
    const t = await setup();
    data(await t.call("game.delete", { id: t.adultGame.id }));
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("rejects bad game ids", async () => {
    const t = await testShell();
    for (const id of ["../adult", "a/b", "", "X", 5]) {
      expect(await t.call("game.play", { id: id as never })).toMatchObject({
        ok: false,
        code: "invalid",
      });
    }
  });
});

describe("time limits", () => {
  async function kidWithLimit(minutes: number) {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    await t.setLimit(minutes);
    await kidMode(t);
    return t;
  }
  const minute = 60_000;

  it("counts play time and stops play at the limit", async () => {
    const t = await kidWithLimit(2);
    const { playId } = data(await t.call("game.play", { id: t.adultGame.id }));
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId }))).toMatchObject({
      allowed: true,
      time: { usedMinutes: 1, remainingMinutes: 1 },
    });
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId })).allowed).toBe(false);
    expect(await t.call("game.play", { id: t.adultGame.id })).toMatchObject({
      ok: false,
      code: "time-limit",
    });
    expect(await t.call("make.plan", { request: "more" })).toMatchObject({ code: "time-limit" });
  });

  it("survives a restart and resets the next day", async () => {
    const t = await kidWithLimit(1);
    const { playId } = data(await t.call("game.play", { id: t.adultGame.id }));
    t.platform.clock.advance(minute);
    data(await t.call("play.check", { playId }));
    data(await t.call("play.stop", { playId }));

    const again = await testShell({ platform: t.platform });
    expect(again.shell.mode()).toBe("kid");
    expect(await again.call("game.play", { id: t.adultGame.id })).toMatchObject({
      code: "time-limit",
    });

    t.platform.clock.advance(24 * 60 * minute);
    expect((await again.call("game.play", { id: t.adultGame.id })).ok).toBe(true);
  });

  it("a limit of 0 means no time", async () => {
    const t = await kidWithLimit(0);
    expect(await t.call("game.play", { id: t.adultGame.id })).toMatchObject({ code: "time-limit" });
  });

  it("locks when the usage data is damaged", async () => {
    const t = await kidWithLimit(60);
    const usage = `usage/${await t.childId()}`;
    t.platform.stores.kid.data.set(usage, "{{{");
    expect(await t.call("game.play", { id: t.adultGame.id })).toMatchObject({ code: "time-limit" });
    t.platform.stores.kid.data.set(usage, JSON.stringify({ date: "x", ms: -5 }));
    expect(await t.call("game.play", { id: t.adultGame.id })).toMatchObject({ code: "time-limit" });
  });

  it("does not bill the gap when the device was off between ticks", async () => {
    const t = await kidWithLimit(60);
    const { playId } = data(await t.call("game.play", { id: t.adultGame.id }));
    t.platform.clock.advance(5 * 60 * minute);
    const time = data(await t.call("play.check", { playId })).time;
    expect(time.usedMinutes).toBeLessThanOrEqual(2);
  });

  it("does not limit adult mode", async () => {
    const t = await setup();
    data(await t.call("settings.set", { kidDailyMinutes: 0 }));
    expect((await t.call("game.play", { id: t.adultGame.id })).ok).toBe(true);
  });

  it("leaving kid mode ends the play session", async () => {
    const t = await kidWithLimit(10);
    const { playId } = data(await t.call("game.play", { id: t.adultGame.id }));
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    expect(await t.call("play.check", { playId })).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("settings", () => {
  it("validates and persists", async () => {
    const t = await testShell();
    expect(data(await t.call("settings.get"))).toEqual({
      kidDailyMinutes: 60,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "off",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
    expect(await t.call("settings.set", { kidDailyMinutes: -1 })).toMatchObject({
      code: "invalid",
    });
    expect(await t.call("settings.set", { kidDailyMinutes: 1.5 })).toMatchObject({
      code: "invalid",
    });
    expect(await t.call("settings.set", { sharing: "on" as never })).toMatchObject({
      code: "invalid",
    });
    data(await t.call("settings.set", { kidDailyMinutes: 30, sharing: "approved-devices" }));
    expect(data(await (await testShell({ platform: t.platform })).call("settings.get"))).toEqual({
      kidDailyMinutes: 30,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "approved-devices",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
  });

  it("falls back to strict defaults when the data is damaged", async () => {
    const t = await testShell();
    t.platform.stores.adult.data.set("settings", "[1,2");
    expect(data(await t.call("settings.get"))).toEqual({
      kidDailyMinutes: 60,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "off",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
    t.platform.stores.adult.data.set(
      "settings",
      JSON.stringify({ kidDailyMinutes: 99999, sharing: "on" }),
    );
    expect(data(await t.call("settings.get"))).toEqual({
      kidDailyMinutes: 60,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "off",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
  });
});

describe("activity history", () => {
  it("records kid requests and games for the adult, and nothing for adult mode", async () => {
    const t = await setup();
    expect(data(await t.call("history.list")).entries).toEqual([]);
    await kidMode(t);
    const plan = data(await t.call("make.plan", { request: "a cat game" }));
    const g = data(await t.call("make.build", { planId: plan.planId })).game;
    await t.call("game.play", { id: g.id });
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    const kinds = data(await t.call("history.list")).entries.map((e) => e.kind);
    expect(kinds).toEqual(["played", "made", "request"]);
  });

  it("records blocked requests", async () => {
    const good = fakeAi();
    const bad = fakeAi({ failWith: { kind: "blocked", message: "That isn't allowed." } });
    let blocked = false;
    const t = await setup({ createAi: () => (blocked ? bad.service : good.service) });
    await kidMode(t);
    blocked = true;
    expect(await t.call("make.plan", { request: "something bad" })).toMatchObject({
      ok: false,
      code: "ai",
      kind: "blocked",
    });
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    expect(
      data(await t.call("history.list")).entries.some((e) => e.kind === "blocked" && !e.ok),
    ).toBe(true);
  });
});

describe("making games", () => {
  it("passes the mode to the AI service and drops plans on a mode change", async () => {
    const t = await setup();
    const plan = data(await t.call("make.plan", { request: "a cat game" }));
    expect(t.calls.modes.at(-1)).toBe("adult");
    data(await t.call("mode.enterKid"));
    expect(await t.call("make.build", { planId: plan.planId })).toMatchObject({
      code: "not-found",
    });
  });

  it("validates request text", async () => {
    const t = await testShell();
    for (const request of ["", "   ", "x".repeat(501), 5]) {
      expect(await t.call("make.plan", { request: request as never })).toMatchObject({
        code: "invalid",
      });
    }
  });

  it("turns unexpected errors into a plain message with no details", async () => {
    const t = await testShell({
      createAi: () => {
        throw new Error("secret details sk-ant-abcdef");
      },
    });
    const r = await t.call("make.plan", { request: "a game" });
    expect(r).toEqual({ ok: false, code: "internal", message: "Something went wrong." });
  });
});

describe("sample recipe helper", () => {
  it("is valid", () => {
    expect(sampleRecipe().meta).toBeDefined();
  });
});

describe("game save data", () => {
  it("keeps what the running game saves and hands it back on the next play", async () => {
    const t = await setup();
    const first = data(await t.call("game.play", { id: t.adultGame.id }));
    expect(first.saved).toBeNull();
    expect(await t.shell.saveGame(first.playId, { coins: 7, best: 120 })).toBe(true);
    data(await t.call("play.stop", { playId: first.playId }));
    expect(data(await t.call("game.play", { id: t.adultGame.id })).saved).toEqual({
      coins: 7,
      best: 120,
    });
  });

  it("refuses saves from anything but the running play, and anything but a few named numbers", async () => {
    const t = await setup();
    const play = data(await t.call("game.play", { id: t.adultGame.id }));
    const tooMany = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i]));
    for (const bad of [
      null,
      "coins",
      [1, 2],
      { coins: "7" },
      { coins: Number.NaN },
      { "../x": 1 },
      JSON.parse('{"__proto__": 1}'),
      tooMany,
      { text: "a".repeat(10_000) },
    ])
      expect(await t.shell.saveGame(play.playId, bad)).toBe(false);
    expect(await t.shell.saveGame("someone-else", { coins: 1 })).toBe(false);
    expect(await t.shell.saveGame(undefined, { coins: 1 })).toBe(false);
    data(await t.call("play.stop", { playId: play.playId }));
    expect(await t.shell.saveGame(play.playId, { coins: 1 })).toBe(false);
    expect(data(await t.call("game.play", { id: t.adultGame.id })).saved).toBeNull();
  });

  it("keeps kid and adult saves apart, even for the same game", async () => {
    const t = await setup();
    data(await t.call("approvals.set", { kind: "games", id: t.adultGame.id, approved: true }));
    const adultPlay = data(await t.call("game.play", { id: t.adultGame.id }));
    expect(await t.shell.saveGame(adultPlay.playId, { coins: 50 })).toBe(true);

    await kidMode(t);
    // Switching modes stopped the adult's play: its id can't save into the kid's data.
    expect(await t.shell.saveGame(adultPlay.playId, { coins: 99 })).toBe(false);
    const kidPlay = data(await t.call("game.play", { id: t.adultGame.id }));
    expect(kidPlay.saved).toBeNull();
    expect(await t.shell.saveGame(kidPlay.playId, { coins: 3 })).toBe(true);

    data(await t.call("mode.enterAdult", { pin: "1234" }));
    expect(data(await t.call("game.play", { id: t.adultGame.id })).saved).toEqual({ coins: 50 });
    expect(
      await t.platform.store("kid").get(`c/${await t.childId()}/saves/${t.adultGame.id}`),
    ).toBe('{"coins":3}');
  });

  it("a damaged save is a fresh start, and deleting a game deletes its saves", async () => {
    const t = await setup();
    await t.platform.store("adult").set(`saves/${t.adultGame.id}`, "{not json");
    expect(data(await t.call("game.play", { id: t.adultGame.id })).saved).toBeNull();
    await t.platform.store("adult").set(`saves/${t.adultGame.id}`, '{"coins":"lots"}');
    expect(data(await t.call("game.play", { id: t.adultGame.id })).saved).toBeNull();
    const kidSave = `c/${await t.childId()}/saves/${t.adultGame.id}`;
    await t.platform.store("kid").set(kidSave, '{"coins":1}');
    data(await t.call("game.delete", { id: t.adultGame.id }));
    expect(await t.platform.store("adult").get(`saves/${t.adultGame.id}`)).toBeUndefined();
    expect(await t.platform.store("kid").get(kidSave)).toBeUndefined();
  });
});
