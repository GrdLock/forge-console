/** What a game family gives the worker host: a factory from a loaded game to a running one. */
import type { GameUnderTest } from "../bot/interface.ts";
import type { PadState } from "./input.ts";
import type { Scene } from "../scene/protocol.ts";
import type { Scene3D } from "../scene/protocol3d.ts";

export interface StepOutput {
  /** Level scenes (a new level started) and the frame, in order. */
  readonly scenes: (Scene | Scene3D)[];
  /** A save to keep, when the game wants one stored. */
  readonly save?: unknown;
  /** The game asks to end (a "quit" from its own menu). */
  readonly exit?: boolean;
}

export interface GameInstance {
  step(pad: PadState): StepOutput;
  /** The bot interface, for the test bridge and the bot. */
  readonly test: GameUnderTest;
}

export interface RuntimeContext {
  /** What the game's entry module exported (`defineGame(...)`). */
  readonly definition: unknown;
  /** Data files by path, and the schema name of each. */
  readonly data: Readonly<Record<string, unknown>>;
  readonly schemas: Readonly<Record<string, string>>;
  readonly textKeys: ReadonlySet<string>;
  /** Characters in each text, by key (for a line typing in). */
  readonly textLengths?: Readonly<Record<string, number>>;
  /** The last save, or null. Not yet checked: the runtime cleans it. */
  readonly save: unknown;
  readonly seed: number;
  readonly assist: { readonly invulnerable: boolean };
  /** Play the game's gentle setting: softer frights (kid mode always plays so). */
  readonly gentle?: boolean;
  readonly maxSaveBytes: number;
}

export type RuntimeFactory = (ctx: RuntimeContext) => GameInstance;
