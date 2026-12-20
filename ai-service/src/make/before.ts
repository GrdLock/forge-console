/**
 * "What you made before" (session 16): the design step is told the games already made on this
 * console in this mode (title, hero, setting, style, signature order), so a second game from the
 * same or a like request is a game of its own, instead of being found a copy by the variety check
 * after three fix rounds have been paid for.
 *
 * Kid mode: the list is the kid's own games only (the shell keeps one per mode, and the AI service
 * is told which mode it serves), and every entry is screened again in the mode before it is shown
 * to a model, so no adult word can reach a kid's job and a kid's text stays screened.
 */
import { z } from "zod";
import { screenText } from "../safety/filter.ts";
import type { Mode } from "../types.ts";
import { words } from "./concept.ts";
import type { Design } from "./design.ts";
import { VARIETY_LIMITS, longestCommonRun } from "./variety.ts";

export const MAX_BEFORE = 12;

export const madeBeforeSchema = z
  .object({
    title: z.string().max(80),
    family: z.string().max(20),
    hero: z.string().max(80),
    setting: z.string().max(200),
    style: z.string().max(20),
    signatures: z.array(z.string().max(30)).max(10),
    /** The cast (name and role), the ending and the twists, so a second game gets its own. */
    cast: z
      .array(z.object({ name: z.string().max(30), role: z.string().max(60) }).strict())
      .max(7)
      .optional(),
    finale: z.string().max(160).optional(),
    twists: z.array(z.string().max(60)).max(8).optional(),
    /** A reference game that ships with Forge, not one made on this console. */
    reference: z.boolean().optional(),
  })
  .strict();
export type MadeBefore = z.infer<typeof madeBeforeSchema>;
export const madeBeforeListSchema = z.array(madeBeforeSchema).max(60);

/** What a finished design leaves for the next ones. */
export function madeBeforeOf(design: Design): MadeBefore {
  const hero = design.cast[0];
  return {
    title: design.title.slice(0, 80),
    family: design.family,
    hero: (hero ? hero.name : "").slice(0, 80),
    setting: design.world.setting.slice(0, 200),
    style: design.style.style,
    signatures: design.levels.map((l) => l.signature.slice(0, 30)).slice(0, 10),
    cast: design.cast.map((c) => ({ name: c.name.slice(0, 30), role: c.role.slice(0, 60) })),
    finale: design.finale.slice(0, 160),
    twists: design.levels.map((l) => l.twist.slice(0, 60)).slice(0, 8),
  };
}

/** Every word of an entry a model would be shown. */
const textOf = (b: MadeBefore): string =>
  [
    b.title,
    b.hero,
    b.setting,
    ...(b.cast ?? []).flatMap((c) => [c.name, c.role]),
    b.finale ?? "",
    ...(b.twists ?? []),
  ].join(" ");

/** The entries a mode may show a model: screened again in that mode, the latest few. */
export function screenedBefore(list: readonly MadeBefore[], mode: Mode): MadeBefore[] {
  return list.filter((b) => screenText(textOf(b), mode).allowed).slice(-MAX_BEFORE);
}

const more = (b: MadeBefore): string =>
  [
    b.cast?.length ? `; cast: ${b.cast.map((c) => `${c.name} (${c.role})`).join(", ")}` : "",
    b.twists?.length ? `; twists: ${[...new Set(b.twists)].join(", ")}` : "",
    b.finale ? `; ending: ${b.finale}` : "",
  ].join("");

/** The paragraph the design prompt carries. */
export function madeBeforeNote(list: readonly MadeBefore[]): string {
  if (!list.length) return "";
  return `\n\nGames already made on this console, or built in as examples (this game must be clearly different from each of them: a different hero and setting and its own order of ideas, so never repeat the ideas of any of them in the same order, built-in examples included; for the games made here also no title word in common; pick a different cast (other names, none like these, other kinds of helper, rival and boss), a different core twist and a different ending; the same kind of game and the same style are fine when the request asks for them):\n${list
    .map(
      (b) =>
        `- "${b.title}": ${b.family}, ${b.style}, hero ${b.hero || "none"}, ${b.setting}; ideas in order: ${b.signatures.join(", ") || "none"}${more(b)}`,
    )
    .join("\n")}`;
}

/** A built-in example is held to the same ideas-in-order rule the variety check holds (not its title or setting). */
function refProblems(design: Design, b: MadeBefore, out: string[]): void {
  if (design.family === "custom" || design.family !== b.family) return;
  const run = longestCommonRun(
    design.levels.map((l) => l.signature),
    b.signatures,
  );
  if (run >= VARIETY_LIMITS.signatureRun)
    out.push(
      `${run} levels in a row use the same ideas in the same order as the built-in example "${b.title}"; change the arc`,
    );
}

/** Plain problems for the design to fix when it repeats an earlier game (empty when it doesn't). */
export function madeBeforeProblems(design: Design, before: readonly MadeBefore[]): string[] {
  const out: string[] = [];
  const title = new Set(words(design.title));
  const hero = design.cast[0]?.name.toLowerCase() ?? "";
  const setting = new Set(words(design.world.setting));
  const sigs = design.levels.map((l) => l.signature);
  for (const b of before) {
    if (b.reference) {
      refProblems(design, b, out);
      continue;
    }
    const shared = words(b.title).filter((w) => title.has(w));
    if (shared.length)
      out.push(
        `the title shares "${shared.join(" ")}" with "${b.title}", a game already made here; choose a title with none of its words`,
      );
    if (hero && b.hero && hero === b.hero.toLowerCase())
      out.push(
        `the hero's name "${b.hero}" is the hero of "${b.title}"; give this game its own hero`,
      );
    const names = design.cast.map((c) => c.name);
    for (const mine of names)
      for (const theirs of b.cast ?? [])
        if (nearNames(mine, theirs.name))
          out.push(
            `the name "${mine}" is too like "${theirs.name}" in "${b.title}"; give the cast names of their own`,
          );
    if (b.finale && sameEnding(design.finale, b.finale))
      out.push(`the ending is the one in "${b.title}"; give this game an ending of its own`);
    const theirs = words(b.setting);
    const alike = theirs.filter((w) => setting.has(w)).length;
    if (theirs.length > 2 && alike / Math.min(theirs.length, setting.size || 1) >= 0.5)
      out.push(`the setting reads like the one in "${b.title}"; set it somewhere else`);
    // a family's ideas repeating in the same order is how a copy shows (custom games have their own)
    if (design.family !== "custom" && design.family === b.family) {
      const run = longestCommonRun(sigs, b.signatures);
      if (run >= VARIETY_LIMITS.signatureRun)
        out.push(
          `${run} levels in a row use the same ideas in the same order as "${b.title}"; change the arc`,
        );
    }
  }
  return [...new Set(out)];
}

const GENERIC = new Set([
  "the",
  "and",
  "old",
  "big",
  "little",
  "sir",
  "lady",
  "lord",
  "king",
  "queen",
  "captain",
  "master",
  "mister",
  "miss",
  "dame",
]);
const nameWords = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !GENERIC.has(w));

/** Two words that read as one name: the same, one letter apart, or sharing a long start or end. */
function nearWords(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min >= 5 && a.slice(0, 5) === b.slice(0, 5)) return true;
  if (min >= 7 && a.slice(-3) === b.slice(-3)) return true;
  if (min >= 4 && Math.abs(a.length - b.length) <= 1) {
    let d = 0;
    if (a.length === b.length) for (let i = 0; i < a.length; i++) d += a[i] === b[i] ? 0 : 1;
    else {
      const [l, sh] = a.length > b.length ? [a, b] : [b, a];
      d = l.startsWith(sh) || l.endsWith(sh) ? 1 : 2;
    }
    return d <= 1;
  }
  return false;
}

/** Names that would be mistaken for each other (Coral and Coralie, Scrapjaw and Rockjaw). */
export function nearNames(a: string, b: string): boolean {
  const bw = nameWords(b);
  return nameWords(a).some((x) => bw.some((y) => nearWords(x, y)));
}

/** An ending that is the same one: most of the shorter one's words are in the other. */
function sameEnding(a: string, b: string): boolean {
  const x = new Set(words(a));
  const y = words(b);
  const small = Math.min(x.size, y.length);
  return small >= 5 && y.filter((w) => x.has(w)).length / small >= 0.6;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The same from a stored report's design, read defensively (null when it isn't a design). */
export function madeBeforeFromUnknown(design: unknown): MadeBefore | null {
  if (typeof design !== "object" || design === null) return null;
  const d = design as Record<string, unknown>;
  const title = str(d.title);
  if (!title || !Array.isArray(d.levels)) return null;
  const cast = Array.isArray(d.cast)
    ? (d.cast[0] as Record<string, unknown> | undefined)
    : undefined;
  const world = (d.world ?? {}) as Record<string, unknown>;
  const style = (d.style ?? {}) as Record<string, unknown>;
  return {
    title: title.slice(0, 80),
    family: str(d.family).slice(0, 20),
    hero: str(cast?.name).slice(0, 80),
    setting: str(world.setting).slice(0, 200),
    style: str(style.style).slice(0, 20),
    signatures: (d.levels as unknown[])
      .map((l) => str((l as Record<string, unknown> | null)?.signature).slice(0, 30))
      .filter(Boolean)
      .slice(0, 10),
    cast: (Array.isArray(d.cast) ? d.cast : []).slice(0, 7).map((c) => ({
      name: str((c as Record<string, unknown> | null)?.name).slice(0, 30),
      role: str((c as Record<string, unknown> | null)?.role).slice(0, 60),
    })),
    finale: str(d.finale).slice(0, 160),
    twists: (d.levels as unknown[])
      .map((l) => str((l as Record<string, unknown> | null)?.twist).slice(0, 60))
      .filter(Boolean)
      .slice(0, 8),
  };
}
