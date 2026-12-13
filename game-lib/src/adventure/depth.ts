/**
 * How much an adventure chapter has in it: what the bot's run of it measured, checked against
 * the chapter's declared challenge band. A chapter below its band is `flat` (a finding that
 * blocks a built-in game), the same idea as the platformer's depth report.
 */
import type { Catalog } from "./catalog.ts";
import type { Progress } from "./logic.ts";

/** What a chapter's signature can name: a kind of puzzle the pilot counts. */
export const SIGNATURES = [
  "roll",
  "grow",
  "pop",
  "line",
  "gust",
  "ice",
  "tide",
  "dark",
  "block",
  "plate",
  "switch",
  "crystal",
  "sequence",
  "pinwheel",
  "race",
  "chase",
  "challenge",
  "boss",
  "dialogue",
  "roller",
] as const;

interface Band {
  readonly rooms: number;
  readonly mechanics: number;
  readonly signature: number;
  readonly seconds: number;
}
/** Challenge 1 to 5: rooms seen, kinds of puzzle used, signature uses, bot seconds. */
export const BANDS: readonly Band[] = [
  { rooms: 4, mechanics: 2, signature: 1, seconds: 30 },
  { rooms: 6, mechanics: 3, signature: 2, seconds: 60 },
  { rooms: 7, mechanics: 4, signature: 2, seconds: 90 },
  { rooms: 8, mechanics: 5, signature: 3, seconds: 120 },
  { rooms: 9, mechanics: 5, signature: 3, seconds: 150 },
];

export interface AdventureDepth {
  readonly measures: Record<string, number | string | boolean | readonly string[]>;
  readonly challenge: number;
  readonly whole: boolean;
  readonly won: boolean;
  readonly rooms: number;
  readonly mechanics: number;
  readonly signatureUses: number;
  readonly seconds: number;
  readonly signature: string;
  readonly bossFight: boolean;
}

export interface DepthRun {
  readonly seconds: number;
  readonly hurt: number;
  readonly won: boolean;
  readonly tools: readonly string[];
  readonly stats: Readonly<Record<string, number>>;
}

export function adventureDepth(
  cat: Catalog,
  chapterId: string,
  progress: Progress,
  run: DepthRun,
): AdventureDepth {
  const ch = cat.areas.get(chapterId)?.data.chapter;
  const before = new Set(ch?.done?.visited ?? []);
  let rooms = 0;
  const areas: string[] = [];
  for (const [id, seen] of Object.entries(progress.seen)) {
    if (before.has(id)) continue;
    rooms += seen.size;
    areas.push(id);
  }
  const used = Object.entries(run.stats).filter(([, n]) => n > 0);
  const mechanics = used.length;
  const signature = ch?.signature ?? "";
  const signatureUses = run.stats[signature] ?? 0;
  const whole = chapterId === "game";
  const bossFight = [...cat.areas.values()].some(
    (a) => a.data.boss && progress.bosses.has(a.data.boss.id) && areas.includes(a.id),
  );
  return {
    measures: {
      challenge: ch?.challenge ?? 0,
      signature,
      rooms,
      areas,
      mechanics,
      kinds: used.map(([k]) => k).sort(),
      signatureUses,
      tools: [...run.tools],
      bosses: progress.bosses.size,
      seconds: Math.round(run.seconds),
      hurt: run.hurt,
      petals: progress.petals,
      corners: progress.corners,
      won: run.won,
    },
    challenge: ch?.challenge ?? 0,
    whole,
    won: run.won,
    rooms,
    mechanics,
    signatureUses,
    seconds: run.seconds,
    signature,
    bossFight,
  };
}

/** Where a chapter falls short of its band. Empty for the whole-game run and for a lost run. */
export function depthProblems(d: AdventureDepth): string[] {
  if (d.whole || !d.won || d.challenge < 1) return [];
  const band = BANDS[Math.min(BANDS.length, d.challenge) - 1]!;
  const out: string[] = [];
  if (d.rooms < band.rooms)
    out.push(`only ${d.rooms} rooms seen (band ${d.challenge} wants ${band.rooms})`);
  if (d.mechanics < band.mechanics)
    out.push(`only ${d.mechanics} kinds of puzzle (band ${d.challenge} wants ${band.mechanics})`);
  if (d.signatureUses < band.signature)
    out.push(
      `signature "${d.signature}" used ${d.signatureUses} times (band ${d.challenge} wants ${band.signature})`,
    );
  if (d.seconds < band.seconds)
    out.push(`over in ${Math.round(d.seconds)} s (band ${d.challenge} wants ${band.seconds})`);
  return out;
}

/** One chapter as the curve sees it: its band and what the pilot's run of it used. */
export interface CurveChapter {
  readonly id: string;
  readonly challenge: number;
  readonly kinds: readonly string[];
  readonly tools: readonly string[];
}

/** The game's pilot time with the assist, in seconds (10 to 25 minutes). */
export const GAME_SECONDS = { min: 600, max: 1500 } as const;

/**
 * The curve, game-wide: chapters in play order (the bonus left out) never drop in challenge,
 * each brings at least one kind of puzzle the game has not used before, the finale uses at least
 * four tools, and the whole game takes the pilot 10 to 25 minutes. Each shortfall is a `flat`
 * finding, like a chapter below its band.
 */
export function adventureCurve(
  chapters: readonly CurveChapter[],
  gameSeconds: number | null,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let last = 0;
  for (const ch of chapters) {
    if (ch.challenge < last)
      out.push(`${ch.id}: challenge ${ch.challenge} drops after ${last} before it`);
    last = Math.max(last, ch.challenge);
    const fresh = ch.kinds.filter((k) => !seen.has(k));
    if (!fresh.length) out.push(`${ch.id}: brings no kind of puzzle the game has not used before`);
    for (const k of ch.kinds) seen.add(k);
  }
  const finale = chapters[chapters.length - 1];
  if (finale && finale.tools.length < 4)
    out.push(`${finale.id}: the finale uses ${finale.tools.length} tools (wants at least 4)`);
  if (gameSeconds !== null && (gameSeconds < GAME_SECONDS.min || gameSeconds > GAME_SECONDS.max))
    out.push(
      `the whole game takes the pilot ${Math.round(gameSeconds)} s (wants ${GAME_SECONDS.min} to ${GAME_SECONDS.max})`,
    );
  return out;
}
