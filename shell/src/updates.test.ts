/**
 * Session 21: updating, as the shell allows it. It is an adult's from start to finish, nothing
 * of it happens while a game runs, a low battery holds it back, and a kid is never handed the
 * console while a new system is going in (rule 3).
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRomCatalog } from "@forge/emulator";
import { tinyBundle } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { importHost } from "./import/importer.ts";
import { afterEach, describe, expect, it } from "vitest";
import { nes } from "./import/testing.ts";
import { data, isPairedShell, testShell } from "./testing.ts";
import { BUNDLE_FILE } from "./updates/manager.ts";
import { standInUpdates } from "./updates/stand-in.ts";
import type { UpdateView } from "./updates/types.ts";

const temps: string[] = [];
afterEach(async () => {
  for (const d of temps.splice(0)) await rm(d, { recursive: true, force: true });
});

const BUNDLE = JSON.stringify({ version: "0.9.1", notes: "Faster games." });

async function setup(size = 0) {
  const root = await mkdtemp(join(tmpdir(), "forge-updates-"));
  temps.push(root);
  const dir = join(root, "updates");
  const card = join(root, "card");
  const roms = join(root, "roms");
  await mkdir(card, { recursive: true });
  await mkdir(join(roms, "nes"), { recursive: true });
  await writeFile(join(roms, "nes", "Jumper.nes"), nes());
  await writeFile(join(card, "forge-x86_64-0.9.1.raucb"), size ? Buffer.alloc(size, 1) : BUNDLE);
  const platform = memoryPlatform(new Uint8Array(32).fill(7));
  const battery = { percent: 90, charging: false };
  Object.assign(platform, { battery: () => ({ ...battery }) });
  const control = standInUpdates({ dir });
  const t = await testShell({
    platform,
    retro: createRomCatalog({ romsDir: roms }),
    builtinGames: [await tinyBundle()],
    updates: { dir, control, card: async () => card },
    imports: importHost({ romsDir: roms, card: async () => card }),
  });
  data(await t.call("pin.set", { pin: "1234" }));
  const view = async () => data(await t.call("update.state"));
  const until = async (stage: UpdateView["stage"]) => {
    for (let i = 0; i < 2000; i++) {
      const v = await view();
      if (v.stage === stage) return v;
      await new Promise((r) => setTimeout(r, 2));
    }
    throw new Error(`never ${stage}: ${JSON.stringify(await view())}`);
  };
  const found = async () => data(await t.call("update.check")).offers[0]!.key;
  const fetched = async () => {
    data(await t.call("update.download", { key: await found() }));
    return until("downloaded");
  };
  const playGame = async () => {
    const [game] = data(await t.call("games.list")).games;
    return data(await t.call("game.play", { id: game!.id })).playId;
  };
  const playRetro = async () => data(await t.call("retro.play", { id: "nes/Jumper.nes" })).playId;
  return { ...t, dir, card, control, battery, view, until, found, fetched, playGame, playRetro };
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const ALL = [
  ["update.state", {}],
  ["update.check", {}],
  ["update.download", { key: "x" }],
  ["update.cancel", {}],
  ["update.install", {}],
  ["update.restart", {}],
  ["update.seen", { id: "x" }],
] as const;

describe(`updating${isPairedShell() ? " (guard helper)" : ""}`, () => {
  it("goes from check to restart, each step when the adult asks", async () => {
    const t = await setup();
    expect(await t.view()).toMatchObject({ current: "0.9.0", stage: "idle", offers: [] });
    const got = await t.fetched();
    expect(got.current).toBe("0.9.0");
    expect(await readFile(join(t.dir, BUNDLE_FILE), "utf8")).toBe(BUNDLE);
    expect(data(await t.call("update.install")).stage).toBe("installing");
    t.control.finish();
    expect(await t.view()).toMatchObject({ stage: "ready", to: "0.9.1", notes: "Faster games." });
    expect(data(await t.call("update.restart")).stage).toBe("restarting");
    t.control.boot();
    const after = await t.view();
    expect(after).toMatchObject({ stage: "updated", current: "0.9.1" });
    expect(data(await t.call("update.seen", { id: after.id! })).stage).toBe("found");
  });

  it("says so when the new system didn't start", async () => {
    const t = await setup();
    await t.fetched();
    data(await t.call("update.install"));
    t.control.finish();
    data(await t.call("update.restart"));
    t.control.boot(false);
    expect(await t.view()).toMatchObject({ stage: "rolled-back", current: "0.9.0", to: "0.9.1" });
  });

  it("refuses every update request in kid mode, and keeps the download away from it", async () => {
    const t = await setup();
    await t.fetched();
    data(await t.call("mode.enterKid"));
    for (const [type, fields] of ALL)
      expect(await t.call(type, fields as never), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
    expect(data(await t.call("state")).mode).toBe("kid");
  });

  for (const kind of ["game", "retro"] as const) {
    it(`does nothing while a ${kind} game runs`, async () => {
      const t = await setup();
      const key = await t.found();
      const playId = await (kind === "game" ? t.playGame() : t.playRetro());
      for (const [type, fields] of [
        ["update.check", {}],
        ["update.download", { key }],
        ["update.install", {}],
        ["update.restart", {}],
      ] as const)
        expect(await t.call(type, fields as never), type).toMatchObject({
          ok: false,
          message: "Finish your game first.",
        });
      expect(await exists(t.dir)).toBe(false);
      data(await t.call("play.stop", { playId }));
      data(await t.call("update.download", { key }));
      await t.until("downloaded");
    });
  }

  it("holds a download while a game runs, and carries on after", async () => {
    const t = await setup(4 * 1024 * 1024);
    const key = await t.found();
    data(await t.call("update.download", { key }));
    const playId = await t.playGame();
    await new Promise((r) => setTimeout(r, 40));
    const held = await t.view();
    expect(held).toMatchObject({ stage: "downloading", paused: "Waiting until your game ends." });
    await new Promise((r) => setTimeout(r, 40));
    expect((await t.view()).progress).toEqual(held.progress);
    data(await t.call("play.stop", { playId }));
    await t.until("downloaded");
  });

  it("waits with the battery low, and installs only with half or a charger", async () => {
    const t = await setup();
    t.battery.percent = 19;
    data(await t.call("update.download", { key: await t.found() }));
    await new Promise((r) => setTimeout(r, 40));
    expect(await t.view()).toMatchObject({ stage: "downloading", progress: { done: 0 } });
    t.battery.percent = 49;
    await t.until("downloaded");
    expect((await t.view()).blocked).toMatch(/under half/);
    expect(await t.call("update.install")).toMatchObject({ ok: false });
    t.battery.charging = true;
    data(await t.call("update.install"));
    t.control.finish();
    t.battery.charging = false;
    expect(await t.call("update.restart")).toMatchObject({ ok: false });
    t.battery.percent = 50;
    data(await t.call("update.restart"));
  });

  it("starts no game and hands the console to no kid while installing", async () => {
    const t = await setup();
    await t.fetched();
    data(await t.call("update.install"));
    expect(await t.call("mode.enterKid")).toMatchObject({ ok: false });
    expect(data(await t.call("state")).mode).toBe("adult");
    const [game] = data(await t.call("games.list")).games;
    expect(await t.call("game.play", { id: game!.id })).toMatchObject({
      ok: false,
      message: "Wait until the update is done.",
    });
    expect(await t.call("retro.play", { id: "nes/Jumper.nes" })).toMatchObject({ ok: false });
    t.control.finish();
    data(await t.call("mode.enterKid"));
  });

  it("does not list a bundle as a game to add", async () => {
    const t = await setup();
    expect(data(await t.call("import.scan", { source: "card" })).items).toEqual([]);
  });
});
