/**
 * What `import … from "forge:lib"` gives a game: the library's public API. Everything a game
 * can do is something exported from here (safety layer 3). Games are mostly data; the code a
 * game writes is the few lines that say which kind of game it is and what extra rules it has.
 */
import type { PlatformerDefinition } from "./platformer/runtime.ts";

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
