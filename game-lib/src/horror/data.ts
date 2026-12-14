/**
 * The data a horror game is made of, and the schemas that check it: the building (floors of
 * cells, zones, fixtures, cameras, props, points), the nights (tasks, things to use, threats and
 * when they wake, events, puzzles and the Last Hour), the threats (one brain, traits from data),
 * the story and the tuning. A game's files name these schemas in its manifest
 * (`horror.building`, `horror.night`, ...). Everything is data; there is no code in it.
 */
import { z } from "zod";
import { SURFACE_KINDS } from "../world3d/look.ts";
import { INTERIOR_FURNITURE } from "../scene/protocol3d.ts";

const textKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const name = z.string().regex(/^[a-z0-9][a-z0-9._:-]{0,39}$/);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const n = (lo: number, hi: number) => z.number().min(lo).max(hi);
const int = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const surface = z.enum(SURFACE_KINDS);

/** Metres a cell is across. */
export const CELL = 2;
/** The most a building may be. */
export const BUILDING_MAX = { floors: 3, width: 64, height: 48 } as const;

/**
 * Cell characters. `#` wall, `.` floor, `d` door, `k` staff door (needs a key), `H` heavy door
 * (a threat with `override` opens it, slowly), `S` lodge shutter (uses power), `v` vent (threats
 * with `vents` only), `h` hide spot, `=` stairs, `~` shallow water (loud), `w` window (blocks,
 * lets light through), `c` display case (blocks, see-through), `o` furniture that blocks (the
 * building's `furniture` draws it; see-through), space: outside.
 */
export const CELL_CHARS = "#.dkHSvh=~wco " as const;
export type CellChar =
  "#" | "." | "d" | "k" | "H" | "S" | "v" | "h" | "=" | "~" | "w" | "c" | "o" | " ";

/** A place in the building: cell x, cell y (fractions allowed), and the floor (default 0). */
const at = z.union([
  z.tuple([n(0, 64), n(0, 48)]),
  z.tuple([n(0, 64), n(0, 48), int(0, BUILDING_MAX.floors - 1)]),
]);
export type At = z.infer<typeof at>;

const zoneSchema = z
  .object({
    id,
    name: textKey,
    /** x, y, width, height in cells. */
    rect: z.tuple([int(0, 63), int(0, 47), int(1, 64), int(1, 48)]),
    floor: surface,
    wall: surface,
    /** A lower band of the walls (panelling), 0.9 m high. */
    dado: surface.optional(),
    ceiling: surface,
    /** Metres from floor to ceiling. */
    height: n(2.4, 8),
    floorTint: hex.optional(),
    wallTint: hex.optional(),
    /** The faint colour of the room's own dark (bounce light), not a lamp. */
    light: hex.optional(),
    /** A sound loop for the room (a music name), or none. */
    ambience: name.optional(),
    /** Nothing hunts here (the lodge, a stairwell). */
    safe: z.boolean().optional(),
  })
  .strict();

const floorSchema = z
  .object({
    id,
    /** World height of this floor's ground, in metres. */
    level: n(-40, 40),
    rows: z.array(z.string().max(BUILDING_MAX.width)).min(3).max(BUILDING_MAX.height),
    zones: z.array(zoneSchema).max(40),
  })
  .strict();

export const FIXTURE_KINDS = [
  "bulb",
  "tube",
  "sconce",
  "chandelier",
  "exit-sign",
  "case-light",
  "work-lamp",
  "desk-lamp",
] as const;

const fixtureSchema = z
  .object({
    at,
    /** Height above the floor, metres. */
    h: n(0, 8),
    kind: z.enum(FIXTURE_KINDS),
    color: hex,
    range: n(1, 30),
    /** Lights on the same circuit go on and off together (a blackout, a breaker). */
    circuit: id,
    /** How often it flickers by itself, 0 to 1. */
    flicker: n(0, 1).optional(),
  })
  .strict();

const cameraSchema = z
  .object({
    id,
    name: textKey,
    at,
    h: n(0.5, 8),
    /** Degrees: 0 looks along +y of the map (south), 90 along +x (east). */
    yaw: n(-360, 360),
    pitch: n(-80, 30),
    fov: n(30, 110),
  })
  .strict();

const propSchema = z
  .object({
    model: name,
    at,
    yaw: n(-360, 360).optional(),
    scale: n(0.05, 10).optional(),
    /** Metres above the floor. */
    h: n(-2, 8).optional(),
    /** Width and depth in metres of what stands in the way (none: you walk through it). */
    solid: z.tuple([n(0.05, 8), n(0.05, 8)]).optional(),
    tint: hex.optional(),
  })
  .strict();

const furnitureSchema = z
  .object({
    kind: z.enum(INTERIOR_FURNITURE),
    /** Cell x, cell y (fractions place it within the cell), floor. */
    at,
    /** Degrees: the way the piece faces (a wall piece faces out of its wall). */
    yaw: n(-360, 360).default(0),
    tint: hex.optional(),
  })
  .strict();

const doorNameSchema = z
  .object({
    id,
    at,
    /** The key item a staff door needs. */
    key: id.optional(),
    /** Starts locked (an effect unlocks it). */
    locked: z.boolean().optional(),
    /** Starts open. */
    open: z.boolean().optional(),
  })
  .strict();

export const buildingSchema = z
  .object({
    floors: z.array(floorSchema).min(1).max(BUILDING_MAX.floors),
    stairs: z
      .array(z.object({ a: at, b: at }).strict())
      .max(12)
      .default([]),
    fixtures: z.array(fixtureSchema).max(400).default([]),
    cameras: z.array(cameraSchema).max(16).default([]),
    props: z.array(propSchema).max(2000).default([]),
    furniture: z.array(furnitureSchema).max(1500).default([]),
    doors: z.array(doorNameSchema).max(64).default([]),
    points: z.record(id, at),
    /** The lodge: where the Last Hour is held. */
    lodge: z
      .object({
        /** Where you sit, and which way the desk faces (degrees, 0 = +y). */
        seat: at,
        facing: n(-360, 360),
        /** The doors by role. */
        left: id,
        right: id,
        hatch: id.optional(),
        /** Where a visitor stands while it waits at each door. */
        leftWait: at,
        rightWait: at,
        hatchWait: at.optional(),
      })
      .strict()
      .optional(),
    /** The environment (environments.json) the building is drawn in. */
    environment: id,
  })
  .strict();
export type BuildingData = z.infer<typeof buildingSchema>;

// ---- conditions and effects ------------------------------------------------------------------

export type Cond =
  | { readonly flag: string }
  | { readonly has: string }
  | { readonly done: string }
  | { readonly hour: number }
  | { readonly all: readonly Cond[] }
  | { readonly any: readonly Cond[] }
  | { readonly not: Cond };

export const condSchema: z.ZodType<Cond> = z.lazy(() =>
  z.union([
    z.object({ flag: id }).strict(),
    z.object({ has: id }).strict(),
    z.object({ done: id }).strict(),
    z.object({ hour: int(0, 6) }).strict(),
    z.object({ all: z.array(condSchema).max(12) }).strict(),
    z.object({ any: z.array(condSchema).max(12) }).strict(),
    z.object({ not: condSchema }).strict(),
  ]),
);

export type Effect =
  | { readonly flag: string }
  | { readonly clear: string }
  | { readonly give: string }
  | { readonly take: string }
  | { readonly sub: string; readonly secs?: number | undefined }
  | { readonly read: string }
  | { readonly blackout: number }
  | { readonly flicker: number }
  | { readonly light: readonly [string, boolean] }
  | { readonly door: readonly [string, "open" | "shut" | "lock" | "unlock"] }
  | { readonly wake: string }
  | { readonly sleep: string }
  | { readonly sound: string }
  | { readonly noise: readonly [string, number] }
  | { readonly scare: string }
  | { readonly checkpoint: true }
  | { readonly battery: number }
  | { readonly power: number }
  | { readonly hide: true }
  | { readonly monitor: true };

export const effectSchema: z.ZodType<Effect> = z.union([
  z.object({ flag: id }).strict(),
  z.object({ clear: id }).strict(),
  z.object({ give: id }).strict(),
  z.object({ take: id }).strict(),
  z.object({ sub: textKey, secs: n(0.5, 20).optional() }).strict(),
  z.object({ read: textKey }).strict(),
  z.object({ blackout: n(1, 120) }).strict(),
  z.object({ flicker: n(0.2, 20) }).strict(),
  z.object({ light: z.tuple([id, z.boolean()]) }).strict(),
  z.object({ door: z.tuple([id, z.enum(["open", "shut", "lock", "unlock"])]) }).strict(),
  z.object({ wake: id }).strict(),
  z.object({ sleep: id }).strict(),
  z.object({ sound: name }).strict(),
  z.object({ noise: z.tuple([id, n(1, 40)]) }).strict(),
  z.object({ scare: id }).strict(),
  z.object({ checkpoint: z.literal(true) }).strict(),
  z.object({ battery: n(-1, 1) }).strict(),
  z.object({ power: n(-1, 1) }).strict(),
  z.object({ hide: z.literal(true) }).strict(),
  z.object({ monitor: z.literal(true) }).strict(),
]);

// ---- nights ------------------------------------------------------------------------------

/** The named ideas a night can be built round (the depth report holds a night to its own). */
export const SIGNATURES = ["watch", "quiet", "dark", "hide", "power", "remix", "custom"] as const;

export const INTERACT_KINDS = [
  "pickup",
  "note",
  "recording",
  "card",
  "panel",
  "switch",
  "lever",
  "hide",
  "desk",
  "exit",
] as const;

export const PUZZLE_KINDS = ["keypad", "diagram", "sequence"] as const;

const puzzleSchema = z
  .object({
    id,
    kind: z.enum(PUZZLE_KINDS),
    /** Digits (keypad), breakers (diagram) or parts (sequence). */
    length: int(3, 8),
    /** The text shown on the panel (its title). */
    title: textKey,
    /** For a sequence: the names of the parts, as text keys, in any order (the answer orders them). */
    parts: z.array(textKey).max(8).optional(),
    /** What solving it does. */
    do: z.array(effectSchema).max(8),
  })
  .strict();

const interactSchema = z
  .object({
    id,
    at,
    /** Height of the thing, for where the prompt and the look-assist aim. */
    h: n(0, 4).optional(),
    kind: z.enum(INTERACT_KINDS),
    /** "Read the work order" (after the button name). */
    prompt: textKey,
    if: condSchema.optional(),
    do: z.array(effectSchema).max(12).default([]),
    /** Only once (most things). */
    once: z.boolean().optional(),
    /** Opens this puzzle's panel. */
    puzzle: id.optional(),
    /** Shows the answer of this puzzle as the arguments of its `read` text (a clue). */
    clue: id.optional(),
    /** A model drawn here while the thing is still to be used (a torch on a hook, a note). */
    model: name.optional(),
  })
  .strict();

const wakeSchema = z.union([
  z.object({ start: z.literal(true) }).strict(),
  z.object({ flag: id }).strict(),
  z.object({ hour: int(0, 5) }).strict(),
]);

const nightThreatSchema = z
  .object({
    /** The threat's id in `threats.json`. */
    id,
    at: id,
    wake: wakeSchema,
    /** Zones it patrols (all but safe ones when left out). */
    zones: z.array(id).max(20).optional(),
    /** A small push on speed and senses, 0 to 1. */
    aggro: n(0, 1).optional(),
  })
  .strict();

const eventSchema = z
  .object({
    on: z.union([
      z.object({ start: z.literal(true) }).strict(),
      z.object({ flag: id }).strict(),
      z.object({ hour: int(0, 6) }).strict(),
      z.object({ zone: id }).strict(),
    ]),
    do: z.array(effectSchema).min(1).max(12),
  })
  .strict();

export const SCARE_KINDS = ["sting", "glimpse", "flicker", "bang"] as const;
const scareSchema = z
  .object({
    id,
    kind: z.enum(SCARE_KINDS),
    /** A point (glimpse: where the figure stands; bang: where the sound is). */
    at: id.optional(),
    /** The threat glimpsed. */
    who: id.optional(),
    sound: name.optional(),
  })
  .strict();

const lastHourSchema = z
  .object({
    seconds: n(30, 300),
    /** Visits: at `t` seconds, `who` comes to a door and waits there. */
    plan: z
      .array(
        z
          .object({
            t: n(0, 300),
            who: id,
            door: z.enum(["left", "right", "hatch"]),
            /** Seconds it waits before it comes in (the night's default when left out). */
            wait: n(2, 20).optional(),
          })
          .strict(),
      )
      .max(30),
    /** Default wait. */
    wait: n(2, 20),
    /** Power the Last Hour starts with, 0 to 1. */
    power: n(0.2, 1),
  })
  .strict();

export const nightSchema = z
  .object({
    title: textKey,
    subtitle: textKey,
    /** What the night adds, in one line on its card. */
    adds: textKey,
    challenge: int(1, 5),
    signature: z.enum(SIGNATURES),
    new: z
      .object({
        threat: id.optional(),
        rule: id.optional(),
        room: id.optional(),
        tool: id.optional(),
      })
      .strict(),
    /** Real seconds per hour of the rounds. */
    hourSeconds: n(20, 120),
    /** Hours of rounds (midnight to this hour); the Last Hour follows. */
    rounds: int(1, 6),
    start: z
      .object({
        at: id,
        facing: n(-360, 360),
        items: z.array(id).max(16).default([]),
        flags: z.array(id).max(32).default([]),
        battery: n(0, 1).default(1),
        torch: z.boolean().default(false),
      })
      .strict(),
    tasks: z
      .array(z.object({ id, text: textKey, hint: textKey, done: condSchema.optional() }).strict())
      .min(1)
      .max(12),
    interact: z.array(interactSchema).max(80),
    threats: z.array(nightThreatSchema).max(8),
    events: z.array(eventSchema).max(40).default([]),
    puzzles: z.array(puzzleSchema).max(8).default([]),
    scares: z.array(scareSchema).max(8).default([]),
    lastHour: lastHourSchema.nullable(),
    /** The logbook page shown at dawn. */
    dawn: textKey,
    music: name.nullable().default(null),
  })
  .strict();
export type NightData = z.infer<typeof nightSchema>;
export type InteractData = NightData["interact"][number];
export type PuzzleData = NightData["puzzles"][number];

// ---- threats -------------------------------------------------------------------------------

export const threatSchema = z
  .object({
    name: textKey,
    /** The catalogue card: the exhibit as a museum describes it, which teaches its rule. */
    card: textKey,
    /** The rule, said plainly (the "found you" screen). */
    rule: textKey,
    model: name,
    /** Metres tall (for sight lines and the catch). */
    height: n(0.3, 4),
    speed: z.object({ patrol: n(0.2, 6), chase: n(0.5, 9) }).strict(),
    /** A factor on how far a noise carries to it (0 for none). */
    hear: n(0, 3),
    /** How far it sees you in light and in the dark (metres); 0 for blind. */
    seeLit: n(0, 40),
    seeDark: n(0, 40),
    /** Degrees of its field of view. */
    fov: n(30, 360),
    traits: z
      .object({
        /** Moves only while unseen: not in the torch's beam, not on a camera being watched. */
        statue: z.boolean().optional(),
        /** Sees only a lit torch, from `seeLit` metres, and dives at it. */
        drawnToLight: z.boolean().optional(),
        /** Goes to a lure's noise. */
        lureable: z.boolean().optional(),
        /** Travels through vents. */
        vents: z.boolean().optional(),
        /** Knows roughly where you are every so many seconds unless you are hidden. */
        ping: n(5, 120).optional(),
        /** Opens heavy doors after this many seconds. */
        override: n(1, 20).optional(),
        /** Can't open doors. */
        noDoors: z.boolean().optional(),
      })
      .strict(),
    /** Seconds out of sight before it gives up a chase. */
    lose: n(2, 30),
    /** Metres from you at which it catches you. */
    reach: n(0.4, 2.5),
    /** A loop it makes while awake, and a sound when it spots you. */
    loop: name.optional(),
    alert: name.optional(),
    /** How it looks while it moves slowly and fast (its model's animation roles). */
    walk: z.enum(["walk", "crawl", "fly"]).default("walk"),
  })
  .strict();
export const threatsFileSchema = z.record(id, threatSchema);
export type ThreatData = z.infer<typeof threatSchema>;
export type ThreatsFile = z.infer<typeof threatsFileSchema>;

// ---- story and tuning ----------------------------------------------------------------------

export const storyFileSchema = z
  .object({
    /** Named sequences of panels (the intro, the ending): each panel a text key. */
    sequences: z.record(id, z.array(textKey).min(1).max(12)),
    /** The nights in order (data file stems). */
    nights: z.array(id).min(1).max(10),
    credits: z.array(textKey).max(40),
    /** The title screen's camera: where it stands and what it looks at (cells and metres). */
    title: z.object({ from: at, h: n(0, 20), to: at, th: n(0, 20) }).strict(),
  })
  .strict();
export type StoryFile = z.infer<typeof storyFileSchema>;

export const tuningSchema = z
  .object({
    /** Metres a second. */
    walk: n(0.5, 4),
    sneak: n(0.3, 3),
    run: n(1, 7),
    /** Degrees a second at full turn. */
    turn: n(40, 360),
    /** Seconds of running in a full stamina bar. */
    stamina: n(1, 30),
    /** Torch battery: seconds of light in a full battery. */
    battery: n(30, 2000),
    /** Eye height, metres. */
    eye: n(1, 2),
    /** Noise radius (metres) of each way of moving. */
    noise: z
      .object({ walk: n(0, 20), sneak: n(0, 20), run: n(0, 40), water: n(0, 40), door: n(0, 40) })
      .strict(),
    /** Power the lodge's things draw, a fraction of the bar a second. */
    drain: z
      .object({ base: n(0, 0.05), shutter: n(0, 0.05), hatch: n(0, 0.05), monitor: n(0, 0.05) })
      .strict(),
  })
  .strict();
export type Tuning = z.infer<typeof tuningSchema>;

export const DEFAULT_TUNING: Tuning = {
  walk: 1.7,
  sneak: 0.85,
  run: 3.6,
  turn: 150,
  stamina: 5,
  battery: 420,
  eye: 1.62,
  noise: { walk: 5, sneak: 1.2, run: 14, water: 12, door: 8 },
  drain: { base: 0.0025, shutter: 0.0042, hatch: 0.003, monitor: 0.002 },
};
