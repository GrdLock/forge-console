/**
 * The data an adventure game is made of, and the schemas that check it. A game's files name
 * these schemas in its manifest (`adventure.world`, `adventure.area`, ...).
 */
import { z } from "zod";
import { layoutSchema } from "../platformer/layout.ts";

export { levelRows as areaRows } from "../platformer/layout.ts";

const textKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const n = (lo: number, hi: number) => z.number().min(lo).max(hi);
const int = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const pos = z.tuple([int(0, 399), int(0, 399)]);

// ---- the condition and effect language ---------------------------------------------------

export type Cond =
  | { has: string }
  | { flag: string }
  | { count: [string, number] }
  | { berries: number }
  | { quest: [string, "open" | "done"] }
  | { boss: string }
  | { visited: string }
  | { petals: number }
  | { corners: number }
  | { all: Cond[] }
  | { any: Cond[] }
  | { not: Cond };

export const condSchema: z.ZodType<Cond> = z.lazy(() =>
  z.union([
    z.object({ has: id }).strict(),
    z.object({ flag: id }).strict(),
    z.object({ count: z.tuple([id, int(0, 9999)]) }).strict(),
    z.object({ berries: int(0, 9999) }).strict(),
    z.object({ quest: z.tuple([id, z.enum(["open", "done"])]) }).strict(),
    z.object({ boss: id }).strict(),
    z.object({ visited: id }).strict(),
    z.object({ petals: int(0, 99) }).strict(),
    z.object({ corners: int(0, 99) }).strict(),
    z.object({ all: z.array(condSchema).max(12) }).strict(),
    z.object({ any: z.array(condSchema).max(12) }).strict(),
    z.object({ not: condSchema }).strict(),
  ]),
);

export type Effect =
  | { give: string }
  | { take: string }
  | { berries: number }
  | { set: string }
  | { clear: string }
  | { add: [string, number] }
  | { quest: string }
  | { heal: true }
  | { shop: string }
  | { story: string }
  | { open: string }
  | { goto: [string, string] }
  | { petal: true }
  | { corner: true };

export const effectSchema: z.ZodType<Effect> = z.union([
  z.object({ give: id }).strict(),
  z.object({ take: id }).strict(),
  z.object({ berries: int(-9999, 9999) }).strict(),
  z.object({ set: id }).strict(),
  z.object({ clear: id }).strict(),
  z.object({ add: z.tuple([id, int(-999, 999)]) }).strict(),
  z.object({ quest: id }).strict(),
  z.object({ heal: z.literal(true) }).strict(),
  z.object({ shop: id }).strict(),
  z.object({ story: id }).strict(),
  z.object({ open: id }).strict(),
  z.object({ goto: z.tuple([id, id]) }).strict(),
  z.object({ petal: z.literal(true) }).strict(),
  z.object({ corner: z.literal(true) }).strict(),
]);

// ---- tuning --------------------------------------------------------------------------------

export const tuningSchema = z
  .object({
    walkSpeed: n(1, 12),
    rollSpeed: n(2, 20),
    rollSeconds: n(0.1, 1),
    rollCooldown: n(0, 2),
    swingSeconds: n(0.1, 0.6),
    swingReach: n(0.5, 2.5),
    hearts: int(1, 12),
    maxHearts: int(1, 24),
    invulnSeconds: n(0.2, 3),
    enemySpeed: n(0.3, 3),
    zoom: n(1, 2.4),
    helperHearts: int(0, 12),
    helperEnemySlow: n(0.3, 1),
    typeSpeed: n(0.2, 6),
    hintSeconds: n(10, 300),
  })
  .partial()
  .strict();
export type Tuning = z.infer<typeof tuningSchema>;
export const DEFAULT_TUNING = {
  walkSpeed: 5.2,
  rollSpeed: 11,
  rollSeconds: 0.32,
  rollCooldown: 0.25,
  swingSeconds: 0.22,
  swingReach: 1.5,
  /** Whole hearts at the start (each is two halves). */
  hearts: 3,
  maxHearts: 12,
  invulnSeconds: 1.1,
  enemySpeed: 1,
  zoom: 1.6,
  helperHearts: 6,
  helperEnemySlow: 0.75,
  typeSpeed: 1.5,
  hintSeconds: 60,
} as const;
export type FullTuning = { -readonly [K in keyof typeof DEFAULT_TUNING]: number };

// ---- items, enemies, npcs ------------------------------------------------------------------

export const TOOL_KINDS = ["dash", "grow", "pop", "line", "gust", "sling", "light"] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

export const itemsFileSchema = z.record(
  id,
  z
    .object({
      name: textKey,
      desc: textKey,
      /** The look drawn in menus and when held up. */
      look: id,
      /** A tool the hero can use with X, or a keepsake. */
      kind: z.enum([...TOOL_KINDS, "keepsake", "bigkey"]),
      /** Tool range in tiles (line, sling). */
      range: n(1, 12).optional(),
    })
    .strict(),
);
export type ItemsFile = z.infer<typeof itemsFileSchema>;

export const BRAINS = [
  "wander",
  "chase",
  "charge",
  "shooter",
  "guard",
  "hopper",
  "flyer",
  "burrow",
] as const;
export type Brain = (typeof BRAINS)[number];

export const enemiesFileSchema = z.record(
  id,
  z
    .object({
      look: id,
      hearts: int(1, 8),
      speed: n(0.3, 8),
      brain: z.enum(BRAINS),
      sight: n(1, 14).optional(),
      /** Tools that hurt or stun it (the stick always hurts, except a guard from the front). */
      weak: z.array(z.enum(TOOL_KINDS)).max(4).optional(),
      /** Half hearts of damage on touch. */
      damage: int(1, 4).optional(),
      /** Berries it may drop: [min, max]. */
      drops: z.tuple([int(0, 9), int(0, 9)]).optional(),
    })
    .strict(),
);
export type EnemiesFile = z.infer<typeof enemiesFileSchema>;

export const npcsFileSchema = z.record(
  id,
  z
    .object({
      look: id,
      portrait: id.optional(),
      name: textKey,
      /** The first entry whose condition holds starts that conversation. */
      talk: z
        .array(z.object({ if: condSchema.optional(), start: id }).strict())
        .min(1)
        .max(12),
    })
    .strict(),
);
export type NpcsFile = z.infer<typeof npcsFileSchema>;

// ---- dialogue, quests, shop, story ---------------------------------------------------------

const choiceSchema = z
  .object({
    text: textKey,
    go: id.optional(),
    if: condSchema.optional(),
    do: z.array(effectSchema).max(8).optional(),
    /** The bot picks the first choice marked yes (else the first). */
    yes: z.boolean().optional(),
  })
  .strict();
const nodeSchema = z
  .object({
    /** Who speaks: an npc id, or `hero`. Their name and portrait come from the npc. */
    speaker: id.optional(),
    say: textKey,
    next: id.optional(),
    choices: z.array(choiceSchema).min(1).max(4).optional(),
    do: z.array(effectSchema).max(8).optional(),
  })
  .strict();
export const dialogueFileSchema = z.record(
  id,
  z.object({ start: id, nodes: z.record(id, nodeSchema) }).strict(),
);
export type DialogueFile = z.infer<typeof dialogueFileSchema>;
export type DialogueNode = z.infer<typeof nodeSchema>;

export const questsFileSchema = z.record(
  id,
  z
    .object({
      title: textKey,
      steps: z
        .array(z.object({ text: textKey, done: condSchema }).strict())
        .min(1)
        .max(8),
      reward: z.array(effectSchema).max(8).optional(),
    })
    .strict(),
);
export type QuestsFile = z.infer<typeof questsFileSchema>;

export const shopFileSchema = z.record(
  id,
  z
    .object({
      keeper: id,
      name: textKey,
      items: z
        .array(
          z
            .object({
              id,
              kind: z.enum(["scarf", "hat", "petal", "ink"]),
              look: id.optional(),
              color: z
                .string()
                .regex(/^#[0-9a-fA-F]{6}$/)
                .optional(),
              price: int(0, 9999),
              name: textKey,
              needs: condSchema.optional(),
            })
            .strict(),
        )
        .max(20),
    })
    .strict(),
);
export type ShopFile = z.infer<typeof shopFileSchema>;

export const adventureStorySchema = z
  .object({
    sequences: z.record(
      id,
      z
        .array(
          z
            .object({
              look: id,
              text: textKey,
              background: id.optional(),
              /** The area drawn behind the panel (the start area when not given), and which room. */
              area: id.optional(),
              room: int(0, 59).optional(),
            })
            .strict(),
        )
        .max(12),
    ),
  })
  .strict();
export type AdventureStory = z.infer<typeof adventureStorySchema>;

// ---- the world and its areas ---------------------------------------------------------------

export const worldSchema = z
  .object({
    /** Where a new game starts. */
    start: z.object({ area: id, entry: id }).strict(),
    /** What the hero carries from the first step (the roll, say). */
    items: z.array(id).max(8).optional(),
    /** The chapters in play order, by area id; the last is the finale, `bonus` an optional extra. */
    chapters: z.array(id).min(1).max(24),
    bonus: id.optional(),
    /** Total lost map corners in the game (the bonus opens at all of them). */
    corners: int(0, 99).optional(),
    /** Shown on the map screen and the title as the goal when nothing else is said. */
    goal: textKey.optional(),
  })
  .strict();
export type World = z.infer<typeof worldSchema>;

const dir = z.enum(["n", "e", "s", "w"]);
export type Dir = z.infer<typeof dir>;
const ids = z.array(id).max(8);

const partBase = { id: id.optional(), x: int(0, 399), y: int(0, 399), when: condSchema.optional() };
export const partSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("chest"),
      ...partBase,
      give: z.array(effectSchema).min(1).max(4),
      big: z.boolean().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("key"), ...partBase }).strict(),
  /** Made by the parser for every cracked wall and clod, so a broken one can be saved. */
  z.object({ kind: z.literal("crack"), ...partBase }).strict(),
  z
    .object({
      kind: z.literal("item"),
      ...partBase,
      give: z.array(effectSchema).min(1).max(4),
      look: id.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("petal"), ...partBase }).strict(),
  z.object({ kind: z.literal("corner"), ...partBase }).strict(),
  z.object({ kind: z.literal("berries"), ...partBase, n: int(1, 50) }).strict(),
  z
    .object({
      kind: z.literal("gate"),
      ...partBase,
      w: int(1, 40),
      h: int(1, 40),
      style: z.enum(["door", "lock", "biglock", "shutter"]),
      /** What the gate takes: a lock needs a small key (consumed) or an item id. */
      needs: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("plate"),
      ...partBase,
      opens: ids,
      /** Only a block presses it (the hero walks over it). */
      heavy: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("switch"),
      ...partBase,
      opens: ids,
      /** Open only this long (a race); `race` is the place to reach in that time. */
      seconds: n(2, 60).optional(),
      race: pos.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("crystal"), ...partBase }).strict(),
  z
    .object({
      kind: z.literal("sequence"),
      ...partBase,
      bells: z.array(pos).min(2).max(6),
      order: z.array(int(0, 5)).min(2).max(8),
      opens: ids,
    })
    .strict(),
  z.object({ kind: z.literal("pinwheel"), ...partBase, opens: ids }).strict(),
  z
    .object({
      kind: z.literal("sprout"),
      ...partBase,
      dir,
      len: int(1, 12),
      shape: z.enum(["bridge", "ladder"]).optional(),
      /** A boss-arena sprout: watering it tickles the boss. */
      boss: z.boolean().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("post"), ...partBase }).strict(),
  z.object({ kind: z.literal("torch"), ...partBase, r: n(1, 12).optional() }).strict(),
  z.object({ kind: z.literal("block"), ...partBase }).strict(),
  z.object({ kind: z.literal("waystone"), ...partBase }).strict(),
  z.object({ kind: z.literal("sign"), ...partBase, dialogue: id }).strict(),
  z.object({ kind: z.literal("npc"), ...partBase, npc: id }).strict(),
  z.object({ kind: z.literal("enemy"), ...partBase, enemy: id }).strict(),
  z
    .object({
      kind: z.literal("scrap"),
      ...partBase,
      /** Where the scrap flutters to, in order, as the hero comes near. */
      path: z.array(pos).min(1).max(8),
      look: id.optional(),
      opens: ids.optional(),
      give: z.array(effectSchema).max(4).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("roller"),
      ...partBase,
      /** The far end of its lane; it rolls from x,y to here and starts again. */
      to: pos,
      period: n(2, 20),
      phase: n(0, 20).optional(),
      look: id.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("challenge"),
      ...partBase,
      /** The room's rectangle (tiles); its gates close and its enemies come when the hero steps inside. */
      w: int(2, 40),
      h: int(2, 40),
      enemies: z
        .array(z.object({ enemy: id, x: int(0, 399), y: int(0, 399) }).strict())
        .min(1)
        .max(12),
      opens: ids,
      give: z.array(effectSchema).max(4).optional(),
    })
    .strict(),
]);
export type Part = z.infer<typeof partSchema>;

const legendEntry = z.union([
  z.object({ npc: id }).strict(),
  z.object({ enemy: id }).strict(),
  z.object({ part: partSchema }).strict(),
]);

export const areaSchema = z
  .object({
    title: textKey,
    kind: z.enum(["overworld", "dungeon", "interior"]),
    theme: id,
    background: id,
    music: id.nullable().optional(),
    dark: z.boolean().optional(),
    /** The tile under legend characters and under parts (`.` grass, `_` stone, `'` wood...). */
    floor: z.enum(["grass", "path", "sand", "stone", "wood", "snow"]).optional(),
    /** Default room size in tiles. */
    room: z.tuple([int(8, 40), int(6, 24)]).optional(),
    rooms: z
      .array(
        z
          .object({
            x: int(0, 399),
            y: int(0, 399),
            w: int(4, 80),
            h: int(4, 40),
            name: id.optional(),
          })
          .strict(),
      )
      .max(60)
      .optional(),
    rows: z
      .array(z.string().regex(/^[ -~]{1,400}$/))
      .max(120)
      .optional(),
    layout: layoutSchema.optional(),
    legend: z.record(z.string().length(1), legendEntry).optional(),
    parts: z.array(partSchema).max(400).optional(),
    entries: z.record(id, z.tuple([int(0, 399), int(0, 399), dir])),
    exits: z
      .array(
        z
          .object({
            x: int(0, 399),
            y: int(0, 399),
            w: int(1, 60),
            h: int(1, 60),
            to: z.tuple([id, id]),
            when: condSchema.optional(),
          })
          .strict(),
      )
      .max(30)
      .optional(),
    tide: z
      .object({ low: n(2, 60), high: n(2, 60), startLow: z.boolean().optional() })
      .strict()
      .optional(),
    chapter: z
      .object({
        id,
        order: int(1, 30),
        challenge: int(1, 5),
        signature: id,
        /** Where this chapter starts when played alone (the bot), and what the player has by then. */
        start: z
          .object({
            area: id,
            entry: id,
            items: z.array(id).max(12).optional(),
            flags: z.array(id).max(24).optional(),
            hearts: int(3, 24).optional(),
            keys: int(0, 9).optional(),
          })
          .strict(),
        goal: condSchema,
        /** Extra things the player has done on the way here (opened parts, bosses beaten, visited areas). */
        done: z
          .object({
            bosses: ids.optional(),
            visited: z.array(id).max(24).optional(),
            opened: z.array(z.string().max(60)).max(60).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    boss: z
      .object({
        id,
        kind: z.enum(["bud", "shell", "deep", "vane", "storm"]),
        look: id,
        name: textKey,
        x: n(0, 399),
        y: n(0, 399),
        /** The arena rectangle (tiles): the boss never leaves it, and its door shuts behind the hero. */
        arena: z.tuple([int(0, 399), int(0, 399), int(3, 60), int(3, 40)]),
        /** A shutter gate (its part id) that shuts when the fight starts and opens when it is won. */
        door: id.optional(),
        hearts: int(1, 12),
        /** The tool each phase needs; a phase ends after `hearts / phases` hits. */
        phases: z
          .array(z.object({ need: z.enum(TOOL_KINDS) }).strict())
          .min(1)
          .max(6),
        reward: z.array(effectSchema).max(6).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (!!a.rows === !!a.layout)
      ctx.addIssue({ code: "custom", message: "give either rows or layout", path: ["rows"] });
  });
export type AreaData = z.infer<typeof areaSchema>;
export type LegendEntry = z.infer<typeof legendEntry>;
