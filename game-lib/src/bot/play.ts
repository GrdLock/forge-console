/**
 * The auto-test bot: plays a level with the game's own pilot and reports what went wrong.
 * Findings block a game from being saved (unwinnable, softlock, unsafe start, crash).
 */
import { NO_BUTTONS } from "../core/input.ts";
import type { GameUnderTest, LevelDepth } from "./interface.ts";

export type FindingKind = "crash" | "unsafe-start" | "unwinnable" | "softlock" | "flat";
export interface Finding {
  readonly kind: FindingKind;
  readonly level: string;
  readonly detail: string;
}
export interface PlayResult {
  readonly level: string;
  readonly won: boolean;
  readonly seconds: number;
  readonly hurt: number;
  readonly findings: readonly Finding[];
}

export interface PlayOptions {
  readonly seed?: number;
  /** Nothing hurts: the route check. Without it the same pilot reports how hard the level is. */
  readonly assist?: boolean;
  readonly maxSeconds?: number;
  /** A stretch of this many seconds with no progress is a softlock. */
  readonly stuckSeconds?: number;
  readonly onFrame?: (game: GameUnderTest) => void;
}

export function playLevel(
  game: GameUnderTest,
  level: string,
  options: PlayOptions = {},
): PlayResult {
  const findings: Finding[] = [];
  const maxSeconds = options.maxSeconds ?? 240;
  const stuck = options.stuckSeconds ?? 40;
  let seconds = 0;
  try {
    game.start(level, {
      seed: options.seed ?? 1,
      assist: { invulnerable: options.assist ?? true },
    });
    let best = 0;
    let bestAt = 0;
    const frames = Math.ceil(maxSeconds * 60);
    for (let i = 0; i < frames; i++) {
      game.step(game.pilot() ?? NO_BUTTONS);
      options.onFrame?.(game);
      const st = game.status();
      seconds = i / 60;
      if (st.outcome === "won") return { level, won: true, seconds, hurt: st.hurt, findings };
      if (i === 120 && st.hurt > 0 && !options.assist) {
        findings.push({ kind: "unsafe-start", level, detail: "hurt in the first two seconds" });
      }
      if (st.progress > best + 0.005) {
        best = st.progress;
        bestAt = seconds;
      } else if (seconds - bestAt > stuck) {
        findings.push({
          kind: "softlock",
          level,
          detail: `no progress for ${stuck}s at ${Math.round(best * 100)}%${where(game)}`,
        });
        break;
      }
    }
    if (!findings.length)
      findings.push({
        kind: "unwinnable",
        level,
        detail: `not finished in ${maxSeconds}s${where(game)}`,
      });
  } catch (error) {
    findings.push({
      kind: "crash",
      level,
      detail: error instanceof Error ? error.message : "crashed",
    });
  }
  const hurt = (() => {
    try {
      return game.status().hurt;
    } catch {
      return 0;
    }
  })();
  return { level, won: false, seconds, hurt, findings };
}

/**
 * What the game says about itself where the pilot gave up (its task, room, position…), so
 * whoever fixes the level knows where to look. Empty when the game can't say.
 */
function where(game: GameUnderTest): string {
  try {
    const facts = Object.entries(game.facts())
      .filter(([, v]) => v !== "" && v !== false)
      .map(([k, v]) => `${k} ${String(v)}`)
      .join(", ");
    return facts ? ` (${facts.slice(0, 400)})` : "";
  } catch {
    return "";
  }
}

export interface DepthResult extends PlayResult {
  readonly depth: LevelDepth | null;
}

/**
 * Plays a level with the assist (the route check) and adds its depth: a level below what it
 * claims is a `flat` finding. Built-in games must have none; for AI games it is a warning.
 */
export function playWithDepth(
  game: GameUnderTest,
  level: string,
  options: PlayOptions = {},
): DepthResult {
  const result = playLevel(game, level, { ...options, assist: true });
  const depth = ((): LevelDepth | null => {
    // measured with more runs of the pilot: worth it only for a level that can be finished
    if (!result.won) return null;
    try {
      return game.depth?.() ?? null;
    } catch {
      return null;
    }
  })();
  const flat: Finding[] = (depth?.problems ?? []).map((detail) => ({
    kind: "flat",
    level,
    detail,
  }));
  return { ...result, findings: [...result.findings, ...flat], depth };
}
