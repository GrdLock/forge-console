/**
 * The playtest itself (session 14): the bot plays each level of a built package with the game's
 * own pilot, with and without the assist, adds the depth report and the facts, and checks every
 * scene it draws against the scene boundary. It is handed a way to make the game, so the same
 * code runs inside the SES child (`child.ts`) and, for tests, in-process.
 */
import {
  type Bundle,
  type GameInstance,
  type GameUnderTest,
  NO_BUTTONS,
  checkFrameScene,
  checkFrameScene3d,
  checkLevelScene,
  checkLevelScene3d,
  playLevel,
  playWithDepth,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";

export interface PlaytestRequest {
  readonly bundle: Bundle;
  /** Levels to play (ids from the game's own list); all of them when left out. */
  readonly levels?: readonly string[];
  readonly seed?: number;
  /** Kid mode plays the game's gentle setting. */
  readonly gentle?: boolean;
  /** The pilot's time limit per level, in game seconds. */
  readonly maxSeconds?: number;
}

export interface LevelFinding {
  readonly kind: "crash" | "unsafe-start" | "unwinnable" | "softlock" | "flat" | "scene";
  readonly detail: string;
}

export interface LevelReport {
  readonly level: string;
  /** The pilot finished it with the assist (the route check). */
  readonly won: boolean;
  readonly seconds: number;
  readonly findings: readonly LevelFinding[];
  /** The same pilot without the assist: how hard it is (information, never a finding). */
  readonly unassisted: { readonly won: boolean; readonly hurt: number; readonly seconds: number };
  readonly depth: Readonly<Record<string, unknown>> | null;
  readonly facts: Readonly<Record<string, number | string | boolean>>;
}

export interface PlaytestReport {
  /** The game's levels in play order (as the game lists them). */
  readonly levels: readonly string[];
  readonly reports: readonly LevelReport[];
  /** The game could not even be made (bad code, a runtime that refused the data). */
  readonly error?: string;
}

/** Makes a fresh game instance for this bundle; `assist` makes the player unhurtable. */
export type InstanceFor = (assist: boolean) => GameInstance;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function playtestGame(instanceFor: InstanceFor, request: PlaytestRequest): PlaytestReport {
  const { bundle } = request;
  const is3d = bundle.manifest.dimension === "3d";
  const vocab = vocabularyFor(bundle);
  const faultsOf = (scene: unknown, level: boolean): readonly string[] => {
    if (is3d) return (level ? checkLevelScene3d : checkFrameScene3d)(scene, vocab).faults;
    return (level ? checkLevelScene : checkFrameScene)(scene, vocab).faults;
  };

  let assisted: GameInstance;
  let plain: GameInstance;
  let levels: string[];
  try {
    assisted = instanceFor(true);
    plain = instanceFor(false);
    levels = assisted.test.levels();
  } catch (e) {
    return { levels: [], reports: [], error: `the game did not start: ${message(e)}` };
  }
  const wanted = request.levels ? levels.filter((l) => request.levels!.includes(l)) : levels;
  const unknown = (request.levels ?? []).filter((l) => !levels.includes(l));
  const seed = request.seed ?? 1;
  const maxSeconds = request.maxSeconds ?? 240;

  const reports: LevelReport[] = wanted.map((level) =>
    playOne(assisted, plain, level, seed, maxSeconds, faultsOf),
  );
  for (const level of unknown)
    reports.push({
      level,
      won: false,
      seconds: 0,
      findings: [{ kind: "crash", detail: `the game has no level "${level}"` }],
      unassisted: { won: false, hurt: 0, seconds: 0 },
      depth: null,
      facts: {},
    });
  return { levels, reports };
}

function playOne(
  assisted: GameInstance,
  plain: GameInstance,
  level: string,
  seed: number,
  maxSeconds: number,
  faultsOf: (scene: unknown, level: boolean) => readonly string[],
): LevelReport {
  const sceneFaults = new Set<string>();
  const note = (faults: readonly string[]) => {
    for (const f of faults) if (sceneFaults.size < 8) sceneFaults.add(f);
  };
  // the level's own scene: start it and take one step, which sends the level once
  try {
    assisted.test.start(level, { seed, assist: { invulnerable: true } });
    for (const scene of assisted.step(NO_BUTTONS).scenes)
      note(faultsOf(scene, scene.type === "level" || scene.type === "level3d"));
  } catch (e) {
    return {
      level,
      won: false,
      seconds: 0,
      findings: [{ kind: "crash", detail: message(e) }],
      unassisted: { won: false, hurt: 0, seconds: 0 },
      depth: null,
      facts: {},
    };
  }
  let frames = 0;
  const onFrame = (g: GameUnderTest) => {
    if (frames++ % 30) return;
    try {
      note(faultsOf(g.scene(), false));
    } catch (e) {
      note([`scene() failed: ${message(e)}`]);
    }
  };
  const run = playWithDepth(assisted.test, level, { seed, maxSeconds, onFrame });
  const facts = ((): Record<string, number | string | boolean> => {
    try {
      return assisted.test.facts();
    } catch {
      return {};
    }
  })();
  const loose = playLevel(plain.test, level, {
    seed,
    assist: false,
    maxSeconds: Math.min(maxSeconds, 120),
  });
  const findings: LevelFinding[] = [
    ...run.findings.map((f) => ({ kind: f.kind, detail: f.detail })),
    ...[...sceneFaults].map((detail) => ({ kind: "scene" as const, detail })),
  ];
  return {
    level,
    won: run.won,
    seconds: Math.round(run.seconds * 10) / 10,
    findings,
    unassisted: {
      won: loose.won,
      hurt: loose.hurt,
      seconds: Math.round(loose.seconds * 10) / 10,
    },
    depth: run.depth ? { ...run.depth.measures } : null,
    facts,
  };
}

/** Findings that stop a level being accepted (`flat` blocks only when `flatBlocks`). */
export function blockingFindings(report: LevelReport, flatBlocks = false): readonly LevelFinding[] {
  return report.findings.filter((f) => f.kind !== "flat" || flatBlocks);
}
