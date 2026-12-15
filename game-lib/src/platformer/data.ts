/**
 * The data a platformer game is made of, and the schemas that check it. A game's files name
 * these schemas in its manifest (`platformer.level`, `platformer.world-map`, ...).
 */
import { z } from "zod";
import { levelTileProblems } from "./level-check.ts";
import { SWITCH_COLORS } from "./tiles.ts";
import { levelRows, layoutSchema, row } from "./layout.ts";

export { levelRows, layoutSchema, type Layout } from "./layout.ts";

const textKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export { TILE, type TileCode } from "./tiles.ts";

// ---- tiles.json: themes -------------------------------------------------------------------

export const tileStyleSchema = z
  .object({
    fill: color,
    edge: color,
    /** A strip along the top (grass, snow, sand), drawn where there is no tile above. */
    top: color.optional(),
    pattern: z
      .enum([
        "none",
        "bricks",
        "dots",
        "crystals",
        "waves",
        "stripes",
        "clouds",
        // top-down floors and walls (the adventure): what grows or lies on a floor, a thatched house,
        // open sky under a cloud island
        "roots",
        "moss",
        "shells",
        "kelp",
        "flowers",
        "pebbles",
        "frost",
        "thatch",
      ])
      .optional(),
    accent: color.optional(),
    /** Top-down levels: the colour of a block's front face. */
    front: color.optional(),
    /** A seamless image (`images.json`) that fills the tile's shapes in world space, over `fill`. */
    texture: id.optional(),
    /**
     * Side view: a strip along open tops (grass blades, snow, a lit edge), repeating sideways. Its
     * top quarter tile stands above the ground line. It replaces `top`.
     */
    cap: id.optional(),
    /**
     * The tile drawn from an image sheet instead of shapes, standing on the tile's bottom edge
     * and as big as the image is (a tree may be taller than its tile): `frames` are variants picked by a
     * stable hash of the place, or, with `autotile: 16`, 16 frames picked by which of the four
     * neighbours (up 1, right 2, down 4, left 8) are the same kind of tile.
     */
    image: id.optional(),
    frames: z.array(z.number().int().min(0).max(4095)).min(1).max(16).optional(),
    autotile: z.literal(16).optional(),
  })
  .strict()
  .refine((t) => t.autotile === undefined || (t.image !== undefined && t.frames?.length === 16), {
    message: "autotile needs an image and 16 frames",
  });
export type TileStyle = z.infer<typeof tileStyleSchema>;

const themeSchema = z
  .object({
    /** Style by tile code ("1" solid, "2" one-way, ...). A missing code uses solid's style. */
    styles: z.record(z.string().regex(/^(?:[0-9]|[1-5][0-9]|6[0-3])$/), tileStyleSchema),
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
  /** A soft band of colour at a height, for air between layers. */
  "haze",
  /** Paler, smaller silhouettes for the far distance. */
  "far-hills",
  "far-trees",
  /** In front of the play area, along the bottom of the screen only, partly see-through. */
  "foreground",
  /** Top-down levels: the land far below a cloud island, seen from above (fields, a river, woods). */
  "valley",
  /** Aerial levels (a shooter): soft cloud shadows sliding over the ground. */
  "cloud-shadows",
  /** Aerial levels: banks of mist low over the ground. */
  "mist",
  /** Aerial levels: wisps of cloud above everything, passing faster than the ground. */
  "high-clouds",
  /** Aerial levels: the sea far below, seen through open sky. */
  "sea-far",
  /** One of the package's images (`image`), repeated sideways (and up, in an aerial level). */
  "image",
  /** Indoors (session 14): a back wall of blocks or panels filling the screen from `y` up. */
  "wall",
  /** Indoors and industrial: steel trusses across the screen at height `y`, with uprights. */
  "girders",
  /** Industrial: runs of pipe with joints and valves, across and down. */
  "pipes",
  /** Industrial: a skyline of tanks, chimneys and machine housings standing on `y`. */
  "machines",
  /** Castles, temples and halls: columns with arches between them. */
  "pillars",
  /** Underground: stalactites hanging from the top and a rocky ridge on `y`. */
  "cave",
  /** Towns: a skyline of buildings with lit windows. */
  "city",
] as const;

/** Where an aerial level's layer sits: under the ground (seen through open sky), low over it, or high above the planes. */
export const LAYER_PLACES = ["under", "low", "high"] as const;

export const FOREGROUND_SHAPES = ["grass", "reeds", "icicles", "cloudfront", "leaves"] as const;

const backgroundSchema = z
  .object({
    sky: z.tuple([color, color]),
    layers: z
      .array(
        z
          .object({
            kind: z.enum(BACKGROUND_KINDS),
            color,
            /** How far it moves with the camera: 0 stays put, 1 moves with the world; a foreground 1.2 to 1.5. */
            factor: z.number().min(0).max(1.5),
            /** How much of that it moves up and down (tall levels): 0 not at all, default 0.35. */
            yFactor: z.number().min(0).max(1).optional(),
            /** Where its base sits, as a share of the screen height (0 top, 1 bottom). */
            y: z.number().min(0).max(1.2).optional(),
            seed: z.number().int().min(0).max(9999).optional(),
            /** Drift speed in tiles a second, for clouds and rain. */
            speed: z.number().min(-20).max(20).optional(),
            alpha: z.number().min(0).max(1).optional(),
            /** For a foreground: what it is. */
            shape: z.enum(FOREGROUND_SHAPES).optional(),
            /** Aerial levels only: which depth the layer is drawn at (default under). */
            place: z.enum(LAYER_PLACES).optional(),
            /** For an `image` layer: the image (`images.json`), and its height as a share of the screen. */
            image: id.optional(),
            height: z.number().min(0.05).max(4).optional(),
          })
          .strict()
          .refine((l) => (l.kind === "image") === (l.image !== undefined), {
            message: "an image layer names an image, and only an image layer does",
          })
          .refine(
            (l) =>
              l.kind === "foreground" || l.factor <= 1 || l.place === "low" || l.place === "high",
            {
              message:
                "only a foreground, or an aerial layer above the ground, moves faster than the world (factor over 1)",
            },
          )
          .refine((l) => l.kind !== "foreground" || l.factor >= 1, {
            message: "a foreground moves at least as fast as the world (factor 1 to 1.5)",
          }),
      )
      .max(12),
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
    slopeSpeed: n(4, 30),
    slopeAccel: n(0, 60),
    /** How close the camera is: 1 shows 32 by 18 tiles, 1.25 shows 25.6 by 14.4 with everything bigger. */
    zoom: n(1, 1.6),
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
  slopeSpeed: 13,
  slopeAccel: 16,
  // a 5 inch screen: at 1 a tile is 3.4 mm and the hero barely 4; 1.25 makes them a quarter bigger
  zoom: 1.25,
};

// ---- levels -------------------------------------------------------------------------------

/** The mechanics a level can be built around (its `signature`), as the depth report names them. */
export const MECHANICS = [
  "springs",
  "slopes",
  "crumble",
  "water",
  "switches",
  "beat-blocks",
  "movers",
  "lifts",
  "wheels",
  "falling-platforms",
  "hazards",
  "formations",
  "wind",
  "ice",
  "clouds",
  "dark",
  "chase",
  "rise",
  "doors",
  "secrets",
  "boss",
] as const;
export type Mechanic = (typeof MECHANICS)[number];

const switchColor = z.enum(SWITCH_COLORS);

const at = { x: n(0, 600), y: n(0, 120) };
const hazardSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("spinner"),
      ...at,
      /** Balls on the arm (the first sits on the pivot). */
      balls: z.number().int().min(2).max(8),
      /** Turns a second, minus for the other way. */
      speed: n(-1.5, 1.5),
      start: n(0, 360).optional(),
      /** Two arms opposite each other. */
      double: z.boolean().optional(),
      look: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("swing"),
      ...at,
      len: n(1, 8),
      /** Degrees either side of straight down. */
      arc: n(10, 80),
      /** Swings a second. */
      speed: n(0.1, 1.5),
      look: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("saw"),
      ...at,
      dx: n(-60, 60),
      dy: n(-60, 60),
      speed: n(0.2, 8),
      look: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("crusher"),
      ...at,
      w: z.number().int().min(1).max(4),
      /** How far it drops, in tiles. */
      drop: n(2, 12),
      look: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("geyser"),
      ...at,
      /** Jet height in tiles. */
      h: n(1, 10),
      on: n(0.5, 6),
      off: n(0.5, 6),
      /** Seconds into its cycle at the start, so jets in a row can take turns. */
      offset: n(0, 12).optional(),
      look: id.optional(),
    })
    .strict(),
]);
export type HazardData = z.infer<typeof hazardSchema>;

export const levelSchema = z
  .object({
    title: textKey,
    theme: id,
    background: id,
    music: id.nullable().optional(),
    dark: z.boolean().optional(),
    /** The map, one string per row, all the same length. Characters: see platformer/parse.ts. */
    rows: z.array(row).min(4).max(120).optional(),
    /** Or the map as pieces placed on an empty grid (one of `rows` and `layout`). */
    layout: layoutSchema.optional(),
    /** How hard and long the level is meant to be, 1 (little kids) to 5 (hardest); the depth check holds it to that. */
    challenge: z.number().int().min(1).max(5).optional(),
    /** The one mechanic the level is built around. */
    signature: z.enum(MECHANICS).optional(),
    /** Signs "1" to "9": the text key each shows. */
    signs: z.record(z.string().regex(/^[1-9]$/), textKey).optional(),
    /** Decoration characters: the look each draws (behind the player, passable). */
    deco: z.record(z.string().length(1), id).optional(),
    movers: z
      .array(
        z
          .object({
            x: n(0, 600),
            y: n(0, 120),
            w: n(1, 12),
            /** `line` back and forth (the default), `loop` round a circle, `fall` drops when stood on, `ride` waits for you then travels once. */
            path: z.enum(["line", "loop", "fall", "ride"]).optional(),
            dx: n(-60, 60).optional(),
            dy: n(-60, 60).optional(),
            /** Tiles a second. */
            speed: n(0.2, 8).optional(),
            /** For `loop`: the radius, and where on the circle it starts (degrees). */
            r: n(1, 10).optional(),
            start: n(0, 360).optional(),
            look: id.optional(),
          })
          .strict(),
      )
      .max(60)
      .optional(),
    wind: z
      .array(
        z
          .object({ x: n(0, 600), y: n(0, 120), w: n(1, 600), h: n(1, 120), force: n(-40, 40) })
          .strict(),
      )
      .max(10)
      .optional(),
    /** Switches that flip a colour of switch blocks (`[` `]` red, `(` `)` blue, `{` `}` green). */
    switches: z
      .array(
        z
          .object({
            ...at,
            color: switchColor,
            /** `toggle` flips each hit, `timed` flips for `seconds` and then back. */
            mode: z.enum(["toggle", "timed"]),
            seconds: n(1, 30).optional(),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    /** Colours that flip by themselves every `seconds` (beat blocks), no switch needed. */
    beats: z
      .array(z.object({ color: switchColor, seconds: n(0.5, 8) }).strict())
      .max(3)
      .optional(),
    hazards: z.array(hazardSchema).max(60).optional(),
    /** Groups of enemies placed as one idea. */
    formations: z
      .array(
        z
          .object({
            kind: z.enum(["walker", "hopper", "flyer", "shell", "roller", "spiny"]),
            ...at,
            count: z.number().int().min(2).max(8),
            /** Tiles between them (`row`, `wave`, `hop`), or the radius (`circle`). */
            gap: n(0.8, 6),
            pattern: z.enum(["row", "wave", "circle", "hop"]),
          })
          .strict(),
      )
      .max(30)
      .optional(),
    /** Doors: press Up in one to come out at `to` (a tile, like a character's place). */
    doors: z
      .array(z.object({ ...at, to: z.tuple([n(0, 600), n(0, 120)]), look: id.optional() }).strict())
      .max(20)
      .optional(),
    /** Rooms: the camera stays inside one while the player is in it. */
    rooms: z
      .array(
        z
          .object({
            ...at,
            w: n(4, 600),
            h: n(4, 120),
            kind: z.enum(["challenge", "secret", "area"]),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    /** Stretches where the screen moves by itself: along `x` (from and to are columns) or `up` (rows, from below to above). */
    scroll: z
      .array(
        z
          .object({
            axis: z.enum(["x", "up"]),
            from: n(0, 600),
            to: n(0, 600),
            /** Tiles a second. */
            speed: n(0.5, 8),
            /** Something drawn chasing at the trailing edge (a rolling snowball, rising water). */
            chase: id.optional(),
          })
          .strict(),
      )
      .max(6)
      .optional(),
    boss: z
      .object({
        look: id,
        x: n(0, 600),
        y: n(0, 120),
        hearts: z.number().int().min(1).max(6),
        /** Left and right edges of the boss's patrol, in tiles. */
        left: n(0, 600),
        right: n(0, 600),
        name: textKey,
      })
      .strict()
      .optional(),
    /** A short hint shown when the player has been stuck a while. */
    hint: textKey.optional(),
  })
  .strict()
  .superRefine((level, ctx) => {
    if (!!level.rows === !!level.layout) {
      ctx.addIssue({ code: "custom", message: "give either rows or layout", path: ["rows"] });
      return;
    }
    const rows = levelRows(level);
    const w = rows[0]!.length;
    if (level.rows)
      rows.forEach((r, i) => {
        if (r.length !== w)
          ctx.addIssue({ code: "custom", message: `row ${i} is not ${w} wide`, path: ["rows", i] });
      });
    const text = rows.join("");
    if ((text.match(/P/g) ?? []).length !== 1)
      ctx.addIssue({
        code: "custom",
        message: "needs exactly one player start (P)",
        path: ["rows"],
      });
    if (!text.includes("G") && !level.boss) {
      ctx.addIssue({ code: "custom", message: "no goal (G)", path: ["rows"] });
    }
    if (level.scroll)
      level.scroll.forEach((s, i) => {
        if (s.axis === "x" ? s.to <= s.from + 32 : s.to >= s.from - 18)
          ctx.addIssue({
            code: "custom",
            message: `scroll ${i} must cover more than a screen (x: to > from + 32, up: to < from - 18)`,
            path: ["scroll", i],
          });
      });
    if (rows.every((r) => r.length === w)) {
      for (const message of levelTileProblems({ ...level, rows }))
        ctx.addIssue({ code: "custom", message, path: ["rows"] });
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
