/**
 * The data a shooter is made of, and the schemas that check it. A game's files name these
 * schemas in its manifest (`shooter.world`, `shooter.stage`, `shooter.enemies`, ...).
 */
import { z } from "zod";
import { AERIAL_CHARS } from "./tiles.ts";
import { EFFECT_NAMES } from "../scene/protocol.ts";

const textKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const n = (lo: number, hi: number) => z.number().min(lo).max(hi);
const int = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const xy = z.tuple([n(-40, 440), n(-40, 440)]);

/** The most a stage may be. */
export const STAGE_MAX = { width: 28, height: 400, tiles: 20000 } as const;
/** The playfield the camera shows, in tiles, between the two side panels. */
export const FIELD = { width: 24, height: 18 } as const;

// ---- names the library knows ---------------------------------------------------------------

export const MOTIONS = [
  "line",
  "path",
  "swoop",
  "sine",
  "hover",
  "dive",
  "orbit",
  "snake",
  "ground",
  "ride",
  "turn",
] as const;
export const FORMATIONS = [
  "single",
  "v",
  "line",
  "column",
  "wall",
  "ring",
  "pincer",
  "snake",
  "stack",
  "box",
  "spiral",
] as const;
export const PATTERN_KINDS = [
  "aimed",
  "ring",
  "spiral",
  "wall",
  "wave",
  "rain",
  "bloom",
  "lance",
  "burst",
] as const;
export const HAZARD_KINDS = ["vent", "beam", "fall", "lightning", "whirl", "fog"] as const;
export const BOSS_KINDS = [
  "carrier",
  "burrower",
  "shell",
  "floe",
  "spinner",
  "tower",
  "gunship",
] as const;
/** What a boss phase plays like: the mechanic it asks the player to use. */
export const BOSS_MODES = ["guns", "launch", "burrow", "shell", "floe", "spin"] as const;
export const SIGNATURES = [
  "formation",
  "walls",
  "bomb",
  "floes",
  "roll",
  "remix",
  "ground",
  "fog",
  "homing",
  "lance",
  "wingmates",
  "chain",
  "pattern",
] as const;
export const SETPIECES = ["big-ship", "canyon", "floes", "convoy", "climb", "gauntlet"] as const;
export const BEATS = ["teach", "danger", "mix", "test"] as const;
export const WEAPONS = ["spread", "lance", "bees"] as const;
export const ITEMS = [
  "cap-spread",
  "cap-lance",
  "cap-bees",
  "pchip",
  "bomb",
  "pip",
  "mates",
  "star",
  "feather",
] as const;
export const RANKS = ["s", "a", "b", "c"] as const;

export type Motion = (typeof MOTIONS)[number];
export type FormationKind = (typeof FORMATIONS)[number];
export type PatternKind = (typeof PATTERN_KINDS)[number];
export type HazardKind = (typeof HAZARD_KINDS)[number];
export type BossKind = (typeof BOSS_KINDS)[number];
export type BossMode = (typeof BOSS_MODES)[number];
export type Signature = (typeof SIGNATURES)[number];
export type Weapon = (typeof WEAPONS)[number];
export type ItemKind = (typeof ITEMS)[number];
export type Rank = (typeof RANKS)[number];

// ---- motion ---------------------------------------------------------------------------------

/**
 * How a thing moves, in playfield tiles (0 to 24 across, 0 to 18 down; negative y is above the
 * top edge). Each kind reads the fields it needs and ignores the rest.
 */
export const moveSchema = z
  .object({
    kind: z.enum(MOTIONS),
    /** Where it starts (default: its wave's `from`, just above the top). */
    x: n(-8, 32).optional(),
    y: n(-8, 26).optional(),
    /** `hover`: where it stops; `swoop`: the bottom of its turn. */
    to: z.tuple([n(-8, 32), n(-8, 26)]).optional(),
    /** `line`: the heading in degrees (90 is straight down). */
    angle: n(-360, 360).optional(),
    speed: n(0, 30).optional(),
    /** `path`: points it passes through, in order. */
    points: z
      .array(z.tuple([n(-8, 32), n(-8, 26)]))
      .min(2)
      .max(12)
      .optional(),
    /** `sine`: the swing either side and how many swings a second. */
    amp: n(0, 12).optional(),
    freq: n(0, 4).optional(),
    /** `hover`: seconds it stays; then it leaves this way. */
    hold: n(0, 30).optional(),
    leave: z.enum(["up", "down", "left", "right"]).optional(),
    /** `orbit`: the circle's radius and turn in degrees a second. */
    r: n(0, 12).optional(),
    spin: n(-720, 720).optional(),
    /** `turn` and `dive`: how fast it can turn towards the craft, degrees a second. */
    turn: n(0, 720).optional(),
  })
  .strict();
export type MoveSpec = z.infer<typeof moveSchema>;

// ---- patterns, enemies, weapons -----------------------------------------------------------------

export const patternSchema = z
  .object({
    kind: z.enum(PATTERN_KINDS),
    /** The bullet look and its radius in tiles (what hits). */
    look: id,
    size: n(0.05, 0.8).default(0.16),
    count: int(1, 48).default(1),
    speed: n(0.5, 20).default(5),
    /** Degrees: the fan's width (aimed, burst), the wall's gap (wall, in tiles), the wave's swing. */
    spread: n(0, 360).default(0),
    /** Seconds between volleys, the first after `delay`; `volleys` 0 fires while the shooter lives. */
    rate: n(0.05, 20).default(1.5),
    volleys: int(0, 99).default(1),
    delay: n(0, 30).default(0.6),
    /** Degrees a second each bullet turns (a curving stream; a spiral's turn between shots). */
    turn: n(-720, 720).default(0),
    /** `bloom`: seconds before the ring stops and re-aims at the craft. */
    slow: n(0, 5).default(0.8),
    /** Aimed at the craft (else straight down, or round for rings). */
    aim: z.boolean().optional(),
  })
  .strict();
export type PatternSpec = z.infer<typeof patternSchema>;
export const patternsFileSchema = z.record(id, patternSchema);

export const dropSchema = z
  .object({ item: z.enum(ITEMS), chance: n(0, 1).default(1), count: int(1, 12).default(1) })
  .strict();

export const enemySchema = z
  .object({
    look: id,
    hp: n(0.5, 400),
    score: int(0, 100000),
    /** Hit radius in tiles. */
    size: n(0.2, 4).default(0.6),
    /** A flier (casts a shadow) or a thing on the ground or the water. */
    air: z.boolean().default(true),
    lift: n(0, 6).optional(),
    /** `shell`: only a bomb cracks it, then shots hurt. */
    armour: z.enum(["none", "shell"]).default("none"),
    /** Pattern ids it fires (each on its own timetable). */
    fire: z.array(id).max(4).default([]),
    drops: z.array(dropSchema).max(4).default([]),
    /** Turn to face the way it flies. */
    face: z.boolean().default(false),
    /**
     * How it goes: a burst (`boom`, `boom-big`), a plane's `wreck` (it falls away turning and
     * shrinking, trailing smoke) or a boat's `sink` (it settles into the water and is gone).
     */
    death: z.enum(["boom", "boom-big", "wreck", "sink"]).default("boom"),
    /** A crewed `wreck` opens a parachute; a crewed `sink` lowers a boat that rows away. */
    crew: z.boolean().default(false),
  })
  .strict();
export type EnemySpec = z.infer<typeof enemySchema>;
export const enemiesFileSchema = z.record(id, enemySchema);

const shotSchema = z
  .object({
    /** Degrees from straight up. */
    angle: n(-90, 90).default(0),
    /** Sideways offset from the craft, tiles. */
    dx: n(-2, 2).default(0),
    speed: n(4, 40).default(22),
    damage: n(0.1, 10).default(1),
  })
  .strict();
const weaponLevelSchema = z
  .object({ every: int(2, 30), shots: z.array(shotSchema).min(1).max(8) })
  .strict();
const weaponSchema = z
  .object({
    look: id,
    /** Goes through what it hits (a lance). */
    pierce: z.boolean().default(false),
    /** Turns towards the nearest enemy, degrees a second (bees). */
    home: n(0, 1440).default(0),
    levels: z.array(weaponLevelSchema).length(4),
  })
  .strict();
export const weaponsFileSchema = z
  .object({
    spread: weaponSchema,
    lance: weaponSchema,
    bees: weaponSchema,
    /** The wingmates' shot. */
    mate: z.object({ look: id, every: int(2, 30), damage: n(0.1, 5) }).strict(),
  })
  .strict();
export type WeaponsFile = z.infer<typeof weaponsFileSchema>;

// ---- a stage --------------------------------------------------------------------------------

const rowText = z.string().regex(/^[ -~]{1,28}$/);
export const stageLayoutSchema = z
  .object({
    width: int(8, STAGE_MAX.width),
    height: int(18, STAGE_MAX.height),
    /** What the stage is before any piece (a tile character). */
    fill: z.string().length(1).default("~"),
    pieces: z
      .array(
        z
          .object({
            x: int(0, 27),
            y: int(0, 399),
            rows: z.array(rowText).min(1).max(400),
            name: id.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(400),
  })
  .strict();

const formationSchema = z.enum(FORMATIONS);
export const waveSchema = z
  .object({
    id: id.optional(),
    /** It starts when the top of the view reaches this row (rows count from the stage's top). */
    row: int(0, 399).optional(),
    /** ...or this many seconds after the wave named has gone. */
    after: id.optional(),
    wait: n(0, 30).default(0),
    formation: formationSchema.default("single"),
    enemy: id,
    /** Another kind leading the formation (the first member). */
    leader: id.optional(),
    count: int(1, 24).default(1),
    /** Tiles between members (or seconds, for those that follow one path). */
    spacing: n(0, 8).default(1.6),
    /** The playfield column it comes in at (0 to 24). */
    from: n(-4, 28).default(12),
    move: moveSchema,
    /** A mirrored copy comes in from the other side too. */
    mirror: z.boolean().default(false),
    /** Fire these patterns instead of the enemy's own. */
    fire: z.array(id).max(4).optional(),
    /** Rides a mover (an id in `movers`). */
    ride: id.optional(),
    beat: z.enum(BEATS).optional(),
    /** Which side of a fork it is on (the fork's index and side). */
    fork: z.tuple([int(0, 9), int(0, 2)]).optional(),
  })
  .strict()
  .refine((w) => w.row !== undefined || w.after !== undefined, "a wave needs a row or an after");
export type WaveSpec = z.infer<typeof waveSchema>;

export const partSchema = z
  .object({
    enemy: id,
    x: n(0, 27.99),
    y: n(0, 399.99),
    /** Fire these patterns instead of the enemy's own. */
    fire: z.array(id).max(4).optional(),
    beat: z.enum(BEATS).optional(),
    fork: z.tuple([int(0, 9), int(0, 2)]).optional(),
    /** It hides the stage's golden feather (`medal.reveal: "shoot"`). */
    feather: z.boolean().optional(),
  })
  .strict();

export const moverSchema = z
  .object({
    id,
    look: id,
    /** Its size in tiles (an axis-aligned box: what blocks the craft when solid). */
    rect: z.tuple([n(0.5, 20), n(0.5, 20)]),
    solid: z.boolean().default(false),
    /** World tiles it moves through. */
    path: z.array(xy).min(1).max(12),
    /** Seconds for the whole path. */
    period: n(0.5, 120).default(10),
    /** Round and round (else there and back). */
    loop: z.boolean().default(false),
    /** It starts moving when the top of the view reaches this row. */
    row: int(0, 399).optional(),
    /** Enemies it carries, placed on it. */
    carries: z
      .array(
        z
          .object({
            enemy: id,
            dx: n(-10, 10),
            dy: n(-10, 10),
            fire: z.array(id).max(4).optional(),
          })
          .strict(),
      )
      .max(8)
      .default([]),
  })
  .strict();
export type MoverSpec = z.infer<typeof moverSchema>;

export const hazardSchema = z
  .object({
    kind: z.enum(HAZARD_KINDS),
    /** Active while the view is between these rows (row is the lower, until the upper end). */
    row: int(0, 399),
    until: int(0, 399),
    /** World columns: a vent's column, a beam's tower, the lanes things fall in. */
    x: z.array(n(0, 28)).max(8).default([]),
    /** World row of a beam's tower or a whirl's centre. */
    y: n(0, 400).optional(),
    /** Seconds in each cycle, and seconds of it that it is on (vent, beam, lightning, fall). */
    period: n(0.5, 20).default(3),
    on: n(0.1, 20).default(1),
    /** A beam's swing either side of straight down (degrees); a whirl's pull. */
    swing: n(0, 90).default(45),
    strength: n(0, 10).default(2),
  })
  .strict();
export type HazardSpec = z.infer<typeof hazardSchema>;

export const stageSchema = z
  .object({
    title: textKey,
    goal: textKey,
    /** Nana's radio line in the stage intro. */
    radio: textKey.optional(),
    theme: id,
    background: id,
    music: id,
    bossMusic: id,
    challenge: int(1, 5),
    signature: z.enum(SIGNATURES),
    rows: z.array(rowText).min(18).max(STAGE_MAX.height).optional(),
    layout: stageLayoutSchema.optional(),
    /** Characters in the rows that are things, not ground: the thing and the ground under it. */
    legend: z
      .record(
        z.string().regex(/^[A-GIJKLN-SU-Z0-9]$/),
        z
          .object({ enemy: id, ground: z.string().length(1), feather: z.boolean().optional() })
          .strict(),
      )
      .default({}),
    parts: z.array(partSchema).max(300).default([]),
    /** Scroll speed from a row on, tiles a second (default from the tuning). */
    speed: z
      .array(z.object({ row: int(0, 399), tps: n(0, 4) }).strict())
      .max(40)
      .default([]),
    movers: z.array(moverSchema).max(40).default([]),
    hazards: z.array(hazardSchema).max(40).default([]),
    waves: z.array(waveSchema).min(1).max(120),
    checkpoints: z.array(int(0, 399)).min(1).max(8),
    forks: z
      .array(
        z
          .object({
            row: int(0, 399),
            until: int(0, 399),
            sides: z
              .array(
                z
                  .object({
                    x0: n(0, 28),
                    x1: n(0, 28),
                    reason: z.enum(["medal", "power", "cache", "stars"]),
                  })
                  .strict(),
              )
              .min(2)
              .max(3),
          })
          .strict(),
      )
      .max(4)
      .default([]),
    setpieces: z
      .array(z.object({ kind: z.enum(SETPIECES), row: int(0, 399), until: int(0, 399) }).strict())
      .max(4)
      .default([]),
    medal: z
      .object({
        reveal: z.enum(["bomb", "shoot", "fork"]),
        /** World tile where the feather is. */
        at: xy,
        hint: z.enum(["crack", "bell", "glint"]),
      })
      .strict()
      .optional(),
    boss: id,
    start: z
      .object({
        power: int(1, 4).default(1),
        weapon: z.enum(WEAPONS).default("spread"),
        bombs: int(0, 9).default(3),
      })
      .strict()
      .default({ power: 1, weapon: "spread", bombs: 3 }),
    ranks: z.object({ s: int(0, 9999999), a: int(0, 9999999), b: int(0, 9999999) }).strict(),
    /** A story sequence after the stage is cleared. */
    after: id.optional(),
  })
  .strict()
  .refine((s) => !!s.rows !== !!s.layout, "a stage has rows or a layout, not both");
export type StageSpec = z.infer<typeof stageSchema>;

// ---- bosses ---------------------------------------------------------------------------------

export const bossPartSchema = z
  .object({
    id,
    look: id,
    /** Where it sits on the boss, tiles from the boss's centre. */
    x: n(-12, 12),
    y: n(-10, 10),
    hp: n(1, 2000),
    size: n(0.3, 6).default(1),
    /** `core`: beating it ends the fight; `armour` and `shell` guard the core; `gun` and `arm` fire. */
    role: z.enum(["core", "armour", "shell", "gun", "arm"]),
    fire: z.array(id).max(4).default([]),
    /** The phases it is in (indices); all of them if not given. */
    phases: z.array(int(0, 7)).max(8).optional(),
  })
  .strict();
export const bossPhaseSchema = z
  .object({
    /** It starts when the core's health falls to this share (1 is the start). */
    at: n(0, 1),
    mode: z.enum(BOSS_MODES),
    /** The idea it asks for (the tower's phases each name one). */
    tests: z.enum(SIGNATURES).optional(),
    /** `launch`: the formations it sends out, in turn. */
    launch: z.array(waveSchema).max(8).default([]),
    /** `burrow`: the holes it comes out of (playfield tiles). */
    holes: z
      .array(z.tuple([n(0, 24), n(0, 18)]))
      .max(8)
      .default([]),
    /** `spin`: how many beams and how fast they turn (degrees a second). */
    beams: int(0, 6).default(0),
    spin: n(-180, 180).default(40),
    /** `floe`: the pieces the berg splits into. */
    pieces: int(0, 8).default(0),
    /** `burrow`: how far each wall closes in, tiles, and the look of the closing walls. */
    squeeze: n(0, 8).default(0),
    wall: id.default("rockgate"),
    /** `floe`: the look of the berg's pieces. */
    piece: id.default("floe-m"),
  })
  .strict();
export const bossSchema = z
  .object({
    kind: z.enum(BOSS_KINDS),
    name: textKey,
    /** The body: drawn under the parts; it doesn't take hits. */
    look: id,
    /** The clockwork pilot who floats away under an umbrella (older games; `crew` says more). */
    pilot: id.optional(),
    /**
     * Who leaves the beaten boss, and how: floating up (as `pilot`), under parachutes (`chute`, a
     * plane) or in a boat rowing away (`boat`, a ship). One of `pilot` and `crew` is needed.
     */
    crew: z
      .object({ look: id, leave: z.enum(["float", "chute", "boat"]).default("float") })
      .strict()
      .optional(),
    tests: z.enum(SIGNATURES),
    /** Where its centre rests (playfield tiles) and how it sways. */
    at: z.tuple([n(2, 22), n(2, 12)]).default([12, 4.5]),
    sway: n(0, 8).default(3),
    parts: z.array(bossPartSchema).min(1).max(16),
    phases: z.array(bossPhaseSchema).min(1).max(8),
    /** Seconds the fight should take at most for the time bonus. */
    par: n(10, 300).default(60),
  })
  .strict()
  .refine((b) => b.pilot !== undefined || b.crew !== undefined, {
    message: "a boss needs a pilot or a crew",
  });
export type BossSpec = z.infer<typeof bossSchema>;
export const bossesFileSchema = z.record(id, bossSchema);

// ---- the world, story, tuning, hangar -------------------------------------------------------

export const worldSchema = z
  .object({
    title: textKey,
    /** Stages in story order; the last is the finale. */
    stages: z.array(id).min(1).max(12),
    /** The bonus stage, opened by finding every golden feather. */
    bonus: id.optional(),
    /** The stage and row seen behind the title, and where the craft flies over it. */
    titleScene: z.object({ stage: id, row: int(0, 399) }).strict(),
    /**
     * A painted title picture (a HUD look 32 by 18 tiles, the whole screen) with the game's name
     * in it: drawn in place of the title text, the emblem and the side panels, with the menu at
     * the right.
     */
    titleArt: id.optional(),
    /** Friendly names for the high-score table (text keys; never typed by the player). */
    callsigns: z.array(textKey).min(4).max(16),
    /** Where each stage sits on the stage-select map (screen pixels). */
    map: z.record(id, z.tuple([int(0, 1280), int(0, 720)])),
    /** The stage drawn behind the map. */
    mapScene: z.object({ stage: id, row: int(0, 399) }).strict(),
    credits: z.array(textKey).max(40).default([]),
  })
  .strict();
export type WorldSpec = z.infer<typeof worldSchema>;

export const storyPanelSchema = z
  .object({
    text: textKey,
    /** Who speaks (a look shown in the corner), if anyone. */
    speaker: id.optional(),
    /** The live scene behind it: a stage's ground at a row, scrolling slowly, with sprites. */
    stage: id,
    row: int(0, 399),
    sprites: z
      .array(
        z
          .object({
            look: id,
            x: n(-4, 28),
            y: n(-4, 22),
            lift: n(0, 6).optional(),
            scale: n(0.2, 6).optional(),
            state: z.enum(["idle", "run", "jump", "fall", "hurt", "happy"]).optional(),
          })
          .strict(),
      )
      .max(12)
      .default([]),
  })
  .strict();
export const storyFileSchema = z
  .object({ sequences: z.record(id, z.array(storyPanelSchema).min(1).max(12)) })
  .strict();
export type StoryFile = z.infer<typeof storyFileSchema>;

export const tuningSchema = z
  .object({
    lives: int(1, 9).default(3),
    pips: int(1, 6).default(3),
    helperPips: int(1, 8).default(5),
    maxBombs: int(1, 9).default(5),
    /** Tiles a second, and in focus. */
    speed: n(2, 20).default(9),
    focus: n(1, 12).default(4.5),
    hitbox: n(0.08, 0.6).default(0.22),
    graze: n(0.3, 2).default(0.8),
    roll: n(0.1, 2).default(0.45),
    rollCooldown: n(0.2, 5).default(1.2),
    blink: n(0.5, 5).default(2),
    bombDamage: n(1, 200).default(30),
    bombShield: n(0, 5).default(2),
    chainWindow: n(0.3, 5).default(1.5),
    chainMax: int(1, 64).default(16),
    scroll: n(0.2, 4).default(1.25),
    /** The most enemy bullets at once. */
    bulletCap: int(50, 400).default(400),
    /** Enemy bullets in helper mode, as a share of their speed. */
    helperBullets: n(0.3, 1).default(0.75),
    wingmates: n(5, 120).default(30),
    /** Score for an extra life, then every this much more. */
    extend: int(1000, 9999999).default(50000),
    extendEvery: int(1000, 9999999).default(150000),
    /** P chips to fill the power bar for a level. */
    chips: int(1, 50).default(8),
    /** Score values. */
    starScore: int(0, 100000).default(100),
    noHitBonus: int(0, 1000000).default(20000),
    featherBonus: int(0, 1000000).default(10000),
    formationBonus: int(0, 100000).default(1000),
    /**
     * The bursts for a beaten armour plate, a boss going down and a life lost (session 13d).
     * Left out, they are the gears the library has always used.
     */
    fx: z
      .object({
        plate: z.enum(EFFECT_NAMES).default("gears"),
        down: z.enum(EFFECT_NAMES).default("gears"),
        lost: z.enum(EFFECT_NAMES).default("gears"),
      })
      .strict()
      .default({ plate: "gears", down: "gears", lost: "gears" }),
    /** A sound played once when a stage is cleared (a short fanfare). */
    clear: id.optional(),
    /** A look flashed at the craft's guns for two steps each time it fires (and at a wingmate's). */
    muzzle: id.optional(),
    /** The squadron strike: a look (friendly bombers) that sweeps up over the playfield, seconds. */
    flyover: z
      .object({ look: id, time: n(0.5, 5).default(1.6) })
      .strict()
      .optional(),
  })
  .strict();
export type Tuning = z.infer<typeof tuningSchema>;

export const hangarSchema = z
  .object({
    colours: z
      .array(
        z
          .object({
            id,
            look: id,
            name: textKey,
            /** How it is won: from the start, a rank A or better on a stage, or the bonus. */
            unlock: z.union([
              z.object({ start: z.literal(true) }).strict(),
              z.object({ rank: z.enum(["s", "a"]), stage: id }).strict(),
              z.object({ bonus: z.literal(true) }).strict(),
            ]),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
export type HangarSpec = z.infer<typeof hangarSchema>;

/** The tile characters a stage may use, plus its legend's. */
export function knownChar(c: string, legend: Readonly<Record<string, unknown>>): boolean {
  return c in AERIAL_CHARS || c in legend;
}
