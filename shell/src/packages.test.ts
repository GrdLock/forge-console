import { tinyBundle } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { KID_ALLOWED } from "./shell.ts";
import { createLibrary, pictureFiles } from "./library.ts";
import { createLocalGuard, guardStoresOf } from "./guard/local.ts";
import { data, testShell } from "./testing.ts";

const minute = 60_000;

/** A shell with one built-in game package, a PIN, and the device in adult mode. */
async function setup() {
  const bundle = await tinyBundle();
  const t = await testShell({ builtinGames: [bundle] });
  data(await t.call("pin.set", { pin: "1234" }));
  return { ...t, bundle, id: "builtin-tiny" };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const kid = async (t: Setup) => data(await t.call("mode.enterKid"));
const adult = async (t: Setup) => data(await t.call("mode.enterAdult", { pin: "1234" }));
const approve = async (t: Setup, approved = true) =>
  data(await t.call("approvals.set", { kind: "games", id: t.id, approved }));
const list = async (t: Setup) => data(await t.call("games.list")).games;

/** Stores a package straight into a mode's store, as the AI service's build will in session 14. */
async function storePackage(t: Setup, madeIn: "adult" | "kid", bundle: unknown, id = "stored-pkg") {
  // a kid's games live under their child's own prefix in the kid store
  const at = madeIn === "kid" ? `c/${await t.childId()}/` : "";
  await t.platform.stores[madeIn].set(
    `${at}games/${id}`,
    JSON.stringify({
      id,
      title: "Stored",
      madeIn,
      createdAt: 1,
      updatedAt: 1,
      head: 0,
      versions: [{ kind: "package", bundle }],
    }),
  );
  return id;
}

describe("built-in games and kid mode", () => {
  it("titles a built-in and a stored package with the manifest's own title, not its id", async () => {
    const t = await setup();
    const tiny = (await list(t)).find((g: { id: string }) => g.id === t.id);
    expect(tiny?.title).toBe("Tiny");
    const lib = createLibrary(t.platform.stores, t.platform.clock);
    const made = await lib.createPackage("adult", t.bundle);
    expect(made.title).toBe("Tiny");
    expect(made.title).not.toBe("Game");
  });

  it("lists a built-in game for an adult, as a read-only package", async () => {
    const t = await setup();
    const g = (await list(t)).find((x) => x.id === t.id)!;
    expect(g).toMatchObject({ kind: "package", builtin: true, madeIn: "adult", canRefine: false });
    expect(g.canUndo).toBe(false);
  });

  it("hides an unapproved built-in in kid mode, in the list and in game.play (test 43)", async () => {
    const t = await setup();
    await kid(t);
    expect((await list(t)).map((g) => g.id)).not.toContain(t.id);
    expect(await t.call("game.play", { id: t.id })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("plays once approved and hides again when un-approved (test 44)", async () => {
    const t = await setup();
    await approve(t);
    await kid(t);
    const play = data(await t.call("game.play", { id: t.id }));
    expect(play).toMatchObject({ kind: "package", recipe: null });
    expect(play.package).toMatchObject({ format: "forge-bundle/1" });
    data(await t.call("play.stop", { playId: play.playId }));
    await adult(t);
    await approve(t, false);
    await kid(t);
    expect(await t.call("game.play", { id: t.id })).toMatchObject({ code: "not-found" });
  });

  it("re-checks the approval and the package at launch (test 49)", async () => {
    const t = await setup();
    await approve(t);
    await kid(t);
    expect((await t.call("game.play", { id: t.id })).ok).toBe(true);
    await adult(t);
    await approve(t, false);
    await kid(t);
    expect((await t.call("game.play", { id: t.id })).ok).toBe(false);
  });

  it("can't be refined, undone or deleted by anyone (test 47)", async () => {
    const t = await setup();
    for (const [type, fields] of [
      ["game.refine", { id: t.id, request: "make it faster" }],
      ["game.undo", { id: t.id }],
      ["game.delete", { id: t.id }],
    ] as const) {
      expect(await t.call(type, fields as never), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    }
    await approve(t);
    await kid(t);
    for (const type of ["game.refine", "game.undo", "game.delete"] as const) {
      expect(await t.call(type, { id: t.id, request: "x" } as never), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    }
  });
});

describe("stored packages", () => {
  it("shows a kid-made package to the kid, and an adult one only once approved (test 42)", async () => {
    const t = await setup();
    const b = t.bundle;
    const kidId = await storePackage(t, "kid", b, "kid-pkg");
    const adultId = await storePackage(t, "adult", b, "adult-pkg");
    await kid(t);
    let ids = (await list(t)).map((g) => g.id);
    expect(ids).toContain(kidId);
    expect(ids).not.toContain(adultId);
    await adult(t);
    data(await t.call("approvals.set", { kind: "games", id: adultId, approved: true }));
    await kid(t);
    ids = (await list(t)).map((g) => g.id);
    expect(ids).toContain(adultId);
  });

  it("leaves out a package that fails the check, in both modes (test 45)", async () => {
    const t = await setup();
    const bad = { ...t.bundle, code: `${t.bundle.code}\n// changed` };
    const badId = await storePackage(t, "adult", bad, "bad-adult");
    const badKid = await storePackage(t, "kid", bad, "bad-kid");
    const goodKid = await storePackage(t, "kid", t.bundle, "good-kid");
    expect((await list(t)).map((g) => g.id)).not.toContain(badId);
    await kid(t);
    const ids = (await list(t)).map((g) => g.id);
    expect(ids).not.toContain(badKid);
    expect(ids).toContain(goodKid);
    expect(await t.call("game.play", { id: badKid })).toMatchObject({ ok: false });
  });

  it("also leaves out a built-in that fails the check", async () => {
    const bundle = await tinyBundle();
    const bad = { ...bundle, code: `${bundle.code}\n// changed` };
    const t = await testShell({ builtinGames: [bad] });
    expect(data(await t.call("games.list")).games.length).toBe(0);
  });

  it("takes madeIn from the store, never from the bundle (test 17 at the shell)", async () => {
    const t = await setup();
    const lying = { ...t.bundle, manifest: { ...t.bundle.manifest, madeIn: "kid" as const } };
    const id = await storePackage(t, "adult", lying, "liar");
    await kid(t);
    expect((await list(t)).map((g) => g.id)).not.toContain(id);
  });

  it("is never stored by a kid-mode request (test 46)", async () => {
    const t = await setup();
    await kid(t);
    const before = [...t.platform.stores.kid.data.keys()].filter((k) => k.includes("games/"));
    for (const type of KID_ALLOWED) {
      await t.shell.handle({
        type,
        id: t.id,
        bundle: t.bundle,
        package: t.bundle,
        request: "x",
        planId: "x",
      });
    }
    const after = [...t.platform.stores.kid.data.keys()].filter((k) => k.includes("games/"));
    expect(after).toEqual(before);
  });
});

/** A 1x1 PNG, and the tiny game with it as a picture one of its looks shows (session 13d). */
const DOT_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
async function pictureBundle() {
  const plain = await tinyBundle();
  return tinyBundle({
    manifest: {
      ...(plain.manifest as unknown as Record<string, unknown>),
      data: { "data/looks.json": { schema: "looks" }, "data/images.json": { schema: "images" } },
      assets: { dot: { kind: "image" } },
    },
    data: {
      "data/looks.json": {
        dot: {
          size: [0.5, 1],
          parts: [{ shapes: [{ t: "image", img: "dot", x: -0.5, y: -1, w: 1, h: 1 }] }],
        },
      },
      "data/images.json": { dot: { asset: "dot" } },
    },
    assets: { dot: DOT_PNG },
  });
}

describe("pictures in kid-made games (session 13d)", () => {
  it("lists games from a small entry, without opening them, and checks in full to play", async () => {
    const t = await setup();
    const lib = createLibrary(t.platform.stores, t.platform.clock);
    const game = await lib.createPackage("adult", t.bundle);
    const store = t.platform.stores.adult;
    const reads: string[] = [];
    const watched = {
      ...store,
      get: (k: string) => (reads.push(k), store.get(k)),
    };
    const listing = createLibrary({ ...t.platform.stores, adult: watched }, t.platform.clock);
    expect((await listing.all()).map((g) => g.id)).toEqual([game.id]);
    expect(reads).toEqual([`gameinfo/${game.id}`]);

    // the game changes behind the entry's back: the entry no longer counts, and it won't play
    const raw = JSON.parse((await store.get(`games/${game.id}`))!) as {
      versions: { bundle: { code: string } }[];
    };
    raw.versions[0]!.bundle.code += "\n// changed";
    await store.set(`games/${game.id}`, JSON.stringify(raw));
    expect(await listing.all()).toEqual([]);
    expect(await listing.get(game.id)).toBeUndefined();

    // an entry can't speak for another game or another mode, and goes with its game
    const other = await lib.createPackage("adult", t.bundle);
    const entry = (await store.get(`gameinfo/${other.id}`))!;
    await t.platform.stores.kid.set("games/fake-game", "{}");
    await t.platform.stores.kid.set("gameinfo/fake-game", entry);
    expect((await lib.all()).map((g) => g.id)).toEqual([other.id]);
    await lib.remove(other.id);
    expect(await store.get(`gameinfo/${other.id}`)).toBeUndefined();
  });

  it("knows a game that carries pictures", async () => {
    expect(pictureFiles(await tinyBundle())).toEqual([]);
    expect(pictureFiles(await pictureBundle())).toHaveLength(1);
  });

  it("never stores a kid-made game with pictures, but stores an adult-made one", async () => {
    const t = await setup();
    const lib = createLibrary(t.platform.stores, t.platform.clock);
    const pic = await pictureBundle();
    await expect(lib.createPackage("kid", pic)).rejects.toThrow(/art check/);
    await expect(lib.createPackage("kid", await tinyBundle())).resolves.toMatchObject({
      madeIn: "kid",
    });
    await expect(lib.createPackage("adult", pic)).resolves.toMatchObject({ madeIn: "adult" });
  });

  it("a kid-made game may carry only files the guard says were checked (session 15)", async () => {
    const t = await setup();
    const pic = await pictureBundle();
    const files = pictureFiles(pic);
    const guard = await createLocalGuard({
      stores: guardStoresOf(t.platform),
      clock: t.platform.clock,
      secret: () => t.platform.secret(),
    });
    const lib = createLibrary(t.platform.stores, t.platform.clock, [], (a) => guard.art.covers(a));
    // a bundle that says it was checked says nothing
    await expect(
      lib.createPackage("kid", { ...pic, stamp: { checkVersion: 1, assets: files } }),
    ).rejects.toThrow();
    await guard.art.stamp({ checkVersion: 1, assets: ["f".repeat(64)] });
    await expect(lib.createPackage("kid", pic)).rejects.toThrow(/art check/);
    await guard.art.stamp({ checkVersion: 1, assets: files });
    const game = await lib.createPackage("kid", pic);
    expect((await lib.get(game.id))?.kind).toBe("package");
    // asked again every time: a stamp that is gone takes the game with it, and an error is a no
    await t.platform.stores.adult.delete("art/stamps");
    expect(await lib.get(game.id)).toBeUndefined();
    const broken = createLibrary(t.platform.stores, t.platform.clock, [], () =>
      Promise.reject(new Error("no guard")),
    );
    expect(await broken.get(game.id)).toBeUndefined();
  });

  it("leaves out a stored kid-made game with pictures; an adult one shows once approved", async () => {
    const t = await setup();
    const pic = await pictureBundle();
    const kidId = await storePackage(t, "kid", pic, "kid-pic");
    const adultId = await storePackage(t, "adult", pic, "adult-pic");
    expect((await list(t)).map((g) => g.id)).toContain(adultId);
    await kid(t);
    let ids = (await list(t)).map((g) => g.id);
    expect(ids).not.toContain(kidId);
    expect(ids).not.toContain(adultId);
    expect(await t.call("game.play", { id: kidId })).toMatchObject({ ok: false });
    await adult(t);
    data(await t.call("approvals.set", { kind: "games", id: adultId, approved: true }));
    await kid(t);
    ids = (await list(t)).map((g) => g.id);
    expect(ids).toContain(adultId);
    expect(ids).not.toContain(kidId);
  });
});

describe("package saves", () => {
  async function playing(mode: "adult" | "kid") {
    const t = await setup();
    if (mode === "kid") {
      await approve(t);
      await kid(t);
    }
    const play = data(await t.call("game.play", { id: t.id }));
    return { t, play };
  }
  const key = "saves/builtin-tiny";

  it("keeps a valid save and hands it back on the next play", async () => {
    const { t, play } = await playing("adult");
    expect(await t.shell.saveGame(play.playId, { v: 1, lv: { "1-1": 11 }, own: ["a"] })).toBe(true);
    data(await t.call("play.stop", { playId: play.playId }));
    const again = data(await t.call("game.play", { id: t.id }));
    expect(again.saved).toEqual({ v: 1, lv: { "1-1": 11 }, own: ["a"] });
  });

  it("starts fresh from damaged JSON (test 37)", async () => {
    const { t, play } = await playing("adult");
    data(await t.call("play.stop", { playId: play.playId }));
    await t.platform.stores.adult.set(key, "{not json");
    expect(data(await t.call("game.play", { id: t.id })).saved).toBeNull();
  });

  it("refuses over 4 KB when saving and starts fresh when loading (test 38)", async () => {
    const { t, play } = await playing("adult");
    const big = {
      own: Array.from({ length: 200 }, () => "abcdefghijklmnopqrstuvwxyzabcdefghijklm"),
    };
    expect(await t.shell.saveGame(play.playId, big)).toBe(false);
    data(await t.call("play.stop", { playId: play.playId }));
    await t.platform.stores.adult.set(key, JSON.stringify(big));
    expect(data(await t.call("game.play", { id: t.id })).saved).toBeNull();
  });

  it("refuses wrong value types (test 39)", async () => {
    const { t, play } = await playing("adult");
    for (const bad of [
      { a: "Hello there" },
      { a: null },
      { a: Number.NaN },
      { a: { b: { c: { d: 1 } } } },
      [1, 2],
      "x",
    ]) {
      expect(await t.shell.saveGame(play.playId, bad), JSON.stringify(bad)).toBe(false);
    }
    data(await t.call("play.stop", { playId: play.playId }));
    await t.platform.stores.adult.set(key, JSON.stringify({ a: "Hello there" }));
    expect(data(await t.call("game.play", { id: t.id })).saved).toBeNull();
  });

  it("keeps kid and adult saves of the same game apart (test 40)", async () => {
    const t = await setup();
    const a = data(await t.call("game.play", { id: t.id }));
    expect(await t.shell.saveGame(a.playId, { who: "adult" })).toBe(true);
    data(await t.call("play.stop", { playId: a.playId }));
    await approve(t);
    await kid(t);
    const k = data(await t.call("game.play", { id: t.id }));
    expect(k.saved).toBeNull();
    expect(await t.shell.saveGame(k.playId, { who: "kid" })).toBe(true);
    data(await t.call("play.stop", { playId: k.playId }));
    expect(JSON.parse((await t.platform.stores.adult.get(key))!)).toEqual({ who: "adult" });
    expect(JSON.parse((await t.platform.stores.kid.get(`c/${await t.childId()}/${key}`))!)).toEqual(
      { who: "kid" },
    );
  });

  it("is refused for a stale or unknown play id", async () => {
    const { t } = await playing("adult");
    expect(await t.shell.saveGame("nope", { a: 1 })).toBe(false);
  });
});

describe("time limit and package play (test 48)", () => {
  it("counts package play and stops it at the limit", async () => {
    const t = await setup();
    await approve(t);
    await t.setLimit(2);
    await kid(t);
    const { playId } = data(await t.call("game.play", { id: t.id }));
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId })).allowed).toBe(true);
    t.platform.clock.advance(minute);
    expect(data(await t.call("play.check", { playId })).allowed).toBe(false);
    expect(await t.call("game.play", { id: t.id })).toMatchObject({ code: "time-limit" });
  });
});
