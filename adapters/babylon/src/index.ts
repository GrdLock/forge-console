/**
 * Runs game recipes on Babylon.js, with Havok physics. The only module allowed to import the
 * engine (CLAUDE.md rule 2). Recipes come in through `@forge/game-kit`; nothing here knows any
 * particular template, part or game.
 */
export const MODULE_NAME = "@forge/adapter-babylon";

export { type Animated, animate } from "./animation.ts";
export { NO_SOUND, type SoundPlayer, createBlipSound } from "./audio.ts";
export { babylonBotDriver } from "./bot-driver.ts";
export { applyCommand, type CommandTarget } from "./commands.ts";
export {
  type GameOptions,
  MAX_TICKS_PER_FRAME,
  type RunningGame,
  TICK,
  createGame,
} from "./game.ts";
export { type Hud, type MenuView, NO_HUD, createDomHud } from "./hud.ts";
export {
  type BrowserLike,
  DEAD_ZONE,
  type InputSource,
  createBrowserInput,
} from "./input/browser-input.ts";
export { type Havok, type HavokSource, loadHavok } from "./physics/havok.ts";
export { type AssetResolver, NO_ASSETS } from "./world/actors.ts";
export { type Effects, NO_EFFECTS, createEffects } from "./world/effects.ts";
export { type Lighting, type Quality, applySky } from "./world/lighting.ts";
export {
  EMPTY_MANIFEST,
  type LibraryManifest,
  type ModelEntry,
  type SoundEntry,
  fileUrl,
  libraryName,
} from "./library/manifest.ts";
export {
  type LoadOptions,
  type ModelLibrary,
  animationsOf,
  loadModelLibrary,
  modelLibraryFrom,
} from "./library/models.ts";
export {
  type LibrarySoundOptions,
  type LibrarySoundPlayer,
  createLibrarySound,
} from "./library/sounds.ts";
