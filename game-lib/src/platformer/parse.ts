/** Turns a level's ASCII rows into tile codes and a list of things to place. */
import type { LevelData } from "./data.ts";
import { levelRows } from "./layout.ts";
import { TILE, TILE_CHARS } from "./tiles.ts";

export const ENEMY_CHARS = {
  e: "walker",
  h: "hopper",
  b: "flyer",
  t: "shell",
  r: "roller",
  s: "spiny",
} as const;
export type EnemyKind = (typeof ENEMY_CHARS)[keyof typeof ENEMY_CHARS];

export interface Placement {
  readonly x: number;
  readonly y: number;
}
export interface EnemyPlacement extends Placement {
  readonly kind: EnemyKind;
}
export interface PickupPlacement extends Placement {
  readonly kind: "coin" | "lantern" | "heart" | "checkpoint" | "spring";
  /** For a lantern: 0, 1 or 2 by order of appearance, row by row. */
  readonly index: number;
}
export interface SignPlacement extends Placement {
  readonly key: string;
}
export interface DecoPlacement extends Placement {
  readonly look: string;
}

export interface ParsedLevel {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  readonly start: Placement;
  readonly goal: Placement | null;
  readonly enemies: readonly EnemyPlacement[];
  readonly pickups: readonly PickupPlacement[];
  readonly signs: readonly SignPlacement[];
  readonly deco: readonly DecoPlacement[];
  readonly lanternCount: number;
}

/**
 * A pickup, enemy, sign or decoration drawn inside water stands in water: its tile becomes water
 * when the nearest tiles to its left and right in the row are water, or the tile above is. So a
 * pool with dewdrops in it has no holes.
 */
function fillWaterUnderThings(
  rows: readonly string[],
  tiles: Uint8Array,
  width: number,
  height: number,
): void {
  for (let y = 0; y < height; y++) {
    const row = rows[y]!;
    for (let x = 0; x < width; x++) {
      const ch = row[x]!;
      if (ch === " " || TILE_CHARS[ch] !== undefined) continue;
      const above = y > 0 && tiles[(y - 1) * width + x] === TILE.WATER;
      const near = (dir: number): boolean => {
        for (let k = x + dir; k >= 0 && k < width; k += dir) {
          const c = row[k]!;
          if (c === " ") return false;
          const code = TILE_CHARS[c];
          if (code !== undefined) return code === TILE.WATER;
        }
        return false;
      };
      if (above || (near(-1) && near(1))) tiles[y * width + x] = TILE.WATER;
    }
  }
}

/** The characters in `rows`: `#` solid, `=` one-way, `~` ice, `^` spikes, `w` water, `c` crumble, `o` cloud, `f` fake wall, `P` start, `G` goal, `*` dewdrop, `L` lantern, `K` checkpoint, `S` spring, `H` heart, `1`-`9` signs, `e h b t r s` enemies. */
export function parseLevel(level: LevelData): ParsedLevel {
  const rows = levelRows(level);
  const height = rows.length;
  const width = rows[0]!.length;
  const tiles = new Uint8Array(width * height);
  const enemies: EnemyPlacement[] = [];
  const pickups: PickupPlacement[] = [];
  const signs: SignPlacement[] = [];
  const deco: DecoPlacement[] = [];
  let start: Placement = { x: 1.5, y: 1 };
  let goal: Placement | null = null;
  let lanterns = 0;
  for (let y = 0; y < height; y++) {
    const row = rows[y]!;
    for (let x = 0; x < width; x++) {
      const ch = row[x]!;
      const code = TILE_CHARS[ch];
      if (code !== undefined) {
        tiles[y * width + x] = code;
        continue;
      }
      // Things stand on the bottom edge of their tile: feet at y + 1.
      const at = { x: x + 0.5, y: y + 1 };
      if (ch === "P") start = at;
      else if (ch === "G") goal = at;
      else if (ch === "*") pickups.push({ ...at, y: y + 0.5, kind: "coin", index: 0 });
      else if (ch === "L") pickups.push({ ...at, y: y + 0.5, kind: "lantern", index: lanterns++ });
      else if (ch === "H") pickups.push({ ...at, y: y + 0.5, kind: "heart", index: 0 });
      else if (ch === "K") pickups.push({ ...at, kind: "checkpoint", index: 0 });
      else if (ch === "S") pickups.push({ ...at, kind: "spring", index: 0 });
      else if (ch >= "1" && ch <= "9") {
        const key = level.signs?.[ch];
        if (key) signs.push({ ...at, key });
      } else if (ch in ENEMY_CHARS) {
        enemies.push({ ...at, kind: ENEMY_CHARS[ch as keyof typeof ENEMY_CHARS] });
      } else {
        const look = level.deco?.[ch];
        if (look) deco.push({ ...at, look });
      }
    }
  }
  fillWaterUnderThings(rows, tiles, width, height);
  return {
    width,
    height,
    tiles,
    start,
    goal,
    enemies,
    pickups,
    signs,
    deco,
    lanternCount: lanterns,
  };
}
