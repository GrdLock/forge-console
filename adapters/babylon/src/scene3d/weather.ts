/**
 * Weather round the camera: rain, snow, leaves, petals or falling stars as a box of particles
 * that is fixed in the world and wraps round the camera, so you drive through it. Positions are
 * computed from the time, so nothing is stored per frame. Pure helpers plus a small drawer.
 */
import { Billboards } from "./billboards.ts";
import type { Scene } from "./babylon3d.ts";
import type { Environment } from "./lib.ts";
import { type RGB, hexRgb, rng } from "./vec.ts";

export type WeatherKind = Environment["weather"];

export interface WeatherSpec {
  readonly count: number;
  readonly box: number;
  readonly height: number;
  /** Metres a second downward. */
  readonly fall: number;
  readonly sway: number;
  readonly size: readonly [number, number];
  /** Stretch (rain is long and thin). */
  readonly stretch: number;
  readonly colors: readonly string[];
  readonly alpha: number;
}

export const WEATHER_SPECS: Readonly<Record<Exclude<WeatherKind, "none">, WeatherSpec>> = {
  rain: {
    count: 380,
    box: 70,
    height: 36,
    fall: 34,
    sway: 0,
    size: [0.035, 0.05],
    stretch: 30,
    colors: ["#cfe4ff"],
    alpha: 0.55,
  },
  snow: {
    count: 360,
    box: 60,
    height: 30,
    fall: 2.6,
    sway: 1.2,
    size: [0.1, 0.18],
    stretch: 1,
    colors: ["#ffffff"],
    alpha: 0.9,
  },
  leaves: {
    count: 140,
    box: 60,
    height: 22,
    fall: 1.6,
    sway: 2.2,
    size: [0.2, 0.32],
    stretch: 1,
    colors: ["#7ccf4a", "#c5d84a", "#e08a3c"],
    alpha: 1,
  },
  petals: {
    count: 160,
    box: 60,
    height: 22,
    fall: 1.3,
    sway: 2,
    size: [0.14, 0.24],
    stretch: 1,
    colors: ["#ffb3cf", "#ffffff", "#ff8fb8"],
    alpha: 1,
  },
  stars: {
    count: 120,
    box: 60,
    height: 26,
    fall: 0.6,
    sway: 1.5,
    size: [0.2, 0.4],
    stretch: 1,
    colors: ["#ffe27a", "#ffffff", "#bfe9ff"],
    alpha: 1,
  },
};

/** `v` wrapped into [-size/2, size/2). */
export const wrapAround = (v: number, size: number): number =>
  v - Math.floor(v / size + 0.5) * size;

export interface WeatherParticle {
  readonly ox: number;
  readonly oz: number;
  readonly oy: number;
  readonly phase: number;
  readonly size: number;
  readonly color: RGB;
}

export function makeWeather(spec: WeatherSpec, seed: number): WeatherParticle[] {
  const r = rng(seed);
  return Array.from({ length: spec.count }, () => ({
    ox: r() * spec.box,
    oz: r() * spec.box,
    oy: r() * spec.height,
    phase: r() * Math.PI * 2,
    size: spec.size[0] + r() * (spec.size[1] - spec.size[0]),
    color: hexRgb(spec.colors[Math.floor(r() * spec.colors.length)]!),
  }));
}

/** Where a weather particle is at time `t` for a camera at (cx, cy, cz). */
export function weatherPosition(
  spec: WeatherSpec,
  p: WeatherParticle,
  t: number,
  cx: number,
  cy: number,
  cz: number,
): [number, number, number] {
  const x = cx + wrapAround(p.ox - cx, spec.box) + Math.sin(t * 0.9 + p.phase) * spec.sway;
  const z = cz + wrapAround(p.oz - cz, spec.box) + Math.cos(t * 0.7 + p.phase) * spec.sway;
  // falls from the top of its column down, wrapping; the column follows the camera's height
  const fall = (((p.oy - t * spec.fall) % spec.height) + spec.height) % spec.height;
  return [x, cy - 8 + fall, z];
}

export class Weather {
  private readonly view: Billboards | null;
  private readonly spec: WeatherSpec | null;
  private readonly particles: WeatherParticle[];

  constructor(scene: Scene, kind: WeatherKind, seed = 11) {
    this.spec = kind === "none" ? null : WEATHER_SPECS[kind];
    this.particles = this.spec ? makeWeather(this.spec, seed) : [];
    this.view = this.spec ? new Billboards(scene, `weather-${kind}`, this.spec.count, 6) : null;
  }

  update(t: number, cx: number, cy: number, cz: number): void {
    const spec = this.spec;
    const view = this.view;
    if (!spec || !view) return;
    view.begin();
    for (const p of this.particles) {
      const [x, y, z] = weatherPosition(spec, p, t, cx, cy, cz);
      view.put(
        x,
        y,
        z,
        p.size,
        p.size * spec.stretch,
        p.color[0],
        p.color[1],
        p.color[2],
        spec.alpha,
      );
    }
    view.end();
  }

  dispose(): void {
    this.view?.dispose();
  }
}
