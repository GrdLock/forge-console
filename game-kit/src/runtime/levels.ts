/**
 * Levels, as an adapter builds them. The top-level `level`, `entities`, spawn and goal of a
 * recipe are level "main"; format 2 adds more in `levels`. Adapters build the main level at
 * the start, and `level.load` / `level.unload` commands switch between levels, each built
 * through `levelContent`.
 */
import type { Vec3 } from "../math/vec3.ts";
import type { ExpandedEntity, ExpandedLevelObject, ExpandedRecipe } from "../recipe/expand.ts";
import type { PartSettings } from "../recipe/schema.ts";

/** The id of the top-level level, the one every game starts in (unless a save says otherwise). */
export const MAIN_LEVEL = "main";

export interface LevelContent {
  readonly id: string;
  readonly title?: string | undefined;
  readonly level: readonly ExpandedLevelObject[];
  readonly entities: readonly ExpandedEntity[];
  /** Where the player starts in this level (feet) and which way they face, degrees. */
  readonly spawn: Vec3;
  readonly yaw: number;
  /** Meeting it finishes the level; a level without one is left only by `goto`. */
  readonly goal?: PartSettings | undefined;
  /** Where the goal leads; none means meeting it wins the game. */
  readonly next?: string | undefined;
  readonly sky: ExpandedRecipe["world"]["sky"];
  readonly music?: string | undefined;
  /** Where it is written in the recipe, e.g. `levels[1]` ("" for main). */
  readonly source: string;
}

/** Every level of a game: main first, then `levels` in order. */
export function allLevels(game: ExpandedRecipe): LevelContent[] {
  const main: LevelContent = {
    id: MAIN_LEVEL,
    level: game.level,
    entities: game.entities,
    spawn: game.player.spawn,
    yaw: game.player.yaw,
    goal: game.goal,
    next: game.next,
    sky: game.world.sky,
    music: game.world.music,
    source: "",
  };
  return [
    main,
    ...(game.levels ?? []).map((l, i) => ({
      ...l,
      sky: l.sky ?? game.world.sky,
      music: l.music ?? game.world.music,
      source: `levels[${i}].`,
    })),
  ];
}

/** What to build for a level id, or undefined if the game has no such level. */
export const levelContent = (game: ExpandedRecipe, id: string): LevelContent | undefined =>
  allLevels(game).find((l) => l.id === id);

/** The ids of every level in a game, main first. */
export const levelIds = (game: ExpandedRecipe): readonly string[] =>
  allLevels(game).map((l) => l.id);

/**
 * The game as one level sees it: that level's objects, entities, spawn and goal in the
 * top-level places, so goals and checks written for one level work in any of them.
 */
export function scopedGame(game: ExpandedRecipe, content: LevelContent): ExpandedRecipe {
  if (content.id === MAIN_LEVEL) return game;
  return {
    ...game,
    level: [...content.level],
    entities: [...content.entities],
    player: { ...game.player, spawn: content.spawn, yaw: content.yaw },
    goal: (content.goal ?? game.goal) as ExpandedRecipe["goal"],
  };
}
