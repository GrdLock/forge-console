/**
 * The bot test interface every game exposes (docs/plans/session-10.md, decision 6), here for
 * the dog race. The library would give most of it; a game adds facts and hints.
 */
import { type Race, type RaceConfig, DOG_RACE, createRace } from "./race.ts";
import { type Controls, drive } from "./racer.ts";
import type { Scene, TrackShape } from "./scene.ts";
import { clamp } from "./vec.ts";

/** The device pad, by position: A is the south button. */
export interface PadState {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly a: boolean;
  readonly b: boolean;
  readonly start: boolean;
}

export const NO_BUTTONS: PadState = {
  up: false,
  down: false,
  left: false,
  right: false,
  a: false,
  b: false,
  start: false,
};

export type Outcome = "playing" | "won" | "lost";

export interface GameStatus {
  readonly outcome: Outcome;
  readonly level: string;
  /** Seconds since the level started. */
  readonly time: number;
  /** 0 to 1 within the level; the bot calls it a softlock when this stops rising. */
  readonly progress: number;
}

export interface GameUnderTest {
  levels(): string[];
  start(level: string, options: { seed: number; assist?: { invulnerable?: boolean } }): void;
  /** One fixed 1/60 s tick; nothing is drawn. */
  step(pad: PadState): void;
  status(): GameStatus;
  /** The game's own autopilot for this moment. */
  pilot(): PadState;
  /** What the game has, to check against the request ("where are the rival dogs?"). */
  facts(): Record<string, number | string | boolean>;
  scene(): Scene;
}

/** The dog race, with the extra bits the dev page needs (the track's shape). */
export interface DogRaceGame extends GameUnderTest {
  shape(): TrackShape;
  readonly race: Race;
}

export const STEP = 1 / 60;
/** Finishing in the top three counts as a win. */
export const PODIUM = 3;

/** Pad to controls: up or A runs, down or B brakes, left and right steer. */
export const padToControls = (pad: PadState): Controls => ({
  steer: (pad.right ? 1 : 0) - (pad.left ? 1 : 0),
  throttle: pad.up || pad.a ? 1 : 0,
  brake: pad.down || pad.b ? 1 : 0,
});

export function createDogRaceGame(config: RaceConfig = DOG_RACE): DogRaceGame {
  let race = createRace(config, 1);
  let seed = 1;
  let startHeld = false;
  return {
    get race() {
      return race;
    },
    levels: () => ["meadow"],
    start(level, options) {
      if (level !== "meadow") throw new Error(`no level ${level}`);
      seed = options.seed;
      race = createRace(config, seed);
    },
    step(pad) {
      // Start after the results begins the next race.
      if (race.phase === "done" && pad.start && !startHeld) race = createRace(config, ++seed);
      startHeld = pad.start;
      race.step(STEP, padToControls(pad));
    },
    status() {
      const p = race.player;
      const place = race.standings().indexOf(p) + 1;
      const outcome: Outcome =
        race.phase !== "done"
          ? "playing"
          : p.finishedAt !== null && place <= PODIUM
            ? "won"
            : "lost";
      const done = p.lap * race.track.length + p.s;
      return {
        outcome,
        level: "meadow",
        time: race.time,
        progress: clamp(done / (config.laps * race.track.length), 0, 1),
      };
    },
    pilot() {
      const c = drive(race.player, race.track);
      return {
        ...NO_BUTTONS,
        left: c.steer < -0.15,
        right: c.steer > 0.15,
        up: c.throttle > 0,
        down: c.brake > 0,
      };
    },
    facts() {
      const rivals = race.racers.filter((r) => !r.player);
      return {
        "player.kind": race.player.kind,
        "rivals.dog": rivals.filter((r) => r.kind === "dog").length,
        "rivals.car": rivals.filter((r) => r.kind === "car").length,
        "pickups.bone": race.bones.length,
        laps: config.laps,
        "track.metres": Math.round(race.track.length),
      };
    },
    scene: () => race.scene(),
    shape: () => race.shape(),
  };
}
