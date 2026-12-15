/**
 * Vector art as data: a look is a few parts, each a few shapes, with small procedural animation
 * per state. Used for characters, enemies, items and props (and, scaled, for panels). The
 * adapter draws it. A part may also show one of the package's images (`images.json`) by id, with
 * flipbook frames per state; nothing here can carry text, or an image's bytes or address.
 */
import { z } from "zod";

/** A colour, or `$tint`: the colour the sprite was given (a player's chosen colour, say). */
const color = z.string().regex(/^(#[0-9a-fA-F]{6}|\$tint)$/);
const num = z.number().min(-200).max(200);
const stroke = z.object({ color, width: z.number().min(0).max(1) }).strict();

const shapeBase = { fill: color.optional(), stroke: stroke.optional() };
export const shapeSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("ellipse"), x: num, y: num, rx: num, ry: num, ...shapeBase }).strict(),
  z.object({ t: z.literal("circle"), x: num, y: num, r: num, ...shapeBase }).strict(),
  z
    .object({
      t: z.literal("rect"),
      x: num,
      y: num,
      w: num,
      h: num,
      r: z.number().min(0).max(50).optional(),
      ...shapeBase,
    })
    .strict(),
  z
    .object({
      t: z.literal("poly"),
      pts: z.array(num).min(6).max(64),
      closed: z.boolean().optional(),
      ...shapeBase,
    })
    .strict(),
  z
    .object({
      t: z.literal("line"),
      pts: z.array(num).min(4).max(32),
      color,
      width: z.number().min(0).max(2),
    })
    .strict(),
  /** A white eye with a pupil that looks the way the sprite faces, and blinks now and then. */
  z.object({ t: z.literal("eye"), x: num, y: num, r: z.number().min(0.01).max(5) }).strict(),
  /**
   * One of the package's images (`images.json`), by id: drawn in the box `x, y, w, h` (tiles,
   * relative to the look's origin). `frame` picks a frame of a sheet (the part's `frames` animate
   * it instead); `tint` multiplies it by the sprite's colour (camouflage masks, paint schemes).
   */
  z
    .object({
      t: z.literal("image"),
      img: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/),
      frame: z.number().int().min(0).max(4095).optional(),
      x: num,
      y: num,
      w: z.number().min(0.01).max(200),
      h: z.number().min(0.01).max(200),
      tint: z.boolean().optional(),
    })
    .strict(),
]);
export type Shape = z.infer<typeof shapeSchema>;

import { STATES } from "./names.ts";
export { STATES, type LookState } from "./names.ts";

/** A sine wiggle: `amp * sin(freq * t)`. Rotation in radians, offsets in tiles, scale as a factor. */
const wiggle = z
  .object({
    rot: z.tuple([z.number().min(-3.2).max(3.2), z.number().min(0).max(40)]).optional(),
    x: z.tuple([z.number().min(-5).max(5), z.number().min(0).max(40)]).optional(),
    y: z.tuple([z.number().min(-5).max(5), z.number().min(0).max(40)]).optional(),
    sx: z.tuple([z.number().min(-1).max(1), z.number().min(0).max(40)]).optional(),
    sy: z.tuple([z.number().min(-1).max(1), z.number().min(0).max(40)]).optional(),
    /** A fixed extra rotation held in this state. */
    hold: z.number().min(-3.2).max(3.2).optional(),
    /** A fixed move held in this state, in tiles (a crouch lowers the body, a kick leans it back). */
    at: z.tuple([z.number().min(-5).max(5), z.number().min(-5).max(5)]).optional(),
  })
  .strict();
export type Wiggle = z.infer<typeof wiggle>;

/** Flipbook frames of the part's images in a state: frame numbers shown in turn, `fps` a second. */
const flipbook = z
  .object({
    list: z.array(z.number().int().min(0).max(4095)).min(1).max(16),
    fps: z.number().min(0).max(60).default(8),
  })
  .strict();
export type Flipbook = z.infer<typeof flipbook>;

export const partSchema = z
  .object({
    shapes: z.array(shapeSchema).min(1).max(24),
    /** Images in this part show these frames per state (a state with none uses the shape's `frame`). */
    frames: z.partialRecord(z.enum(STATES), flipbook).optional(),
    /** Where the part turns, relative to the look's origin (feet, bottom centre). */
    pivot: z.tuple([num, num]).optional(),
    anim: z.partialRecord(z.enum(STATES), wiggle).optional(),
    /** Draw order within the look; lower is behind. */
    z: z.number().min(-10).max(10).optional(),
  })
  .strict();

export const lookSchema = z
  .object({
    /** Half-width and height of the look in tiles, for hit-checking and the editor. */
    size: z.tuple([z.number().min(0.05).max(40), z.number().min(0.05).max(40)]),
    shadow: z.boolean().optional(),
    /** What `$tint` is when a sprite brings no colour of its own. */
    tint: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    /** Gentle bob in every state, for floating things. */
    float: z.number().min(0).max(1).optional(),
    parts: z.array(partSchema).min(1).max(16),
  })
  .strict();
export type Look = z.infer<typeof lookSchema>;
export type Part = z.infer<typeof partSchema>;

const lookId = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
export const looksFileSchema = z.record(lookId, lookSchema);
export type LooksFile = z.infer<typeof looksFileSchema>;
