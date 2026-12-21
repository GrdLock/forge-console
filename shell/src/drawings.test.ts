/** The player's drawings in the shell (session 15, M8, plan test 13). */
import type { HeroData, RemoteMaker } from "@forge/ai-service/remote";
import { type Drawing, type LooksFile, sha256Hex } from "@forge/game-lib";
import { tinyBundle } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { MAX_DRAWINGS } from "./drawings.ts";
import { PALETTE, Pad } from "./pad.ts";
import type { DataOf, RequestOf, RequestType, Response } from "./protocol.ts";
import { createShell } from "./shell.ts";
import { data, fakeMaker } from "./testing.ts";

function drawing(colour = 1): Drawing {
  const pad = new Pad();
  pad.stroke(100, 100, 400, 400, 10, colour);
  return pad.drawing();
}

/** A shell whose AI service notes what it is sent. */
async function setup(opts: { stop?: string } = {}) {
  const platform = memoryPlatform(new Uint8Array(32).fill(7));
  const sent: { op: string; mode?: unknown; what?: unknown }[] = [];
  const base = fakeMaker();
  const bundle = await tinyBundle();
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const files = async (d: Drawing) => [await sha256Hex(png), await sha256Hex(d.runs)];
  const maker: RemoteMaker = {
    ...base,
    drawn: async (d) => ({ picture: png, hashes: await files(d) }),
    async drawing(mode, d) {
      sent.push({ op: "drawing", mode, what: d });
      return opts.stop ? { ok: false, message: opts.stop } : { ok: true, what: "a green dragon" };
    },
    async design(request, mode, o) {
      sent.push({ op: "design", mode, what: request });
      return base.design(request, mode, o);
    },
    async start(mode, job) {
      sent.push({ op: "start", mode, what: job.hero });
      return base.start(mode, job);
    },
    async hero(mode, ask) {
      sent.push({ op: "hero", mode, what: ask });
      const looks = ask.looks as LooksFile;
      const [id, old] = Object.entries(looks)[0]!;
      const img = { t: "image", img: "h", x: -0.5, y: -1, w: 1, h: 1 } as const;
      return {
        patch: {
          looks: { [id]: { ...old, parts: [{ shapes: [img] }] } },
          images: { h: { asset: "drawn-hero", scale: 1, smooth: true, repeat: false } },
          assets: { "drawn-hero": { kind: "image", data: png } },
        },
      };
    },
  };
  const shell = await createShell({
    platform,
    maker,
    buildWait: async () => undefined,
    pinIterations: 2,
  });
  const call = async <T extends RequestType>(type: T, fields?: Omit<RequestOf<T>, "type">) =>
    (await shell.handle({ type, ...fields })) as Response<DataOf<T>>;
  data(await call("pin.set", { pin: "1234" }));
  const kid = async () => void data(await call("mode.enterKid"));
  const adult = async () => void data(await call("mode.enterAdult", { pin: "1234" }));
  const save = async (d = drawing()) => data(await call("drawings.save", { drawing: d })).drawing;
  /** Makes a game and returns it. */
  const makeGame = async (hero?: { drawingId: string; how: "drawn" | "match" }) => {
    const plan = data(await call("make.design", { request: "a hopper", ...hero }));
    const r = await call("make.start", { designId: plan.designId, ...hero });
    if (!r.ok) return r;
    await shell.buildsIdle();
    return r;
  };
  const childId = async () => data(await call("child.current")).child.id;
  return { shell, platform, call, kid, adult, save, makeGame, sent, bundle, childId };
}

describe("a player's drawings", () => {
  it("are kept per mode, up to a book full, and hold nothing but the drawing", async () => {
    const t = await setup();
    const mine = await t.save();
    await t.kid();
    expect(data(await t.call("drawings.list")).drawings).toEqual([]);
    expect(await t.call("drawings.save", { id: mine.id, drawing: drawing() })).toMatchObject({
      code: "not-found",
    });
    const d = { ...drawing(2), name: "Sam", at: "home" };
    const theirs = await t.save(d as never);
    const raw = (await t.platform.stores.kid.get(`c/${await t.childId()}/drawing/${theirs.id}`))!;
    expect(raw).not.toContain("Sam");
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual(["at", "drawing", "id"]);
    for (let i = 1; i < MAX_DRAWINGS; i++) await t.save();
    expect(await t.call("drawings.save", { drawing: drawing() })).toMatchObject({
      code: "invalid",
    });
    expect(await t.call("drawings.save", { drawing: new Pad().drawing() })).toMatchObject({
      code: "invalid",
    });
    await t.adult();
    expect(data(await t.call("drawings.list")).drawings.map((x) => x.id)).toEqual([mine.id]);
    expect(PALETTE.length).toBe(12);
  });

  it("of a kid are sent nowhere until an adult turns it on", async () => {
    const t = await setup();
    await t.kid();
    const d = await t.save();
    expect(data(await t.call("state")).drawingsToAi).toBe(false);
    expect(await t.call("drawings.check", { id: d.id })).toMatchObject({ code: "forbidden" });
    expect(await t.makeGame({ drawingId: d.id, how: "match" })).toMatchObject({
      code: "forbidden",
      message: "Ask a grown-up to say yes to this drawing first.",
    });
    expect(await t.call("settings.set", { kidDrawingsToAi: true })).toMatchObject({
      code: "forbidden",
    });
    // the plan was asked for with the words alone
    expect(t.sent.map((s) => s.op)).toEqual(["design"]);
    expect(t.sent[0]!.what).toBe("a hopper");

    await t.adult();
    data(await t.call("settings.set", { kidDrawingsToAi: true }));
    await t.kid();
    expect(data(await t.call("drawings.check", { id: d.id })).drawing.state).toBe("ok");
    expect(await t.makeGame({ drawingId: d.id, how: "match" })).toMatchObject({ ok: true });
    expect(t.sent.at(-2)!.what).toContain("I drew the hero myself: a green dragon.");
    expect((t.sent.at(-1)!.what as HeroData).how).toBe("match");
  });

  it("that are stopped say kindly what to do, and the history says only that", async () => {
    const words = "Let's rub out the writing and try again.";
    const t = await setup({ stop: words });
    data(await t.call("settings.set", { kidDrawingsToAi: true }));
    await t.kid();
    const d = await t.save();
    expect(data(await t.call("drawings.check", { id: d.id })).drawing).toMatchObject({
      state: "stopped",
      message: words,
    });
    expect(await t.makeGame({ drawingId: d.id, how: "drawn" })).toMatchObject({
      ok: false,
      message: words,
    });
    // drawn on again, it gets another look
    const again = data(await t.call("drawings.save", { id: d.id, drawing: drawing(3) })).drawing;
    expect(again.state).toBe("new");
    await t.adult();
    const entries = data(await t.call("history.list")).entries.filter((e) => e.kind === "blocked");
    expect(entries).toEqual([
      { at: expect.any(Number) as number, kind: "blocked", text: "a drawing", ok: false },
    ]);
  });

  it("can be let in by an adult, one by one, for use just as drawn", async () => {
    const t = await setup();
    await t.kid();
    const d = await t.save();
    expect(await t.call("drawings.kids")).toMatchObject({ code: "forbidden" });
    expect(await t.call("drawings.allow", { id: d.id, allowed: true })).toMatchObject({
      code: "forbidden",
    });
    await t.adult();
    expect(data(await t.call("drawings.kids")).drawings).toMatchObject([
      { id: d.id, allowed: false },
    ]);
    data(await t.call("drawings.allow", { id: d.id, allowed: true }));
    await t.kid();
    expect(data(await t.call("drawings.list")).drawings[0]).toMatchObject({ allowed: true });
    expect(await t.makeGame({ drawingId: d.id, how: "match" })).toMatchObject({
      code: "forbidden",
    });
    expect(await t.makeGame({ drawingId: d.id, how: "drawn" })).toMatchObject({ ok: true });
    expect(t.sent.at(-1)!.what).toEqual({ drawing: drawing(), how: "drawn", byHand: true });
    // the AI was never shown it
    expect(t.sent.some((s) => s.op === "drawing")).toBe(false);
  });
});

describe("a drawing in a game that is already made", () => {
  it("is a new version of it that undo takes back", async () => {
    const t = await setup();
    const d = await t.save();
    await t.makeGame();
    const game = data(await t.call("games.list")).games[0]!;
    expect(game).toMatchObject({ canDrawHero: true, canUndo: false });
    const out = await t.call("game.hero", { id: game.id, drawingId: d.id, how: "drawn" });
    expect(data(out).game).toMatchObject({ versions: 2, canUndo: true });
    const play = data(await t.call("game.play", { id: game.id }));
    expect(Object.keys((play.package as { assets: object }).assets)).toEqual(["drawn-hero"]);
    // the game itself was not sent, only its looks
    const asked = t.sent.at(-1)!.what as Record<string, unknown>;
    expect(Object.keys(asked).sort()).toEqual(["design", "hero", "looks", "others"]);
    const back = data(await t.call("game.undo", { id: game.id })).game;
    expect(back.canUndo).toBe(false);
  });

  it("goes in a kid's game only with a stamp or an adult's yes, and never in another's", async () => {
    const t = await setup();
    await t.makeGame();
    const grown = data(await t.call("games.list")).games[0]!;
    data(await t.call("approvals.set", { kind: "games", id: grown.id, approved: true }));
    data(await t.call("settings.set", { kidDrawingsToAi: true }));
    await t.kid();
    const d = await t.save();
    await t.makeGame();
    const mine = data(await t.call("games.list")).games.find((g) => g.madeIn === "kid")!;
    const ask = (id: string) => t.call("game.hero", { id, drawingId: d.id, how: "drawn" });
    expect(await ask(grown.id)).toMatchObject({ code: "forbidden" });
    // this service sends no stamp, so the guard has never heard of the file
    expect(await ask(mine.id)).toMatchObject({ code: "forbidden" });
    await t.adult();
    data(await t.call("drawings.allow", { id: d.id, allowed: true }));
    expect(await t.call("game.hero", { id: mine.id, drawingId: d.id, how: "drawn" })).toMatchObject(
      {
        ok: false,
      },
    );
    await t.kid();
    expect(await ask(mine.id)).toMatchObject({ ok: true });
  });
});
