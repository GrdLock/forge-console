/**
 * Named animations (`player.animation`, `animation`). A model that has an AnimationGroup with
 * the name plays it. Placeholders have none, so they get a small made-up motion for the
 * generic names (idle, move, jump, fall, attack, hurt); any other name is ignored.
 */
import type { AnimationGroup, TransformNode } from "./babylon.ts";

export interface Animated {
  play(name: string, loop: boolean): void;
  /** Per render frame. */
  update(dt: number): void;
  /** The animation playing now, if any. */
  readonly current: string | null;
}

const ONE_SHOT = 0.3;

export function animate(model: TransformNode, groups: readonly AnimationGroup[] = []): Animated {
  let current: string | null = null;
  let loop = true;
  let time = 0;
  const rest = {
    y: model.position.y,
    sx: model.scaling.x,
    sy: model.scaling.y,
    ry: model.rotation.y,
  };
  let playing: AnimationGroup | null = null;

  const reset = () => {
    model.position.y = rest.y;
    model.scaling.set(rest.sx, rest.sy, rest.sx);
    model.rotation.y = rest.ry;
  };

  return {
    get current() {
      return current;
    },
    play(name, shouldLoop) {
      const group = groups.find((g) => g.name === name);
      if (group || playing) {
        playing?.stop();
        playing = group ?? null;
        group?.start(shouldLoop);
      }
      current = name;
      loop = shouldLoop;
      time = 0;
      reset();
    },
    update(dt) {
      if (playing || current === null) return;
      time += dt;
      const t = loop ? time : Math.min(time, ONE_SHOT);
      reset();
      switch (current) {
        case "idle":
          model.scaling.y = rest.sy * (1 + 0.02 * Math.sin(t * 3));
          break;
        case "move":
          model.position.y = rest.y + 0.06 * Math.abs(Math.sin(t * 12));
          break;
        case "jump":
          model.scaling.set(rest.sx * 0.9, rest.sy * 1.12, rest.sx * 0.9);
          break;
        case "fall":
          model.scaling.set(rest.sx * 0.95, rest.sy * 1.05, rest.sx * 0.95);
          break;
        case "attack":
          model.rotation.y = rest.ry + (t / ONE_SHOT) * Math.PI * 2;
          break;
        case "hurt":
          model.position.y = rest.y + 0.05 * Math.sin(t * 60);
          break;
        default:
          break;
      }
    },
  };
}
