/**
 * The look tiers (Low, Medium, High) and the governor that picks one by measured frame time. Low
 * turns off shadows, bump maps and bloom; Medium is the device's starting point; High is for a
 * PC. The governor only ever steps down, when the 95th-percentile frame time goes over the
 * budget, so a handheld that cannot keep up settles at a tier it can. Pure: tested in Node.
 */

export const TIERS = ["low", "medium", "high"] as const;
export type Tier = (typeof TIERS)[number];

export interface TierSettings {
  /** Texture size painted for each surface (pixels). */
  readonly textureSize: 128 | 256 | 512;
  /** Normal maps on the surfaces. */
  readonly bump: boolean;
  /** Shadow map size, 0 for none (the blob shadows draw instead). */
  readonly shadowMap: 0 | 512 | 1024 | 2048;
  /** Half-width in metres of the ground the sun's shadows cover around the player. */
  readonly shadowRange: number;
  /** Most meshes drawn into the shadow map in a frame (each is a draw call): the nearest win. */
  readonly shadowCasters: number;
  /** Tall scenery (trees, houses, lamps) casts shadows too; off, only the objects (vehicles) do. */
  readonly shadowScenery: boolean;
  /** The shadow map is drawn every this many frames (2 halves its cost; the box follows the player). */
  readonly shadowEvery: 1 | 2;
  /** Light bloom on glowing parts. */
  readonly bloom: boolean;
  /** The bloom is drawn at this fraction of the picture's size. */
  readonly bloomScale: number;
  /** Most lamp point lights at once (a world may ask for fewer). */
  readonly lights: number;
  /** Scenery and objects further than this fraction of the fog's far distance are not drawn. */
  readonly reach: number;
  /** The 3D image is drawn at 1 / `scale` of the canvas size. */
  readonly scale: number;
  /** Particles and weather. */
  readonly particles: number;
  readonly weather: boolean;
}

export const TIER_SETTINGS: Readonly<Record<Tier, TierSettings>> = {
  low: {
    textureSize: 128,
    bump: false,
    shadowMap: 0,
    shadowRange: 0,
    shadowCasters: 0,
    shadowScenery: false,
    shadowEvery: 1,
    bloom: false,
    bloomScale: 0.25,
    lights: 0,
    reach: 0.6,
    scale: 1,
    particles: 160,
    weather: false,
  },
  medium: {
    textureSize: 256,
    bump: true,
    shadowMap: 512,
    shadowRange: 22,
    shadowCasters: 12,
    shadowScenery: false,
    shadowEvery: 2,
    bloom: true,
    bloomScale: 0.25,
    lights: 2,
    reach: 0.75,
    scale: 1,
    particles: 480,
    weather: true,
  },
  high: {
    textureSize: 512,
    bump: true,
    shadowMap: 2048,
    shadowRange: 48,
    shadowCasters: 90,
    shadowScenery: true,
    shadowEvery: 1,
    bloom: true,
    bloomScale: 0.35,
    lights: 4,
    reach: 1.1,
    scale: 1,
    particles: 480,
    weather: true,
  },
};

/** The tier a name means (the older "normal" is Medium). */
export function tierOf(name: string | null | undefined): Tier | null {
  if (name === "normal") return "medium";
  return (TIERS as readonly string[]).includes(name ?? "") ? (name as Tier) : null;
}

export const lowerTier = (t: Tier): Tier => TIERS[Math.max(0, TIERS.indexOf(t) - 1)]!;

export interface GovernorOptions {
  /** The frame time the 95th percentile may not pass (the gate: 33.3 ms). */
  readonly budgetMs?: number;
  /** Frames in the window the percentile is taken over. */
  readonly window?: number;
  /** Frames ignored after a start or a change (shaders compiling, a level building). */
  readonly warmup?: number;
}

/** Feeds on frame times and says when to step down a tier. */
export class TierGovernor {
  private readonly budget: number;
  private readonly size: number;
  private readonly warmup: number;
  private frames: number[] = [];
  private skip: number;
  tier: Tier;

  constructor(start: Tier, options: GovernorOptions = {}) {
    this.tier = start;
    this.budget = options.budgetMs ?? 33.3;
    this.size = options.window ?? 120;
    this.warmup = options.warmup ?? 60;
    this.skip = this.warmup;
  }

  /** Forget what was seen (a new level starts: the first frames are slow for other reasons). */
  restart(): void {
    this.frames = [];
    this.skip = this.warmup;
  }

  /** One frame took `ms`. Returns the new tier when it steps down, else null. */
  push(ms: number): Tier | null {
    if (this.skip > 0) {
      this.skip--;
      return null;
    }
    // a frame this long was a pause (a hidden page, a breakpoint), not a slow scene
    if (ms > 500) return null;
    this.frames.push(ms);
    if (this.frames.length < this.size) return null;
    if (this.frames.length > this.size) this.frames.shift();
    if (percentile(this.frames, 0.95) <= this.budget) return null;
    if (this.tier === "low") return null;
    this.tier = lowerTier(this.tier);
    this.restart();
    return this.tier;
  }
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}
