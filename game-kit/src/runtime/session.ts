/** Starting a game with the default kit. The session itself is in engine.ts. */
import { defaultKit } from "../kit/builtin.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { GameSession, SessionOptions } from "./engine.ts";

export {
  type GameSession,
  MAX_FRAME_TIME,
  ONE_SHOT_TIME,
  PLAYER_ANIMATIONS,
  type PlayerAnimation,
  SCRIPT_STEPS_PER_FRAME,
  SCRIPT_STEPS_PER_RUN,
  type SessionOptions,
  type SessionSnapshot,
} from "./engine.ts";

/** Start a game from a validated recipe (see validateRecipe), with save data from an earlier play. */
export const createSession = (recipe: Recipe, options?: SessionOptions): GameSession =>
  defaultKit.createSession(recipe, options);
