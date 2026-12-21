/**
 * A game's design (session 14): what the design task writes before anything is built, and the
 * plan every later step follows. It is designed from the request, with no reference game in
 * view, and it always names an art style (cartoon is one choice, never the default).
 */
import {
  AXES,
  clampToHard,
  declaredOf,
  fits,
  type Levels,
  needsText,
  STRICT,
} from "@forge/game-lib/content";
import { BUILTIN_MUSIC, BUTTONS, FONT_NAMES, GOALS, MOODS, SURFACE_KINDS } from "@forge/game-lib";
import { z } from "zod";
import { PLAN_STYLES } from "../style.ts";
import type { Mode } from "../types.ts";
import { type MadeBefore, madeBeforeProblems } from "./before.ts";

/**
 * The kinds of game the AI can make: the five families, and `custom`, a game of its own on the
 * library's building blocks (session 14b). Kid mode may not pick horror (see `familyAllowed`).
 */
export const DESIGN_FAMILIES = [
  "platformer",
  "shooter",
  "adventure",
  "racing",
  "horror",
  "custom",
] as const;
export type DesignFamily = (typeof DESIGN_FAMILIES)[number];

const shortId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,23}$/, "lower-case letters, digits and dashes, starting with a letter");
/**
 * A short text. The design step is told `max`, but nobody counts letters well: a text a little
 * over is kept (it is only read by the next tasks), and one far over comes back.
 */
const words = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(Math.round(max * 1.6))
    .meta({ maxLength: max });
/**
 * A fact's name. The library passes only lower-case names out of a game, and models like to
 * write rowsCleared, so that becomes rows-cleared here, before any code is written.
 */
const factName = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/)
  .transform((n) => n.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase());
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const designLevelSchema = z
  .object({
    /** A short slug for the level (its file is named from it). */
    id: shortId,
    name: words(30),
    challenge: z.number().int().min(1).max(5),
    /** The one idea the level is built around, from the family's list. */
    signature: z.string().regex(/^[a-z0-9-]{1,24}$/),
    setPiece: words(100),
    /** What is new here, compared with the levels before. */
    twist: words(100),
    /** The family's own notes for this level: its place, boss, track, tool... */
    notes: words(300),
    /** A game of its own: how this level is finished, when it isn't the game's usual goal. */
    goal: z.enum(GOALS).optional(),
  })
  .strict();
export type DesignLevel = z.infer<typeof designLevelSchema>;

const artId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "lower-case letters, digits and dashes");
const sized = z
  .object({
    id: artId,
    what: words(160),
    /** 2D: width and height in tiles; 3D: width, height and depth in metres. */
    w: z.number().min(0.1).max(60),
    h: z.number().min(0.1).max(60),
    d: z.number().min(0.1).max(60).optional(),
  })
  .strict();
const named = z.object({ id: artId, what: words(160) }).strict();

/**
 * The ids sheet (session 14b): every picture, place and sound the game will name. Code writes a
 * plain stand-in for each at once, so the task that writes the rules and the task that draws can
 * work side by side: one uses the ids, the other fills them in.
 */
export const sheetSchema = z
  .object({
    looks: z.array(sized).max(40).default([]),
    themes: z.array(named).max(10).default([]),
    backgrounds: z.array(named).max(10).default([]),
    models: z.array(sized).max(40).default([]),
    environments: z.array(named).max(10).default([]),
    sounds: z.array(named).max(24).default([]),
    songs: z.array(named).max(6).default([]),
  })
  .strict();
export type Sheet = z.infer<typeof sheetSchema>;

/** What a design says about a game of its own (`family: "custom"`). */
export const customDesignSchema = z
  .object({
    dimension: z.enum(["2d", "3d"]),
    /** How it is seen: "flat board filling the screen", "chase camera behind the runner". */
    camera: words(120),
    /** How a level is finished, unless the level says otherwise. */
    goal: z.enum(GOALS),
    controls: z
      .array(z.object({ button: z.enum(BUTTONS), does: words(40) }).strict())
      .min(1)
      .max(11),
    /** The rules, as you would explain them to the programmer. */
    rules: z.array(words(300)).min(3).max(14),
    /** Named mechanics, each with the first level that uses it. */
    mechanics: z
      .array(z.object({ id: artId, what: words(200), from: shortId }).strict())
      .min(2)
      .max(12),
    pilot: z.object({ kind: z.enum(["code", "search"]), how: words(240) }).strict(),
    /** Numbers the code reports, so a check can see the game has what was asked for. */
    facts: z.array(factName).min(1).max(6),
  })
  .strict();
export type CustomDesign = z.infer<typeof customDesignSchema>;

export const designSchema = z
  .object({
    title: words(40),
    premise: words(200),
    /** The plan the player reads: one or two sentences, ending with a question. */
    summary: words(240),
    /** The game's core loop in one sentence, and why the kind of game picked fits it. */
    fit: z.object({ coreLoop: words(240), why: words(240) }).strict(),
    family: z.enum(DESIGN_FAMILIES),
    world: z.object({ setting: words(160), tone: words(60) }).strict(),
    cast: z
      .array(
        z
          .object({
            id: shortId,
            name: words(30),
            role: words(60),
            look: words(160),
          })
          .strict(),
      )
      .max(7),
    style: z
      .object({
        style: z.enum(PLAN_STYLES),
        /** A few words: "WWII period", "16-colour pixel art". */
        note: words(40),
        /** Why this style fits the request (or, when the request said nothing, why it was chosen). */
        why: words(160),
        palette: z.array(colour).min(5).max(8),
        lettering: z.object({ title: z.enum(FONT_NAMES), body: z.enum(FONT_NAMES) }).strict(),
        /** 2D: the drawing style's choices (style.json). */
        look2d: z
          .object({
            outline: z.number().int().min(0).max(4),
            highlight: z.boolean(),
            eye: z.enum(["cartoon", "simple", "none"]),
            fx: z.enum(["cartoon", "period"]),
            pixel: z.number().int().min(2).max(6).optional(),
          })
          .strict()
          .optional(),
        /** 3D: the world's look. */
        look3d: z
          .object({
            mood: z.enum(MOODS),
            surfaces: z.array(z.enum(SURFACE_KINDS)).min(1).max(8),
            wear: z.number().min(0).max(1),
            saturation: z.number().min(0).max(1.5),
          })
          .strict()
          .optional(),
      })
      .strict(),
    levels: z.array(designLevelSchema).min(3).max(8),
    finale: words(160),
    secret: words(160),
    music: z.array(z.enum(BUILTIN_MUSIC as unknown as [string, ...string[]])).max(6),
    content: z
      .object({
        scary: z.number().int().min(0).max(3),
        /** The stronger of the two fighting axes (kept for older readers). */
        violence: z.number().int().min(0).max(3),
        jumpScares: z.number().int().min(0).max(3),
        cartoonViolence: z.number().int().min(0).max(3),
        realisticViolence: z.number().int().min(0).max(3),
        blood: z.number().int().min(0).max(3),
        darkThemes: z.number().int().min(0).max(3),
        language: z.number().int().min(0).max(3),
      })
      .strict()
      .describe(
        "What the game really holds on each axis, 0 to 3, written honestly (a look check reads the pictures and the higher reading wins): scary, jumpScares (sudden frights), cartoonViolence, realisticViolence, blood (kid mode never allows any), darkThemes, language; violence is the larger of the two fighting axes. Over-declaring is safe, under-declaring is refused",
      ),
    /** What the request implies the game has, in the family's fact names, for the facts check. */
    expect: z
      .array(
        z
          .object({
            fact: factName,
            op: z.enum([">=", "=="]),
            value: z.number().int().min(0).max(999),
          })
          .strict(),
      )
      .max(8),
    /** Needed when `family` is `custom`, and only then. */
    custom: customDesignSchema.optional(),
    /** The ids the game will use (always for `custom`; for a family, its places at least). */
    sheet: sheetSchema.optional(),
  })
  .strict();
export type Design = z.infer<typeof designSchema>;

/** The design's shape as JSON Schema, for the design step's instructions. */
export const designJsonSchema = (): unknown => {
  const { $schema: _schema, ...rest } = z.toJSONSchema(designSchema, { io: "input" });
  void _schema;
  return rest;
};

/** Two-dimensional families and three-dimensional ones (a game of its own says which it is). */
const DIMENSION: Readonly<Record<Exclude<DesignFamily, "custom">, "2d" | "3d">> = {
  platformer: "2d",
  shooter: "2d",
  adventure: "2d",
  racing: "3d",
  horror: "3d",
};

export const dimensionOf = (design: Design): "2d" | "3d" =>
  design.family === "custom" ? (design.custom?.dimension ?? "2d") : DIMENSION[design.family];

/**
 * Families a mode may make. In kid mode horror needs a child who has been given scary 2 or more
 * (session 18); the horror family always writes the game's gentle setting, which kid mode plays.
 */
export function familyAllowed(
  family: DesignFamily,
  mode: Mode,
  available: readonly string[],
  levels: Levels = STRICT,
) {
  if (!available.includes(family)) return false;
  return !(mode === "kid" && family === "horror" && levels.scary < 2);
}

/** The levels a design declares, read as the shell reads a manifest. */
export const declaredBy = (design: Design): Levels => declaredOf(design.content);

/**
 * Rules a schema can't say: returns plain problems for the model to fix (empty when fine).
 * `signatures` is the family's list; `levelRange` is the profile's.
 */
export function designProblems(
  design: Design,
  options: {
    readonly mode: Mode;
    readonly families: readonly string[];
    readonly signatures: readonly string[];
    readonly levelRange: readonly [number, number];
    /** Kid mode: the child's levels; a design may not go past them (default: Strict). */
    readonly levels?: Levels;
    /** Games already made here: a design that repeats one is sent back (session 16). */
    readonly madeBefore?: readonly MadeBefore[];
  },
): string[] {
  const out: string[] = [];
  const custom = design.family === "custom";
  if (!familyAllowed(design.family, options.mode, options.families, options.levels))
    out.push(
      options.mode === "kid" && design.family === "horror"
        ? "horror games can't be made for this child; pick another kind of game"
        : `the family "${design.family}" can't be made yet; pick one of ${options.families.join(", ")}`,
    );
  const [min, max] = options.levelRange;
  if (design.levels.length < min || design.levels.length > max)
    out.push(`make ${min} to ${max} levels (this design has ${design.levels.length})`);
  const ids = new Set<string>();
  design.levels.forEach((level, i) => {
    if (ids.has(level.id)) out.push(`two levels have the id "${level.id}"`);
    ids.add(level.id);
    if (!custom && !options.signatures.includes(level.signature))
      out.push(
        `level "${level.id}": signature "${level.signature}" is not one of ${options.signatures.join(", ")}`,
      );
    const prev = design.levels[i - 1];
    if (!custom && prev && prev.signature === level.signature && level.signature !== "boss")
      out.push(`levels "${prev.id}" and "${level.id}" share a signature in a row`);
  });
  const first = design.levels[0]?.challenge ?? 1;
  const last = design.levels.at(-1)?.challenge ?? 1;
  if (last < first) out.push("the challenge should rise across the game, not fall");
  const castIds = new Set<string>();
  for (const c of design.cast) {
    if (castIds.has(c.id)) out.push(`two cast members have the id "${c.id}"`);
    castIds.add(c.id);
  }
  if (!custom && design.cast.length === 0) out.push("give the game a cast (at least its hero)");
  if (!custom && design.music.length === 0) out.push("pick at least one built-in song for music");
  out.push(...customProblems(design, ids));
  if (options.madeBefore?.length) out.push(...madeBeforeProblems(design, options.madeBefore));
  const is3d = dimensionOf(design) === "3d";
  if (is3d && !design.style.look3d) out.push("a 3D game needs style.look3d (mood, surfaces, wear)");
  if (!is3d && !design.style.look2d)
    out.push("a 2D game needs style.look2d (outline, highlight, eye, fx)");
  if (design.style.style === "pixel" && !is3d && !design.style.look2d?.pixel)
    out.push("a pixel-art 2D game needs style.look2d.pixel (2 to 6)");
  if (options.mode === "kid") {
    const declared = declaredBy(design);
    const fit = fits(options.levels ?? STRICT, declared);
    if (!fit.ok)
      out.push(
        `kid mode: this child's settings don't allow content.${fit.blocked.join(", content.")} as high as ${needsText(fit.blocked, declared)}; the child's limits are ${AXES.map((a) => `${a} ${clampToHard(options.levels ?? STRICT)[a]}`).join(", ")}. Lower them and change the game to match`,
      );
  }
  return out;
}

/** What a game of its own must say before anyone can build it (and a family game must not). */
function customProblems(design: Design, levelIds: ReadonlySet<string>): string[] {
  const c = design.custom;
  if (design.family !== "custom") {
    const sheet = design.sheet;
    const places =
      dimensionOf(design) === "2d"
        ? (sheet?.themes.length ?? 0) > 0 && (sheet?.backgrounds.length ?? 0) > 0
        : (sheet?.environments.length ?? 0) > 0;
    const out = places
      ? []
      : [
          dimensionOf(design) === "2d"
            ? 'give the "sheet" a theme and a background for each place in the game'
            : 'give the "sheet" an environment for each place in the game',
        ];
    return c
      ? [...out, '"custom" is only for a game of its own (family custom); leave it out']
      : out;
  }
  if (!c)
    return [
      'a game of its own needs "custom": dimension, camera, goal, controls, rules, mechanics, pilot and facts',
    ];
  const out: string[] = [];
  const buttons = c.controls.map((b) => b.button);
  if (new Set(buttons).size !== buttons.length) out.push("custom.controls names a button twice");
  if (buttons.includes("start"))
    out.push("custom.controls: Start always pauses; give that to another button");
  for (const m of c.mechanics)
    if (!levelIds.has(m.from))
      out.push(`mechanic "${m.id}" starts in "${m.from}", which is not a level id`);
  const first = design.levels[0]?.id;
  if (!c.mechanics.some((m) => m.from === first))
    out.push(`no mechanic starts in the first level ("${String(first)}")`);
  const s = design.sheet;
  if (!s)
    return [
      ...out,
      'a game of its own needs "sheet": the ids of every look or model, place, sound and song it will use',
    ];
  if (c.dimension === "2d") {
    if (!s.looks.length) out.push("sheet.looks is empty: name everything the game draws");
    if (!s.backgrounds.length && !s.themes.length)
      out.push("the sheet needs a background or a tile theme");
  } else {
    if (!s.models.length) out.push("sheet.models is empty: name everything the game draws");
    if (!s.environments.length) out.push("a 3D game's sheet needs an environment");
    for (const m of s.models)
      if (m.d === undefined) out.push(`sheet.models "${m.id}" needs d (its depth in metres)`);
  }
  for (const [kind, list] of Object.entries(s)) {
    const seen = new Set<string>();
    for (const e of list as readonly { id: string }[]) {
      if (seen.has(e.id)) out.push(`sheet.${kind} has "${e.id}" twice`);
      seen.add(e.id);
    }
  }
  return out;
}

/** Every word in a design a person may read, for the safety filter. */
export function designText(design: Design): string[] {
  return [
    design.title,
    design.premise,
    design.summary,
    design.world.setting,
    design.world.tone,
    ...design.cast.flatMap((c) => [c.name, c.role, c.look]),
    design.style.note,
    design.style.why,
    ...design.levels.flatMap((l) => [l.name, l.setPiece, l.twist, l.notes]),
    design.finale,
    design.secret,
    design.fit.coreLoop,
    design.fit.why,
    ...(design.custom
      ? [
          design.custom.camera,
          ...design.custom.controls.map((c) => c.does),
          ...design.custom.rules,
          ...design.custom.mechanics.map((m) => m.what),
        ]
      : []),
    ...(design.sheet
      ? Object.values(design.sheet).flatMap((l) => l.map((e: { what: string }) => e.what))
      : []),
  ];
}
