/**
 * One race: the grid, a countdown, laps, bones, positions and the finish. The game is data
 * (`DOG_RACE`, `MEADOW`) on top of systems (track, racers, driver) that would live in the Forge
 * game library; this spike keeps them side by side.
 */
import { createRandom } from "./random.ts";
import {
  type Controls,
  type Racer,
  type RacerKind,
  BOOST,
  HANDLING,
  drive,
  moveRacer,
  newRacer,
  progressOf,
} from "./racer.ts";
import type { Scene, SceneSprite, SceneText, TrackShape } from "./scene.ts";
import type { TextKey } from "./text.ts";
import { type Track, buildTrack, headingAt, pointAt } from "./track.ts";
import { type Vec2, clamp, distance, scale, sub } from "./vec.ts";

export interface RaceConfig {
  readonly laps: number;
  /** Seconds; past it the race ends and the player has lost. */
  readonly timeLimit: number;
  readonly countdown: number;
  readonly player: { readonly tint: number };
  readonly rivals: readonly {
    readonly name: TextKey;
    readonly kind: RacerKind;
    readonly tint: number;
    readonly skill: number;
  }[];
  readonly bones: { readonly every: number; readonly respawn: number };
  readonly track: {
    readonly control: readonly (readonly [number, number])[];
    readonly width: number;
  };
}

/** A meadow circuit: a long start straight, a sweeping right, a chicane, a hairpin, back. */
export const MEADOW: RaceConfig["track"] = {
  width: 13,
  control: [
    [-30, 60],
    [30, 60],
    [85, 58],
    [122, 38],
    [130, 0],
    [110, -34],
    [72, -40],
    [44, -22],
    [12, -30],
    [-18, -58],
    [-58, -72],
    [-100, -58],
    [-112, -20],
    [-92, 8],
    [-60, 14],
    [-46, 34],
    [-72, 56],
  ],
};

/** "A dog racing a car against other dogs, collecting bones." */
export const DOG_RACE: RaceConfig = {
  laps: 3,
  timeLimit: 300,
  countdown: 3,
  player: { tint: 0xd9a066 },
  rivals: [
    { name: "name.car", kind: "car", tint: 0xd8312f, skill: 0.9 },
    { name: "name.rocket", kind: "dog", tint: 0x4f4f57, skill: 0.92 },
    { name: "name.pepper", kind: "dog", tint: 0xf2f2f2, skill: 0.88 },
    { name: "name.biscuit", kind: "dog", tint: 0x8a5a2b, skill: 0.84 },
  ],
  bones: { every: 24, respawn: 8 },
  track: MEADOW,
};

export interface Bone {
  readonly id: string;
  readonly pos: Vec2;
  active: boolean;
  respawnAt: number;
}

export type RacePhase = "countdown" | "racing" | "done";

export interface Race {
  readonly config: RaceConfig;
  readonly track: Track;
  readonly racers: readonly Racer[];
  readonly bones: readonly Bone[];
  readonly phase: RacePhase;
  /** Seconds since the countdown started. */
  readonly time: number;
  readonly frame: number;
  readonly player: Racer;
  /** One fixed step. */
  step(dt: number, controls: Controls): void;
  /** Finished racers by finish time, then the rest by distance. */
  standings(): Racer[];
  scene(): Scene;
  shape(): TrackShape;
}

export function createRace(config: RaceConfig, seed: number): Race {
  const random = createRandom(seed);
  const track = buildTrack(config.track.control, config.track.width, 1);
  const L = track.length;

  // The grid, two wide behind the line; the player starts in the middle of the pack.
  const entries = [
    ...config.rivals.slice(0, 2).map((r, i) => ({ ...r, id: `rival-${i}`, player: false })),
    {
      name: "name.player" as const,
      kind: "dog" as const,
      tint: config.player.tint,
      skill: 1,
      id: "player",
      player: true,
    },
    ...config.rivals.slice(2).map((r, i) => ({ ...r, id: `rival-${i + 2}`, player: false })),
  ];
  const racers = entries.map((e, i) =>
    newRacer({ ...e, s: L - 6 - Math.floor(i / 2) * 7, lateral: i % 2 === 0 ? 3 : -3 }, track),
  );
  const player = racers.find((r) => r.player)!;

  const bones: Bone[] = [];
  for (let s = 40, i = 0; s < L - 20; s += config.bones.every, i++) {
    const lateral = random.pick([-4, -2, 0, 2, 4]);
    bones.push({ id: `bone-${i}`, pos: pointAt(track, s, lateral), active: true, respawnAt: 0 });
  }

  let phase: RacePhase = "countdown";
  let time = 0;
  let frame = 0;
  let laneTimer = 0;
  const finishLine = config.laps * L;

  const standings = () =>
    [...racers].sort((a, b) => {
      if (a.finishedAt !== null && b.finishedAt !== null) return a.finishedAt - b.finishedAt;
      if (a.finishedAt !== null) return -1;
      if (b.finishedAt !== null) return 1;
      return progressOf(b, track) - progressOf(a, track);
    });

  function step(dt: number, controls: Controls): void {
    frame++;
    time += dt;
    if (phase === "countdown") {
      if (time >= config.countdown) phase = "racing";
      return;
    }

    // Rivals: pick lanes now and then, go for bones they can reach, keep a rubber band.
    laneTimer -= dt;
    const pickLanes = laneTimer <= 0;
    if (pickLanes) laneTimer = 1.5;
    const playerProgress = progressOf(player, track);
    for (const r of racers) {
      // The player's lane only steers the autopilot (the bot), never the player.
      if (r.player) {
        if (pickLanes) r.lane = aimLane(r, 0);
        continue;
      }
      r.pace = 1 + clamp((playerProgress - progressOf(r, track)) / 500, -0.06, 0.06);
      if (pickLanes) r.lane = aimLane(r, random.next());
    }

    for (const r of racers) {
      // After the finish, the player's dog trots on by itself.
      const c = r.player && r.finishedAt === null ? controls : drive(r, track);
      moveRacer(r, r.finishedAt !== null ? { ...c, throttle: c.throttle * 0.5 } : c, dt, track);
    }
    bump();

    for (const b of bones) {
      if (!b.active) {
        if (time >= b.respawnAt) b.active = true;
        continue;
      }
      // Bones are for dogs: the car drives straight over them.
      const taker = racers.find(
        (r) => r.kind === "dog" && distance(r.pos, b.pos) < HANDLING[r.kind].radius + 0.9,
      );
      if (taker) {
        b.active = false;
        b.respawnAt = time + config.bones.respawn;
        taker.bones += 1;
        taker.boost = BOOST.seconds;
      }
    }

    for (const r of racers) {
      if (r.finishedAt === null && progressOf(r, track) >= finishLine) r.finishedAt = time;
    }
    const allIn = racers.every((r) => r.finishedAt !== null);
    const playerIn = player.finishedAt !== null;
    if (allIn || (playerIn && time - player.finishedAt! > 20) || time >= config.timeLimit) {
      phase = "done";
    }
  }

  /** A rival's next lane: a bone within reach, room to pass, or a bit of wandering. */
  function aimLane(r: Racer, roll: number): number {
    if (r.kind !== "dog") return (roll - 0.5) * 4;
    const ahead = bones.find((b) => {
      if (!b.active) return false;
      const d = distance(b.pos, r.pos);
      return (
        d > 6 &&
        d < 30 &&
        Math.cos(Math.atan2(b.pos.y - r.pos.y, b.pos.x - r.pos.x) - r.heading) > 0.8
      );
    });
    // Rivals go for a bone now and then; the autopilot (roll 0) always does.
    if (ahead && roll < (r.player ? 1 : r.skill * 0.45)) {
      const side = sub(ahead.pos, pointAt(track, r.s + distance(ahead.pos, r.pos)));
      const left = headingAt(track, r.s) - Math.PI / 2;
      return side.x * Math.cos(left) + side.y * Math.sin(left);
    }
    const blocker = racers.find(
      (o) =>
        o !== r &&
        Math.abs(o.lateral - r.lateral) < 2.5 &&
        progressOf(o, track) - progressOf(r, track) > 0 &&
        progressOf(o, track) - progressOf(r, track) < 10,
    );
    if (blocker) return blocker.lateral + (blocker.lateral > 0 ? -3.5 : 3.5);
    return (roll - 0.5) * 6;
  }

  /** Racers push each other apart. */
  function bump(): void {
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i]!;
        const b = racers[j]!;
        const min = HANDLING[a.kind].radius + HANDLING[b.kind].radius;
        const d = distance(a.pos, b.pos);
        if (d >= min || d < 1e-6) continue;
        const push = scale(sub(a.pos, b.pos), ((min - d) / d) * 0.5);
        a.pos = { x: a.pos.x + push.x, y: a.pos.y + push.y };
        b.pos = { x: b.pos.x - push.x, y: b.pos.y - push.y };
        a.speed *= 0.98;
        b.speed *= 0.98;
      }
    }
  }

  function scene(): Scene {
    const order = standings();
    const place = order.indexOf(player) + 1;
    const sprites: SceneSprite[] = [
      ...bones
        .filter((b) => b.active)
        .map((b) => ({
          id: b.id,
          look: "bone" as const,
          x: b.pos.x,
          y: b.pos.y,
          angle: 0.6,
          tint: 0xfaf3dc,
        })),
      ...racers.map((r) => ({
        id: r.id,
        look: r.kind,
        x: r.pos.x,
        y: r.pos.y,
        angle: r.heading,
        tint: r.tint,
        ...(r.player ? { player: true } : {}),
        ...(r.boost > 0 ? { boost: r.boost / BOOST.seconds } : {}),
      })),
    ];
    const texts: SceneText[] = [
      {
        slot: "top-left",
        key: "hud.lap",
        args: [clamp(player.lap + 1, 1, config.laps), config.laps],
      },
      { slot: "top-left", key: "hud.place", args: [place, racers.length] },
      { slot: "top-right", key: "hud.time", args: [Math.max(0, time - config.countdown)] },
      { slot: "top-right", key: "hud.bones", args: [player.bones] },
    ];
    if (phase === "countdown") {
      texts.push({
        slot: "centre",
        key: "race.countdown",
        args: [Math.ceil(config.countdown - time)],
      });
      texts.push({ slot: "bottom", key: "hint.controls" });
    } else if (phase === "racing" && time - config.countdown < 1) {
      texts.push({ slot: "centre", key: "race.go" });
    } else if (phase === "racing" && player.finishedAt !== null) {
      texts.push({ slot: "centre", key: "race.finished", args: [place] });
    }
    if (phase === "done") {
      texts.push({ slot: "results", key: "results.title" });
      order.forEach((r, i) => {
        texts.push(
          r.finishedAt !== null
            ? {
                slot: "results",
                key: "results.row",
                args: [i + 1, { key: r.name }, r.finishedAt - config.countdown],
              }
            : { slot: "results", key: "results.row.racing", args: [i + 1, { key: r.name }] },
        );
      });
      texts.push({ slot: "bottom", key: "hint.restart" });
    }
    return {
      frame,
      camera: { x: player.pos.x, y: player.pos.y, zoom: 9 - clamp(player.speed, 0, 20) * 0.08 },
      sprites,
      texts,
    };
  }

  function shape(): TrackShape {
    const start = pointAt(track, 0);
    return {
      points: track.points.map((p) => [p.x, p.y] as const),
      width: track.width,
      start: { x: start.x, y: start.y, angle: headingAt(track, 0) },
    };
  }

  return {
    config,
    track,
    racers,
    bones,
    get phase() {
      return phase;
    },
    get time() {
      return time;
    },
    get frame() {
      return frame;
    },
    player,
    step,
    standings,
    scene,
    shape,
  };
}
