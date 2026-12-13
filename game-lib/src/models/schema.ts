/**
 * 3D models as data: a few primitives with flat colours, named animation roles and mount points.
 * The 3D adapter builds them into meshes; nothing here can carry text or an image. A model is
 * drawn only by name (the scene check refuses names that aren't in the package's `models.json`
 * or the built-in library).
 */
import { z } from "zod";
import { partSurfaceSchema } from "../world3d/look.ts";

const color = z.string().regex(/^(#[0-9a-fA-F]{6}|\$tint|\$tint2)$/);
const n = z.number().min(-200).max(200);
const vec3 = z.tuple([n, n, n]);

export const PRIMITIVES = [
  "box",
  "rbox",
  "sphere",
  "cylinder",
  "cone",
  "capsule",
  "torus",
  "wedge",
  "lathe",
] as const;
export type Primitive = (typeof PRIMITIVES)[number];

/** What a part does while the model is alive. `wheel` turns with the object's speed. */
export const ROLES = ["wheel", "spin", "bob", "wiggle", "sway", "pulse", "steer"] as const;
export type Role = (typeof ROLES)[number];

export const modelPartSchema = z
  .object({
    /** The primitive. box/rbox/wedge: size [w, h, d]. sphere: [dx, dy, dz]. cylinder: [bottom
     * diameter, height, top diameter]. cone and capsule: [diameter, height]. torus: [diameter,
     * thickness]. lathe: a profile `pts` [radius, height, ...] turned round the vertical axis. */
    s: z.enum(PRIMITIVES),
    p: vec3.default([0, 0, 0]),
    size: z.array(z.number().min(0).max(200)).min(1).max(3).default([1, 1, 1]),
    /** Rotation in degrees about x, y and z. */
    r: vec3.optional(),
    c: color,
    pts: z.array(z.number().min(-100).max(100)).min(4).max(32).optional(),
    role: z.enum(ROLES).optional(),
    /** How fast the role runs (a rate), default 1. */
    rate: z.number().min(0).max(40).optional(),
    /** How much (an amplitude, radians or a scale factor), default 0.2. */
    amp: z.number().min(0).max(3).optional(),
    /** Glows (not shaded by the sun). */
    glow: z.boolean().optional(),
    /** What it is made of: the renderer paints a grain for it ("none" for a plain colour). */
    surface: partSurfaceSchema.optional(),
  })
  .strict();
export type ModelPart = z.infer<typeof modelPartSchema>;

export const MOUNTS = ["wheelFL", "wheelFR", "wheelRL", "wheelRR", "seat", "flag", "hat"] as const;
export type MountName = (typeof MOUNTS)[number];
/** The kind of mount a model attaches to when it is a part of another model. */
export const MOUNT_KINDS = ["wheel", "seat", "flag", "hat"] as const;

export const modelSchema = z
  .object({
    /** Half-width, height and half-length, for shadows and framing. */
    size: z.tuple([
      z.number().min(0.01).max(200),
      z.number().min(0.01).max(200),
      z.number().min(0.01).max(200),
    ]),
    /** Radius of the soft blob shadow on the ground, 0 for none. */
    shadow: z.number().min(0).max(20).optional(),
    tint: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    tint2: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    /** The surface of every part that names none (default: painted). */
    surface: partSurfaceSchema.optional(),
    parts: z.array(modelPartSchema).min(1).max(48),
    /** Where other models attach, in this model's own space. */
    mounts: z.partialRecord(z.enum(MOUNTS), vec3).optional(),
    /** When this model is used as a part of another one, which mount it goes on. */
    mount: z.enum(MOUNT_KINDS).optional(),
  })
  .strict();
export type Model = z.infer<typeof modelSchema>;

const modelId = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
export const modelsFileSchema = z.record(modelId, modelSchema);
export type ModelsFile = z.infer<typeof modelsFileSchema>;
