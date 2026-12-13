/**
 * The built-in library in assets/library agrees with game-kit's ASSET_CATALOG: every catalog
 * name has a file, every file is in the catalog, every file exists, every source has a licence
 * entry, and each model has the clips the catalog promises.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_MODELS, BUILTIN_MUSIC, BUILTIN_SOUNDS } from "../game-lib/src/index.ts";
import { ASSET_CATALOG, SAMPLES, TEMPLATES, libraryRefs } from "../game-kit/src/index.ts";
import { describe, expect, it } from "vitest";

const LIBRARY = join(import.meta.dirname, "../assets/library");

interface Entry {
  file: string;
  source: string;
  volume?: number;
  animations?: Record<string, string>;
}
interface Manifest {
  version: number;
  models: Record<string, Entry>;
  sounds: Record<string, Entry>;
  music: Record<string, Entry>;
}

const manifest = JSON.parse(readFileSync(join(LIBRARY, "manifest.json"), "utf8")) as Manifest;
const licences = readFileSync(join(LIBRARY, "LICENSES.md"), "utf8");
const all = { ...manifest.models, ...manifest.sounds, ...manifest.music };

/** The manifest section each catalog kind lives in. */
const section = (kind: string): Record<string, Entry> =>
  kind === "music" ? manifest.music : kind === "sound" ? manifest.sounds : manifest.models;

/** Clip names inside a .glb (read straight from its JSON chunk). */
function clipsIn(file: string): string[] {
  const glb = readFileSync(join(LIBRARY, file));
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length).toString("utf8")) as {
    animations?: { name?: string }[];
  };
  return (json.animations ?? []).map((a) => a.name ?? "");
}

describe("asset library", () => {
  it("has a file for every catalog name, in the right section", () => {
    for (const asset of ASSET_CATALOG) {
      expect(section(asset.kind)[asset.name], `lib:${asset.name}`).toBeDefined();
    }
  });

  it("has nothing the catalog doesn't list", () => {
    const names = new Set(ASSET_CATALOG.map((a) => a.name));
    expect(Object.keys(all).filter((n) => !names.has(n))).toEqual([]);
  });

  it("covers every lib: name the templates and samples use", () => {
    const used = libraryRefs([...Object.values(TEMPLATES), ...Object.values(SAMPLES)]);
    expect(used.map((r) => r.slice(4)).filter((n) => !all[n])).toEqual([]);
  });

  it("every file exists, and nothing else is in the folders", () => {
    for (const [name, entry] of Object.entries(all)) {
      expect(existsSync(join(LIBRARY, entry.file)), `${name}: ${entry.file}`).toBe(true);
    }
    const listed = new Set(Object.values(all).map((e) => e.file));
    for (const dir of ["models", "sounds", "music"]) {
      for (const f of readdirSync(join(LIBRARY, dir))) {
        expect(listed.has(`${dir}/${f}`), `${dir}/${f} is not in the manifest`).toBe(true);
      }
    }
  });

  it("every source has a CC0 line in LICENSES.md", () => {
    for (const [name, entry] of Object.entries(all)) {
      const row = licences.split("\n").find((l) => l.startsWith(`| ${entry.source} |`));
      expect(row, `${name}: ${entry.source}`).toBeDefined();
      expect(row).toContain("CC0");
    }
  });

  it("each model has the clips the catalog promises", () => {
    for (const asset of ASSET_CATALOG.filter((a) => a.animations)) {
      const entry = manifest.models[asset.name]!;
      const clips = clipsIn(entry.file);
      for (const kit of asset.animations ?? []) {
        const clip = entry.animations?.[kit];
        expect(clip, `${asset.name}: ${kit}`).toBeDefined();
        expect(clips, `${asset.name}: ${kit} → ${clip}`).toContain(clip);
      }
    }
  });

  it("agrees with the game library's lists of built-in models, sounds and music", () => {
    // a 3D game names a built-in model `lib:<name>`; the scene check refuses names not listed
    expect(BUILTIN_MODELS.map((m) => m.slice(4)).sort()).toEqual(
      Object.keys(manifest.models).sort(),
    );
    expect([...BUILTIN_SOUNDS].sort()).toEqual(Object.keys(manifest.sounds).sort());
    expect([...BUILTIN_MUSIC].sort()).toEqual(Object.keys(manifest.music).sort());
  });

  it("stays small enough to keep in git without LFS", () => {
    const size = (dir: string): number =>
      readdirSync(dir).reduce((sum, f) => {
        const p = join(dir, f);
        return sum + (statSync(p).isDirectory() ? size(p) : statSync(p).size);
      }, 0);
    expect(size(LIBRARY)).toBeLessThan(25 * 1024 * 1024);
  });

  it("keeps the shooter's made-by-script loops small and seamless (session 13b)", () => {
    const loops = Object.entries(manifest.music).filter(([n]) => n.startsWith("sky-"));
    expect(loops).toHaveLength(8);
    let total = 0;
    for (const [name, entry] of loops) {
      const wav = readFileSync(join(LIBRARY, entry.file));
      total += wav.length;
      expect(wav.toString("ascii", 0, 4), name).toBe("RIFF");
      const samples = (wav.length - 44) / 2;
      const at = (i: number) => wav.readInt16LE(44 + i * 2) / 32768;
      // the last sample runs on into the first: no click where the loop joins
      expect(Math.abs(at(samples - 1) - at(0)), name).toBeLessThan(0.35);
    }
    expect(total).toBeLessThan(4 * 1024 * 1024);
  });
});
