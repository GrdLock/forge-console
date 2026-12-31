import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { ShellError } from "../errors.ts";
import { MAX_TRIES } from "../pin.ts";
import type { Mode } from "../protocol.ts";
import { approvedGamesStore, createRemoteGuard } from "./client.ts";
import { createLocalGuard, guardStoresOf } from "./local.ts";
import { type GuardRequestType, type GuardSend, ROLES, type Role } from "./protocol.ts";
import { ART_CHECK_VERSION } from "./art.ts";
import { GUARD_ACCESS, createGuardServer } from "./server.ts";

const KEY = "sk-test-0123456789abcdef";
const PIN = "4321";
const TYPES = Object.keys(GUARD_ACCESS) as GuardRequestType[];

/** A guard helper with a PIN, a saved key, two adult games (one approved) and some history. */
async function helper(platform: MemoryPlatform = memoryPlatform(new Uint8Array(32).fill(3))) {
  const guard = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock: platform.clock,
    secret: () => platform.secret(),
    pinIterations: 2,
  });
  const switches: Mode[] = [];
  const changed: string[] = [];
  const server = createGuardServer(guard, {
    adultGames: platform.stores.adult,
    switchTo: (mode) => void switches.push(mode),
    approvalsChanged: (kind) => void changed.push(kind),
  });
  const ask = async (role: unknown, type: string, fields: Record<string, unknown> = {}) =>
    server(role, { type, ...fields });
  return { platform, guard, server, ask, switches, changed };
}

async function filled() {
  const h = await helper();
  await h.platform.stores.adult.set("games/approved-game", APPROVED_GAME);
  await h.platform.stores.adult.set("games/hidden-game", '{"secret":"hidden recipe"}');
  expect((await h.ask("adult", "pin.set", { pin: PIN })).ok).toBe(true);
  expect((await h.ask("adult", "accounts.setKey", { provider: "claude", key: KEY })).ok).toBe(true);
  expect(
    (await h.ask("adult", "approvals.set", { kind: "games", id: "approved-game", approved: true }))
      .ok,
  ).toBe(true);
  expect((await h.ask("adult", "mode.enterKid")).ok).toBe(true);
  return h;
}

/** Fields that would make any request valid, so a refusal can only be about who asked. */
const ANY_FIELDS = {
  pin: PIN,
  kind: "games",
  id: "approved-game",
  approved: true,
  settings: { kidDailyMinutes: 30, sharing: "off" },
  entry: { kind: "request", text: "a cat game", ok: true },
  provider: "claude",
  key: KEY,
  main: "claude",
  fallback: null,
  host: "http://192.168.1.20:11434",
};

/** A stored recipe game: no declaration, which reads as Strict's levels. */
const APPROVED_GAME = '{"secret":"approved recipe","head":0,"versions":[{}]}';

describe("who may ask the guard for what", () => {
  it("decides every request type for every role", () => {
    for (const type of TYPES) {
      expect(GUARD_ACCESS[type].length, type).toBeGreaterThan(0);
      for (const role of GUARD_ACCESS[type]) expect(ROLES, type).toContain(role);
    }
  });

  it("gives a kid session only what kid mode needs", () => {
    const kid = TYPES.filter((t) => GUARD_ACCESS[t].includes("kid")).sort();
    expect(kid).toEqual(
      [
        "approvals.get",
        "art.covers",
        "budget.get",
        "budget.spend",
        "children.current",
        "children.pick",
        "children.switch",
        "game.approved",
        "games.approved",
        "hello",
        "history.add",
        "mode.enterAdult",
        "state",
        "time.pause",
        "time.status",
        "time.tick",
      ].sort(),
    );
  });

  it("lets a kid session read the adult's build limit and add a cost, not change it", async () => {
    expect(GUARD_ACCESS["budget.get"]).toEqual(["adult", "kid"]);
    expect(GUARD_ACCESS["budget.spend"]).toEqual(["adult", "kid"]);
    expect(GUARD_ACCESS["settings.save"]).toEqual(["adult"]);
    const h = await filled();
    expect(await h.ask("ai", "budget.get")).toMatchObject({ code: "forbidden" });
    expect(await h.ask("kid", "budget.spend", { usd: -1 })).toMatchObject({ code: "invalid" });
    expect(await h.ask("kid", "budget.spend", { usd: 2.5 })).toMatchObject({ ok: true });
    expect(await h.ask("adult", "budget.get")).toMatchObject({
      ok: true,
      data: { profile: "quick", monthlyCapUsd: 20, gamesPerMonth: 5, spentUsd: 2.5 },
    });
  });

  it("gives the AI service the keys, the art check's stamp, a pairing and a Claude sign-in, and nothing else", () => {
    expect(TYPES.filter((t) => GUARD_ACCESS[t].includes("ai")).sort()).toEqual([
      "ai.access",
      "art.stamp",
      "hello",
      "home.save",
      "signin.save",
      "signin.update",
    ]);
    expect(GUARD_ACCESS["art.stamp"]).toEqual(["ai"]);
    expect(GUARD_ACCESS["art.allow"]).toEqual(["adult"]);
    expect(GUARD_ACCESS["ai.access"]).toEqual(["ai"]);
  });

  it("refuses a kid session every request that is not on its list", async () => {
    const h = await filled();
    for (const type of TYPES.filter((t) => !GUARD_ACCESS[t].includes("kid"))) {
      expect(await h.ask("kid", type, ANY_FIELDS), type).toEqual({
        ok: false,
        code: "forbidden",
        message: "Not allowed.",
      });
    }
    // None of it happened: the settings, approvals and keys are as the adult left them.
    expect(await h.guard.settings()).toEqual({
      kidDailyMinutes: 60,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "off",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
    expect(await h.guard.approvals("games")).toEqual(["approved-game"]);
    expect((await h.guard.aiAccess()).keys.anthropic).toBe(KEY);
  });

  it("keeps the art check's word, which only the AI service can give", async () => {
    const h = await filled();
    const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string];
    const covers = async (...assets: unknown[]) =>
      (await h.ask("kid", "art.covers", { assets })) as { data?: { ok: boolean } };
    const stamp = { checkVersion: ART_CHECK_VERSION, assets: [a, b] };
    for (const role of ["kid", "adult"] as const)
      expect(await h.ask(role, "art.stamp", { stamp }), role).toMatchObject({ code: "forbidden" });
    expect(await covers(a)).toMatchObject({ data: { ok: false } });
    expect(await h.ask("ai", "art.stamp", { stamp })).toMatchObject({ ok: true });
    for (const [files, ok] of [
      [[a, b], true],
      [[b], true],
      [[a, b, c], false],
      [[c], false],
      [[], false],
      [["A".repeat(64)], false],
      [[5], false],
    ] as const)
      expect(await covers(...files), JSON.stringify(files)).toMatchObject({ data: { ok } });

    // two stamps don't add up to one, and another version of the check stamps nothing
    await h.ask("ai", "art.stamp", { stamp: { ...stamp, assets: [c] } });
    expect(await covers(a, c)).toMatchObject({ data: { ok: false } });
    for (const bad of [{ ...stamp, checkVersion: 99 }, { ...stamp, assets: ["x"] }, null])
      expect(await h.ask("ai", "art.stamp", { stamp: bad })).toMatchObject({ ok: false });

    // a checked file joins a game whose files one stamp covers, and nothing else comes in with it
    const [f, g] = ["1".repeat(64), "2".repeat(64)];
    const join = (assets: string[], files: string[]) =>
      h.ask("ai", "art.stamp", { stamp: { ...stamp, assets, with: files } });
    expect(await join([f], [a, b])).toMatchObject({ ok: true });
    expect(await covers(a, b, f)).toMatchObject({ data: { ok: true } });
    for (const files of [[g], [a, g], [a, c], [], ["x"]])
      expect(await join(["3".repeat(64)], files), files.join()).toMatchObject({ ok: false });
    expect(await covers(g)).toMatchObject({ data: { ok: false } });

    // by hand: an adult only, that file only
    const d = "d".repeat(64);
    expect(await h.ask("kid", "art.allow", { hash: d, allowed: true })).toMatchObject({
      code: "forbidden",
    });
    await h.ask("adult", "art.allow", { hash: d, allowed: true });
    expect(await covers(d, a)).toMatchObject({ data: { ok: true } });
    expect(await covers(d, "e".repeat(64))).toMatchObject({ data: { ok: false } });
    // what an adult let in stays theirs to take out: it is not written into a stamp
    expect(await join(["4".repeat(64)], [a, d])).toMatchObject({ ok: true });
    await h.ask("adult", "art.allow", { hash: d, allowed: false });
    expect(await covers(d)).toMatchObject({ data: { ok: false } });

    // old or damaged records are no stamp
    const store = h.platform.stores.adult;
    await store.set("art/stamps", JSON.stringify([{ v: 0, at: 1, assets: [a] }]));
    expect(await covers(a)).toMatchObject({ data: { ok: false } });
    await store.set("art/stamps", "{broken");
    expect(await covers(a)).toMatchObject({ data: { ok: false } });
  });

  it("refuses the AI service everything but the keys", async () => {
    const h = await filled();
    for (const type of TYPES.filter((t) => !GUARD_ACCESS[t].includes("ai")))
      expect(await h.ask("ai", type, ANY_FIELDS), type).toMatchObject({ code: "forbidden" });
    expect(await h.ask("ai", "ai.access")).toMatchObject({
      ok: true,
      data: { main: "claude-subscription", keys: { anthropic: KEY } },
    });
  });

  it("refuses unknown callers, unknown requests and things that are not requests", async () => {
    const h = await filled();
    for (const role of [undefined, null, "", "root", "Adult", "kid ", 0, {}, ["adult"]])
      expect(await h.server(role, { type: "state" }), String(role)).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    for (const request of [undefined, null, 5, "state", [], {}, { type: 5 }, { type: "nope" }])
      expect(await h.server("adult", request)).toMatchObject({ ok: false, code: "forbidden" });
    for (const type of ["constructor", "__proto__", "toString", "hasOwnProperty"])
      expect(await h.ask("kid", type), type).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("takes the caller from the socket, never from the message", async () => {
    const h = await filled();
    const claims = { role: "adult", mode: "adult", as: "adult", asAdult: true };
    expect(await h.ask("kid", "settings.get", claims)).toMatchObject({ code: "forbidden" });
    expect(await h.ask("kid", "ai.access", { ...claims, role: "ai" })).toMatchObject({
      code: "forbidden",
    });
    expect(await h.ask("kid", "hello", claims)).toEqual({ ok: true, data: { role: "kid" } });
  });
});

describe("what a kid session can learn", () => {
  it("never sees a key, the history, the settings or a game that isn't approved", async () => {
    const h = await filled();
    await h.guard.addHistory({ kind: "request", text: "private note 8841", ok: true });
    const seen: string[] = [];
    for (const type of TYPES)
      seen.push(JSON.stringify(await h.ask("kid", type, { ...ANY_FIELDS, pin: "0000" })));
    seen.push(JSON.stringify(await h.ask("kid", "game.approved", { id: "hidden-game" })));
    const all = seen.join("\n");
    expect(all).not.toContain(KEY);
    expect(all).not.toContain("private note 8841");
    expect(all).not.toContain("kidDailyMinutes");
    expect(all).not.toContain("hidden recipe");
    // The PIN record (salt and hash) stays with the helper.
    const record = JSON.parse(h.platform.stores.adult.data.get("pin")!) as { hash: string };
    expect(all).not.toContain(record.hash);
  });

  it("gets an approved adult game and is told nothing about the others", async () => {
    const h = await filled();
    expect(await h.ask("kid", "games.approved")).toEqual({
      ok: true,
      data: { ids: ["approved-game"] },
    });
    expect(await h.ask("kid", "game.approved", { id: "approved-game" })).toEqual({
      ok: true,
      data: { game: APPROVED_GAME, size: APPROVED_GAME.length },
    });
    const none = { ok: true, data: { game: null } };
    for (const id of ["hidden-game", "no-such-game", "../adult", "games/hidden-game", "", 5, null])
      for (const more of [{}, { info: true }, { from: 3 }])
        expect(await h.ask("kid", "game.approved", { id, ...more }), String(id)).toEqual(none);
  });

  it("gets a big approved game in pieces no message is too small for", async () => {
    const h = await filled();
    const big = JSON.stringify({ pad: "x".repeat(3_000_000), head: 0, versions: [{}] });
    await h.platform.stores.adult.set("games/approved-game", big);
    const sizes: number[] = [];
    const { approvedGames } = await createRemoteGuard(async (m) => {
      const r = await h.server("kid", m);
      sizes.push(JSON.stringify(r).length);
      return r;
    });
    expect(await approvedGames.get("approved-game")).toBe(big);
    expect(Math.max(...sizes)).toBeLessThan(1_200_000);
    expect(await approvedGames.info("approved-game")).toEqual({
      tag: await h.platform.stores.adult.tag!("games/approved-game"),
    });
    expect(await approvedGames.info("hidden-game")).toEqual({});
  });

  it("loses a game the moment its approval is taken away", async () => {
    const h = await filled();
    await h.guard.setApproval("games", "approved-game", false);
    expect(await h.ask("kid", "game.approved", { id: "approved-game" })).toEqual({
      ok: true,
      data: { game: null },
    });
    expect(await h.ask("kid", "games.approved")).toEqual({ ok: true, data: { ids: [] } });
  });

  it("approves nothing when the approved list is damaged", async () => {
    const h = await filled();
    h.platform.stores.adult.data.set(
      `child/${(await h.guard.children.current()).id}/approved/games`,
      "{{not json",
    );
    expect(await h.ask("kid", "games.approved")).toEqual({ ok: true, data: { ids: [] } });
    expect(await h.ask("kid", "game.approved", { id: "approved-game" })).toEqual({
      ok: true,
      data: { game: null },
    });
  });

  it("no session, adult or kid, is ever sent a key", async () => {
    const h = await filled();
    for (const role of ["adult", "kid"] as const)
      for (const type of TYPES.filter((t) => t !== "mode.enterKid" && t !== "pin.set"))
        expect(
          JSON.stringify(await h.ask(role, type, ANY_FIELDS)),
          `${role} ${type}`,
        ).not.toContain(KEY);
  });
});

describe("leaving kid mode", () => {
  it("needs the right PIN, and only then is the session switched", async () => {
    const h = await filled();
    expect(h.switches).toEqual(["kid"]);
    expect(await h.ask("kid", "mode.enterAdult", { pin: "0000" })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect(await h.ask("kid", "mode.enterAdult", {})).toMatchObject({ ok: false });
    expect(await h.ask("kid", "mode.enterAdult", { pin: 4321 })).toMatchObject({ ok: false });
    expect(h.guard.mode()).toBe("kid");
    expect(h.switches).toEqual(["kid"]);

    expect(await h.ask("kid", "mode.enterAdult", { pin: PIN })).toEqual({ ok: true, data: {} });
    expect(h.guard.mode()).toBe("adult");
    expect(h.switches).toEqual(["kid", "adult"]);
  });

  it("locks after too many wrong tries, and the right PIN doesn't work while locked", async () => {
    const h = await filled();
    for (let i = 0; i < MAX_TRIES; i++) await h.ask("kid", "mode.enterAdult", { pin: "0000" });
    expect(await h.ask("kid", "state")).toMatchObject({ data: { pinLockedSeconds: 30 } });
    expect(await h.ask("kid", "mode.enterAdult", { pin: PIN })).toMatchObject({ code: "pin" });
    expect(h.guard.mode()).toBe("kid");
    expect(h.switches).toEqual(["kid"]);
    // The lock outlives a restart of the helper.
    const again = await helper(h.platform);
    expect(again.guard.mode()).toBe("kid");
    expect(await again.ask("kid", "mode.enterAdult", { pin: PIN })).toMatchObject({ code: "pin" });
    h.platform.clock.advance(31_000);
    expect(await again.ask("kid", "mode.enterAdult", { pin: PIN })).toMatchObject({ ok: true });
  });

  it("can't be done by a kid session that is no longer the one running", async () => {
    const h = await filled();
    await h.ask("kid", "mode.enterAdult", { pin: PIN });
    // The device is in adult mode now; a leftover kid session gets no "yes" without a check.
    expect(await h.ask("kid", "mode.enterAdult", { pin: "0000" })).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    expect(h.switches).toEqual(["kid", "adult"]);
  });

  it("stays kid when the PIN data is damaged", async () => {
    const h = await filled();
    h.platform.stores.adult.data.set("pin", "{not json");
    expect(await h.ask("kid", "mode.enterAdult", { pin: PIN })).toMatchObject({ code: "pin" });
    expect((await helper(h.platform)).guard.mode()).toBe("kid");
    expect(h.switches).toEqual(["kid"]);
  });

  it("starts the helper in kid mode when the saved mode is missing or unreadable", async () => {
    const h = await filled();
    await h.ask("kid", "mode.enterAdult", { pin: PIN });
    h.platform.stores.system.data.delete("mode");
    expect((await helper(h.platform)).guard.mode()).toBe("kid");
    h.platform.stores.system.data.set("mode", "ADULT");
    expect((await helper(h.platform)).guard.mode()).toBe("kid");
  });
});

describe("entering kid mode", () => {
  it("needs a PIN to exist, so there is a way back", async () => {
    const h = await helper();
    expect(await h.ask("adult", "mode.enterKid")).toMatchObject({ ok: false, code: "pin" });
    expect(h.guard.mode()).toBe("adult");
    expect(h.switches).toEqual([]);
  });

  it("stops the time count of the session that ends", async () => {
    const h = await filled();
    await h.ask("kid", "time.tick");
    h.platform.clock.advance(60_000);
    await h.ask("kid", "mode.enterAdult", { pin: PIN });
    h.platform.clock.advance(30 * 60_000);
    // Adult time is not billed to the kid.
    expect(await h.ask("adult", "time.status")).toMatchObject({ data: { usedMinutes: 1 } });
  });
});

describe("what a kid session can change", () => {
  it("adds to the history but the helper stamps the time and checks the entry", async () => {
    const h = await filled();
    h.platform.clock.set(Date.UTC(2026, 5, 1, 10, 0, 0));
    const entry = { kind: "request", text: "a dragon game", ok: true, at: 1 };
    expect(await h.ask("kid", "history.add", { entry })).toEqual({ ok: true, data: {} });
    expect((await h.guard.history()).at(-1)).toEqual({
      kind: "request",
      text: "a dragon game",
      ok: true,
      at: Date.UTC(2026, 5, 1, 10, 0, 0),
    });
    const before = (await h.guard.history()).length;
    for (const bad of [
      undefined,
      "text",
      { kind: "deleted", text: "x", ok: true },
      { kind: "request", text: 5, ok: true },
      { kind: "request", text: "x" },
      { kind: "request", text: "x".repeat(2001), ok: true },
      { kind: "request", text: "x", ok: true, gameId: "../../adult" },
    ])
      expect(await h.ask("kid", "history.add", { entry: bad })).toMatchObject({ code: "invalid" });
    expect((await h.guard.history()).length).toBe(before);
  });

  it("can only ever add to its own time used, never reset it", async () => {
    const h = await filled();
    await h.ask("kid", "time.tick");
    h.platform.clock.advance(90_000);
    await h.ask("kid", "time.tick");
    const used = h.platform.stores.kid.data.get(`usage/${(await h.guard.children.current()).id}`);
    for (const type of TYPES.filter((t) => GUARD_ACCESS[t].includes("kid")))
      await h.ask("kid", type, { ...ANY_FIELDS, pin: "0000", ms: 0, date: "1999-01-01" });
    const after = JSON.parse(
      h.platform.stores.kid.data.get(`usage/${(await h.guard.children.current()).id}`)!,
    ) as { ms: number };
    expect(after.ms).toBeGreaterThanOrEqual((JSON.parse(used!) as { ms: number }).ms);
  });
});

describe("the adult session", () => {
  it("has its settings checked before they are saved", async () => {
    const h = await helper();
    for (const settings of [
      undefined,
      {},
      { kidDailyMinutes: -1, sharing: "off" },
      { kidDailyMinutes: 1.5, sharing: "off" },
      { kidDailyMinutes: 30, sharing: "everyone" },
      { kidDailyMinutes: "30", sharing: "off" },
    ])
      expect(await h.ask("adult", "settings.save", { settings })).toMatchObject({
        code: "invalid",
      });
    expect(await h.guard.settings()).toEqual({
      kidDailyMinutes: 60,
      buildProfile: "quick",
      monthlyCapUsd: 20,
      gamesPerMonth: 5,
      sharing: "off",
      kidDrawingsToAi: false,
      route: { cloud: true, homeBuilds: false },
    });
    expect(
      await h.ask("adult", "settings.save", { settings: { kidDailyMinutes: 15, sharing: "off" } }),
    ).toMatchObject({ ok: true });
    expect((await h.guard.settings()).kidDailyMinutes).toBe(15);
  });

  it("tells the host when an approved list changes", async () => {
    const h = await helper();
    await h.ask("adult", "approvals.set", { kind: "roms", id: "nes/Game.nes", approved: true });
    expect(h.changed).toEqual(["roms"]);
    expect(
      await h.ask("adult", "approvals.set", { kind: "roms", id: "nes/Game.nes", approved: "yes" }),
    ).toMatchObject({ code: "invalid" });
    expect(
      await h.ask("adult", "approvals.set", { kind: "music", id: "x", approved: true }),
    ).toMatchObject({ code: "invalid" });
    expect(h.changed).toEqual(["roms"]);
  });
});

describe("a session's client", () => {
  const socket =
    (h: Awaited<ReturnType<typeof helper>>, role: Role): GuardSend =>
    async (request) =>
      JSON.parse(JSON.stringify(await h.server(role, JSON.parse(JSON.stringify(request)))));

  it("takes its mode from the helper and can't change it", async () => {
    const h = await filled();
    const kid = await createRemoteGuard(socket(h, "kid"));
    expect(kid.role).toBe("kid");
    expect(kid.guard.mode()).toBe("kid");
    await expect(kid.guard.enterKid()).rejects.toMatchObject({ code: "forbidden" });
    await expect(kid.guard.enterAdult("0000")).rejects.toBeInstanceOf(ShellError);
    expect(kid.guard.switching()).toBeUndefined();
    await kid.guard.enterAdult(PIN);
    // Still a kid session until the device restarts it as the adult.
    expect(kid.guard.mode()).toBe("kid");
    expect(kid.guard.switching()).toBe("adult");
  });

  it("is a kid session whenever the helper doesn't clearly say adult", async () => {
    for (const answer of [
      { ok: true, data: { role: "ai" } },
      { ok: true, data: { role: "kid" } },
    ]) {
      const { guard } = await createRemoteGuard(async () => answer);
      expect(guard.mode()).toBe("kid");
    }
    for (const answer of [
      { ok: true, data: { role: "root" } },
      { ok: true, data: {} },
      { ok: true },
      "adult",
      undefined,
    ])
      await expect(createRemoteGuard(async () => answer)).rejects.toBeInstanceOf(ShellError);
    await expect(
      createRemoteGuard(async () => {
        throw new Error("socket closed");
      }),
    ).rejects.toMatchObject({ code: "internal" });
  });

  it("refuses to hand a session the keys", async () => {
    const h = await filled();
    for (const role of ["adult", "kid"] as const) {
      const { guard } = await createRemoteGuard(socket(h, role));
      await expect(guard.aiAccess()).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("turns refusals into errors and never trusts a strange answer", async () => {
    const h = await filled();
    const kid = await createRemoteGuard(socket(h, "kid"));
    await expect(kid.guard.settings()).rejects.toMatchObject({ code: "forbidden" });
    await expect(kid.guard.history()).rejects.toMatchObject({ code: "forbidden" });
    await expect(kid.guard.accounts.view()).rejects.toMatchObject({ code: "forbidden" });
    await expect(kid.guard.setApproval("games", "hidden-game", true)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(kid.guard.setPin("0000", PIN)).rejects.toMatchObject({ code: "forbidden" });

    let answer: unknown = { ok: true, data: { role: "kid" } };
    const { guard } = await createRemoteGuard(async () => answer);
    for (answer of [undefined, null, "ok", {}, { ok: "true" }, { ok: false, code: "nope" }])
      await expect(guard.state()).rejects.toMatchObject({ code: "internal" });
  });

  it("gives the kid session a read-only store of approved adult games only", async () => {
    const h = await filled();
    const kid = await createRemoteGuard(socket(h, "kid"));
    const store = approvedGamesStore(kid.approvedGames);
    expect(await store.keys("games/")).toEqual(["games/approved-game"]);
    expect(await store.keys()).toEqual(["games/approved-game"]);
    expect(await store.keys("saves/")).toEqual([]);
    expect(await store.get("games/approved-game")).toBe(APPROVED_GAME);
    for (const key of ["games/hidden-game", "pin", "keys", "settings", "history", "accounts"])
      expect(await store.get(key), key).toBeUndefined();
    await expect(store.set("games/approved-game", "{}")).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(store.delete("games/approved-game")).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(h.platform.stores.adult.data.get("games/approved-game")).toBe(APPROVED_GAME);
  });
});

describe("forgetting an approval (session 20: an import takes over an id)", () => {
  const ID = "nes/Jumper.nes";

  async function twoChildren() {
    const h = await helper();
    await h.guard.children.save({ ...(await h.guard.children.list())[0]!, name: "A" });
    await h.guard.children.save({
      name: "B",
      colour: (await h.guard.children.list())[0]!.colour,
      preset: "strict",
      levels: (await h.guard.children.list())[0]!.levels,
      dailyMinutes: 60,
    });
    const ids = (await h.guard.children.list()).map((c) => c.id);
    expect(ids).toHaveLength(2);
    for (const childId of ids)
      await h.ask("adult", "approvals.set", { kind: "roms", id: ID, approved: true, childId });
    // what the first start left as the backup of the old single kid
    await h.platform.stores.adult.set("approved/roms", JSON.stringify([ID]));
    return { ...h, ids };
  }

  it("takes the id off every child's list, and tells the host to take the link away", async () => {
    const h = await twoChildren();
    expect(h.ids).toHaveLength(2);
    h.changed.length = 0;
    expect((await h.ask("adult", "approvals.forget", { kind: "roms", id: ID })).ok).toBe(true);
    for (const childId of h.ids) expect(await h.guard.approvals("roms", childId)).toEqual([]);
    for (const value of h.platform.stores.adult.data.values()) expect(value).not.toContain(ID);
    expect(h.changed).toEqual(["roms"]);
  });

  it("is refused to a kid session and the AI service", async () => {
    const h = await twoChildren();
    for (const role of ["kid", "ai"])
      expect(await h.ask(role, "approvals.forget", { kind: "roms", id: ID })).toMatchObject({
        ok: false,
      });
    expect(await h.guard.approvals("roms", h.ids[0]!)).toEqual([ID]);
  });
});

describe("updating through the guard (session 21)", () => {
  const UPDATE = ["update.status", "update.install", "update.restart"] as const;

  it("is the adult session's alone", async () => {
    for (const type of UPDATE) expect(GUARD_ACCESS[type], type).toEqual(["adult"]);
    const h = await filled();
    for (const type of UPDATE)
      for (const role of ["kid", "ai"])
        expect(await h.ask(role, type), `${role} ${type}`).toEqual({
          ok: false,
          code: "forbidden",
          message: "Not allowed.",
        });
  });

  it("says a host without it can't update", async () => {
    const h = await helper();
    for (const type of UPDATE)
      expect(await h.ask("adult", type), type).toMatchObject({ ok: false, code: "unavailable" });
  });
});
