/**
 * The bot test interface every game exposes (docs/plans/session-10.md, decision 6). Most of
 * it comes from the library per game family; a game adds facts and hints.
 */
import type { PadState } from "../core/input.ts";
import type { Scene } from "../scene/protocol.ts";
import type { Scene3D } from "../scene/protocol3d.ts";

export type Outcome = "playing" | "won" | "lost";

export interface GameStatus {
  readonly outcome: Outcome;
  readonly level: string;
  /** Seconds since the level started. */
  readonly time: number;
  /** 0 to 1 within the level; the bot calls it a softlock when this stops rising. */
  readonly progress: number;
  /** Times the player was hurt in this level. */
  readonly hurt: number;
}

export interface StartOptions {
  readonly seed: number;
  readonly assist?: { readonly invulnerable?: boolean };
}

/** How much a level has in it, for the depth report (each game family names its own measures). */
export interface LevelDepth {
  /** Named measures for the report's table. */
  readonly measures: Readonly<Record<string, number | string | boolean | readonly string[]>>;
  /** Where the level falls short of what it claims (its challenge band); each is a `flat` finding. */
  readonly problems: readonly string[];
}

export interface GameUnderTest {
  levels(): string[];
  start(level: string, options: StartOptions): void;
  /** One fixed 1/60 s tick; nothing is drawn. */
  step(pad: PadState): void;
  status(): GameStatus;
  /** The game's own autopilot for this moment. */
  pilot(): PadState;
  /** What the game has, to check against the request ("where are the rival dogs?"). */
  facts(): Record<string, number | string | boolean>;
  /** What would be drawn now. */
  scene(): Scene | Scene3D;
  /** The depth of the level last started, with what the run so far measured; null when unknown. */
  depth?(): LevelDepth | null;
}
