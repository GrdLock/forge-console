import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { syncRomMirror } from "./rom-mirror.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "forge-mirror-"));
  dirs.push(root);
  const romsDir = join(root, "roms");
  const mirrorDir = join(root, "kid-roms");
  mkdirSync(romsDir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(romsDir, path)), { recursive: true });
    writeFileSync(join(romsDir, path), text);
  }
  const sync = (approved: string[]) => syncRomMirror({ romsDir, mirrorDir, approved });
  /** Every file in the mirror, "/" between the parts. */
  const mirrored = (dir = mirrorDir, rel = ""): string[] =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .flatMap((e) =>
            e.isDirectory() ? mirrored(join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`],
          )
          .sort()
      : [];
  return { root, romsDir, mirrorDir, sync, mirrored };
}

const ROMS = {
  "snes/Good Game.sfc": "good",
  "snes/Other Game.sfc": "other",
  "nes/Old.nes": "old",
  "psx/Disc/Game.chd": "disc",
};

describe("the kid's ROM folder", () => {
  it("holds the approved games and nothing else", async () => {
    const t = setup(ROMS);
    const out = await t.sync(["snes/Good Game.sfc", "psx/Disc/Game.chd"]);
    expect(out).toEqual({ linked: ["psx/Disc/Game.chd", "snes/Good Game.sfc"], missing: [] });
    expect(t.mirrored()).toEqual(["psx/Disc/Game.chd", "snes/Good Game.sfc"]);
    expect(readFileSync(join(t.mirrorDir, "snes", "Good Game.sfc"), "utf8")).toBe("good");
  });

  it("is the same file as the adult's, not a copy", async () => {
    const t = setup(ROMS);
    await t.sync(["nes/Old.nes"]);
    const [a, b] = [
      statSync(join(t.romsDir, "nes", "Old.nes")),
      statSync(join(t.mirrorDir, "nes", "Old.nes")),
    ];
    expect(b.ino).toBe(a.ino);
    expect(b.nlink).toBe(2);
  });

  it("takes a game away when its approval goes, and leaves the adult's file alone", async () => {
    const t = setup(ROMS);
    await t.sync(["snes/Good Game.sfc", "nes/Old.nes"]);
    const out = await t.sync(["snes/Good Game.sfc"]);
    expect(out.linked).toEqual(["snes/Good Game.sfc"]);
    expect(t.mirrored()).toEqual(["snes/Good Game.sfc"]);
    expect(existsSync(join(t.mirrorDir, "nes"))).toBe(false);
    expect(readFileSync(join(t.romsDir, "nes", "Old.nes"), "utf8")).toBe("old");

    await t.sync([]);
    expect(t.mirrored()).toEqual([]);
    expect(readFileSync(join(t.romsDir, "snes", "Good Game.sfc"), "utf8")).toBe("good");
  });

  it("removes anything in the folder that it did not put there", async () => {
    const t = setup(ROMS);
    await t.sync(["nes/Old.nes"]);
    mkdirSync(join(t.mirrorDir, "snes"), { recursive: true });
    writeFileSync(join(t.mirrorDir, "snes", "Other Game.sfc"), "planted");
    writeFileSync(join(t.mirrorDir, "stray.txt"), "x");
    await t.sync(["nes/Old.nes"]);
    expect(t.mirrored()).toEqual(["nes/Old.nes"]);
  });

  it("replaces a link when the adult's file was replaced", async () => {
    const t = setup(ROMS);
    await t.sync(["nes/Old.nes"]);
    rmSync(join(t.romsDir, "nes", "Old.nes"));
    writeFileSync(join(t.romsDir, "nes", "Old.nes"), "new version");
    await t.sync(["nes/Old.nes"]);
    expect(readFileSync(join(t.mirrorDir, "nes", "Old.nes"), "utf8")).toBe("new version");
  });

  it("links nothing for ids that are not games in the ROM folder", async () => {
    const t = setup(ROMS);
    writeFileSync(join(t.root, "secret.txt"), "the adult's");
    writeFileSync(join(t.romsDir, "snes", "notes.txt"), "not a game file");
    const bad = [
      "../secret.txt",
      "snes/../../secret.txt",
      "snes/../nes/Old.nes",
      "/etc/passwd",
      "snes/notes.txt",
      "snes/Missing.sfc",
      "snes",
      "",
      "snes\\Good Game.sfc",
    ];
    const out = await t.sync(bad);
    expect(out.linked).toEqual([]);
    expect(out.missing).toEqual([...bad].sort());
    expect(t.mirrored()).toEqual([]);
  });

  it("links by the catalog's id even when the folder's name is written differently", async () => {
    const t = setup({ "SNES/Good Game.sfc": "good" });
    const out = await t.sync(["snes/Good Game.sfc"]);
    expect(out.linked).toEqual(["snes/Good Game.sfc"]);
    expect(t.mirrored()).toEqual(["snes/Good Game.sfc"]);
  });

  it("never follows a symbolic link out of the ROM folder", async (ctx) => {
    const t = setup(ROMS);
    writeFileSync(join(t.root, "adult-secret.sfc"), "the adult's");
    mkdirSync(join(t.root, "elsewhere"));
    writeFileSync(join(t.root, "elsewhere", "Far.sfc"), "far");
    try {
      symlinkSync(join(t.root, "adult-secret.sfc"), join(t.romsDir, "snes", "Link.sfc"));
      symlinkSync(join(t.root, "elsewhere"), join(t.romsDir, "snes", "dir"), "dir");
    } catch {
      return ctx.skip(); // This machine doesn't let the test make links (Windows without the right).
    }
    const out = await t.sync(["snes/Link.sfc", "snes/dir/Far.sfc", "snes/Good Game.sfc"]);
    expect(out.linked).toEqual(["snes/Good Game.sfc"]);
    expect(t.mirrored()).toEqual(["snes/Good Game.sfc"]);
  });

  it.skipIf(process.platform === "win32")(
    "lets the kid's user read a linked game, and never write it",
    async () => {
      const t = setup(ROMS);
      const before = process.umask(0o077);
      try {
        writeFileSync(join(t.romsDir, "nes", "Private.nes"), "p", { mode: 0o600 });
        await t.sync(["nes/Private.nes"]);
      } finally {
        process.umask(before);
      }
      expect(statSync(join(t.mirrorDir, "nes", "Private.nes")).mode & 0o777).toBe(0o644);
      expect(statSync(join(t.mirrorDir, "nes")).mode & 0o777).toBe(0o755);
      // A game that was never approved keeps the mode it had.
      writeFileSync(join(t.romsDir, "nes", "Kept.nes"), "k", { mode: 0o600 });
      await t.sync(["nes/Private.nes"]);
      expect(statSync(join(t.romsDir, "nes", "Kept.nes")).mode & 0o777).toBe(0o600);
    },
  );
});
