/**
 * Every piece of text a player will see in a game, so the safety filter can screen it
 * (strictly in kid mode) before the game can be played. Parts declare their text fields; see
 * kit/player-text.ts. The test in text.test.ts walks the schema to make sure none is missed.
 */
import { defaultKit } from "../kit/builtin.ts";
import type { PlayerText } from "../kit/player-text.ts";
import type { Recipe } from "./schema.ts";

export type { PlayerText } from "../kit/player-text.ts";

export const collectPlayerText = (recipe: Recipe): PlayerText[] =>
  defaultKit.collectPlayerText(recipe);
