/**
 * A 2D game's drawing style (`style.json`, schema `style2d`; session 13d): the choices the 2D
 * adapter used to make for every game (tile outlines and highlights, rounding, the cartoon eye,
 * one bold outlined lettering) become the game's. Every field is optional, and a missing field is
 * exactly the old look, so games without the file draw as they always did.
 */
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * The built-in lettering, from the library's own font files (a package can't bring a font: a
 * font can draw any picture for any letter). `rounded` is the old look: the system font, heavy,
 * with an outline. The others fall back to a generic family when their file isn't installed.
 */
export const FONT_NAMES = [
  "rounded",
  "plain",
  "serif",
  "mono",
  "condensed",
  "stencil",
  "typewriter",
  "pixel",
  "display",
] as const;
export type FontName = (typeof FONT_NAMES)[number];

/** What a text is for: a runtime sets it, the style says how each looks. */
export const TEXT_ROLES = ["body", "title", "heading", "menu", "hud", "story", "small"] as const;
export type TextRole = (typeof TEXT_ROLES)[number];

const textStyle = z
  .object({
    font: z.enum(FONT_NAMES).optional(),
    weight: z.number().int().min(100).max(900).optional(),
    /** The outline round each letter, or null for none. */
    outline: z
      .object({ color: hex, width: z.number().min(0).max(12) })
      .strict()
      .nullable()
      .optional(),
    /** A soft shadow under the letters. */
    shadow: z
      .object({
        color: hex,
        x: z.number().min(-12).max(12).default(0),
        y: z.number().min(-12).max(12).default(2),
        blur: z.number().min(0).max(12).default(0),
        alpha: z.number().min(0).max(1).default(0.8),
      })
      .strict()
      .nullable()
      .optional(),
    /** Capital letters only. */
    caps: z.boolean().optional(),
    /** Extra space between letters, px at 1280x720. */
    spacing: z.number().min(-4).max(24).optional(),
    /** The colour when the scene gives none. */
    color: hex.optional(),
    /** A factor on the size the scene asks for. */
    size: z.number().min(0.5).max(2).optional(),
  })
  .strict();
export type TextStyle = z.infer<typeof textStyle>;

export const style2dSchema = z
  .object({
    tiles: z
      .object({
        /** Outline width in px round blocks, planks and switch blocks (old look: 3; 0 for none). */
        outline: z.number().min(0).max(6).optional(),
        /** The light strip along top edges (old look: on). */
        highlight: z.boolean().optional(),
        /** How round clouds, plank ends and shore blobs are, 0 square to 1 round (old look: 1). */
        rounding: z.number().min(0).max(1).optional(),
        /** `soft`: region edges, shores and cliff faces as gradients and foam with no dark outline. */
        edges: z.enum(["cartoon", "soft"]).optional(),
      })
      .strict()
      .optional(),
    /** How an `eye` shape is drawn: the old white eye with a pupil, a dark dot, or nothing. */
    eye: z.enum(["cartoon", "simple", "none"]).optional(),
    /**
     * How effects and hit flashes are drawn: `cartoon` (the old look: bright puffs with a
     * highlight, star sparks, rings, a white flash) or `period` (smoke and fire with no outline or
     * highlight, hot embers, falling pieces, a short warm flash on a hit).
     */
    fx: z.enum(["cartoon", "period"]).optional(),
    /** Text styles by role (`body` is every text without a role). */
    text: z.partialRecord(z.enum(TEXT_ROLES), textStyle).optional(),
    /** Pixel art: the world is drawn at 1/size resolution and scaled up without smoothing. */
    pixel: z
      .object({ size: z.number().int().min(2).max(6) })
      .strict()
      .optional(),
  })
  .strict();
export type Style2d = z.infer<typeof style2dSchema>;
