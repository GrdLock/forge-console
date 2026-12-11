/**
 * Levels, as an adapter builds them. Recipe format v1 has one level, "main": the whole
 * recipe. Later formats add more, and `level.load` / `level.unload` commands switch between
 * them; adapters already build every level, the first included, through `levelContent`.
 */
import type { Vec3 } from "../math/vec3.ts";
import type { ExpandedEntity, ExpandedLevelObject, ExpandedRecipe } from "../recipe/expand.ts";

/** The id of the only level in a format v1 recipe. */
export const MAIN_LEVEL = "main";

export interface LevelContent {
  readonly id: string;
  readonly level: readonly ExpandedLevelObject[];
  readonly entities: readonly ExpandedEntity[];
  /** Where the player starts in this level (feet) and which way they face, degrees. */
  readonly spawn: Vec3;
  readonly yaw: number;
}

/** What to build for a level id, or undefined if the game has no such level. */
export function levelContent(game: ExpandedRecipe, id: string): LevelContent | undefined {
  if (id !== MAIN_LEVEL) return undefined;
  return {
    id,
    level: game.level,
    entities: game.entities,
    spawn: game.player.spawn,
    yaw: game.player.yaw,
  };
}

/** The ids of every level in a game (format v1: always just main). */
export const levelIds = (game: ExpandedRecipe): readonly string[] =>
  [MAIN_LEVEL].filter((id) => levelContent(game, id));
