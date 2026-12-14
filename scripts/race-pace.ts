/**
 * How hard a racing game's rivals are, measured the way a good player would meet them: the
 * game's own pilot (a clean racing line, no mistakes) races each track against the rivals with
 * no help, and the finish is read from the bot interface's `facts`. Used by `pnpm games:pace`
 * and by tests/whizzwood-pace.test.ts.
 */
import {
  type Bundle,
  type GameUnderTest,
  NO_BUTTONS,
  createRacingRuntime,
  defineRacing,
} from "@forge/game-lib";

export interface PaceRun {
  readonly track: string;
  readonly cls: string;
  readonly seed: number;
  /** The pilot's finishing place, 1 first. */
  readonly place: number;
  /** Seconds the pilot finished ahead of the best rival (negative: behind the first to finish). */
  readonly lead: number;
  /** The pilot's race time, seconds. */
  readonly time: number;
  /** Times the pilot's place changed during the race (sampled twice a second). */
  readonly changes: number;
  /** Mean number of rivals within two seconds of the pilot. */
  readonly near: number;
  /** Share of the race (0 to 1) with at least two rivals within two seconds. */
  readonly pack: number;
  /** `lead` as a share of the race time. */
  readonly leadShare: number;
}

export function pilotGame(bundle: Bundle, seed: number): GameUnderTest {
  return createRacingRuntime({
    definition: defineRacing({ intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([path, d]) => [path, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    save: null,
    seed,
    assist: { invulnerable: false },
    maxSaveBytes: 4096,
  }).test;
}

/** One race: the pilot, no assist, the class's rivals. `zoom` is the game's middle class. */
export function racePilot(
  bundle: Bundle,
  track: string,
  cls: string,
  seed: number,
  maxSeconds = 400,
): PaceRun {
  const game = pilotGame(bundle, seed);
  game.start(`${track}:${cls}`, { seed, assist: { invulnerable: false } });
  let last = 0;
  let changes = 0;
  let near = 0;
  let packed = 0;
  let samples = 0;
  let time = maxSeconds;
  for (let i = 0; i < maxSeconds * 60; i++) {
    game.step(game.pilot() ?? NO_BUTTONS);
    const st = game.status();
    if (st.outcome === "won") {
      time = st.time;
      break;
    }
    if (i % 30 === 0 && st.time > 5) {
      const f = game.facts();
      const place = Number(f.place);
      if (last && place !== last) changes++;
      last = place;
      near += Number(f.near);
      if (Number(f.near) >= 2) packed++;
      samples++;
    }
  }
  const f = game.facts();
  const lead = Number(f.lead);
  return {
    track,
    cls,
    seed,
    place: Number(f.place),
    lead,
    time,
    changes,
    near: samples ? near / samples : 0,
    pack: samples ? packed / samples : 0,
    leadShare: lead / time,
  };
}

export const mean = (xs: readonly number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
