/**
 * Particle bursts and the weather's particles, simulated without an engine: each named effect of
 * a frame spawns a few particles with a preset's speed, spread, gravity, size, colours and life,
 * and `update` moves them. The renderer draws whatever is alive as camera-facing discs. Pure.
 */
import type { Effect3DName } from "./lib.ts";
import { type RGB, hexRgb, rng } from "./vec.ts";

export interface Preset {
  readonly count: number;
  readonly life: readonly [number, number];
  /** Metres a second away from the spawn point. */
  readonly speed: readonly [number, number];
  /** Extra upward speed. */
  readonly up: number;
  /** 0: every direction the same height, 1: a sphere. */
  readonly spread: number;
  readonly gravity: number;
  readonly drag: number;
  readonly size: readonly [number, number];
  /** The size at the end of life, as a fraction of the start. */
  readonly end: number;
  readonly colors: readonly string[];
  readonly alpha: number;
}

export const PRESETS: Readonly<Record<Effect3DName, Preset>> = {
  dust: {
    count: 3,
    life: [0.5, 0.9],
    speed: [0.4, 1.6],
    up: 0.9,
    spread: 0.5,
    gravity: -0.4,
    drag: 1.2,
    size: [0.35, 0.6],
    end: 2.4,
    colors: ["#d9c29a", "#c9b08a"],
    alpha: 0.55,
  },
  sparks: {
    count: 5,
    life: [0.25, 0.5],
    speed: [3, 7],
    up: 2.5,
    spread: 0.8,
    gravity: 14,
    drag: 0.4,
    size: [0.1, 0.2],
    end: 0.2,
    colors: ["#ffd84a", "#ff9a3c", "#fff3b0"],
    alpha: 1,
  },
  boost: {
    count: 4,
    life: [0.25, 0.45],
    speed: [1, 3],
    up: 0.6,
    spread: 0.7,
    gravity: -1,
    drag: 1.5,
    size: [0.45, 0.8],
    end: 0.1,
    colors: ["#ffb13c", "#ff7a2a", "#ffe27a", "#5ac8ff"],
    alpha: 0.9,
  },
  splash: {
    count: 8,
    life: [0.4, 0.8],
    speed: [2, 5],
    up: 4.5,
    spread: 0.7,
    gravity: 16,
    drag: 0.3,
    size: [0.18, 0.32],
    end: 0.6,
    colors: ["#ffffff", "#bfe9ff", "#7cc8ff"],
    alpha: 0.9,
  },
  confetti: {
    count: 12,
    life: [1.1, 1.9],
    speed: [3, 8],
    up: 6,
    spread: 1,
    gravity: 7,
    drag: 0.7,
    size: [0.18, 0.3],
    end: 1,
    colors: ["#ff4a6a", "#ffd84a", "#4aa8ff", "#7dffb0", "#c26bff", "#ff9a3c"],
    alpha: 1,
  },
  puff: {
    count: 4,
    life: [0.5, 0.9],
    speed: [0.5, 1.6],
    up: 0.8,
    spread: 0.6,
    gravity: -0.3,
    drag: 1.4,
    size: [0.45, 0.8],
    end: 2.2,
    colors: ["#ffffff", "#e8eefc"],
    alpha: 0.6,
  },
  skid: {
    count: 2,
    life: [0.4, 0.8],
    speed: [0.2, 1],
    up: 0.4,
    spread: 0.4,
    gravity: -0.2,
    drag: 1.6,
    size: [0.3, 0.5],
    end: 2,
    colors: ["#9b9ba5", "#7d7d88"],
    alpha: 0.5,
  },
  "snow-spray": {
    count: 5,
    life: [0.4, 0.8],
    speed: [1, 3.5],
    up: 1.8,
    spread: 0.7,
    gravity: 6,
    drag: 0.8,
    size: [0.14, 0.28],
    end: 0.8,
    colors: ["#ffffff", "#e6f4ff"],
    alpha: 0.9,
  },
  leaves: {
    count: 4,
    life: [0.9, 1.5],
    speed: [0.8, 2.5],
    up: 1.8,
    spread: 0.8,
    gravity: 2.2,
    drag: 1.1,
    size: [0.16, 0.26],
    end: 1,
    colors: ["#7ccf4a", "#c5d84a", "#e08a3c"],
    alpha: 1,
  },
  stars: {
    count: 4,
    life: [0.5, 0.9],
    speed: [1, 2.6],
    up: 1.6,
    spread: 0.6,
    gravity: 1.5,
    drag: 0.8,
    size: [0.25, 0.4],
    end: 0.3,
    colors: ["#ffe27a", "#fff3b0", "#ffffff"],
    alpha: 1,
  },
  // session 13c: dust hanging in a torch beam, and water dripping from a ceiling
  "dust-motes": {
    count: 2,
    life: [2.5, 4],
    speed: [0.02, 0.12],
    up: 0.05,
    spread: 1,
    gravity: -0.02,
    drag: 0.3,
    size: [0.02, 0.04],
    end: 1,
    colors: ["#d8d0c0", "#bfb7a8"],
    alpha: 0.35,
  },
  drip: {
    count: 1,
    life: [0.5, 0.7],
    speed: [0, 0.1],
    up: 0,
    spread: 0.05,
    gravity: 9.8,
    drag: 0,
    size: [0.03, 0.04],
    end: 0.8,
    colors: ["#9fb0b8"],
    alpha: 0.7,
  },
};

export interface Particles {
  readonly cap: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  readonly end: Float32Array;
  readonly drag: Float32Array;
  readonly gravity: Float32Array;
  readonly alpha: Float32Array;
  /** r, g, b per particle. */
  readonly color: Float32Array;
}

export function createParticles(cap: number): Particles {
  const f = (n = 1): Float32Array => new Float32Array(cap * n);
  return {
    cap,
    x: f(),
    y: f(),
    z: f(),
    vx: f(),
    vy: f(),
    vz: f(),
    life: f(),
    maxLife: f(),
    size: f(),
    end: f(),
    drag: f(),
    gravity: f(),
    alpha: f(),
    color: f(3),
  };
}

const random = rng(0x51f15e);

/** Starts an effect's particles at a point; the oldest are reused when the pool is full. */
export function spawn(
  p: Particles,
  cursor: { next: number },
  name: Effect3DName,
  x: number,
  y: number,
  z: number,
  color?: string,
  rand: () => number = random,
): number {
  const preset = PRESETS[name];
  const tint: RGB | null = color ? hexRgb(color) : null;
  for (let k = 0; k < preset.count; k++) {
    // reuse a dead slot if the cursor finds one soon, otherwise the oldest is overwritten
    let i = cursor.next % p.cap;
    for (let probe = 0; probe < 8; probe++) {
      const j = (cursor.next + probe) % p.cap;
      if (p.life[j]! <= 0) {
        i = j;
        break;
      }
    }
    cursor.next = i + 1;
    const a = rand() * Math.PI * 2;
    const el = (rand() - 0.5) * Math.PI * preset.spread;
    const sp = preset.speed[0] + rand() * (preset.speed[1] - preset.speed[0]);
    p.x[i] = x + (rand() - 0.5) * 0.4;
    p.y[i] = y;
    p.z[i] = z + (rand() - 0.5) * 0.4;
    p.vx[i] = Math.cos(a) * Math.cos(el) * sp;
    p.vy[i] = Math.sin(el) * sp * 0.6 + preset.up * (0.6 + rand() * 0.6);
    p.vz[i] = Math.sin(a) * Math.cos(el) * sp;
    const life = preset.life[0] + rand() * (preset.life[1] - preset.life[0]);
    p.life[i] = life;
    p.maxLife[i] = life;
    p.size[i] = preset.size[0] + rand() * (preset.size[1] - preset.size[0]);
    p.end[i] = preset.end;
    p.drag[i] = preset.drag;
    p.gravity[i] = preset.gravity;
    p.alpha[i] = preset.alpha;
    const c = tint ?? hexRgb(preset.colors[Math.floor(rand() * preset.colors.length)]!);
    p.color[i * 3] = c[0];
    p.color[i * 3 + 1] = c[1];
    p.color[i * 3 + 2] = c[2];
  }
  return preset.count;
}

/** Moves every live particle on by `dt` seconds. Returns how many are alive. */
export function stepParticles(p: Particles, dt: number): number {
  let alive = 0;
  for (let i = 0; i < p.cap; i++) {
    if (p.life[i]! <= 0) continue;
    p.life[i] = p.life[i]! - dt;
    if (p.life[i]! <= 0) continue;
    alive++;
    const damp = Math.max(0, 1 - p.drag[i]! * dt);
    p.vx[i] = p.vx[i]! * damp;
    p.vz[i] = p.vz[i]! * damp;
    p.vy[i] = (p.vy[i]! - p.gravity[i]! * dt) * (p.gravity[i]! > 0 ? 1 : damp);
    p.x[i] = p.x[i]! + p.vx[i]! * dt;
    p.y[i] = p.y[i]! + p.vy[i]! * dt;
    p.z[i] = p.z[i]! + p.vz[i]! * dt;
  }
  return alive;
}

/** The size and opacity of particle `i` now (fraction of life left drives both). */
export function particleLook(p: Particles, i: number): { size: number; alpha: number } {
  const t = 1 - p.life[i]! / p.maxLife[i]!;
  const size = p.size[i]! * (1 + (p.end[i]! - 1) * t);
  const fadeIn = Math.min(1, t * 8);
  const alpha = p.alpha[i]! * fadeIn * (1 - t * t);
  return { size, alpha };
}
