/**
 * Session 20: the files the PC offers. A file goes out only while it is still the very file the
 * adult added: swapping a link or a junction into its place, or above it, sends nothing.
 */
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { statSync, utimesSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createOffers } from "./offers.ts";
import { fileStore } from "./store.ts";

const temps: string[] = [];
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(os.tmpdir(), "forge-offers-"));
  temps.push(dir);
  const folder = join(dir, "games");
  const secret = join(dir, "secret");
  mkdirSync(folder);
  mkdirSync(secret);
  const file = join(folder, "Jumper.nes");
  writeFileSync(file, "a".repeat(5000));
  writeFileSync(join(secret, "Jumper.nes"), "s".repeat(5000));
  // the stand-in has the same size and time, so only what it is can give it away
  const { atime, mtime } = statSync(file);
  utimesSync(join(secret, "Jumper.nes"), atime, mtime);
  const offers = createOffers(fileStore(join(dir, "helper.json")));
  return { dir, folder, secret, file, offers };
}

async function added() {
  const t = setup();
  expect((await t.offers.add([t.file])).added).toBe(1);
  const [offer] = await t.offers.list();
  return { ...t, id: offer!.id };
}

async function refused(t: Awaited<ReturnType<typeof added>>) {
  expect(await t.offers.piece(t.id, 0, 5000)).toEqual({ ok: false, why: "changed" });
  expect(await t.offers.list()).toEqual([]);
  expect(t.offers.views()).toMatchObject([{ state: "changed" }]);
}

/** A file symlink needs a right Windows doesn't give by default. */
const canLinkFiles = (() => {
  const dir = mkdtempSync(join(os.tmpdir(), "forge-link-"));
  try {
    writeFileSync(join(dir, "a"), "a");
    symlinkSync(join(dir, "a"), join(dir, "b"), "file");
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

describe("offered files", () => {
  it("are sent in pieces by id, and nothing else is", async () => {
    const t = await added();
    expect(await t.offers.piece(t.id, 4000, 5000)).toMatchObject({
      ok: true,
      data: Buffer.from("a".repeat(1000)),
    });
    expect(await t.offers.piece(t.id, 9000, 10)).toMatchObject({ ok: true, data: Buffer.alloc(0) });
    expect(await t.offers.piece("f".repeat(32), 0, 10)).toEqual({ ok: false, why: "gone" });
    expect(await t.offers.piece(t.file, 0, 10)).toEqual({ ok: false, why: "gone" });
  });

  it("can't be a folder, a junction or an empty file", async () => {
    const t = setup();
    symlinkSync(t.secret, join(t.dir, "junction"), "junction");
    writeFileSync(join(t.folder, "empty.nes"), "");
    const out = await t.offers.add([
      t.folder,
      join(t.dir, "junction"),
      join(t.folder, "empty.nes"),
    ]);
    expect(out.added).toBe(0);
    expect(out.refused).toHaveLength(3);
  });

  it("stop going out when changed or removed", async () => {
    const t = await added();
    writeFileSync(t.file, "b".repeat(5001));
    await refused(t);
    const u = await added();
    rmSync(u.file);
    await refused(u);
  });

  it("stop when the folder above is swapped for a junction", async () => {
    const t = await added();
    renameSync(t.folder, `${t.folder}.old`);
    symlinkSync(t.secret, t.folder, "junction");
    await refused(t);
  });

  it("stop when the file is swapped for a junction", async () => {
    const t = await added();
    rmSync(t.file);
    symlinkSync(t.secret, t.file, "junction");
    await refused(t);
  });

  it.skipIf(!canLinkFiles)("stop when the file is swapped for a symlink", async () => {
    const t = await added();
    rmSync(t.file);
    symlinkSync(join(t.secret, "Jumper.nes"), t.file, "file");
    await refused(t);
  });
});
