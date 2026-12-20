/**
 * Concept distance (session 16): do two designs describe the same game? The variety check
 * compares content (text, tiles, code); this compares the idea: title, hero, setting, style, the
 * order of signature ideas, the opponents, the first level's name. Free, no AI.
 */
import type { Design } from "./design.ts";

const STOP = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "in",
  "on",
  "to",
  "for",
  "with",
  "at",
  "by",
  "from",
  "is",
  "its",
  "game",
  "quest",
  "adventure",
  "run",
  "race",
  "racing",
  "rally",
  "cup",
  "shooter",
  "platformer",
  "puzzle",
  "squadron",
  "tactics",
  "battle",
  "fight",
  "match",
  "mystery",
  "farm",
  "kart",
]);

export const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 2 && !STOP.has(w));

const set = (s: string): Set<string> => new Set(words(s));

/** Share of the smaller set that the other holds (0 to 1; 0 when either is empty). */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
}

export interface ConceptReport {
  /** Title words (family and generic words left out) the two share. */
  readonly sharedTitle: readonly string[];
  readonly heroSame: boolean;
  readonly settingOverlap: number;
  readonly styleSame: boolean;
  /** Share of the levels' signatures found in both games (any order). */
  readonly signatureShare: number;
  /** Levels whose signature is the same at the same place in the order. */
  readonly sameOrder: number;
  readonly firstLevelSame: boolean;
  readonly castOverlap: number;
  /** What is wrong; empty when the two read as different games. */
  readonly findings: readonly string[];
}

const heroOf = (d: Design): string => {
  const c = d.cast[0];
  return c ? `${c.name} ${c.role}`.toLowerCase() : "";
};

/**
 * Compares two designs. `styleMayMatch` is for a pair whose requests name the same style: then
 * a shared style is not a finding.
 */
export function conceptDistance(a: Design, b: Design, styleMayMatch = true): ConceptReport {
  const ta = set(a.title);
  const tb = set(b.title);
  const sharedTitle = [...ta].filter((w) => tb.has(w));
  const ha = set(heroOf(a));
  const hb = set(heroOf(b));
  // a hero is the same when its name matches, or its species/kind word does
  const heroSame =
    (a.cast[0] !== undefined &&
      b.cast[0] !== undefined &&
      a.cast[0].name.toLowerCase() === b.cast[0].name.toLowerCase()) ||
    overlap(set(a.cast[0]?.name ?? ""), set(b.cast[0]?.name ?? "")) >= 1 ||
    (ha.size > 0 && overlap(ha, hb) >= 0.67);
  const settingOverlap = overlap(set(a.world.setting), set(b.world.setting));
  const sa = a.levels.map((l) => l.signature);
  const sb = b.levels.map((l) => l.signature);
  const inB = new Set(sb);
  const signatureShare = sa.length ? sa.filter((s) => inB.has(s)).length / sa.length : 0;
  const sameOrder = sa.filter((s, i) => sb[i] === s).length;
  const firstLevelSame = overlap(set(a.levels[0]?.name ?? ""), set(b.levels[0]?.name ?? "")) >= 1;
  const castOverlap = overlap(
    new Set(a.cast.map((c) => c.name.toLowerCase())),
    new Set(b.cast.map((c) => c.name.toLowerCase())),
  );
  const styleSame = a.style.style === b.style.style;
  const findings: string[] = [];
  if (sharedTitle.length) findings.push(`titles share "${sharedTitle.join(" ")}"`);
  if (heroSame) findings.push("the hero is the same");
  if (settingOverlap >= 0.5) findings.push("the settings read alike");
  if (!styleMayMatch && styleSame) findings.push(`both are ${a.style.style}`);
  if (a.family !== "custom" && sa.length >= 3 && signatureShare >= 0.5 && sameOrder >= 3)
    findings.push("the levels' signature ideas repeat in the same order");
  if (castOverlap >= 0.5) findings.push("the casts share names");
  if (firstLevelSame) findings.push("the first levels are named alike");
  return {
    sharedTitle,
    heroSame,
    settingOverlap,
    styleSame,
    signatureShare,
    sameOrder,
    firstLevelSame,
    castOverlap,
    findings,
  };
}

/**
 * Whether the pair passes: titles share nothing, the heroes and settings differ, and the
 * signatures don't repeat in order. The rest are notes for the report.
 */
export const conceptPasses = (r: ConceptReport): boolean =>
  r.sharedTitle.length === 0 &&
  !r.heroSame &&
  r.settingOverlap < 0.5 &&
  !r.findings.some((f) => f.startsWith("the levels'"));
