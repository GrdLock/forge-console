/**
 * A tiny version of the library's bot: play a level with the game's own pilot, headless, and
 * report crashes, softlocks and how long a step takes.
 */
import type { GameUnderTest, Outcome } from "./game.ts";

export interface BotReport {
  readonly outcome: Outcome;
  readonly seconds: number;
  readonly frames: number;
  readonly findings: readonly string[];
  /** Simulation time per step, in milliseconds. */
  readonly stepMs: { readonly mean: number; readonly max: number };
}

export interface BotOptions {
  readonly seed?: number;
  /** Give up after this much game time. */
  readonly maxSeconds?: number;
  /** A softlock: progress doesn't rise for this long. */
  readonly stallSeconds?: number;
  /** Clock for step timing (performance.now in a browser or Node). */
  readonly now?: () => number;
}

/** performance.now where there is one (browsers, Node); the library has no DOM types. */
const clock = (): number =>
  (globalThis as { performance?: { now(): number } }).performance?.now() ?? 0;

export function playLevel(game: GameUnderTest, level: string, options: BotOptions = {}): BotReport {
  const { seed = 1, maxSeconds = 600, stallSeconds = 10, now = clock } = options;
  const findings: string[] = [];
  let frames = 0;
  let total = 0;
  let max = 0;
  let best = -1;
  let bestAt = 0;
  try {
    game.start(level, { seed });
    while (game.status().outcome === "playing") {
      const pad = game.pilot();
      const t0 = now();
      game.step(pad);
      const ms = now() - t0;
      frames++;
      total += ms;
      max = Math.max(max, ms);
      const { progress, time } = game.status();
      if (progress > best + 0.001) {
        best = progress;
        bestAt = time;
      } else if (time - bestAt > stallSeconds && progress < 1) {
        findings.push(
          `softlock: no progress for ${stallSeconds} s at ${(progress * 100).toFixed(0)}%`,
        );
        break;
      }
      if (time > maxSeconds) {
        findings.push(`still playing after ${maxSeconds} s`);
        break;
      }
    }
  } catch (error) {
    findings.push(`crash: ${error instanceof Error ? error.message : String(error)}`);
  }
  const status = game.status();
  return {
    outcome: status.outcome,
    seconds: status.time,
    frames,
    findings,
    stepMs: { mean: frames ? total / frames : 0, max },
  };
}
