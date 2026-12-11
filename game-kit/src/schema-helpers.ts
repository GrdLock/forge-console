/** Small Zod helpers shared by the kit parts and the recipe schema. */
import { z } from "zod";
import type { Vec3 } from "./math/vec3.ts";

/** A tunable number with a default and hard limits. Values outside the limits are rejected. */
export const setting = (def: number, min: number, max: number, description: string) =>
  z.number().min(min).max(max).default(def).describe(description);

/** A whole-number setting. */
export const intSetting = (def: number, min: number, max: number, description: string) =>
  z.int().min(min).max(max).default(def).describe(description);

/** World size limit, in metres from the origin. */
export const WORLD_LIMIT = 1000;

/**
 * A point or size `[x, y, z]` in metres. Written as a 3-item array (not a tuple) so the
 * JSON Schema stays simple for AI providers' structured output.
 */
export const vec3Schema = z
  .array(z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT))
  .length(3)
  .transform((v) => v as unknown as Vec3);

/** An id: lowercase letters, digits and dashes, starting with a letter or digit. */
export const idSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "use lowercase letters, digits and dashes (max 40)");

/** Asset reference: `lib:<name>` (built-in library) or `gen:<id>` (generated in the cloud). */
export const assetRefSchema = z
  .string()
  .regex(/^(lib|gen):[a-z0-9][a-z0-9-]{0,63}$/, 'use "lib:<name>" or "gen:<id>"');

/** Text a player sees. Kept short so it is easy to screen in kid mode. */
export const playerText = (max: number) => z.string().trim().min(1).max(max);

/** What a boost makes stronger. */
export const boostKind = z.enum(["speed", "jump"]);
export type BoostKind = z.output<typeof boostKind>;

/** A game variable's name: starts with a lowercase letter, then letters and digits (coins, bossHealth). */
export const varNameSchema = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]{0,23}$/, "use a name like coins or bossHealth (letters and digits)");

/** A script's name, as `run` actions call it. */
export const scriptNameSchema = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9-]{0,31}$/, "use a name like open-door or bossTurn");
