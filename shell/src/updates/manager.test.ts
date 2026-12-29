/** Fetching a bundle: nothing half done or changed on the way is ever handed to root. */
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryPlatform } from "@forge/platform";
import { afterEach, describe, expect, it } from "vitest";
import { BUNDLE_FILE, createUpdates } from "./manager.ts";
import { cardSource, homeSource } from "./sources.ts";
import { standInUpdates } from "./stand-in.ts";

const temps: string[] = [];
afterEach(async () => {
  for (const d of temps.splice(0)) await rm(d, { recursive: true, force: true });
});

const folder = async () => {
  const d = await mkdtemp(join(tmpdir(), "forge-fetch-"));
  temps.push(d);
  return d;
};

const BODY = Buffer.alloc(3 * 1024 * 1024 + 17, 7);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** A home PC that serves `serve(offset, length)` for one offered bundle. */
async function setup(serve: (at: number, length: number) => Uint8Array) {
  const dir = await folder();
  const said: boolean[] = [];
  const asked: number[] = [];
  const updates = createUpdates({
    dir,
    control: standInUpdates({ dir }),
    sources: [
      homeSource(async () => ({
        list: async () => [
          {
            id: "0".repeat(32),
            name: "forge-x86_64-0.9.1.raucb",
            size: BODY.length,
            sha256: sha(BODY),
          },
          { id: "1".repeat(32), name: "Jumper.nes", size: 40, sha256: sha(BODY) },
        ],
        piece: async (_id, at, length) => {
          asked.push(at);
          return serve(at, length);
        },
        done: async (_id, ok) => void said.push(ok),
      })),
    ],
    store: memoryPlatform(new Uint8Array(32)).store("adult"),
    playing: () => false,
    battery: () => undefined,
    building: async () => false,
  });
  const get = async () => {
    const { offers } = await updates.check();
    expect(offers.map((o) => o.name)).toEqual(["forge-x86_64-0.9.1.raucb"]);
    await updates.download(offers[0]!.key);
    await updates.idle();
    return updates.view();
  };
  return { dir, updates, get, said, asked };
}

const whole = (at: number, length: number) => BODY.subarray(at, at + length);

describe("fetching an update", () => {
  it("keeps the whole bundle and tells the PC", async () => {
    const t = await setup(whole);
    expect((await t.get()).stage).toBe("downloaded");
    expect((await readFile(join(t.dir, BUNDLE_FILE))).equals(BODY)).toBe(true);
    expect(t.said).toEqual([true]);
    await expect(t.updates.download("nothing")).rejects.toThrow(/Check again/);
  });

  it("carries a cut-off download on from where it stopped", async () => {
    let broken = true;
    const t = await setup((at, length) => {
      if (broken && at >= 1024 * 1024) throw new Error("gone");
      return whole(at, length);
    });
    const first = await t.get();
    expect(first.problem).toMatch(/connection to the PC broke/);
    expect(await readdir(t.dir)).not.toContain(BUNDLE_FILE);
    broken = false;
    t.asked.length = 0;
    expect((await t.get()).stage).toBe("downloaded");
    expect(t.asked[0]).toBe(1024 * 1024);
  });

  it("never hands on a truncated download", async () => {
    const t = await setup((at, length) => (at === 0 ? whole(at, length) : new Uint8Array()));
    expect((await t.get()).stage).toBe("found");
    expect(await readdir(t.dir)).not.toContain(BUNDLE_FILE);
  });

  it("throws away one that changed on the way", async () => {
    const t = await setup((at, length) => Buffer.alloc(Math.min(length, BODY.length - at), 8));
    expect((await t.get()).problem).toMatch(/didn't arrive whole/);
    expect(await readdir(t.dir)).toEqual([]);
    expect(t.said).toEqual([false]);
  });

  it("offers only real .raucb files in the card's top folder", async () => {
    const card = await folder();
    await writeFile(join(card, "a.raucb"), "x");
    await writeFile(join(card, "b.RAUCB"), "xy");
    await writeFile(join(card, "c.txt"), "x");
    await writeFile(join(card, "empty.raucb"), "");
    // a link is not followed (some PCs don't let a test make one)
    await symlink(join(card, "a.raucb"), join(card, "link.raucb")).catch(() => undefined);
    const found = await cardSource(async () => card).find();
    expect(found.map((f) => f.name)).toEqual(["a.raucb", "b.RAUCB"]);
    expect(await cardSource(async () => undefined).find()).toEqual([]);
  });
});
