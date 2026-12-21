/**
 * Children in the shell (session 18): each child's games, lists and saves stay apart, a lowered
 * level hides a game at once, a hand-over ends the play, and the AI service hears levels and an
 * age band but never a name or an id.
 */
import { tinyBundle, tinyFolder } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { createShell } from "./shell.ts";
import { data, fakeAi, fakeMaker, testShell } from "./testing.ts";
import { presetOf } from "./content.ts";

const input = (name: string, preset: "strict" | "age7" | "age10" | "age13") => ({
  name,
  colour: "blue" as const,
  preset,
  levels: presetOf(preset).levels,
  dailyMinutes: 60,
});

async function twoChildren() {
  const t = await testShell();
  data(await t.call("pin.set", { pin: "1234" }));
  const a = await t.childId();
  const added = data(await t.call("children.save", { child: input("Theo", "strict") }));
  const b = added.children.find((c) => c.name === "Theo")!.id;
  return { ...t, a, b };
}

describe("each child's own library", () => {
  it("keeps a kid-made game, its approvals and its saves with the child who made it", async () => {
    const t = await twoChildren();
    data(await t.call("mode.enterKid", { childId: t.a }));
    const plan = data(await t.call("make.plan", { request: "a dog game" }));
    const game = data(await t.call("make.build", { planId: plan.planId })).game;
    expect(data(await t.call("games.list")).games.map((g) => g.id)).toEqual([game.id]);

    data(await t.call("mode.enterAdult", { pin: "1234" }));
    data(await t.call("mode.enterKid", { childId: t.b }));
    expect(data(await t.call("games.list")).games).toEqual([]);
    expect(await t.call("game.play", { id: game.id })).toMatchObject({ ok: false });

    // an adult looking at one child's lists never changes the other's
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    data(
      await t.call("approvals.set", {
        kind: "apps",
        id: "com.a.app",
        approved: true,
        childId: t.a,
      }),
    );
    expect(data(await t.call("approvals.get", { kind: "apps", childId: t.a })).ids).toEqual([
      "com.a.app",
    ]);
    expect(data(await t.call("approvals.get", { kind: "apps", childId: t.b })).ids).toEqual([]);
  });

  it("moves the old single kid's games to the first child once, and keeps the originals", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(5));
    const t0 = await testShell({ platform });
    data(await t0.call("pin.set", { pin: "1234" }));
    data(await t0.call("mode.enterKid"));
    const plan = data(await t0.call("make.plan", { request: "a cat game" }));
    const game = data(await t0.call("make.build", { planId: plan.planId })).game;
    const kidKeys = [...platform.stores.kid.data.keys()].filter((k) => k.endsWith(game.id));
    expect(kidKeys.some((k) => k.startsWith("c/"))).toBe(true);

    // a pre-18 device: the game sits under the plain key, as the old code wrote it
    const old = memoryPlatform(new Uint8Array(32).fill(5));
    const oldKey = `games/${game.id}`;
    const scoped = kidKeys.find((k) => k.includes("/games/"))!;
    old.stores.kid.data.set(oldKey, platform.stores.kid.data.get(scoped)!);
    old.stores.adult.data.set("pin", platform.stores.adult.data.get("pin")!);
    const t = await testShell({ platform: old }); // a device with a PIN restarts in kid mode
    expect(data(await t.call("games.list")).games.map((g) => g.id)).toEqual([game.id]);
    expect(old.stores.kid.data.has(oldKey)).toBe(true);
    // a second child starts with nothing
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    const second = data(
      await t.call("children.save", { child: input("Theo", "strict") }),
    ).children.find((c) => c.name === "Theo")!.id;
    data(await t.call("mode.enterKid", { childId: second }));
    expect(data(await t.call("games.list")).games).toEqual([]);
  });
});

describe("levels, live", () => {
  it("lowering a level hides an approved game from the child at once", async () => {
    const base = tinyFolder();
    const bundle = await tinyBundle({
      manifest: {
        ...base.manifest,
        content: {
          scary: 2,
          violence: 0,
          jumpScares: 0,
          cartoonViolence: 0,
          realisticViolence: 0,
          blood: 0,
          darkThemes: 0,
          language: 0,
        },
      },
    });
    const t = await testShell({ builtinGames: [bundle] });
    data(await t.call("pin.set", { pin: "1234" }));
    await t.setPreset("age10");
    data(await t.call("approvals.set", { kind: "games", id: "builtin-tiny", approved: true }));
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("games.list")).games.map((g) => g.id)).toContain("builtin-tiny");
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    await t.setPreset("strict");
    data(await t.call("mode.enterKid"));
    expect(data(await t.call("games.list")).games.map((g) => g.id)).not.toContain("builtin-tiny");
    expect(await t.call("game.play", { id: "builtin-tiny" })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("ends a running play when the device is handed to someone else", async () => {
    const t = await twoChildren();
    data(await t.call("mode.enterKid", { childId: t.a }));
    const plan = data(await t.call("make.plan", { request: "a dog game" }));
    const game = data(await t.call("make.build", { planId: plan.planId })).game;
    const play = data(await t.call("game.play", { id: game.id }));
    data(await t.call("mode.enterAdult", { pin: "1234" }));
    const after = await t.call("play.check", { playId: play.playId });
    expect(after.ok ? (after.data as { running?: boolean }).running : false).not.toBe(true);
  });
});

describe("what the AI service hears", () => {
  it("is levels and an age band, never a name or an id", async () => {
    const platform = memoryPlatform(new Uint8Array(32).fill(9));
    const seen: unknown[] = [];
    const maker = fakeMaker();
    const shell = await createShell({
      platform,
      createAi: () => fakeAi().service,
      createMaker: (config) => {
        seen.push(config);
        return maker;
      },
      pinIterations: 2,
    });
    const call = async (type: string, fields?: Record<string, unknown>) =>
      (await shell.handle({ type, ...fields })) as { ok: boolean; data?: never };
    await call("pin.set", { pin: "1234" });
    const saved = await call("children.save", { child: input("Secretname", "age10") });
    expect(saved.ok).toBe(true);
    const list = (await call("children.list")) as unknown as {
      data: { children: { id: string; name: string }[] };
    };
    const kid = list.data.children.find((c) => c.name === "Secretname")!;
    await call("mode.enterKid", { childId: kid.id });
    await call("make.questions", { request: "a boat game" });
    expect(seen.length).toBeGreaterThan(0);
    const text = JSON.stringify(seen);
    expect(text).not.toContain("Secretname");
    expect(text).not.toContain(kid.id);
    expect(text).toContain("about 10 to 12");
    expect(text).toContain('"scary":2');
  });
});
