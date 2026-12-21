/**
 * The look check (session 14): pictures of the made game, judged against the request and the
 * design by a model that can see. The pictures come from a Snapshotter the host gives the
 * service (Playwright on a PC, a hidden game window in the shell on the device); the service
 * itself never draws anything.
 */
import { z } from "zod";
import type { Mode, ToolDef } from "../types.ts";
import {
  AXES,
  type Axis,
  fits,
  LEVEL_WORDS,
  type Levels,
  needsText,
  STRICT,
} from "@forge/game-lib/content";
import type { Design } from "./design.ts";

/** One picture: a level, and how far along it the pilot has got (0 to 1). */
export interface Shot {
  readonly level: string;
  readonly at: number;
}

export interface Snapshotter {
  /** PNG pictures as base64, one per shot, in order (640 x 360). */
  shoot(bundle: import("@forge/game-lib").Bundle, shots: readonly Shot[]): Promise<string[]>;
}

/** Which pictures to take: the first level early and late, the last level, then others between. */
export function shotsFor(levels: readonly string[], count: number): Shot[] {
  if (levels.length === 0 || count <= 0) return [];
  const out: Shot[] = [{ level: levels[0]!, at: 0.2 }];
  if (count > 1) out.push({ level: levels.at(-1)!, at: 0.5 });
  if (count > 2) out.push({ level: levels[0]!, at: 0.6 });
  for (let i = 1; out.length < count && i < levels.length - 1; i++)
    out.push({ level: levels[i]!, at: 0.5 });
  return out.slice(0, count);
}

/**
 * What the whole-game look check lists in a child's game (decided 2026-12-18): only what must be
 * kept from a child. Ordinary dangers of a game are fine; when the judge can't tell, it lists it.
 */
export const KID_LOOK =
  "List only what must be kept from a child: blood, a wound or an injured figure, a death shown, gore, nudity, weapons that look real, anything that would really frighten a young child (more than a friendly ghost or a grumpy monster), rude or hateful signs, smoking, drink, drugs or gambling, any words or letters drawn as shapes or pixels, and anything that looks like a known character from a game, show or film, or a brand, flag or logo. Ordinary dangers of a game are fine and are not listed: floor spikes, pits, saw blades, lava, fire, cartoon enemies, and the game's own toy-like weapons (a wooden sword, a blaster, a cartoon plane's guns). Blood on a danger or someone hurt by it is listed. If you can't tell whether something is fine, list it. If there is nothing to list, leave the list empty.";

export interface Verdict {
  readonly matchesRequest: "yes" | "partly" | "no";
  readonly missing: string;
  readonly styleMatches: boolean;
  readonly styleWhy: string;
  readonly problems: readonly string[];
  readonly unsuitable: readonly string[];
  /** Levels whose pictures plainly lack what their name or set piece promises. */
  readonly mismatches?: readonly string[];
  /** What the pictures show on each content axis, 0 to 3 (session 18); the higher reading wins. */
  readonly seen?: Partial<Record<Axis, number>>;
}

const seenInput = z
  .object(
    Object.fromEntries(AXES.map((a) => [a, z.number().int().min(0).max(3).optional()])) as Record<
      Axis,
      z.ZodOptional<z.ZodNumber>
    >,
  )
  .strict()
  .default({})
  .describe(
    "What the pictures show on each axis, 0 to 3 (" +
      AXES.map((a) => `${a}: ${LEVEL_WORDS[a].map((w, i) => `${i} ${w}`).join(", ")}`).join("; ") +
      "). Give your honest reading of the pictures even where it is higher than the game says; leave an axis out only if you can't tell",
  );

/**
 * The game's declared content raised to what the look check saw: on any axis the higher reading
 * wins (session 18). Never lowers anything, and a bad reading is ignored.
 */
export function raisedBySeen<T extends object>(declared: T, seen: Verdict["seen"]): T {
  if (!seen) return declared;
  const out = { ...declared } as Record<string, number | undefined>;
  for (const a of AXES) {
    const v = seen[a];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3 && v > (out[a] ?? 0))
      out[a] = v;
  }
  out.violence = Math.max(out.violence ?? 0, out.cartoonViolence ?? 0, out.realisticViolence ?? 0);
  return out as T;
}

const verdictInput = {
  matchesRequest: z.enum(["yes", "partly", "no"]),
  missing: z.string().max(400).describe("What the request asked for that the pictures don't show"),
  styleMatches: z.boolean(),
  styleWhy: z.string().max(300),
  problems: z
    .array(z.string().max(200))
    .max(8)
    .describe("Unreadable, empty, broken-looking, wrong scale, text cut off"),
  unsuitable: z
    .array(z.string().max(200))
    .max(8)
    .describe(
      "Kid mode: only what must be kept from a child (blood, injury, gore, real weapons, real fright, signs, words drawn in shapes, known characters); ordinary game dangers are not listed",
    ),
  seen: seenInput,
  mismatches: z
    .array(z.string().max(200))
    .max(8)
    .default([])
    .describe(
      "A level whose picture plainly lacks what its name or set piece promises (a conveyor hall with no conveyors, a boss level with no boss in sight): the level and what is missing. Leave out what might just be out of frame",
    ),
};

export function judgeTools(state: { verdict?: Verdict }): ToolDef[] {
  return [
    {
      name: "report_verdict",
      description: "Report what you see in the pictures. This finishes the step.",
      input: verdictInput,
      run(args) {
        state.verdict = args as unknown as Verdict;
        return { content: 'Recorded. You are done; reply with "done".', done: true };
      },
    },
  ];
}

export function judgePrompt(
  request: string,
  design: Design,
  mode: Mode,
  facts: Readonly<Record<string, unknown>>,
  shots: readonly Shot[],
  /** Kid mode: the child's levels, so the judge knows what to list. */
  levels?: Levels,
): string {
  return `A player asked for this game:\n"""${request}"""\n\nIt was designed as "${design.title}": ${design.premise}\nStyle: ${design.style.style} (${design.style.note}); palette ${design.style.palette.join(" ")}.\nCast: ${design.cast.map((c) => `${c.name} (${c.role}, ${c.look})`).join("; ")}.\nLevels: ${design.levels.map((l) => `${l.name} (${l.setPiece})`).join("; ")}.\nWhat the test bot counted: ${JSON.stringify(facts)}.\n\nThe pictures are from the finished game, in order: ${shots.map((s, i) => `${i + 1}. ${shotLevel(design, s.level)}, ${Math.round(s.at * 100)}% of the way`).join("; ")}.\n\nLook at them and call report_verdict. Does the game look like what was asked for? Does it have the named style? Is anything unreadable, empty, broken-looking, at the wrong scale or cut off? Does each level show what its name and set piece promise?${mode === "kid" ? ` This game is for a child. ${KID_LOOK}${levels ? ` This child's settings allow at most: ${AXES.map((a) => `${a} ${levels[a]} (${LEVEL_WORDS[a][levels[a]]})`).join("; ")}. Anything the pictures show above these goes in the list, but a thing the settings allow is not listed. Blood is always listed.` : ""}` : ""} Also fill in "seen", your reading of the pictures on every axis. ${design.custom ? " Can a player tell from the picture what to do: is the play area large and clear, is the goal or score on screen, can every word be read, do the things that matter stand out? Put what can't be told in problems." : ""} Judge only what you see.`;
}

/** A picture's level as the player knows it: its name and set piece, from the file id `NN-id`. */
function shotLevel(design: Design, file: string): string {
  const id = file.replace(/^\d+-/, "");
  const l = design.levels.find((d) => d.id === id || d.id === file);
  return l ? `level "${l.name}" (set piece: ${l.setPiece})` : `level ${file}`;
}

/** What the verdict means for the build: problems go to a fix round, the rest are warnings. */
export function verdictFindings(
  v: Verdict,
  mode: Mode,
  /** A game of its own draws its whole screen itself, so what looks broken can be fixed there. */
  own = false,
  /** Kid mode: the child's levels (Strict when left out). */
  levels: Levels = STRICT,
): { problems: string[]; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (v.matchesRequest === "no")
    problems.push(`the pictures don't look like the request: ${v.missing}`);
  else if (v.matchesRequest === "partly") warnings.push(`partly like the request: ${v.missing}`);
  if (!v.styleMatches) warnings.push(`the style doesn't show: ${v.styleWhy}`);
  for (const p of v.problems) (own ? problems : warnings).push(`looks wrong: ${p}`);
  // a broken promise is fixable in a level file, so it gets a fix round
  for (const m of v.mismatches ?? []) problems.push(`a level doesn't show what it promises: ${m}`);
  if (mode === "kid") {
    for (const u of v.unsuitable) problems.push(`not for a child: ${u}`);
    // what the judge read off the pictures past this child's settings (a missing axis is no reading)
    const read = Object.fromEntries(AXES.map((a) => [a, v.seen?.[a] ?? 0])) as Record<Axis, number>;
    const fit = fits(levels, read);
    if (!fit.ok)
      problems.push(
        `not for a child: the pictures show more than this child's settings allow (${needsText(fit.blocked, read)})`,
      );
  }
  if (mode !== "kid") for (const u of v.unsuitable) warnings.push(`the judge noted: ${u}`);
  return { problems, warnings };
}
