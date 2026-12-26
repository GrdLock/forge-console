/**
 * Session 20: importing, as the shell allows it. It is an adult's from start to finish, nothing
 * that arrives is approved for anyone, what a file claims about itself counts for nothing, and a
 * file under a name an older one had inherits none of its approval (rule 3).
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRomCatalog } from "@forge/emulator";
import { tinyBundle } from "@forge/game-lib/testing";
import { memoryPlatform } from "@forge/platform";
import { afterEach, describe, expect, it } from "vitest";
import { importHost } from "./import/importer.ts";
import { nes } from "./import/testing.ts";
import type { ImportStatus } from "./import/types.ts";
import { data, isPairedShell, testShell } from "./testing.ts";

const temps: string[] = [];
afterEach(async () => {
  for (const d of temps.splice(0)) await rm(d, { recursive: true, force: true });
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "forge-import-shell-"));
  temps.push(root);
  const roms = join(root, "roms");
  const card = join(root, "card");
  await mkdir(card, { recursive: true });
  const platform = memoryPlatform(new Uint8Array(32).fill(7));
  const t = await testShell({
    platform,
    retro: createRomCatalog({ romsDir: roms }),
    imports: importHost({ romsDir: roms, card: async () => card }),
  });
  data(await t.call("pin.set", { pin: "1234" }));
  const write = async (path: string, bytes: Buffer | string) => {
    await mkdir(dirname(join(card, path)), { recursive: true });
    await writeFile(join(card, path), bytes);
  };
  /** Looks at the card and takes everything it can. */
  const take = async (): Promise<ImportStatus> => {
    const { items } = data(await t.call("import.scan", { source: "card" }));
    const picks = items.filter((i) => i.state !== "no").map((i) => ({ key: i.key }));
    data(await t.call("import.start", { source: "card", picks }));
    for (let i = 0; i < 2000; i++) {
      const status = data(await t.call("import.status"));
      if (!status.running) return status;
      await new Promise((r) => setTimeout(r, 2));
    }
    throw new Error("the import did not end");
  };
  const toKid = async () => void data(await t.call("mode.enterKid"));
  const toAdult = async () => void data(await t.call("mode.enterAdult", { pin: "1234" }));
  const kidRoms = async () => data(await t.call("retro.list")).roms.map((r) => r.id);
  const kidGames = async () => data(await t.call("games.list")).games.map((g) => g.id);
  return { ...t, platform, roms, write, take, toKid, toAdult, kidRoms, kidGames };
}

/** A second child, and every child's id. */
async function twoChildren(t: Awaited<ReturnType<typeof setup>>): Promise<string[]> {
  const [first] = data(await t.call("children.list")).children;
  const { id: _id, ...rest } = first!;
  void _id;
  data(await t.call("children.save", { child: { ...rest, name: "Second" } }));
  return data(await t.call("children.list")).children.map((c) => c.id);
}

describe(`importing is an adult's${isPairedShell() ? " (guard helper)" : ""}`, () => {
  it("refuses every import request in kid mode", async () => {
    const t = await setup();
    await t.write("Jumper.nes", nes());
    data(await t.call("import.scan", { source: "card" }));
    await t.toKid();
    for (const [type, fields] of [
      ["import.sources", {}],
      ["import.scan", { source: "card" }],
      ["import.start", { source: "card", picks: [{ key: "Jumper.nes" }] }],
      ["import.status", {}],
      ["import.cancel", {}],
    ] as const)
      expect(await t.call(type, fields as never), type).toMatchObject({
        ok: false,
        code: "forbidden",
      });
  });

  it("stops a running import on the switch to kid mode, leaving nothing half done", async () => {
    const t = await setup();
    await t.write("Big.nes", nes(1, 3 * 1024 * 1024));
    data(await t.call("import.scan", { source: "card" }));
    data(await t.call("import.start", { source: "card", picks: [{ key: "Big.nes" }] }));
    await t.toKid();
    const all = await createRomCatalog({ romsDir: t.roms }).list();
    // either it finished whole before the switch, or there is nothing at all
    expect(all.map((r) => r.id)).toEqual(all.length ? ["nes/Big.nes"] : []);
    expect(await t.kidRoms()).toEqual([]);
  });

  it("lands a ROM approved for nobody", async () => {
    const t = await setup();
    await t.write("Jumper.nes", nes());
    expect((await t.take()).results).toMatchObject([{ state: "added" }]);
    expect(data(await t.call("retro.list")).roms).toMatchObject([
      { id: "nes/Jumper.nes", approved: false },
    ]);
    await t.toKid();
    expect(await t.kidRoms()).toEqual([]);
  });

  it("gives a re-imported file none of the old approval, for any child", async () => {
    const t = await setup();
    const id = "nes/Jumper.nes";
    await t.write("Jumper.nes", nes());
    await t.take();
    const children = await twoChildren(t);
    for (const childId of children)
      data(await t.call("approvals.set", { kind: "roms", id, approved: true, childId }));
    // the file goes (by hand, a re-flash of the card's folder...) and another takes its name
    await rm(join(t.roms, "nes", "Jumper.nes"));
    await t.write("Jumper.nes", nes(99));
    expect((await t.take()).results).toMatchObject([{ state: "added" }]);
    for (const childId of children) {
      const list = data(await t.call("retro.list", { childId } as never));
      expect(list.roms).toMatchObject([{ id, approved: false }]);
    }
    for (const value of t.platform.stores.adult.data.values()) expect(value).not.toContain(id);
    await t.toKid();
    expect(await t.kidRoms()).toEqual([]);
  });
});

describe("imported games", () => {
  const bundleWith = async (over: Record<string, unknown> = {}) => {
    const bundle = await tinyBundle();
    return JSON.stringify({ ...bundle, ...over });
  };

  it("arrive unapproved, marked, and with nothing they claim about themselves", async () => {
    const t = await setup();
    const bundle = await tinyBundle();
    const children = data(await t.call("children.list")).children;
    await t.write(
      "Claims.forge.json",
      JSON.stringify({
        ...bundle,
        manifest: { ...bundle.manifest, madeIn: "kid" },
        approved: true,
        approvals: { games: [children[0]!.id] },
        art: { stamp: "checked" },
        stamp: "checked",
        childId: children[0]!.id,
      }),
    );
    expect((await t.take()).results).toMatchObject([{ state: "added" }]);
    const [game] = data(await t.call("games.list")).games;
    expect(game).toMatchObject({ madeIn: "adult", approved: false, imported: true });
    const stored = [...t.platform.stores.adult.data.entries()]
      .filter(([k]) => k.startsWith("games/"))
      .map(([, v]) => v)
      .join("");
    for (const claim of ["approvals", '"stamp"', "childId", '"madeIn":"kid"'])
      expect(stored).not.toContain(claim);
    await t.toKid();
    expect(await t.kidGames()).toEqual([]);
  });

  it("are not added twice", async () => {
    const t = await setup();
    await t.write("A.forge.json", await bundleWith());
    await t.take();
    expect((await t.take()).results).toMatchObject([{ state: "here" }]);
    expect(data(await t.call("games.list")).games).toHaveLength(1);
  });

  it("must pass the checks every load makes", async () => {
    const t = await setup();
    const bundle = await tinyBundle();
    await t.write("Bad.forge.json", JSON.stringify({ ...bundle, code: `${bundle.code}\n// x` }));
    expect((await t.take()).results).toMatchObject([{ state: "failed" }]);
    expect(data(await t.call("games.list")).games).toEqual([]);
  });

  it("can't be given to a child when its words fail the kid filter", async () => {
    const t = await setup();
    const bundle = await tinyBundle();
    const key = Object.keys(bundle.text).find((k) => !k.startsWith("game."));
    expect(key).toBeDefined();
    await t.write(
      "Rude.forge.json",
      await bundleWith({ text: { ...bundle.text, [key!]: "you fucking idiot" } }),
    );
    expect((await t.take()).results).toMatchObject([{ state: "added" }]);
    const [game] = data(await t.call("games.list")).games;
    expect(
      await t.call("approvals.set", { kind: "games", id: game!.id, approved: true }),
    ).toMatchObject({ ok: false });
    await t.toKid();
    expect(await t.kidGames()).toEqual([]);
  });

  it("can be approved by an adult once it has passed", async () => {
    const t = await setup();
    await t.write("Fine.forge.json", await bundleWith());
    await t.take();
    const [game] = data(await t.call("games.list")).games;
    data(await t.call("approvals.set", { kind: "games", id: game!.id, approved: true }));
    await t.toKid();
    expect(await t.kidGames()).toEqual([game!.id]);
  });
});
