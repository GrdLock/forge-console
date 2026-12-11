/**
 * The data a platformer game is made of, and the schemas that check it. A game's files name
 * these schemas in its manifest (`platformer.level`, `platformer.world-map`, ...).
 */
import { z } from "zod";
import { registerDataSchema } from "../package/data-schemas.ts";

const textKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Tile codes in a level's tile grid and in a theme's styles. */
export const TILE = {
  EMPTY: 0,
  SOLID: 1,
  ONEWAY: 2,
  ICE: 3,
  SPIKE: 4,
  WATER: 5,
  CRUMBLE: 6,
  CLOUD: 7,
  FAKE: 8,
} as const;
export type TileCode = (typeof TILE)[keyof typeof TILE];

// ---- tiles.json: themes -------------------------------------------------------------------

export const tileStyleSchema = z
  .object({
    fill: color,
    edge: color,
    /** A strip along the top (grass, snow, sand), drawn where there is no tile above. */
    top: color.optional(),
    pattern: z
      .enum(["none", "bricks", "dots", "crystals", "waves", "stripes", "clouds"])
      .optional(),
    accent: color.optional(),
  })
  .strict();
export type TileStyle = z.infer<typeof tileStyleSchema>;

const themeSchema = z
  .object({
    /** Style by tile code ("1" solid, "2" one-way, ...). A missing code uses solid's style. */
    styles: z.record(z.string().regex(/^[0-8]$/), tileStyleSchema),
  })
  .strict();
export const tilesFileSchema = z.record(id, themeSchema);
export type TilesFile = z.infer<typeof tilesFileSchema>;

// ---- backgrounds.json ---------------------------------------------------------------------

export const BACKGROUND_KINDS = [
  "hills",
  "mountains",
  "clouds",
  "trees",
  "waves",
  "stars",
  "crystals",
  "cloudbank",
  "rain",
  "snow",
  "sun",
  "lighthouse",
] as const;

const backgroundSchema = z
  .object({
    sky: z.tuple([color, color]),
    layers: z
      .array(
        z
          .object({
            kind: z.enum(BACKGROUND_KINDS),
            color,
            /** How far it moves with the camera: 0 stays put, 1 moves with the world. */
            factor: z.number().min(0).max(1),
            /** Where its base sits, as a share of the screen height (0 top, 1 bottom). */
            y: z.number().min(0).max(1.2).optional(),
            seed: z.number().int().min(0).max(9999).optional(),
            /** Drift speed in tiles a second, for clouds and rain. */
            speed: z.number().min(-20).max(20).optional(),
            alpha: z.number().min(0).max(1).optional(),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();
export const backgroundsFileSchema = z.record(id, backgroundSchema);
export type BackgroundsFile = z.infer<typeof backgroundsFileSchema>;

// ---- tuning.json --------------------------------------------------------------------------

const n = (lo: number, hi: number) => z.number().min(lo).max(hi);
export const tuningSchema = z
  .object({
    gravity: n(5, 120),
    maxFall: n(5, 60),
    walkSpeed: n(1, 20),
    runSpeed: n(1, 30),
    accel: n(5, 300),
    friction: n(5, 300),
    airControl: n(0, 1.5),
    jumpHeight: n(1, 8),
    coyote: n(0, 0.4),
    jumpBuffer: n(0, 0.4),
    jumpCut: n(0, 1),
    flutterFall: n(0.5, 10),
    flutterTime: n(0, 6),
    iceAccel: n(1, 100),
    iceFriction: n(0.5, 100),
    maxHearts: n(1, 9),
    helperHearts: n(1, 12),
    helperEnemySlow: n(0.2, 1),
    invulnSeconds: n(0.2, 5),
    stompBounce: n(4, 30),
    springBounce: n(8, 40),
    cloudBounce: n(8, 40),
    enemySpeed: n(0.2, 3),
  })
  .partial()
  .strict();
export type TuningFile = z.infer<typeof tuningSchema>;
export type Tuning = { [K in keyof TuningFile]-?: number };

export const DEFAULT_TUNING: Tuning = {
  gravity: 45,
  maxFall: 22,
  walkSpeed: 6.5,
  runSpeed: 9.5,
  accel: 55,
  friction: 60,
  airControl: 0.85,
  jumpHeight: 3.4,
  coyote: 0.1,
  jumpBuffer: 0.12,
  jumpCut: 0.45,
  flutterFall: 2.6,
  flutterTime: 1.3,
  iceAccel: 9,
  iceFriction: 3,
  maxHearts: 3,
  helperHearts: 5,
  helperEnemySlow: 0.75,
  invulnSeconds: 1.4,
  stompBounce: 13,
  springBounce: 23,
  cloudBounce: 21,
  enemySpeed: 1,
};

// ---- levels -------------------------------------------------------------------------------

export const levelSchema = z
  .object({
    title: textKey,
    theme: id,
    background: id,
    music: id.nullable().optional(),
    dark: z.boolean().optional(),
    /** The map, one string per row, all the same length. Characters: see platformer/parse.ts. */
    rows: z
      .array(z.string().regex(/^[ -~]{1,200}$/))
      .min(4)
      .max(100),
    /** Signs "1" to "9": the text key each shows. */
    signs: z.record(z.string().regex(/^[1-9]$/), textKey).optional(),
    /** Decoration characters: the look each draws (behind the player, passable). */
    deco: z.record(z.string().length(1), id).optional(),
    movers: z
      .array(
        z
          .object({
            x: n(0, 200),
            y: n(0, 100),
            w: n(1, 12),
            dx: n(-60, 60),
            dy: n(-60, 60),
            speed: n(0.2, 8),
            look: id.optional(),
          })
          .strict(),
      )
      .max(40)
      .optional(),
    wind: z
      .array(
        z
          .object({ x: n(0, 200), y: n(0, 100), w: n(1, 200), h: n(1, 100), force: n(-40, 40) })
          .strict(),
      )
      .max(10)
      .optional(),
    boss: z
      .object({
        look: id,
        x: n(0, 200),
        y: n(0, 100),
        hearts: z.number().int().min(1).max(6),
        /** Left and right edges of the boss's patrol, in tiles. */
        left: n(0, 200),
        right: n(0, 200),
        name: textKey,
      })
      .strict()
      .optional(),
    /** A short hint shown when the player has been stuck a while. */
    hint: textKey.optional(),
  })
  .strict()
  .superRefine((level, ctx) => {
    const w = level.rows[0]!.length;
    level.rows.forEach((row, i) => {
      if (row.length !== w)
        ctx.addIssue({ code: "custom", message: `row ${i} is not ${w} wide`, path: ["rows", i] });
    });
    const text = level.rows.join("");
    if (!text.includes("P"))
      ctx.addIssue({ code: "custom", message: "no player start (P)", path: ["rows"] });
    if (!text.includes("G") && !level.boss) {
      ctx.addIssue({ code: "custom", message: "no goal (G)", path: ["rows"] });
    }
  });
export type LevelData = z.infer<typeof levelSchema>;

// ---- world map, shop, story ---------------------------------------------------------------

export const worldMapSchema = z
  .object({
    background: id,
    theme: id,
    music: id.nullable().optional(),
    start: id,
    nodes: z
      .array(
        z
          .object({
            id,
            /** Position on the 32 x 18 map, in tiles. */
            x: n(0, 32),
            y: n(0, 18),
            kind: z.enum(["level", "stall", "bonus"]),
            /** The level file's id (the path's file name) for a level or bonus node. */
            level: id.optional(),
            name: textKey,
            world: z.number().int().min(1).max(8),
            /** Opens when all of these are done. */
            requires: z.array(id).max(6).optional(),
            /** Opens when the player has this many star lanterns in all. */
            requiresStars: z.number().int().min(0).max(99).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(40),
    edges: z.array(z.tuple([id, id])).max(80),
    /** The node whose completion is the end of the game. */
    finale: id.optional(),
  })
  .strict();
export type WorldMap = z.infer<typeof worldMapSchema>;

export const shopSchema = z
  .object({
    keeper: id,
    items: z
      .array(
        z
          .object({
            id,
            kind: z.enum(["color", "hat"]),
            /** The look drawn for a hat; the colour for a colour. */
            look: id.optional(),
            color: color.optional(),
            price: z.number().int().min(0).max(9999),
            name: textKey,
            /** Hidden until this flag is set (a game's code or the ending sets it). */
            needs: id.optional(),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();
export type Shop = z.infer<typeof shopSchema>;

export const storySchema = z
  .object({
    /** Named sequences of panels, played from the game's code or the map. */
    sequences: z.record(
      id,
      z
        .array(
          z
            .object({
              look: id,
              text: textKey,
              background: id.optional(),
            })
            .strict(),
        )
        .max(12),
    ),
  })
  .strict();
export type Story = z.infer<typeof storySchema>;

registerDataSchema("tiles", tilesFileSchema);
registerDataSchema("backgrounds", backgroundsFileSchema);
registerDataSchema("platformer.tuning", tuningSchema);
registerDataSchema("platformer.level", levelSchema);
registerDataSchema("platformer.world-map", worldMapSchema);
registerDataSchema("platformer.shop", shopSchema);
registerDataSchema("platformer.story", storySchema);
