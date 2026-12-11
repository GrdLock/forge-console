/**
 * A tiny stand-in for an engine adapter, for tests now and the auto-test bot later. It moves
 * the player with the velocity the session asks for and lands it on top of solid boxes
 * (rotation is ignored). No walls, no slopes: good enough to play recipes headless. It builds
 * every level and keeps only the loaded one solid (`level.load`, `level.unload`).
 */
import { type GameInput, NO_INPUT } from "../input.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { ExpandedRecipe } from "../recipe/expand.ts";
import type { FrameResult, KitFrameObservations } from "../runtime/commands.ts";
import { MAIN_LEVEL, allLevels } from "../runtime/levels.ts";
import type { GameSession } from "../runtime/session.ts";

interface Solid {
  readonly level: string;
  position: Vec3;
  readonly size: Vec3;
  visible: boolean;
  removed: boolean;
}

export interface FakeWorld {
  observe(): KitFrameObservations;
  /** Carry out a frame's commands and move the player for `dt` seconds. */
  apply(result: FrameResult, dt: number): void;
  /** Put the player somewhere directly (test shortcut). */
  place(position: Vec3): void;
  readonly player: { position: Vec3; velocity: Vec3; grounded: boolean };
  /** The level built now, or null between `level.unload` and `level.load`. */
  readonly level: string | null;
}

export function createFakeWorld(game: ExpandedRecipe): FakeWorld {
  const solids = new Map<string, Solid>();
  let loaded: string | null = MAIN_LEVEL;
  /** Build a level as written (a reloaded level starts fresh, as in an adapter). */
  const build = (id: string) => {
    const content = allLevels(game).find((l) => l.id === id);
    for (const obj of content?.level ?? []) {
      if (obj.role !== "solid") continue;
      solids.set(obj.id, {
        level: id,
        position: obj.motion ? obj.motion.path[0]! : obj.position,
        size: obj.size,
        visible: !obj.hidden,
        removed: false,
      });
    }
  };
  build(MAIN_LEVEL);
  const player = { position: game.player.spawn, velocity: [0, 0, 0] as Vec3, grounded: false };

  /** Top of a solid under (x, z), if any, between `low` and `high`. */
  function groundBetween(x: number, z: number, low: number, high: number): number | null {
    let best: number | null = null;
    for (const s of solids.values()) {
      if (!s.visible || s.removed) continue;
      const top = s.position[1] + s.size[1] / 2;
      const inside =
        Math.abs(x - s.position[0]) <= s.size[0] / 2 &&
        Math.abs(z - s.position[2]) <= s.size[2] / 2;
      if (inside && top >= low && top <= high && (best === null || top > best)) best = top;
    }
    return best;
  }

  return {
    player,
    get level() {
      return loaded;
    },
    observe: () => ({
      player: { position: player.position, velocity: player.velocity, grounded: player.grounded },
    }),
    place(position) {
      player.position = position;
      player.velocity = [0, 0, 0];
      player.grounded = false;
    },
    apply(result, dt) {
      for (const c of result.commands) {
        switch (c.type) {
          case "player.velocity":
            player.velocity = c.velocity;
            break;
          case "player.teleport":
            player.position = c.position;
            player.velocity = [0, 0, 0];
            player.grounded = false;
            break;
          case "move": {
            const s = solids.get(c.id);
            if (s) s.position = c.position;
            break;
          }
          case "visible": {
            const s = solids.get(c.id);
            if (s) s.visible = c.visible;
            break;
          }
          case "remove": {
            const s = solids.get(c.id);
            if (s) s.removed = true;
            break;
          }
          case "level.unload":
            for (const [id, s] of solids) if (s.level === c.id) solids.delete(id);
            if (loaded === c.id) loaded = null;
            break;
          case "level.load": {
            loaded = c.id;
            build(c.id);
            const content = allLevels(game).find((l) => l.id === c.id);
            if (content) {
              player.position = content.spawn;
              player.velocity = [0, 0, 0];
              player.grounded = false;
            }
            break;
          }
          default:
            break;
        }
      }
      if (result.commands.some((c) => c.type === "player.teleport")) return;

      const [x, y, z] = player.position;
      const [vx, vy, vz] = player.velocity;
      const next: Vec3 = [x + vx * dt, y + vy * dt, z + vz * dt];
      const ground = vy <= 0 ? groundBetween(next[0], next[2], next[1] - 0.05, y + 0.05) : null;
      if (ground !== null) {
        player.position = [next[0], ground, next[2]];
        player.velocity = [vx, 0, vz];
        player.grounded = true;
      } else {
        player.position = next;
        player.grounded = false;
      }
    },
  };
}

/** Run a session against a fake world for a number of frames at 60 fps. */
export function play(
  session: GameSession,
  world: FakeWorld,
  frames: number,
  input: (frame: number) => GameInput = () => NO_INPUT,
): FrameResult[] {
  const dt = 1 / 60;
  const results: FrameResult[] = [];
  for (let f = 0; f < frames; f++) {
    const result = session.step(dt, input(f), world.observe());
    world.apply(result, dt);
    results.push(result);
    if (result.outcome !== "running") break;
  }
  return results;
}
