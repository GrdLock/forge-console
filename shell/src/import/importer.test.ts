import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRomCatalog } from "@forge/emulator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ImporterOptions, createImporter } from "./importer.ts";
import { gameBoy, makeZip, nes, snes } from "./testing.ts";
import type { ImportDeps, ImportPick, ImportSource, ImportStatus, Offer, Offers } from "./types.ts";

let root = "";
let roms = "";
let card = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "forge-import-"));
  roms = join(root, "roms");
  card = join(root, "card");
  await mkdir(card);
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function write(base: string, path: string, bytes: Buffer | string) {
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), bytes);
}

/** Every file under the ROM folder, staging included. */
async function onDevice(): Promise<string[]> {
  const all = await readdir(roms, { recursive: true, withFileTypes: true }).catch(() => []);
  return all
    .filter((e) => e.isFile())
    .map((e) =>
      join(e.parentPath, e.name)
        .slice(roms.length + 1)
        .replaceAll("\\", "/"),
    )
    .sort();
}

function make(opts: Partial<ImporterOptions> = {}, over: Partial<ImportDeps> = {}) {
  const forgotten: { id: string; files: string[] }[] = [];
  const state = { adult: true };
  const deps: ImportDeps = {
    forgetRom: async (id) => void forgotten.push({ id, files: await onDevice() }),
    addGame: async () => ({ state: "added", title: "A Game" }),
    offers: async () => null,
    adult: () => state.adult,
    ...over,
  };
  const importer = createImporter(
    { romsDir: roms, card: async () => card, freeBytes: async () => 1e12, ...opts },
    deps,
  );
  const run = async (source: ImportSource, picks: ImportPick[]): Promise<ImportStatus> => {
    await importer.start(source, picks);
    for (let i = 0; i < 2000 && importer.status().running; i++)
      await new Promise((r) => setTimeout(r, 2));
    return importer.status();
  };
  /** Scans the card and takes everything that can be taken. */
  const all = async () => {
    const items = await importer.scan("card");
    return run(
      "card",
      items.filter((i) => i.state !== "no").map((i) => ({ key: i.key })),
    );
  };
  return { importer, run, all, forgotten, state };
}

describe("importing from the card", () => {
  it("files each ROM under its console by content, where the catalog finds it", async () => {
    await write(card, "stuff/Mystery.bin", snes());
    await write(card, "Tetris.gb", gameBoy());
    await write(card, "Jumper.nes", nes());
    await write(card, "notes.txt", "hello");
    const t = make();
    const done = await t.all();
    expect(done.results.map((r) => r.state)).toEqual(["added", "added", "added"]);
    expect(await onDevice()).toEqual(["gb/Tetris.gb", "nes/Jumper.nes", "snes/Mystery.sfc"]);
    const catalog = createRomCatalog({ romsDir: roms });
    expect((await catalog.list()).map((r) => r.id).sort()).toEqual([
      "gb/Tetris.gb",
      "nes/Jumper.nes",
      "snes/Mystery.sfc",
    ]);
  });

  it("takes a ROM off the approved lists before the file is there", async () => {
    await write(card, "Jumper.nes", nes());
    const t = make();
    await t.all();
    expect(t.forgotten).toHaveLength(1);
    expect(t.forgotten[0]!.id).toBe("nes/Jumper.nes");
    expect(t.forgotten[0]!.files).not.toContain("nes/Jumper.nes");
  });

  it("adds nothing when that can't be done", async () => {
    await write(card, "Jumper.nes", nes());
    const t = make({}, { forgetRom: () => Promise.reject(new Error("guard is down")) });
    expect((await t.all()).results[0]!.state).toBe("failed");
    expect(await onDevice()).toEqual([]);
  });

  it("never writes over a file: the same one is already here, a different one gets a number", async () => {
    await write(roms, "NES/Jumper.nes", nes(9));
    await write(card, "Jumper.nes", nes());
    const t = make();
    expect((await t.all()).results[0]!.state).toBe("added");
    expect(await onDevice()).toEqual(["NES/Jumper (2).nes", "NES/Jumper.nes"]);
    expect(await readFile(join(roms, "NES/Jumper.nes"))).toEqual(nes(9));
    expect((await t.all()).results[0]).toMatchObject({ state: "here" });
    expect(await onDevice()).toHaveLength(2);
  });

  it("asks for the console when the content can't say", async () => {
    await write(card, "Shooter.pce", Buffer.alloc(8192, 9));
    const t = make();
    const [item] = await t.importer.scan("card");
    expect(item).toMatchObject({ state: "choose" });
    expect((await t.run("card", [{ key: item!.key }])).results[0]!.state).toBe("choose");
    expect(await onDevice()).toEqual([]);
    await t.importer.scan("card");
    await t.run("card", [{ key: item!.key, system: "pce" }]);
    expect(await onDevice()).toEqual(["pce/Shooter.pce"]);
  });

  it("leaves no half file when the card is pulled mid-copy", async () => {
    await write(card, "Big.nes", nes(1, 1024 * 1024));
    const t = make({
      onCopy: (done) => {
        if (done > 200_000) throw new Error("EIO: the card is gone");
      },
    });
    const done = await t.all();
    expect(done.results[0]).toMatchObject({ state: "failed" });
    expect(await onDevice()).toEqual([]);
  });

  it("leaves no half file when cancelled, or when the device goes to kid mode", async () => {
    await write(card, "Big.nes", nes(1, 1024 * 1024));
    const cancelled = make({ onCopy: () => void cancelled.importer.cancel() });
    expect((await cancelled.all()).results[0]).toMatchObject({ state: "stopped" });
    const switched = make({ onCopy: () => void (switched.state.adult = false) });
    expect((await switched.all()).results[0]).toMatchObject({ state: "stopped" });
    expect(await onDevice()).toEqual([]);
  });

  it("keeps room free on the device", async () => {
    await write(card, "Jumper.nes", nes());
    const t = make({ freeBytes: async () => 100 * 1024 * 1024 });
    expect((await t.all()).results[0]).toMatchObject({
      state: "failed",
      note: "There isn't enough room on the device.",
    });
    expect(await onDevice()).toEqual([]);
  });

  it("shows a file that is too big or not what it says, and won't take it", async () => {
    await write(card, "Huge.nes", nes(1, 5 * 1024 * 1024));
    await write(card, "virus.nes", "MZ".repeat(5000));
    const t = make();
    const items = await t.importer.scan("card");
    expect(items.map((i) => [i.name, i.state])).toEqual([
      ["Huge.nes", "no"],
      ["virus.nes", "no"],
    ]);
    for (const i of items)
      await expect(t.importer.start("card", [{ key: i.key }])).rejects.toThrow("Look again");
    await expect(t.importer.start("card", [{ key: "../x.nes" }])).rejects.toThrow("Look again");
  });

  it("never follows a link off the card", async () => {
    await write(root, "private/Secret.nes", nes());
    // a junction needs no rights on Windows; elsewhere this is a plain folder link
    await symlink(join(root, "private"), join(card, "link"), "junction");
    expect(await make().importer.scan("card")).toEqual([]);
  });

  it("keeps a disc set together in its own folder", async () => {
    await write(card, "psx/Race.cue", 'FILE "Race.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n');
    await write(card, "psx/Race.bin", Buffer.alloc(4096, 1));
    await write(card, "Lost.cue", 'FILE "Lost.bin" BINARY\n');
    await write(card, "Climb.cue", 'FILE "../../etc/passwd" BINARY\n');
    const t = make();
    const items = await t.importer.scan("card");
    expect(items.map((i) => [i.key, i.state])).toEqual([
      ["Climb.cue", "no"],
      ["Lost.cue", "no"],
      ["psx/Race.cue", "new"],
    ]);
    await t.run("card", [{ key: "psx/Race.cue" }]);
    expect(await onDevice()).toEqual(["psx/Race/Race.bin", "psx/Race/Race.cue"]);
    expect(t.forgotten.map((f) => f.id)).toEqual(["psx/Race/Race.cue"]);
  });

  it("unpacks a zip into the same places, by each file's last name only", async () => {
    await write(
      card,
      "pack.zip",
      makeZip([
        { name: "deep/down/Jumper.nes", body: nes() },
        { name: "readme.txt", body: Buffer.from("hi") },
        { name: "inner.zip", body: makeZip([{ name: "x.nes", body: nes(3) }]) },
      ]),
    );
    const done = await make().all();
    expect(done.results).toMatchObject([{ state: "added", name: "Jumper.nes" }]);
    expect(await onDevice()).toEqual(["nes/Jumper.nes"]);
  });

  it("adds nothing from a zip that tries to climb out", async () => {
    await write(
      card,
      "evil.zip",
      makeZip([
        { name: "ok.nes", body: nes() },
        { name: "../../evil.nes", body: nes(2) },
      ]),
    );
    const done = await make().all();
    expect(done.results).toMatchObject([{ state: "failed" }]);
    expect(await onDevice()).toEqual([]);
    expect(await readdir(root)).toEqual(["card", "roms"]);
  });

  it("clears what a power cut left in staging, and keeps a recent download to carry on", async () => {
    await write(roms, ".staging/tmp-1.part", "x");
    await write(roms, ".staging/home-new.part", "x");
    await write(roms, ".staging/home-old.part", "x");
    const old = new Date(Date.now() - 8 * 86_400_000);
    await utimes(join(roms, ".staging/home-old.part"), old, old);
    await make().importer.scan("card");
    expect(await onDevice()).toEqual([".staging/home-new.part"]);
    expect(await createRomCatalog({ romsDir: roms }).list()).toEqual([]);
  });
});

describe("importing from the home PC", () => {
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const rom = nes(5, 3 * 1024 * 1024);

  function pc(opts: { drop?: number; corrupt?: boolean } = {}) {
    const offer: Offer = {
      id: "a".repeat(32),
      name: "Far.nes",
      size: rom.length,
      sha256: sha(rom),
    };
    const asked: number[] = [];
    const done: boolean[] = [];
    let drops = opts.drop ?? 0;
    const offers: Offers = {
      list: async () => [offer],
      async piece(_id, offset, length) {
        asked.push(offset);
        if (offset > 0 && drops > 0) {
          drops--;
          throw new Error("socket hang up");
        }
        const piece = Buffer.from(rom.subarray(offset, offset + length));
        if (opts.corrupt) piece[0] = 0;
        return piece;
      },
      done: async (_id, ok) => void done.push(ok),
    };
    return { offer, asked, done, over: { offers: async () => ({ name: "KYLE01", offers }) } };
  }

  const fetch = async (t: ReturnType<typeof make>, id: string) => {
    await t.importer.scan("home");
    return t.run("home", [{ key: id }]);
  };

  it("fetches in pieces, checks the hash and tells the PC", async () => {
    const p = pc();
    const t = make({}, p.over);
    expect((await fetch(t, p.offer.id)).results[0]).toMatchObject({ state: "added" });
    expect(await readFile(join(roms, "nes/Far.nes"))).toEqual(rom);
    expect(await onDevice()).toEqual(["nes/Far.nes"]);
    expect(p.done).toEqual([true]);
  });

  it("carries on from where a broken connection stopped", async () => {
    const p = pc({ drop: 3 });
    const t = make({}, p.over);
    expect((await fetch(t, p.offer.id)).results[0]).toMatchObject({ state: "failed" });
    expect(await onDevice()).toEqual([`.staging/home-${p.offer.sha256}.part`]);
    p.asked.length = 0;
    expect((await fetch(t, p.offer.id)).results[0]).toMatchObject({ state: "added" });
    expect(p.asked[0]).toBeGreaterThan(0);
    expect(await onDevice()).toEqual(["nes/Far.nes"]);
  });

  it("throws away what arrived wrong", async () => {
    const p = pc({ corrupt: true });
    const t = make({}, p.over);
    expect((await fetch(t, p.offer.id)).results[0]).toMatchObject({ state: "failed" });
    expect(await onDevice()).toEqual([]);
  });

  it("needs a paired PC", async () => {
    await expect(make().importer.scan("home")).rejects.toThrow("Pair a home PC first");
  });
});
