/**
 * The bot test interface every game exposes (docs/plans/session-10.md, decision 6). Most of
 * it comes from the library per game family; a game adds facts and hints.
 */
import type { PadState } from "../core/input.ts";
import type { Scene } from "../scene/protocol.ts";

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
  scene(): Scene;
}
