/**
 * Content levels for kid mode (session 18): what a child's profile allows and what a game
 * declares, on seven axes from 0 (none) to 3 (strong). Pure and browser-safe, with no imports,
 * so the launcher, the shell and the root helper all use this one file.
 *
 * The safe reading wins everywhere: missing or damaged data is level 3 (adult only), a child's
 * levels are never above `HARD_MAX`, and level 3 never fits anyone in kid mode.
 */

export const AXES = [
  "scary",
  "jumpScares",
  "cartoonViolence",
  "realisticViolence",
  "blood",
  "darkThemes",
  "language",
] as const;
export type Axis = (typeof AXES)[number];
export type Levels = Readonly<Record<Axis, number>>;

/** What no setting can raise in kid mode. Blood is never allowed; level 3 never is. */
export const HARD_MAX: Levels = {
  scary: 2,
  jumpScares: 2,
  cartoonViolence: 2,
  realisticViolence: 1,
  blood: 0,
  darkThemes: 2,
  language: 1,
};

/** The default, and exactly kid mode as it was before levels: nothing new is allowed. */
export const STRICT: Levels = {
  scary: 1,
  jumpScares: 0,
  cartoonViolence: 1,
  realisticViolence: 0,
  blood: 0,
  darkThemes: 0,
  language: 0,
};

/** Level 3 on every axis: what damaged or missing data counts as. Adult only. */
export const STRONGEST: Levels = {
  scary: 3,
  jumpScares: 3,
  cartoonViolence: 3,
  realisticViolence: 3,
  blood: 3,
  darkThemes: 3,
  language: 3,
};

export const PRESET_IDS = ["strict", "age7", "age10", "age13"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface Preset {
  readonly id: PresetId;
  readonly label: string;
  /** A short age band for the AI's prompts. Never a name or a birthday. */
  readonly band: string;
  readonly levels: Levels;
}

export const PRESETS: readonly Preset[] = [
  { id: "strict", label: "Strict (4 to 6)", band: "about 4 to 6", levels: STRICT },
  {
    id: "age7",
    label: "7 to 9",
    band: "about 7 to 9",
    levels: {
      scary: 1,
      jumpScares: 0,
      cartoonViolence: 2,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 1,
      language: 0,
    },
  },
  {
    id: "age10",
    label: "10 to 12",
    band: "about 10 to 12",
    levels: {
      scary: 2,
      jumpScares: 1,
      cartoonViolence: 2,
      realisticViolence: 1,
      blood: 0,
      darkThemes: 2,
      language: 1,
    },
  },
  {
    id: "age13",
    label: "13 and over",
    band: "13 or older",
    levels: {
      scary: 2,
      jumpScares: 2,
      cartoonViolence: 2,
      realisticViolence: 1,
      blood: 0,
      darkThemes: 2,
      language: 1,
    },
  },
];

export const isPresetId = (v: unknown): v is PresetId =>
  (PRESET_IDS as readonly unknown[]).includes(v);
export const presetOf = (id: unknown): Preset =>
  PRESETS.find((p) => p.id === id) ?? (PRESETS[0] as Preset);

export const AXIS_NAMES: Readonly<Record<Axis, string>> = {
  scary: "Scary",
  jumpScares: "Sudden frights",
  cartoonViolence: "Cartoon fighting",
  realisticViolence: "Realistic fighting",
  blood: "Blood",
  darkThemes: "Dark themes",
  language: "Language",
};

/** Plain words for each level of each axis (used by the adult screens and the AI's prompts). */
export const LEVEL_WORDS: Readonly<Record<Axis, readonly [string, string, string, string]>> = {
  scary: ["not scary at all", "a little spooky", "properly scary", "terrifying"],
  jumpScares: [
    "no sudden frights",
    "one or two small surprises",
    "some sudden frights",
    "many jump scares",
  ],
  cartoonViolence: ["no fighting", "bonks and bumps", "cartoon battles", "heavy cartoon violence"],
  realisticViolence: [
    "none",
    "threat only, nobody shown hurt",
    "no one shown hurt",
    "realistic violence",
  ],
  blood: ["none", "none", "none", "blood"],
  darkThemes: ["bright and cheerful", "a little gloomy", "night, loss and danger", "grim themes"],
  language: ["clean words only", "a few mild words", "mild swearing", "strong language"],
};

const isLevel = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3;

/** A child's levels from stored data: anything wrong is Strict, and nothing is above HARD_MAX. */
export function sanitizeLevels(raw: unknown): Levels {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return STRICT;
  const r = raw as Record<string, unknown>;
  const out = {} as Record<Axis, number>;
  for (const a of AXES) {
    const v = r[a];
    out[a] = isLevel(v) ? Math.min(v, HARD_MAX[a]) : STRICT[a];
  }
  return out;
}

/** Levels exactly as given for saving, or undefined when any is wrong or above the hard maximum. */
export function checkLevels(raw: unknown): Levels | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out = {} as Record<Axis, number>;
  for (const a of AXES) {
    const v = r[a];
    if (!isLevel(v) || v > HARD_MAX[a]) return undefined;
    out[a] = v;
  }
  return out;
}

export const clampToHard = (l: Levels): Levels => sanitizeLevels(l);

const get = (r: Record<string, unknown>, k: string): number | undefined | "bad" =>
  r[k] === undefined ? undefined : isLevel(r[k]) ? (r[k] as number) : "bad";

export interface DeclaredOptions {
  /**
   * A game made in kid mode before levels existed: it was made under the strict rules, so a
   * field it never had reads as Strict's level. Provenance is the store's, never the bundle's.
   */
  readonly legacyKid?: boolean;
}

/**
 * What a game declares, read safely. Missing or damaged is 3. A missing new field is 3 where
 * the old fields don't cover it (`violence` covers both fighting axes).
 */
export function declaredOf(raw: unknown, options: DeclaredOptions = {}): Levels {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return STRONGEST;
  const r = raw as Record<string, unknown>;
  const out = {} as Record<Axis, number>;
  const old = get(r, "violence");
  for (const a of AXES) {
    let v = get(r, a);
    if (v === undefined && (a === "cartoonViolence" || a === "realisticViolence")) v = old;
    if (v === undefined) v = options.legacyKid ? STRICT[a] : 3;
    out[a] = v === "bad" ? 3 : v;
  }
  // The old field is damaged: neither fighting axis can be trusted.
  if (old === "bad") {
    out.cartoonViolence = 3;
    out.realisticViolence = 3;
  }
  return out;
}

/** Whether a manifest's content declares every axis (what a newly made game must do). */
export function declaresAll(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return AXES.every((a) => isLevel(r[a]));
}

/** The gentle setting's levels, if the game has a well-formed one. */
export function gentleOf(raw: unknown): { scary: number; jumpScares: number } | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const g = (raw as Record<string, unknown>).gentle;
  if (typeof g !== "object" || g === null) return undefined;
  const { scary, jumpScares } = g as Record<string, unknown>;
  return isLevel(scary) && isLevel(jumpScares) ? { scary, jumpScares } : undefined;
}

/** A game has a gentle setting: kid mode always plays it. (A damaged one counts as none.) */
export const hasGentle = (raw: unknown): boolean => gentleOf(raw) !== undefined;

/** The levels a child meets: the gentle setting's scariness and frights when kid mode plays it. */
export function effective(raw: unknown, options: DeclaredOptions = {}): Levels {
  const d = declaredOf(raw, options);
  const g = gentleOf(raw);
  if (!g) return d;
  return {
    ...d,
    scary: Math.min(d.scary, g.scary),
    jumpScares: Math.min(d.jumpScares, g.jumpScares),
  };
}

export interface Fit {
  readonly ok: boolean;
  /** The axes where the game goes past the child. */
  readonly blocked: readonly Axis[];
}

/** Whether a game's levels fit a child's. The child's levels are held to the hard maximum first. */
export function fits(child: Levels, declared: Levels): Fit {
  const cap = clampToHard(child);
  const blocked = AXES.filter((a) => declared[a] > cap[a] || declared[a] > HARD_MAX[a]);
  return { ok: blocked.length === 0, blocked };
}

/** `fits` on a manifest's raw `content`, as kid mode plays it. */
export const fitsContent = (child: Levels, raw: unknown, options: DeclaredOptions = {}): Fit =>
  fits(child, effective(raw, options));

/** Words for an adult: "scary 2". */
export const needsText = (blocked: readonly Axis[], declared: Levels): string =>
  blocked.map((a) => `${AXIS_NAMES[a].toLowerCase()} ${Math.min(declared[a], 3)}`).join(", ");

/** The componentwise lower of two sets of levels. */
export const lowest = (a: Levels, b: Levels): Levels => {
  const out = {} as Record<Axis, number>;
  for (const x of AXES) out[x] = Math.min(a[x], b[x]);
  return out;
};

/**
 * The levels of a stored adult game (the guard's raw text for `games/<id>`), as kid mode would
 * play it, or undefined when it can't be read. A package reads its manifest's `content`
 * strictly; a recipe has no declaration, and the game kit has no part that can show blood,
 * gore or a scare, so it reads as Strict's own levels (and fits only a child who has them).
 */
export function storedLevels(text: string | undefined): Levels | undefined {
  if (text === undefined) return undefined;
  try {
    const stored = JSON.parse(text) as { head?: unknown; versions?: unknown };
    const versions = stored.versions;
    if (!Array.isArray(versions) || typeof stored.head !== "number") return undefined;
    const v = versions[stored.head] as { kind?: unknown; bundle?: unknown } | undefined;
    if (typeof v !== "object" || v === null) return undefined;
    if (v.kind !== "package") return STRICT;
    const manifest = (v.bundle as { manifest?: unknown } | undefined)?.manifest;
    const content =
      typeof manifest === "object" && manifest !== null
        ? (manifest as { content?: unknown }).content
        : undefined;
    return effective(content);
  } catch {
    return undefined;
  }
}
