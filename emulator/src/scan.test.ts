import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_DEPTH, MAX_ID_LENGTH, createRomCatalog, titleFromFile } from "./scan.ts";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "forge-roms-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const put = async (...parts: string[]) => {
  const file = join(root, ...parts);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, "x");
  return file;
};

describe("titleFromFile", () => {
  it("drops the extension, region tags and underscores", () => {
    expect(titleFromFile("Super Mario World (USA) [!].sfc")).toBe("Super Mario World");
    expect(titleFromFile("Kirby_Dream_Land.gb")).toBe("Kirby Dream Land");
  });
  it("keeps the name when nothing is left after cleaning", () => {
    expect(titleFromFile("(Demo).nes")).toBe("(Demo)");
  });
});

describe("ROM catalog", () => {
  it("treats the folder as the system and lists only that system's file types", async () => {
    await put("snes", "Super Mario World (USA).sfc");
    await put("snes", "readme.txt");
    await put("gb", "Tetris.gb");
    await put("gb", "Tetris.sfc"); // a snes file in the gb folder is not a gb game
    await put("unknown", "thing.sfc"); // not a system folder
    await put("stray.sfc"); // not inside a system folder
    const list = await createRomCatalog({ romsDir: root }).list();
    expect(list.map((r) => r.id)).toEqual(["gb/Tetris.gb", "snes/Super Mario World (USA).sfc"]);
    expect(list[1]).toMatchObject({
      title: "Super Mario World",
      system: "snes",
      systemName: "Super NES",
      playable: true,
      path: join(root, "snes", "Super Mario World (USA).sfc"),
    });
  });

  it("matches folder names and extensions in any case", async () => {
    await put("SNES", "Game.SFC");
    expect((await createRomCatalog({ romsDir: root }).list()).map((r) => r.id)).toEqual([
      "snes/Game.SFC",
    ]);
  });

  it("looks into sub-folders, but only so deep", async () => {
    await put("nes", "a", "b", "c", "Deep.nes");
    await put("nes", "a", "b", "c", "d", "TooDeep.nes");
    const ids = (await createRomCatalog({ romsDir: root }).list()).map((r) => r.id);
    expect(MAX_DEPTH).toBe(3);
    expect(ids).toEqual(["nes/a/b/c/Deep.nes"]);
  });

  it("marks a ROM playable only when the host says its system can run", async () => {
    await put("snes", "A.sfc");
    await put("n64", "B.z64");
    const list = await createRomCatalog({
      romsDir: root,
      isPlayable: (s) => s === "snes",
    }).list();
    expect(Object.fromEntries(list.map((r) => [r.system, r.playable]))).toEqual({
      n64: false,
      snes: true,
    });
  });

  it("gets a ROM by id from a fresh scan, and nothing for an id that isn't one", async () => {
    await put("snes", "A.sfc");
    const catalog = createRomCatalog({ romsDir: root });
    expect((await catalog.get("snes/A.sfc"))?.title).toBe("A");
    expect(await catalog.get("snes/../../etc/passwd")).toBeUndefined();
    expect(await catalog.get("snes/missing.sfc")).toBeUndefined();
    expect(await catalog.get(42 as unknown as string)).toBeUndefined();
    await put("snes", "B.sfc");
    expect(await catalog.get("snes/B.sfc")).toBeDefined(); // added after the first call
  });

  it("gives an empty list when there is no ROM folder", async () => {
    expect(await createRomCatalog({ romsDir: join(root, "nope") }).list()).toEqual([]);
  });

  it("skips files whose id would be too long for the approved list", async () => {
    await put("nes", `${"x".repeat(MAX_ID_LENGTH)}.nes`);
    expect(await createRomCatalog({ romsDir: root }).list()).toEqual([]);
  });

  it("skips links, so a link can't reach outside the ROM folder", async () => {
    const outside = await mkdtemp(join(tmpdir(), "forge-outside-"));
    try {
      await writeFile(join(outside, "Secret.nes"), "x");
      await mkdir(join(root, "nes"), { recursive: true });
      // Folder links (junctions on Windows) need no special right, so these always run.
      await symlink(outside, join(root, "nes", "LinkedFolder"), "junction");
      await symlink(outside, join(root, "snes"), "junction");
      // A link to a single file does, on Windows; try it where it is allowed.
      await symlink(join(outside, "Secret.nes"), join(root, "nes", "Link.nes")).catch(() => {});
      expect(await createRomCatalog({ romsDir: root }).list()).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
