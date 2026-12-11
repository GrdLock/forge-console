/**
 * Small particle bursts for things that happen: a sparkle for a pickup, a puff for a defeated
 * enemy, a hit flash, a boost streak, confetti. One shared soft-dot texture drawn in code, so
 * no image file is needed. `quality: "low"` draws none.
 */
import type { Effect, Vec3 } from "@forge/game-kit";
import { Color4, DynamicTexture, ParticleSystem, type Scene, Vector3 } from "../babylon.ts";
import type { Quality } from "./lighting.ts";

interface Burst {
  readonly count: number;
  readonly colours: readonly [string, string];
  readonly size: readonly [number, number];
  readonly speed: readonly [number, number];
  readonly life: readonly [number, number];
  readonly gravity: number;
  /** Spread from the centre, metres. */
  readonly radius: number;
}

const BURSTS: Record<Effect, Burst> = {
  sparkle: {
    count: 40,
    colours: ["#fff7a8", "#ffd23f"],
    size: [0.08, 0.22],
    speed: [1, 3],
    life: [0.3, 0.7],
    gravity: -1,
    radius: 0.3,
  },
  puff: {
    count: 30,
    colours: ["#ffffff", "#d8d8e8"],
    size: [0.25, 0.5],
    speed: [0.5, 1.8],
    life: [0.4, 0.8],
    gravity: 0.5,
    radius: 0.4,
  },
  hit: {
    count: 25,
    colours: ["#ff6b6b", "#ffd0d0"],
    size: [0.1, 0.25],
    speed: [2, 4],
    life: [0.2, 0.4],
    gravity: -4,
    radius: 0.2,
  },
  boost: {
    count: 50,
    colours: ["#7ae7ff", "#ffffff"],
    size: [0.1, 0.25],
    speed: [3, 6],
    life: [0.2, 0.5],
    gravity: 0,
    radius: 0.5,
  },
  confetti: {
    count: 80,
    colours: ["#ff5ca8", "#5cd6ff"],
    size: [0.08, 0.18],
    speed: [3, 6],
    life: [0.8, 1.4],
    gravity: -6,
    radius: 0.5,
  },
};

export interface Effects {
  play(effect: Effect, at: Vec3): void;
  dispose(): void;
}

export const NO_EFFECTS: Effects = { play: () => {}, dispose: () => {} };

const colour = (hex: string): Color4 => {
  const n = parseInt(hex.slice(1), 16);
  return new Color4(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1);
};

/** A soft white dot, drawn once. Null where there is no canvas (headless tests). */
function dotTexture(scene: Scene): DynamicTexture | null {
  try {
    const texture = new DynamicTexture("fx-dot", { width: 64, height: 64 }, scene, false);
    const ctx = texture.getContext();
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,255,255,0.8)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    texture.hasAlpha = true;
    texture.update();
    return texture;
  } catch {
    return null;
  }
}

export function createEffects(scene: Scene, quality: Quality = "high"): Effects {
  if (quality === "low") return NO_EFFECTS;
  let texture: DynamicTexture | null | undefined;
  const live = new Set<ParticleSystem>();

  return {
    play(effect, at) {
      texture ??= dotTexture(scene);
      if (!texture) return;
      const b = BURSTS[effect];
      const ps = new ParticleSystem(`fx-${effect}`, b.count, scene);
      ps.particleTexture = texture;
      ps.emitter = new Vector3(at[0], at[1] + 0.5, at[2]);
      ps.createSphereEmitter(b.radius);
      ps.color1 = colour(b.colours[0]);
      ps.color2 = colour(b.colours[1]);
      ps.colorDead = new Color4(1, 1, 1, 0);
      ps.minSize = b.size[0];
      ps.maxSize = b.size[1];
      ps.minEmitPower = b.speed[0];
      ps.maxEmitPower = b.speed[1];
      ps.minLifeTime = b.life[0];
      ps.maxLifeTime = b.life[1];
      ps.gravity = new Vector3(0, b.gravity, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.manualEmitCount = b.count;
      ps.targetStopDuration = b.life[1];
      ps.disposeOnStop = true;
      ps.onDisposeObservable.addOnce(() => live.delete(ps));
      live.add(ps);
      ps.start();
    },
    dispose() {
      for (const ps of live) ps.dispose(false);
      live.clear();
      texture?.dispose();
      texture = undefined;
    },
  };
}
