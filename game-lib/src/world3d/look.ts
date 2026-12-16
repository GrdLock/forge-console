/**
 * The look of a 3D world, by name: which surface a thing is made of (asphalt, grass, brick,
 * fur...), and how the light and air feel (time of day, exposure, vignette, glow). Data only:
 * the 3D adapter paints the textures and sets the lights from these names, so a game never
 * writes a texture or a shader. Everything here is engine-neutral and tested in Node.
 */
import { z } from "zod";

import { type LevelLook, SURFACE_KINDS, type SurfaceKind } from "./surfaces.ts";
export { SURFACE_KINDS, type SurfaceKind } from "./surfaces.ts";

export const surfaceKindSchema = z.enum(SURFACE_KINDS);
/** A model's part may also name no surface at all (a plain smooth colour). */
export const partSurfaceSchema = z.enum([...SURFACE_KINDS, "none"]);

const unit = z.number().min(0).max(1);

/** The road surfaces (the order of SURFACES in schema.ts, kept here as names to avoid a cycle). */
export const ROAD_SURFACE_NAMES = [
  "road",
  "dirt",
  "sand",
  "mud",
  "ice",
  "snow",
  "boardwalk",
  "shallow-water",
  "glow",
] as const;
export type RoadSurfaceName = (typeof ROAD_SURFACE_NAMES)[number];

/**
 * What a world's surfaces are drawn with (session 15). None: the surfaces as they are in life.
 */
export const BRUSHES = [
  "cel",
  "flat",
  "lowpoly",
  "papercut",
  "gouache",
  "oil",
  "watercolour",
  "ink",
  "pencil",
  "pixel",
  "neon",
] as const;
export type Brush = (typeof BRUSHES)[number];

/** What an environment says about its look. Every field is optional: the defaults below apply. */
export const worldLookSchema = z
  .object({
    /** The ground beside the road. Default: from the ground colour. */
    ground: surfaceKindSchema.optional(),
    /** The kind of each road surface. */
    road: z.partialRecord(z.enum(ROAD_SURFACE_NAMES), surfaceKindSchema).optional(),
    wall: surfaceKindSchema.optional(),
    fence: surfaceKindSchema.optional(),
    kerb: surfaceKindSchema.optional(),
    hedge: surfaceKindSchema.optional(),
    /** 0 sunrise, 0.5 noon, 1 sunset: sets the sun's height and warmth. Absent: the sun as given. */
    time: unit.optional(),
    /** Overall brightness and punch, 1 is neutral. */
    exposure: z.number().min(0.5).max(2).optional(),
    contrast: z.number().min(0.7).max(1.6).optional(),
    /** Darkened corners, 0 none. */
    vignette: unit.optional(),
    /** How strongly glowing things bloom (0 none, 2 strong). */
    glow: z.number().min(0).max(2).optional(),
    /** Point lights moved to the nearest lamps (0 to 4). Absent: some for dark worlds. */
    lights: z.number().int().min(0).max(4).optional(),
    /** How strong the surface grain and bumps are (0 smooth, 1 normal, 1.5 rough). */
    grain: z.number().min(0).max(1.5).optional(),
    /** Grime, scuffs and streaks over every surface (0 clean, 1 filthy). Session 13d. */
    wear: unit.optional(),
    /** What the surfaces are drawn with; absent, they look as in life. Session 15. */
    brush: z.enum(BRUSHES).optional(),
    /** Colour strength (0 grey, 1 as painted, 1.5 vivid). Session 13d. */
    saturation: z.number().min(0).max(1.5).optional(),
    /** The feel of the light (`world3d/mood.ts`); the look's own fields win over it. Session 13d. */
    mood: z.enum(["bright", "overcast", "dusk", "night", "fog", "storm", "gloom"]).optional(),
  })
  .strict();
export type WorldLook = z.infer<typeof worldLookSchema>;

/** What a level may change about its world's look. */
export const levelLookSchema = z
  .object({ time: unit.optional(), ground: surfaceKindSchema.optional() })
  .strict();
export type { LevelLook } from "./surfaces.ts";
// the schema and the plain type agree
const _levelLookAgrees: z.ZodType<LevelLook> = levelLookSchema;
void _levelLookAgrees;

type RGB = readonly [number, number, number];

const parse = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];
const luma = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The ground's kind from its colour, when the environment doesn't say. */
export function defaultGroundKind(groundHex: string): SurfaceKind {
  const c = parse(groundHex);
  const l = luma(c);
  const mx = Math.max(...c);
  const mn = Math.min(...c);
  const sat = mx > 0 ? (mx - mn) / mx : 0;
  if (l > 0.82 && sat < 0.12) return "snow";
  if (sat < 0.16) return l > 0.55 ? "rock" : "rock";
  if (c[0] > c[1] && c[1] > c[2]) return l > 0.7 ? "sand" : "dirt";
  if (c[1] >= c[0] && c[1] >= c[2]) return "grass";
  return "rock";
}

const ROAD_DEFAULT: Readonly<Record<RoadSurfaceName, SurfaceKind | "none">> = {
  road: "asphalt",
  dirt: "dirt",
  sand: "sand",
  mud: "dirt",
  ice: "snow",
  snow: "snow",
  boardwalk: "wood",
  "shallow-water": "water",
  glow: "none",
};

/** The kinds a world uses, with every default filled in. */
export interface ResolvedKinds {
  readonly ground: SurfaceKind;
  readonly road: Readonly<Record<RoadSurfaceName, SurfaceKind | "none">>;
  readonly wall: SurfaceKind;
  readonly fence: SurfaceKind;
  readonly kerb: SurfaceKind;
  readonly hedge: SurfaceKind;
  readonly water: SurfaceKind;
}

export function resolveKinds(
  env: { readonly ground: { readonly color: string }; readonly look?: WorldLook | undefined },
  level?: LevelLook,
): ResolvedKinds {
  const look = env.look ?? {};
  const road = { ...ROAD_DEFAULT };
  for (const [k, v] of Object.entries(look.road ?? {})) {
    road[k as RoadSurfaceName] = v;
  }
  return {
    ground: level?.ground ?? look.ground ?? defaultGroundKind(env.ground.color),
    road,
    wall: look.wall ?? "rock",
    fence: look.fence ?? "wood",
    kerb: look.kerb ?? "painted",
    hedge: look.hedge ?? "grass",
    water: "water",
  };
}

/** The sun at a time of day: its direction (pointing the way the light travels), colour and strength. */
export interface Sun {
  readonly dir: readonly [number, number, number];
  readonly color: string;
  readonly intensity: number;
  /** How much of the sky light remains, 1 at noon. */
  readonly ambient: number;
}

const hex2 = (n: number): string =>
  Math.round(Math.max(0, Math.min(1, n)) * 255)
    .toString(16)
    .padStart(2, "0");
const toHex = (c: RGB): string => `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`;

/**
 * The sun for an environment at a time of day (0 to 1). With no time the environment's own sun
 * is returned unchanged. The sun keeps the environment's heading and moves only in height, and
 * turns warm and weaker towards either end of the day.
 */
export function sunAt(
  env: {
    readonly sun: {
      readonly dir: readonly [number, number, number];
      readonly color: string;
      readonly intensity: number;
    };
  },
  time: number | undefined,
): Sun {
  const [dx, , dz] = env.sun.dir;
  if (time === undefined)
    return { dir: env.sun.dir, color: env.sun.color, intensity: env.sun.intensity, ambient: 1 };
  const t = Math.max(0, Math.min(1, time));
  const height = Math.sin(Math.PI * t); // 0 at the ends, 1 at noon
  const elevation = (8 + 62 * height) * (Math.PI / 180);
  const h = Math.hypot(dx, dz) || 1;
  const horiz = Math.cos(elevation);
  const dir: [number, number, number] = [(dx / h) * horiz, -Math.sin(elevation), (dz / h) * horiz];
  const base = parse(env.sun.color);
  const warm: RGB = [1, 0.62, 0.38];
  const k = Math.pow(1 - height, 1.6);
  const color = toHex([
    base[0] + (warm[0] - base[0]) * k,
    base[1] + (warm[1] - base[1]) * k,
    base[2] + (warm[2] - base[2]) * k,
  ]);
  return {
    dir,
    color,
    intensity: env.sun.intensity * (0.45 + 0.55 * height),
    ambient: 0.55 + 0.45 * height,
  };
}

/** How dark a world is (0 bright, 1 black), from its sky and ambient: decides the lamp lights. */
export function darkness(env: {
  readonly sky: readonly [string, string];
  readonly ambient: string;
}): number {
  const l = (luma(parse(env.sky[0])) + luma(parse(env.sky[1])) + luma(parse(env.ambient))) / 3;
  return Math.max(0, Math.min(1, 1 - l / 0.7));
}

/** How many lamp lights a world gets by default, 0 in daylight. */
export function defaultLights(env: {
  readonly sky: readonly [string, string];
  readonly ambient: string;
  readonly look?: WorldLook | undefined;
}): number {
  if (env.look?.lights !== undefined) return env.look.lights;
  const d = darkness(env);
  return d > 0.45 ? 3 : d > 0.3 ? 2 : 0;
}

export const LOOK_DEFAULTS = {
  exposure: 1.95,
  contrast: 1.1,
  vignette: 0.14,
  glow: 1,
  grain: 1,
} as const;
