/**
 * Rules a level's tiles must keep so nothing looks broken: the map fits in one level scene,
 * water sits in a basin and never stands in the air, and a secret wall is part of a real wall,
 * never a block on its own. The level schema runs these, so a package with such a level is
 * refused.
 */
import { SCENE_CAPS } from "../scene/protocol.ts";
import type { LevelData } from "./data.ts";
import { parseLevel } from "./parse.ts";
import { TILE, holdsWater, isBlocking, isSlope } from "./tiles.ts";

export function levelTileProblems(level: LevelData): string[] {
  const { width: W, height: H, tiles } = parseLevel(level);
  const at = (x: number, y: number): number => tiles[y * W + x]!;
  const problems: string[] = [];

  // the map goes to the page in one level scene, which holds at most this many tiles
  if (W > SCENE_CAPS.levelSide || H > SCENE_CAPS.levelSide || W * H > SCENE_CAPS.levelTiles)
    problems.push(
      `the map is ${W} x ${H} (${W * H} tiles): a level is at most ${SCENE_CAPS.levelSide} wide and ${SCENE_CAPS.levelTiles} tiles in all`,
    );

  // water: its left, right and lower neighbours hold it (or are the level's edge)
  const leaks: string[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (at(x, y) !== TILE.WATER) continue;
      const held = (nx: number, ny: number) =>
        nx < 0 || nx >= W || ny >= H || holdsWater(at(nx, ny));
      if (!held(x - 1, y) || !held(x + 1, y) || !held(x, y + 1)) leaks.push(`${x},${y}`);
    }
  }
  if (leaks.length)
    problems.push(
      `water is not held in at ${leaks.slice(0, 5).join(" ")}${leaks.length > 5 ? " …" : ""}: put solid ground beside and under every water tile`,
    );

  // secret walls: every group of them is part of a wall (solid beside or above it)
  const seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (tiles[i] !== TILE.FAKE || seen[i]) continue;
    const stack = [i];
    seen[i] = 1;
    let anchored = false;
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % W;
      const y = Math.floor(j / W);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const k = ny * W + nx;
        const c = tiles[k]!;
        // the floor under it doesn't count: a secret sits inside a wall or under a roof
        if ((isBlocking(c) || isSlope(c)) && dy !== 1) anchored = true;
        if (c === TILE.FAKE && !seen[k]) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    if (!anchored)
      problems.push(
        `the secret wall at ${i % W},${Math.floor(i / W)} stands on its own: make it part of a solid wall or hill`,
      );
  }
  return problems;
}
