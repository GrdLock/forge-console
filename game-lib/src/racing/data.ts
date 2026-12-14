/**
 * Data schemas for the racing family: tracks, racers, karts, cups, items and tuning. A game is
 * these files plus one line of code (`defineRacing`). Every string in them is an id or a text
 * key; the words live in `text.json`.
 */
import { z } from "zod";
import { EDGES, SURFACES } from "../world3d/schema.ts";

const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const metres = z.number().min(0).max(5000);
const pt = z.tuple([
  z.number().min(-3000).max(3000),
  z.number().min(-3000).max(3000),
  z.number().min(-300).max(600),
]);

export const SIGNATURES = [
  "boost-pads",
  "drifting",
  "jumps",
  "surfaces",
  "splits",
  "wind",
  "ice",
  "timed-hazards",
  "loops",
  "shortcuts",
  "remix",
] as const;
export type Signature = (typeof SIGNATURES)[number];

const edgeSide = z.enum(EDGES);
export const sectionSchema = z
  .object({
    from: metres,
    to: metres,
    surface: z.enum(SURFACES).optional(),
    /** Both sides; `edgeL` and `edgeR` override it. */
    edge: edgeSide.optional(),
    edgeL: edgeSide.optional(),
    edgeR: edgeSide.optional(),
    /** How far off the road you can drive before the edge, in metres (default 6). */
    verge: z.number().min(0).max(40).optional(),
    vergeSurface: z.enum(SURFACES).optional(),
    tunnel: z.boolean().optional(),
    bridge: z.boolean().optional(),
    /** The road holds the kart whichever way it faces (loops, wall rides). */
    sticky: z.boolean().optional(),
    /** No road here: the kart must jump it. */
    gap: z.boolean().optional(),
    width: z.number().min(8).max(40).optional(),
  })
  .strict();
export type Section = z.infer<typeof sectionSchema>;

export const BRANCH_KINDS = ["shortcut", "split", "secret"] as const;
export const RISKS = ["narrow", "no-wall", "offroad", "hazard", "needs-boost", "jump"] as const;
export const branchSchema = z
  .object({
    id,
    kind: z.enum(BRANCH_KINDS),
    from: metres,
    to: metres,
    /** The road's own control points between the fork and the merge. */
    points: z.array(pt).min(1).max(40),
    entry: z.enum(["left", "right"]),
    width: z.number().min(8).max(40).optional(),
    risk: z.enum(RISKS).optional(),
    sections: z.array(sectionSchema).max(20).default([]),
  })
  .strict();
export type Branch = z.infer<typeof branchSchema>;

const road = id.default("main");
export const partSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("boost"),
      s: metres,
      lat: z.number().min(-20).max(20).default(0),
      road,
    })
    .strict(),
  z
    .object({
      kind: z.literal("ramp"),
      s: metres,
      lat: z.number().min(-20).max(20).default(0),
      /** How wide, metres. */
      w: z.number().min(2).max(40).default(8),
      /** Upward launch speed at full speed, metres a second. */
      lift: z.number().min(2).max(24).default(9),
      road,
    })
    .strict(),
  z
    .object({
      kind: z.literal("items"),
      s: metres,
      /** Boxes across the road. */
      count: z.number().int().min(1).max(5).default(3),
      road,
    })
    .strict(),
  z
    .object({
      kind: z.literal("coins"),
      from: metres,
      to: metres,
      lat: z.number().min(-20).max(20).default(0),
      step: z.number().min(2).max(30).default(6),
      road,
    })
    .strict(),
  z
    .object({
      kind: z.literal("sign"),
      s: metres,
      side: z.enum(["left", "right"]),
      model: z.string().regex(/^(lib:)?[a-z0-9][a-z0-9._-]{0,39}$/),
      road,
    })
    .strict(),
]);
export type TrackPart = z.infer<typeof partSchema>;

export const HAZARD_KINDS = ["roller", "gate", "drawbridge", "geyser", "crab"] as const;
export const hazardSchema = z
  .object({
    kind: z.enum(HAZARD_KINDS),
    /** Where it is (roller: where it starts; the others: where it stands), metres on the road. */
    s: metres,
    /** Roller: where it rolls to. Drawbridge: how long the span is. */
    to: metres.optional(),
    lat: z.number().min(-20).max(20).default(0),
    /** Seconds for one whole cycle, and where in it the race starts (0 to 1). */
    period: z.number().min(1).max(30),
    phase: z.number().min(0).max(1).default(0),
    /** Seconds in each cycle that the road is blocked or the hazard is active, 0 to period. */
    active: z.number().min(0).max(30).optional(),
    model: z.string().regex(/^(lib:)?[a-z0-9][a-z0-9._-]{0,39}$/),
    road,
  })
  .strict();
export type Hazard = z.infer<typeof hazardSchema>;

export const windSchema = z
  .object({ from: metres, to: metres, force: z.number().min(-30).max(30) })
  .strict();

export const changeSchema = z
  .object({
    lap: z.number().int().min(2).max(5),
    open: id.optional(),
    close: id.optional(),
    surface: z
      .object({ from: metres, to: metres, surface: z.enum(SURFACES) })
      .strict()
      .optional(),
    /** A text key shown when it happens. */
    note: z
      .string()
      .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/)
      .optional(),
  })
  .strict();

export const scatterSchema = z
  .object({
    set: id,
    from: metres.default(0),
    to: metres.default(5000),
    /** Metres from the road's edge, nearest and furthest. */
    near: z.tuple([z.number().min(4).max(500), z.number().min(4).max(500)]).default([5, 40]),
    side: z.enum(["both", "left", "right"]).default("both"),
    /** Instances per 100 metres of road. */
    density: z.number().min(0.1).max(80).default(8),
    /**
     * Keeps things this many metres off the sight lines across bends (the straight lines from a
     * point of the road to the road 45 m on each side of it), so that scenery never hides the
     * road ahead on the inside of a corner. 0 puts things anywhere.
     */
    clear: z.number().min(0).max(30).default(0),
    seed: z.number().int().min(0).max(9999).default(1),
  })
  .strict();

export const placedSchema = z
  .object({
    model: z.string().regex(/^(lib:)?[a-z0-9][a-z0-9._-]{0,39}$/),
    at: z.tuple([z.number().min(-3000).max(3000), z.number().min(-3000).max(3000)]),
    y: z.number().min(-300).max(600).optional(),
    yaw: z.number().min(-360).max(360).default(0),
    scale: z.number().min(0.05).max(40).default(1),
  })
  .strict();

export const trackSchema = z
  .object({
    title: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
    /** 1 little kids … 5 hardest. */
    challenge: z.number().int().min(1).max(5),
    signature: z.enum(SIGNATURES),
    laps: z.number().int().min(1).max(5).default(3),
    /** Added to the rivals' skill here: a track that is easy to drive well gets a harder field. */
    rivalPace: z.number().min(-0.1).max(0.15).default(0),
    environment: id,
    music: id.nullable().default(null),
    /** The main road's control points [x, z, y], closed; the first is on the start line. */
    points: z.array(pt).min(8).max(160),
    /** Degrees of bank at control points: [point index, degrees]. */
    banks: z
      .array(z.tuple([z.number().int().min(0).max(159), z.number().min(-45).max(45)]))
      .max(80)
      .default([]),
    width: z.number().min(8).max(40).default(14),
    sections: z.array(sectionSchema).max(80).default([]),
    branches: z.array(branchSchema).max(3).default([]),
    parts: z.array(partSchema).max(300).default([]),
    hazards: z.array(hazardSchema).max(40).default([]),
    wind: z.array(windSchema).max(10).default([]),
    changes: z.array(changeSchema).max(6).default([]),
    scenery: z.array(placedSchema).max(400).default([]),
    scatter: z.array(scatterSchema).max(20).default([]),
    /** Camera points [x, z, y] for the fly-over before the countdown (optional). */
    tour: z.array(pt).max(24).optional(),
  })
  .strict();
export type TrackData = z.infer<typeof trackSchema>;

// ---- racers, karts, cups, items, tuning ----------------------------------------------------
export const PERSONALITIES = ["careful", "bold", "tricky", "steady"] as const;
export type Personality = (typeof PERSONALITIES)[number];
export const KINDS = ["kart", "car", "runner", "boat"] as const;
export type RacerKind = (typeof KINDS)[number];

const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const stat = z.number().int().min(1).max(5);

export const racerSchema = z
  .object({
    name: key,
    kind: z.enum(KINDS).default("kart"),
    /** The racer's own model (a head and body that sit on the kart's seat). */
    model: id,
    portrait: id,
    tint: hex,
    tint2: hex,
    weight: stat,
    personality: z.enum(PERSONALITIES),
    /** How well it drives as a rival, 0.5 to 1. */
    skill: z.number().min(0.5).max(1),
    /** The kart parts it starts with and drives in as a rival. */
    kart: id,
    wheels: id,
    paint: id,
    flag: id,
    /** Shown only after the ending. */
    secret: z.boolean().optional(),
  })
  .strict();
export const racersFileSchema = z.record(id, racerSchema);
export type Racer = z.infer<typeof racerSchema>;

const statsSchema = z
  .object({ speed: stat, accel: stat, handling: stat, drift: stat, offroad: stat })
  .partial()
  .strict();
export const kartPartSchema = z
  .object({
    name: key,
    kind: z.enum(["body", "wheels", "paint", "flag"]),
    /** A model (body, wheels, flag) or a colour (paint). */
    model: id.optional(),
    color: hex.optional(),
    /** How the part changes the kart's stats (3 is neutral; stats are added). */
    bonus: z
      .partialRecord(
        z.enum(["speed", "accel", "handling", "drift", "offroad"]),
        z.number().int().min(-2).max(2),
      )
      .default({}),
    /** Weight class the body adds (-1 light, 0, +1 heavy). */
    weight: z.number().int().min(-1).max(1).default(0),
    price: z.number().int().min(0).max(5000).default(0),
    /** Free from the start. */
    owned: z.boolean().optional(),
    /** Given by finishing a cup (an id in `cups`). */
    reward: id.optional(),
  })
  .strict();
export const kartsFileSchema = z.record(id, kartPartSchema);
export type KartPart = z.infer<typeof kartPartSchema>;
void statsSchema;

export const cupSchema = z
  .object({
    name: key,
    tracks: z.array(id).min(1).max(6),
    /** The rival raced in the last race of the cup. */
    rival: id.optional(),
    /** How much harder the rivals drive here than in the class's own band (skill added, 0 to 0.2). */
    pace: z.number().min(0).max(0.2).default(0),
    /** A story sequence shown after the cup. */
    after: id.optional(),
    look: id,
  })
  .strict();
export const cupsFileSchema = z
  .object({
    cups: z.record(id, cupSchema),
    /** Cup order on the island map. */
    order: z.array(id).min(1).max(8),
    /** Points by place, first to last. */
    points: z
      .array(z.number().int().min(0).max(100))
      .min(1)
      .max(16)
      .default([10, 8, 6, 5, 4, 3, 2, 1]),
    /** Names of classes in order, each with a speed scale and a rival skill band. */
    classes: z
      .array(
        z
          .object({
            id,
            name: key,
            speed: z.number().min(0.6).max(1.4),
            skill: z.tuple([z.number().min(0.4).max(1), z.number().min(0.4).max(1)]),
            /** How much of each cup's `pace` step this class uses (1 = all of it). */
            cupStep: z.number().min(0).max(2).default(1),
            /** Most the catch-up may change a rival's pace (a fraction). */
            catchUp: z.number().min(0).max(0.1),
            mistakes: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(4),
  })
  .strict();
export type CupsFile = z.infer<typeof cupsFileSchema>;

export const ITEM_IDS = ["berry", "bunch", "bubble", "puddle", "puff", "tailwind"] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export const itemsSchema = z
  .object({
    /** Item odds by place (1 = first): a weight per item for each place band. */
    odds: z
      .array(
        z
          .object({
            fromPlace: z.number().int().min(1).max(16),
            weights: z.partialRecord(z.enum(ITEM_IDS), z.number().min(0).max(100)),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    /** Seconds before an item box is back. */
    respawn: z.number().min(1).max(60).default(8),
    models: z.partialRecord(z.enum(ITEM_IDS), id).default({}),
    box: id,
    coin: id,
  })
  .strict();
export type ItemsFile = z.infer<typeof itemsSchema>;

/** Every tuning number is optional: what is missing gets the library's default. */
export const tuningSchema = z
  .object({
    topSpeed: z.number().min(10).max(80),
    accel: z.number().min(2).max(60),
    brake: z.number().min(5).max(80),
    turnRate: z.number().min(0.5).max(6),
    grip: z.number().min(2).max(40),
    driftTurn: z.number().min(0.5).max(6),
    gravity: z.number().min(5).max(40),
    boost: z.number().min(1).max(2),
    cameraBack: z.number().min(3).max(20),
    cameraUp: z.number().min(1).max(12),
    fov: z.number().min(40).max(100),
    countdown: z.number().min(1).max(5),
  })
  .partial()
  .strict();
export type Tuning = z.infer<typeof tuningSchema>;

export const racingStorySchema = z
  .object({
    sequences: z.record(
      id,
      z
        .array(z.object({ look: id, text: key, background: id.optional() }).strict())
        .min(1)
        .max(8),
    ),
  })
  .strict();
export type RacingStory = z.infer<typeof racingStorySchema>;
