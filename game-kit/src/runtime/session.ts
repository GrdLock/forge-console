/** Starting a game with the default kit. The session itself is in engine.ts. */
import { defaultKit } from "../kit/builtin.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { GameSession } from "./engine.ts";

export {
  type GameSession,
  MAX_FRAME_TIME,
  ONE_SHOT_TIME,
  PLAYER_ANIMATIONS,
  type PlayerAnimation,
  type SessionSnapshot,
} from "./engine.ts";

/** Start a game from a validated recipe (see validateRecipe). */
export const createSession = (recipe: Recipe): GameSession => defaultKit.createSession(recipe);
