/**
 * Turns a shooter's data files into what the game runs on: each stage's rows (or layout pieces)
 * and legend become a grid of aerial tile codes and a list of ground parts.
 */
import type { RuntimeContext } from "../core/runtime.ts";
import {
  type BossSpec,
  type EnemySpec,
  type HangarSpec,
  type PatternSpec,
  type StageSpec,
  type StoryFile,
  type Tuning,
  type WeaponsFile,
  type WorldSpec,
  bossesFileSchema,
  enemiesFileSchema,
  hangarSchema,
  patternsFileSchema,
  stageSchema,
  storyFileSchema,
  tuningSchema,
  weaponsFileSchema,
  worldSchema,
} from "./data.ts";
import { AERIAL, AERIAL_CHARS } from "./tiles.ts";

export interface GroundPart {
  readonly enemy: string;
  readonly x: number;
  readonly y: number;
  readonly fire?: readonly string[] | undefined;
  readonly beat?: string | undefined;
  readonly fork?: readonly [number, number] | undefined;
  readonly feather?: boolean | undefined;
}

export interface Stage {
  readonly id: string;
  readonly spec: StageSpec;
  readonly width: number;
  readonly height: number;
  /** Row-major aerial codes. */
  readonly tiles: Uint8Array;
  readonly parts: readonly GroundPart[];
  /** Characters in the rows that are neither tiles nor in the legend. */
  readonly unknown: readonly string[];
}

export interface Catalog {
  readonly world: WorldSpec;
  readonly stages: ReadonlyMap<string, Stage>;
  readonly enemies: Readonly<Record<string, EnemySpec>>;
  readonly patterns: Readonly<Record<string, PatternSpec>>;
  readonly weapons: WeaponsFile;
  readonly bosses: Readonly<Record<string, BossSpec>>;
  readonly story: StoryFile;
  readonly tuning: Tuning;
  readonly hangar: HangarSpec;
}

/** The rows of a stage: its `rows`, or its layout drawn out (a piece's spaces leave what is under it). */
export function stageRows(spec: StageSpec): string[] {
  if (spec.rows) return [...spec.rows];
  const L = spec.layout!;
  const grid = Array.from({ length: L.height }, () => Array<string>(L.width).fill(L.fill));
  for (const piece of L.pieces)
    piece.rows.forEach((line, dy) => {
      const y = piece.y + dy;
      if (y >= L.height) return;
      for (let dx = 0; dx < line.length; dx++) {
        const x = piece.x + dx;
        // in a piece "!" clears to open sky (a space leaves what is under it)
        if (x < L.width && line[dx] !== " ") grid[y]![x] = line[dx] === "!" ? " " : line[dx]!;
      }
    });
  return grid.map((r) => r.join(""));
}

export function buildStage(id: string, spec: StageSpec): Stage {
  const rows = stageRows(spec);
  const width = Math.max(...rows.map((r) => r.length));
  const height = rows.length;
  const tiles = new Uint8Array(width * height);
  const parts: GroundPart[] = [];
  const unknown = new Set<string>();
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const c = row[x] ?? " ";
      const legend = spec.legend[c];
      if (legend) {
        tiles[y * width + x] = AERIAL_CHARS[legend.ground] ?? AERIAL.GRASS;
        parts.push({ enemy: legend.enemy, x: x + 0.5, y: y + 0.5, feather: legend.feather });
      } else if (c in AERIAL_CHARS) tiles[y * width + x] = AERIAL_CHARS[c]!;
      else unknown.add(c);
    }
  });
  for (const p of spec.parts) parts.push(p);
  return { id, spec, width, height, tiles, parts, unknown: [...unknown] };
}

/** Every data file of one schema, by path. */
function bySchema(
  ctx: Pick<RuntimeContext, "data" | "schemas">,
  schema: string,
): [string, unknown][] {
  return Object.entries(ctx.data).filter(([path]) => ctx.schemas[path] === schema);
}

/** Loads and checks a shooter's data; throws (the game won't start) when something is missing. */
export function loadCatalog(ctx: Pick<RuntimeContext, "data" | "schemas">): Catalog {
  const one = <T>(schema: string, parse: (v: unknown) => T, fallback?: T): T => {
    const files = bySchema(ctx, schema);
    if (!files.length) {
      if (fallback !== undefined) return fallback;
      throw new Error(`no ${schema} file`);
    }
    return parse(files[0]![1]);
  };
  const merged = <T>(
    schema: string,
    parse: (v: unknown) => Record<string, T>,
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [, v] of bySchema(ctx, schema)) Object.assign(out, parse(v));
    return out;
  };
  const world = one("shooter.world", (v) => worldSchema.parse(v));
  const stages = new Map<string, Stage>();
  for (const [path, v] of bySchema(ctx, "shooter.stage")) {
    const sid = path.replace(/^.*\//, "").replace(/\.json$/, "");
    stages.set(sid, buildStage(sid, stageSchema.parse(v)));
  }
  for (const s of world.stages)
    if (!stages.has(s)) throw new Error(`world names stage ${s}, which is missing`);
  if (world.bonus && !stages.has(world.bonus))
    throw new Error(`the bonus stage ${world.bonus} is missing`);
  return {
    world,
    stages,
    enemies: merged("shooter.enemies", (v) => enemiesFileSchema.parse(v)),
    patterns: merged("shooter.patterns", (v) => patternsFileSchema.parse(v)),
    weapons: one("shooter.weapons", (v) => weaponsFileSchema.parse(v)),
    bosses: merged("shooter.bosses", (v) => bossesFileSchema.parse(v)),
    story: one("shooter.story", (v) => storyFileSchema.parse(v), { sequences: {} }),
    tuning: one("shooter.tuning", (v) => tuningSchema.parse(v), tuningSchema.parse({})),
    hangar: one("shooter.hangar", (v) => hangarSchema.parse(v)),
  };
}

/** Stages in play order: the story's, then the bonus. */
export function stageOrder(cat: Catalog): string[] {
  return [...cat.world.stages, ...(cat.world.bonus ? [cat.world.bonus] : [])];
}
