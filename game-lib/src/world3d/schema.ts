/**
 * Environments for 3D games: sky, sun, fog, ground, water, road colours, weather and scatter
 * sets (what to plant beside the road). Data only: the adapter draws it.
 */
import { z } from "zod";
import { worldLookSchema } from "./look.ts";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);

export const SURFACES = [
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
export type Surface = (typeof SURFACES)[number];

export const EDGES = ["none", "kerb", "wall", "fence", "rail", "hedge", "cliff"] as const;
export type Edge = (typeof EDGES)[number];

export const WEATHER = ["none", "rain", "snow", "leaves", "petals", "stars"] as const;
export type Weather = (typeof WEATHER)[number];

const modelRef = z.string().regex(/^(lib:)?[a-z0-9][a-z0-9._-]{0,39}$/);

export const scatterEntrySchema = z
  .object({
    model: modelRef,
    weight: z.number().min(0.01).max(100).default(1),
    scale: z.tuple([z.number().min(0.05).max(40), z.number().min(0.05).max(40)]).default([1, 1]),
  })
  .strict();

export const environmentSchema = z
  .object({
    sky: z.tuple([hex, hex]),
    sun: z
      .object({
        dir: z.tuple([z.number(), z.number(), z.number()]),
        color: hex,
        intensity: z.number().min(0).max(3).default(1),
      })
      .strict(),
    ambient: hex,
    fog: z
      .object({ color: hex, near: z.number().min(0).max(2000), far: z.number().min(10).max(4000) })
      .strict(),
    ground: z
      .object({
        color: hex,
        color2: hex.optional(),
        /** Rolling hills away from the road: height in metres, wavelength, seed. */
        hills: z
          .object({
            height: z.number().min(0).max(120),
            scale: z.number().min(10).max(2000),
            seed: z.number().int().min(0).max(9999),
          })
          .strict()
          .optional(),
      })
      .strict(),
    /** Water at height `y` (metres, relative to the lowest road point). */
    water: z
      .object({ y: z.number().min(-200).max(200), color: hex, alpha: unit.default(0.8) })
      .strict()
      .optional(),
    /** Surface colours; anything missing gets the library's default. */
    surfaces: z.partialRecord(z.enum(SURFACES), hex).optional(),
    kerb: z.tuple([hex, hex]).optional(),
    wall: hex.optional(),
    fence: hex.optional(),
    hedge: hex.optional(),
    /** Surface kinds and the feel of the light (all optional, with defaults from the colours). */
    look: worldLookSchema.optional(),
    weather: z.enum(WEATHER).default("none"),
    clouds: z.number().int().min(0).max(40).default(10),
    scatter: z
      .record(
        z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/),
        z.array(scatterEntrySchema).min(1).max(12),
      )
      .default({}),
  })
  .strict();
export type Environment = z.infer<typeof environmentSchema>;

const envId = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
export const environmentsFileSchema = z.record(envId, environmentSchema);
export type EnvironmentsFile = z.infer<typeof environmentsFileSchema>;
