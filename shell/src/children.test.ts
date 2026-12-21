/**
 * Children (session 18): the guard's per-child records, the migration of the single pre-18 kid,
 * who may ask for what, and the levels that gate games. Kid mode's rule 3: every change that
 * touches profiles, levels or approvals is tested here.
 */
import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { AXES, HARD_MAX, PRESETS, STRICT, presetOf } from "./content.ts";
import type { ChildProfile, Mode } from "./protocol.ts";
import { createLocalGuard, guardStoresOf } from "./guard/local.ts";
import { GUARD_ACCESS, createGuardServer } from "./guard/server.ts";

const PIN = "4321";
const fresh = () => memoryPlatform(new Uint8Array(32).fill(3));

async function helper(platform: MemoryPlatform = fresh()) {
  const guard = await createLocalGuard({
    stores: guardStoresOf(platform),
    clock: platform.clock,
    secret: () => platform.secret(),
    pinIterations: 2,
  });
  const switches: Mode[] = [];
  const server = createGuardServer(guard, {
    adultGames: platform.stores.adult,
    switchTo: (m) => void switches.push(m),
  });
  const ask = (role: unknown, type: string, fields: Record<string, unknown> = {}) =>
    server(role, { type, ...fields });
  return { platform, guard, ask, switches };
}

const input = (name: string, preset: Parameters<typeof presetOf>[0] = "strict", extra = {}) => ({
  name,
  colour: "blue",
  preset,
  levels: presetOf(preset).levels,
  dailyMinutes: 60,
  ...extra,
});

const game = (declared: unknown) =>
  JSON.stringify({
    head: 0,
    versions: [{ kind: "package", bundle: { manifest: { content: declared } } }],
  });
const FULL = (o: Record<string, number> = {}) => ({
  scary: 0,
  violence: 0,
  jumpScares: 0,
  cartoonViolence: 0,
  realisticViolence: 0,
  blood: 0,
  darkThemes: 0,
  language: 0,
  ...o,
});

describe("migrating the single kid (session 18)", () => {
  async function preEighteen() {
    const platform = fresh();
    const a = platform.stores.adult;
    await a.set("pin", "x"); // not read here
    await a.set("settings", JSON.stringify({ kidDailyMinutes: 45, sharing: "off" }));
    await a.set("approved/games", JSON.stringify(["g1", "g2"]));
    await a.set("approved/roms", JSON.stringify(["nes/A.nes"]));
    await a.set(
      "history",
      JSON.stringify([{ at: 5, kind: "request", text: "a cat game", ok: true }]),
    );
    const day = platform.clock.localDate();
    await platform.stores.kid.set("usage", JSON.stringify({ date: day, ms: 120_000 }));
    return platform;
  }

  it("turns the kid into child 1 on Strict with their lists, history, usage and limit", async () => {
    const h = await helper(await preEighteen());
    const kids = await h.guard.children.list();
    expect(kids).toHaveLength(1);
    expect(kids[0]).toMatchObject({
      name: "Player 1",
      preset: "strict",
      levels: STRICT,
      dailyMinutes: 45,
      hasPlayerPin: false,
    });
    const id = kids[0]!.id;
    expect(await h.guard.approvals("games")).toEqual(["g1", "g2"]);
    expect(await h.guard.approvals("roms", id)).toEqual(["nes/A.nes"]);
    expect((await h.guard.history(id)).map((e) => e.text)).toEqual(["a cat game"]);
    expect(await h.guard.time.status()).toMatchObject({ limitMinutes: 45, usedMinutes: 2 });
    expect((await h.guard.children.current()).ownsLegacy).toBe(true);
  });

  it("keeps the old records where they were, unread, as the backup", async () => {
    const platform = await preEighteen();
    await helper(platform);
    expect(await platform.stores.adult.get("approved/games")).toBe('["g1","g2"]');
    expect(await platform.stores.adult.get("history")).toContain("a cat game");
    expect(await platform.stores.kid.get("usage")).toContain("120000");
    // and nothing reads them: a change to a child leaves them alone
    const h = await helper(platform);
    await h.guard.setApproval("games", "g1", false);
    expect(await platform.stores.adult.get("approved/games")).toBe('["g1","g2"]');
  });

  it("runs once: a second start adds no child and changes nothing", async () => {
    const platform = await preEighteen();
    const first = await (await helper(platform)).guard.children.list();
    const again = await (await helper(platform)).guard.children.list();
    expect(again.map((c) => c.id)).toEqual(first.map((c) => c.id));
  });

  it("starts a brand new device with one child on Strict", async () => {
    const h = await helper();
    const kids = await h.guard.children.list();
    expect(kids).toHaveLength(1);
    expect(kids[0]?.levels).toEqual(STRICT);
    expect(kids[0]?.dailyMinutes).toBe(60);
  });
});

describe("children", () => {
  it("falls back to the strict guest, with nothing approved, when the records are damaged", async () => {
    const platform = fresh();
    const h = await helper(platform);
    await h.guard.setApproval("games", "g1", true);
    platform.stores.adult.data.set("children", "{{not json");
    const g = await createLocalGuard({
      stores: guardStoresOf(platform),
      clock: platform.clock,
      secret: () => platform.secret(),
      pinIterations: 2,
    });
    const cur = await g.children.current();
    expect(cur).toMatchObject({ id: "guest", levels: STRICT });
    expect(await g.approvals("games")).toEqual([]);
    expect(await g.children.list()).toEqual([]);
    await expect(g.setApproval("games", "g1", true)).rejects.toMatchObject({ code: "not-found" });
  });

  it("reads stored levels above the hard limits as the hard limits", async () => {
    const platform = fresh();
    const h = await helper(platform);
    const id = (await h.guard.children.list())[0]!.id;
    const stored = JSON.parse((await platform.stores.adult.get("children"))!) as {
      children: { levels: Record<string, number> }[];
    };
    for (const a of AXES) stored.children[0]!.levels[a] = 3;
    await platform.stores.adult.set("children", JSON.stringify(stored));
    const cur = await h.guard.children.current();
    expect(cur.id).toBe(id);
    for (const a of AXES) expect(cur.levels[a]).toBe(HARD_MAX[a]);
    expect(cur.levels.blood).toBe(0);
  });

  it("refuses levels above the hard limits, bad names, colours and minutes, and a seventh child", async () => {
    const h = await helper();
    for (const a of AXES) {
      const levels = { ...STRICT, [a]: HARD_MAX[a] + 1 };
      expect(
        await h.ask("adult", "children.save", { child: input("X", "custom", { levels }) }),
        a,
      ).toMatchObject({ ok: false, code: "invalid" });
    }
    for (const bad of [
      { name: "" },
      { name: "x".repeat(25) },
      { colour: "plaid" },
      { dailyMinutes: 2000 },
      { dailyMinutes: 1.5 },
      { levels: { ...STRICT, scary: "2" } },
      { levels: null },
    ])
      expect(
        await h.ask("adult", "children.save", { child: input("Ok", "strict", bad) }),
      ).toMatchObject({
        ok: false,
        code: "invalid",
      });
    for (let i = 0; i < 5; i++)
      expect((await h.ask("adult", "children.save", { child: input(`K${i}`) })).ok).toBe(true);
    expect(await h.ask("adult", "children.save", { child: input("One too many") })).toMatchObject({
      ok: false,
    });
  });

  it("keeps each child's approvals, history and time apart", async () => {
    const h = await helper();
    await h.ask("adult", "children.save", { child: input("Sam", "age10") });
    const [mia, sam] = await h.guard.children.list();
    await h.guard.setApproval("games", "g1", true, mia!.id);
    await h.guard.setApproval("games", "g2", true, sam!.id);
    expect(await h.guard.approvals("games", mia!.id)).toEqual(["g1"]);
    expect(await h.guard.approvals("games", sam!.id)).toEqual(["g2"]);
    await h.guard.setPin("1234");
    await h.guard.enterKid(sam!.id);
    expect(await h.guard.approvals("games")).toEqual(["g2"]);
    await h.guard.addHistory({ kind: "request", text: "sam's game", ok: true });
    expect((await h.guard.history(mia!.id)).length).toBe(0);
    expect((await h.guard.history(sam!.id)).map((e) => e.text)).toEqual(["sam's game"]);
    await h.guard.time.tick();
    h.platform.clock.advance(60_000);
    await h.guard.time.tick();
    expect((await h.guard.time.status()).usedMinutes).toBe(1);
    await h.guard.enterAdult("1234");
    await h.guard.enterKid(mia!.id);
    expect((await h.guard.time.status()).usedMinutes).toBe(0);
  });

  it("hands the device to one child, never to an unknown one", async () => {
    const h = await helper();
    await h.guard.setPin("1234");
    await h.ask("adult", "children.save", { child: input("Sam") });
    const sam = (await h.guard.children.list())[1]!;
    expect((await h.ask("adult", "mode.enterKid", { childId: sam.id })).ok).toBe(true);
    expect((await h.guard.children.current()).id).toBe(sam.id);
    await h.guard.enterAdult("1234");
    expect(await h.ask("adult", "mode.enterKid", { childId: "cnobody1" })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(await h.ask("adult", "mode.enterKid", { childId: "../x" })).toMatchObject({
      ok: false,
    });
  });

  it("removes a child with their records, and keeps at least one", async () => {
    const h = await helper();
    await h.ask("adult", "children.save", { child: input("Sam") });
    const [mia, sam] = await h.guard.children.list();
    await h.guard.setApproval("games", "g2", true, sam!.id);
    expect((await h.ask("adult", "children.remove", { id: sam!.id })).ok).toBe(true);
    expect(await h.guard.approvals("games", sam!.id)).toEqual([]);
    expect(await h.ask("adult", "children.remove", { id: mia!.id })).toMatchObject({ ok: false });
  });
});

describe("who is playing: the player PIN", () => {
  async function two() {
    const h = await helper();
    await h.guard.setPin(PIN);
    await h.ask("adult", "children.save", { child: input("Sam", "age13") });
    const [mia, sam] = (await h.guard.children.list()) as [ChildProfile, ChildProfile];
    await h.guard.enterKid(mia.id);
    return { ...h, mia, sam };
  }

  it("can't be changed from kid mode without the other child's own PIN, and by default not at all", async () => {
    const h = await two();
    expect((await h.guard.children.pick()).find((c) => c.id === h.sam.id)).toMatchObject({
      canPick: false,
    });
    expect(await h.ask("kid", "children.switch", { id: h.sam.id, pin: "1111" })).toMatchObject({
      ok: false,
      code: "pin",
    });
    expect((await h.guard.children.current()).id).toBe(h.mia.id);
  });

  it("switches with the right player PIN, locks after wrong tries, and never opens adult mode", async () => {
    const h = await two();
    // the adult sets Sam's PIN in adult mode
    await h.guard.enterAdult(PIN);
    expect((await h.ask("adult", "children.setPin", { id: h.sam.id, pin: "2468" })).ok).toBe(true);
    await h.guard.enterKid(h.mia.id);
    for (let i = 0; i < 4; i++)
      expect(await h.ask("kid", "children.switch", { id: h.sam.id, pin: "0000" })).toMatchObject({
        message: "Wrong PIN.",
      });
    const locked = await h.ask("kid", "children.switch", { id: h.sam.id, pin: "0000" });
    expect(locked).toMatchObject({ ok: false, code: "pin" });
    // locked: even the right PIN waits, and Mia is still the active child
    expect(await h.ask("kid", "children.switch", { id: h.sam.id, pin: "2468" })).toMatchObject({
      ok: false,
    });
    h.platform.clock.advance(6 * 60_000);
    expect(await h.ask("kid", "children.switch", { id: h.sam.id, pin: "2468" })).toMatchObject({
      ok: true,
    });
    expect((await h.guard.children.current()).id).toBe(h.sam.id);
    // the player PIN does not leave kid mode
    expect(await h.ask("kid", "mode.enterAdult", { pin: "2468" })).toMatchObject({ code: "pin" });
    expect(h.guard.mode()).toBe("kid");
    expect((await h.ask("kid", "mode.enterAdult", { pin: PIN })).ok).toBe(true);
  });

  it("makes the lock longer each time, up to an hour", async () => {
    const h = await two();
    await h.guard.enterAdult(PIN);
    await h.guard.children.setPin(h.sam.id, "2468");
    await h.guard.enterKid(h.mia.id);
    const waits: number[] = [];
    for (let round = 0; round < 6; round++) {
      let last = { message: "" };
      for (let i = 0; i < 5; i++)
        last = (await h.ask("kid", "children.switch", { id: h.sam.id, pin: "0000" })) as {
          message: string;
        };
      waits.push(Number(/in (\d+) seconds/.exec(last.message)?.[1]));
      h.platform.clock.advance(61 * 60_000);
    }
    expect(waits).toEqual([300, 600, 1200, 2400, 3600, 3600]);
  });

  it("is only the kid session's to use, and a switch to the same child changes nothing", async () => {
    const h = await two();
    expect(GUARD_ACCESS["children.switch"]).toEqual(["kid"]);
    expect(await h.ask("adult", "children.switch", { id: h.sam.id, pin: "2468" })).toMatchObject({
      code: "forbidden",
    });
    expect((await h.ask("kid", "children.switch", { id: h.mia.id, pin: "0000" })).ok).toBe(true);
  });
});

describe("what each caller may ask about children", () => {
  async function ready() {
    const h = await helper();
    await h.guard.setPin(PIN);
    await h.ask("adult", "children.save", { child: input("Sam", "age10") });
    await h.guard.enterKid((await h.guard.children.list())[0]!.id);
    return h;
  }

  it("gives a kid session the picker (names and colours) and nothing of the levels or PINs", async () => {
    const h = await ready();
    const r = (await h.ask("kid", "children.pick")) as { data: { children: object[] } };
    for (const c of r.data.children)
      expect(Object.keys(c).sort()).toEqual(["canPick", "colour", "current", "id", "name"]);
    for (const t of ["children.list", "children.save", "children.remove", "children.setPin"])
      expect(
        await h.ask("kid", t, { id: "cabc123", child: input("x"), pin: null }),
        t,
      ).toMatchObject({ ok: false, code: "forbidden" });
    expect(await h.ask("kid", "mode.enterKid", { childId: "cabc123" })).toMatchObject({
      code: "forbidden",
    });
  });

  it("lets a kid session see only the active child's own levels, and name no child in a list request", async () => {
    const h = await ready();
    const sam = (await h.guard.children.list())[1]!;
    expect(await h.ask("kid", "approvals.get", { kind: "games", childId: sam.id })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(await h.ask("kid", "history.list", { childId: sam.id })).toMatchObject({
      code: "forbidden",
    });
    expect(
      await h.ask("kid", "approvals.set", {
        kind: "games",
        id: "g",
        approved: true,
        childId: sam.id,
      }),
    ).toMatchObject({ code: "forbidden" });
    const cur = (await h.ask("kid", "children.current")) as { data: { child: { levels: object } } };
    expect(cur.data.child.levels).toEqual(STRICT);
  });

  it("gives the AI service only the active child's levels and an age band, never a name", async () => {
    const h = await ready();
    for (const role of ["kid", "adult"])
      expect(await h.ask(role, "ai.access")).toMatchObject({ code: "forbidden" });
    const r = (await h.ask("ai", "ai.access")) as { data: { kidLevels: object } };
    expect(r.data.kidLevels).toEqual({ levels: STRICT, band: "about 4 to 6" });
    expect(JSON.stringify(r.data.kidLevels)).not.toContain("Player 1");
    await h.guard.enterAdult(PIN);
    await h.guard.enterKid((await h.guard.children.list())[1]!.id);
    expect((await h.ask("ai", "ai.access")) as object).toMatchObject({
      data: { kidLevels: { levels: presetOf("age10").levels, band: "about 10 to 12" } },
    });
  });

  it("decides every new request for every caller", () => {
    for (const t of Object.keys(GUARD_ACCESS))
      if (/^children\./.test(t))
        expect(GUARD_ACCESS[t as keyof typeof GUARD_ACCESS].length).toBeGreaterThan(0);
  });
});

describe("the levels gate the games the guard hands a kid session", () => {
  async function withGames() {
    const h = await helper();
    await h.guard.setPin(PIN);
    await h.platform.stores.adult.set("games/calm", game(FULL()));
    await h.platform.stores.adult.set("games/spooky", game(FULL({ scary: 2, darkThemes: 2 })));
    await h.platform.stores.adult.set("games/gory", game(FULL({ blood: 1 })));
    await h.platform.stores.adult.set("games/unrated", game({ scary: 0, violence: 0 }));
    await h.platform.stores.adult.set("games/broken", "{{");
    await h.platform.stores.adult.set(
      "games/gentle",
      game(
        FULL({
          scary: 3,
          jumpScares: 2,
          darkThemes: 2,
          gentle: { scary: 2, jumpScares: 0 },
        } as never),
      ),
    );
    for (const id of ["calm", "spooky", "gory", "unrated", "broken", "gentle"])
      await h.guard.setApproval("games", id, true);
    return h;
  }
  const idsFor = async (h: Awaited<ReturnType<typeof withGames>>) =>
    ((await h.ask("kid", "games.approved")) as { data: { ids: string[] } }).data.ids;

  it("hands a Strict child only what fits, and not blood, unrated or damaged games", async () => {
    const h = await withGames();
    await h.guard.enterKid();
    expect(await idsFor(h)).toEqual(["calm"]);
    for (const id of ["spooky", "gory", "unrated", "broken", "gentle"])
      expect(await h.ask("kid", "game.approved", { id })).toEqual({
        ok: true,
        data: { game: null },
      });
  });

  it("opens more for an older child, never what is past the hard limits", async () => {
    const h = await withGames();
    await h.ask("adult", "children.save", {
      child: { ...(await h.guard.children.list())[0]!, ...input("Mia", "age10") },
    });
    await h.guard.enterKid();
    expect((await idsFor(h)).sort()).toEqual(["calm", "gentle", "spooky"]);
    expect(await h.ask("kid", "game.approved", { id: "gory" })).toMatchObject({
      data: { game: null },
    });
  });

  it("also needs the game to be approved for this child", async () => {
    const h = await withGames();
    await h.ask("adult", "children.save", { child: input("Sam", "age13") });
    const sam = (await h.guard.children.list())[1]!;
    await h.guard.enterKid(sam.id);
    expect(await idsFor(h)).toEqual([]); // Sam has no approvals, however high their levels
    await h.guard.enterAdult(PIN);
    await h.guard.setApproval("games", "spooky", true, sam.id);
    await h.guard.enterKid(sam.id);
    expect(await idsFor(h)).toEqual(["spooky"]);
  });
});

describe("presets", () => {
  it("fill the levels and stay inside the hard limits when saved", async () => {
    const h = await helper();
    for (const p of PRESETS) {
      const r = await h.ask("adult", "children.save", {
        child: input(`P ${p.id}`.slice(0, 20), p.id),
      });
      expect(r.ok, p.id).toBe(true);
      if (!r.ok) continue;
      for (const c of (r.data as { children: ChildProfile[] }).children)
        for (const a of AXES) expect(c.levels[a]).toBeLessThanOrEqual(HARD_MAX[a]);
      await h.guard.children.remove((r.data as { children: ChildProfile[] }).children.at(-1)!.id);
    }
  });
});
