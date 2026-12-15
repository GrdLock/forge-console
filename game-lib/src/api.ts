/**
 * What `import … from "forge:lib"` gives a game: the library's public API. Everything a game
 * can do is something exported from here (safety layer 3). Games are mostly data; the code a
 * game writes is the few lines that say which kind of game it is and what extra rules it has.
 */
import type { AdventureDefinition } from "./adventure/runtime.ts";
import type { HorrorDefinition } from "./horror/runtime.ts";
import type { PlatformerDefinition } from "./platformer/runtime.ts";
import type { RacingDefinition } from "./racing/runtime.ts";
import type { ShooterDefinition } from "./shooter/runtime.ts";

export const version = "1.0";

export { clamp, lerp, approach, sign } from "./core/math.ts";

export interface PlatformerOptions {
  /** The look id of the player character (in `looks.json`). */
  readonly player: string;
  /** Names of story sequences (in `story.json`) played at the first start and after the finale. */
  readonly intro?: string;
  readonly ending?: string;
}

/** Declares a 2D platformer made of the package's levels, world map, shop and story. */
export function definePlatformer(options: PlatformerOptions): PlatformerDefinition {
  const def: PlatformerDefinition = {
    family: "platformer",
    player: String(options.player),
    ...(options.intro !== undefined ? { intro: String(options.intro) } : {}),
    ...(options.ending !== undefined ? { ending: String(options.ending) } : {}),
  };
  return Object.freeze(def);
}

export interface RacingOptions {
  /** Names of story sequences (in `story.json`) played at the first start and after the last cup. */
  readonly intro?: string;
  readonly ending?: string;
}

/** Declares a 3D racing game made of the package's tracks, racers, karts, cups and items. */
export function defineRacing(options: RacingOptions = {}): RacingDefinition {
  const def: RacingDefinition = {
    family: "racing",
    ...(options.intro !== undefined ? { intro: String(options.intro) } : {}),
    ...(options.ending !== undefined ? { ending: String(options.ending) } : {}),
  };
  return Object.freeze(def);
}

export interface AdventureOptions {
  /** The look id of the hero; `<id>-up` and `<id>-side` face the other ways. */
  readonly hero: string;
  /** Names of story sequences (in `story.json`) played at the first start and after the finale. */
  readonly intro?: string;
  readonly ending?: string;
}

/** Declares a top-down 2D adventure made of the package's areas, items, enemies, npcs and dialogue. */
export function defineAdventure(options: AdventureOptions): AdventureDefinition {
  const def: AdventureDefinition = {
    family: "adventure",
    hero: String(options.hero),
    ...(options.intro !== undefined ? { intro: String(options.intro) } : {}),
    ...(options.ending !== undefined ? { ending: String(options.ending) } : {}),
  };
  return Object.freeze(def);
}

export interface ShooterOptions {
  /** The look id of the craft (the hangar's colours are looks of their own). */
  readonly craft: string;
  /** Names of story sequences (in `story.json`) played at a new game and after the finale. */
  readonly intro?: string;
  readonly ending?: string;
}

/** Declares a vertical-scrolling 2D shooter made of the package's stages, enemies, patterns and bosses. */
export function defineShooter(options: ShooterOptions): ShooterDefinition {
  const def: ShooterDefinition = {
    family: "shooter",
    craft: String(options.craft),
    ...(options.intro !== undefined ? { intro: String(options.intro) } : {}),
    ...(options.ending !== undefined ? { ending: String(options.ending) } : {}),
  };
  return Object.freeze(def);
}

export interface HorrorOptions {
  /** Names of story sequences (in `story.json`) played before the first night and after the last. */
  readonly intro?: string;
  readonly ending?: string;
}

/** Declares a first-person night-survival game made of the package's building, nights and threats. */
export function defineHorror(options: HorrorOptions = {}): HorrorDefinition {
  const def: HorrorDefinition = {
    family: "horror",
    ...(options.intro !== undefined ? { intro: String(options.intro) } : {}),
    ...(options.ending !== undefined ? { ending: String(options.ending) } : {}),
  };
  return Object.freeze(def);
}

// ---- the general route (session 14b): a game of its own on the building blocks --------------
export { defineGame, GOALS } from "./general/runtime.ts";
export type {
  Goal,
  Status,
  PadView,
  Ctx,
  World2D,
  World3D,
  Block3D,
  SearchPilot,
  PilotSpec,
  GameSpec,
  CustomDefinition,
} from "./general/runtime.ts";
export type {
  Draw2D,
  Draw3D,
  SpriteOptions,
  TextOptions,
  PanelOptions,
  BarOptions,
  ObjectOptions,
} from "./general/draw.ts";
export {
  plain,
  clock,
  board,
  body2d,
  body3d,
  move,
  brain,
  turns,
  waves,
  beat,
  score,
  menu,
  camera,
} from "./general/index.ts";
export type * from "./general/index.ts";
