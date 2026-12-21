import { z } from "zod";
import { PACKAGE_LIMITS } from "./limits.ts";

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const path = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,80}$/);
export const gameIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);

export const FAMILIES = [
  "platformer",
  "racing",
  "adventure",
  "shooter",
  "horror",
  "custom",
] as const;

/** `forge-game.json`. Unknown fields are rejected, so a typo or a sneaked-in field is an error. */
export const manifestSchema = z
  .object({
    format: z.literal("game/1"),
    id: gameIdSchema,
    title: z.string().min(1).max(PACKAGE_LIMITS.title),
    description: z.string().max(PACKAGE_LIMITS.description),
    dimension: z.enum(["2d", "3d"]),
    family: z.enum(FAMILIES),
    /** The library version this was written for, "major.minor". */
    library: z.string().regex(/^\d{1,3}\.\d{1,3}$/),
    entry: path,
    /** Every code module, in the order of `game.js`'s module table, with its hash. */
    modules: z.array(z.object({ path, sha256 }).strict()).min(1).max(40),
    /** Hash of the joined `game.js`. */
    code: sha256,
    /** Each data file with the library schema that checks it. */
    data: z.record(
      path,
      z.object({ schema: z.string().regex(/^[a-z0-9.-]{1,40}$/), sha256 }).strict(),
    ),
    assets: z
      .record(
        z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/),
        z
          .object({
            kind: z.enum(["sound", "music", "image", "model"]),
            bytes: z.number().int().min(0),
            sha256,
          })
          .strict(),
      )
      .default({}),
    save: z.object({ maxBytes: z.number().int().min(0).max(PACKAGE_LIMITS.saveBytes) }).strict(),
    /** Content levels the game declares (scariness, violence...) for kid-mode settings (session 18). */
    content: z
      .object({
        scary: z.number().int().min(0).max(3),
        violence: z.number().int().min(0).max(3),
        /** Sudden frights (session 13c): 0 none to 3 many. */
        jumpScares: z.number().int().min(0).max(3).optional(),
        /**
         * Session 18: the other axes of the per-child content levels, 0 to 3. A game made from
         * now on declares all of them (the maker checks); an older game may leave them out and
         * the shell then reads the missing ones as the strongest (adult only).
         */
        cartoonViolence: z.number().int().min(0).max(3).optional(),
        realisticViolence: z.number().int().min(0).max(3).optional(),
        blood: z.number().int().min(0).max(3).optional(),
        darkThemes: z.number().int().min(0).max(3).optional(),
        language: z.number().int().min(0).max(3).optional(),
        /** The game's gentle setting: its levels when played gently (kid mode always plays so). */
        gentle: z
          .object({
            scary: z.number().int().min(0).max(3),
            jumpScares: z.number().int().min(0).max(3),
          })
          .strict()
          .optional(),
      })
      .strict()
      .refine(
        (c) =>
          !c.gentle || (c.gentle.scary <= c.scary && c.gentle.jumpScares <= (c.jumpScares ?? 0)),
        { message: "the gentle setting can't be stronger than the full game" },
      ),
    /** Set by the shell when it stores the game; whatever a bundle says is ignored. */
    madeIn: z.enum(["adult", "kid"]).optional(),
  })
  .strict();
export type Manifest = z.infer<typeof manifestSchema>;

/** A game as stored, sent and loaded: one JSON value. */
export interface Bundle {
  readonly format: "forge-bundle/1";
  readonly manifest: Manifest;
  /** `text.json`: every string a player can see, by key. */
  readonly text: Readonly<Record<string, string>>;
  /** Data files by path. */
  readonly data: Readonly<Record<string, unknown>>;
  /** The TypeScript sources, kept for refining. */
  readonly sources: Readonly<Record<string, string>>;
  /** `game.js`: the compiled module table, the only code that runs. */
  readonly code: string;
  /** Assets by id, as base64. */
  readonly assets: Readonly<Record<string, string>>;
}

export const TEXT_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;
