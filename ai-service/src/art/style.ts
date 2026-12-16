/**
 * A game's style sheet (session 15): its design style turned into settings every picture is made
 * with, so a game's things look as if one hand made them. Code only, from the design.
 */
import {
  contrast,
  lightness,
  mix,
  rgb,
  saturate,
  seedOf,
  toHsl,
  tone,
  type Light,
  type Medium,
} from "@forge/art-kit";
import type { Design } from "../make/design.ts";
import type { StyleSettings } from "./core.ts";

/** What each palette colour is for. */
export interface Roles {
  readonly dark: string;
  readonly light: string;
  readonly accent: string;
  readonly danger: string;
  readonly line: string;
}

export interface StyleSheet {
  readonly medium: Medium;
  readonly roles: Roles;
  readonly palette: readonly string[];
  readonly light: Light;
  /** Line width at 40 pixels a tile. */
  readonly line: number;
  readonly paper: string;
  /** Pixel art: world pixels for one drawn pixel. */
  readonly pixel?: number;
  /** The scene is dark: lamps matter, and backdrops never go black. */
  readonly night: boolean;
  readonly seed: number;
}

/** The medium a named style is made in, unless the note names one. */
const BY_STYLE: Readonly<Record<string, Medium>> = {
  cartoon: "cel",
  realistic: "realistic",
  gritty: "gritty",
  pixel: "pixel",
  painterly: "gouache",
  dark: "gritty",
  minimal: "flat",
};
const BY_WORD: readonly (readonly [RegExp, Medium])[] = [
  [/\b(8|16|32)[- ]?(bit|colou?r)|pixel/i, "pixel"],
  [/\bwater-?colou?rs?|\baquarelle/i, "watercolour"],
  [/\b(gouache|picture book|storybook)/i, "gouache"],
  [/\boils?\b|\bimpasto|\bcanvas paint/i, "oil"],
  [/\b(ink|inked|sumi|brush-?drawn|woodcut|linocut|etching|engrav\w*|noir|comic)/i, "ink"],
  [/\b(pencil|crayon|chalk|pastel|sketch\w*|charcoal)/i, "pencil"],
  [/\b(paper|cut-?out|collage|origami)/i, "papercut"],
  [/\b(neon|synthwave|vaporwave|glowing lines)/i, "neon"],
  [/\b(flat|minimal\w*|geometric)/i, "flat"],
  [/\b(gritty|grimy|rust\w*|worn)/i, "gritty"],
  [/\b(photo\w*|realis\w*|lifelike)/i, "realistic"],
  [/\b(painted|painterly|brush\w*)/i, "gouache"],
  [/\b(cel|anime|cartoon\w*)/i, "cel"],
];
/** The few words whose style word settles it whatever the note adds. */
const FIXED = new Set(["pixel", "realistic", "minimal"]);

export function mediumOf(style: Design["style"], request = ""): Medium {
  if (FIXED.has(style.style)) return BY_STYLE[style.style]!;
  for (const text of [style.note, request, style.why]) {
    const hit = BY_WORD.find(([w]) => w.test(text));
    if (hit) return hit[1];
  }
  return BY_STYLE[style.style] ?? "gouache";
}

const NIGHT =
  /\b(night|midnight|dark|dusk|moon\w*|noir|cave\w*|crypt|catacomb\w*|dungeon|haunted)\b/i;

const isWarm = (c: string) => {
  const [h, s] = toHsl(rgb(c));
  return s > 0.25 && (h < 0.12 || h > 0.92);
};

/** Roles from any palette; a colour that is missing is mixed from what is there. */
export function rolesOf(palette: readonly string[]): Roles {
  const by = [...palette].sort((a, b) => lightness(rgb(a)) - lightness(rgb(b)));
  const strong = [...palette].sort((a, b) => toHsl(rgb(b))[1] - toHsl(rgb(a))[1]);
  let dark = by[0] ?? "#20242c";
  let light = by.at(-1) ?? "#f0eee6";
  if (lightness(rgb(dark)) > 0.3) dark = tone(dark, -0.6);
  if (contrast(dark, light) < 5) light = tone(light, 0.7);
  if (contrast(dark, light) < 5) light = "#f4f1ea";
  const accent = strong[0] ?? "#d8663a";
  const warm = strong.find(isWarm);
  return {
    dark,
    light,
    accent,
    danger: warm ?? mix(accent, "#d0342c", 0.6),
    line: mix(dark, "#141018", 0.55),
  };
}

const LINES: Partial<Record<Medium, number>> = {
  ink: 2.2,
  cel: 2,
  pencil: 1.3,
  neon: 1.8,
  watercolour: 1.1,
};

export function sheetOf(design: Design, request = ""): StyleSheet {
  const { style } = design;
  const medium = mediumOf(style, request);
  const roles = rolesOf(style.palette);
  const night = NIGHT.test(`${style.note} ${design.world.tone}`);
  const warm = rgb(saturate(mix("#fff0d4", roles.light, 0.15), 0.9));
  const cool = rgb(mix("#b4ccf0", roles.light, 0.15));
  return {
    medium,
    roles,
    palette: style.palette,
    light: {
      from: [-0.5, -0.62, 0.6],
      sun: night ? [0.92, 0.95, 1.05] : warm,
      sky: night ? [0.62, 0.74, 1.12] : [cool[0] * 1.02, cool[1] * 1.05, cool[2] * 1.12],
      bounce: night ? [0.7, 0.72, 0.9] : [1, 0.88, 0.7],
      exposure: night ? 0.92 : 1,
    },
    line: LINES[medium] ?? 1.5,
    paper: mix("#f6f0e2", roles.light, 0.3),
    ...(medium === "pixel" ? { pixel: style.look2d?.pixel ?? 3 } : {}),
    night,
    seed: seedOf(`${design.title}/${style.note}`) % 100000,
  };
}

/** Settings for a backdrop: quiet, and with as many colours as its sky needs. */
export function backdropSettings(s: StyleSheet): StyleSettings {
  if (s.medium !== "pixel") return { ...settingsOf(s, 26), calm: 0.8 };
  const { medium, light, ink, paper } = { ...settingsOf(s, 20) };
  return {
    medium,
    ...(light ? { light } : {}),
    ...(ink ? { ink } : {}),
    ...(paper ? { paper } : {}),
    pixel: 1,
    line: 1,
    calm: 0.8,
  };
}

/** The sheet as a picture's settings, at so many pixels a tile. */
export function settingsOf(s: StyleSheet, pxPerTile: number): StyleSettings {
  return {
    medium: s.medium,
    light: s.light,
    line: Math.max(1, (s.line * pxPerTile) / 40),
    ink: s.roles.line,
    paper: s.paper,
    ...(s.medium === "pixel" ? { pixel: s.pixel ?? 3, palette: pixelColours(s) } : {}),
  };
}

/** A pixel palette: each colour with a darker and a lighter step, and the dark and the light. */
function pixelColours(s: StyleSheet): string[] {
  const out = [s.roles.line, s.roles.light];
  for (const c of s.palette) out.push(tone(c, -0.45), tone(c, -0.2), c, tone(c, 0.28));
  return [...new Set(out)];
}

/** What each picture is of, in words, by `kind/id`: from the ids sheet and the cast. */
export function wordsOf(design: Design): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of design.cast) out.set(`looks/${c.id}`, `${c.name}, ${c.look}`);
  for (const kind of ["looks", "themes", "backgrounds"] as const)
    for (const e of design.sheet?.[kind] ?? [])
      if (!out.has(`${kind}/${e.id}`)) out.set(`${kind}/${e.id}`, e.what);
  return out;
}
