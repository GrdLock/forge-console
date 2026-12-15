/** Reads a game package folder from disk into what the library's bundle builder takes. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { GameFolder } from "@forge/game-lib/build";

const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

export function readGameFolder(dir: string): GameFolder {
  const manifest = json(join(dir, "forge-game.json")) as Record<string, unknown>;
  const text = json(join(dir, "text.json")) as Record<string, string>;
  const data: Record<string, unknown> = {};
  for (const path of Object.keys((manifest.data ?? {}) as Record<string, unknown>)) {
    data[path] = json(join(dir, path));
  }
  const sources: Record<string, string> = {};
  for (const m of (manifest.modules ?? []) as { path: string }[]) {
    sources[m.path] = readFileSync(join(dir, m.path), "utf8");
  }
  const assets: Record<string, string> = {};
  const assetDir = join(dir, "assets");
  if (exists(assetDir)) {
    for (const file of readdirSync(assetDir)) {
      const id = file.replace(/\.[^.]+$/, "");
      assets[id] = readFileSync(join(assetDir, file)).toString("base64");
    }
  }
  return { manifest, text, data, sources, assets };
}

function exists(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Folders under `root` that hold a `forge-game.json`. */
export function findGameFolders(root: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    try {
      if (statSync(join(dir, "forge-game.json")).isFile()) out.push(relative(process.cwd(), dir));
    } catch {
      /* not a game */
    }
  }
  return out;
}

/** Game folders the dev pages play: the built-in games and the general route's samples (session 14b). */
export function findPlayableFolders(repoRoot: string): string[] {
  return [
    ...findGameFolders(join(repoRoot, "games")),
    ...findGameFolders(join(repoRoot, "game-lib", "samples")),
  ];
}

/** The folder of a built-in game or a sample, by id. */
export function playableFolder(id: string, repoRoot = process.cwd()): string {
  const game = join(repoRoot, "games", id);
  return exists(game) ? game : join(repoRoot, "game-lib", "samples", id);
}
