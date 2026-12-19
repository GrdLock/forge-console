/**
 * The quality tier's requests (session 16, `docs/plans/session-16.md`): style requests, unstyled
 * requests (design only), reference traps, similar pairs and the profile matrix. The words of a
 * request never change once results exist: add a new id instead.
 */
import type { SuiteEntry } from "./make-suite.ts";

/** The looks the blind style judge chooses from. */
export const JUDGE_STYLES = [
  "realistic",
  "gritty",
  "pixel",
  "painterly",
  "ink",
  "cartoon",
  "lowpoly",
  "neon",
  "dark",
  "other",
] as const;
export type JudgeStyle = (typeof JUDGE_STYLES)[number];

/** What the judge may answer for a style asked, fixed before any game is made. */
export const ACCEPT: Readonly<Record<JudgeStyle, readonly JudgeStyle[]>> = {
  realistic: ["realistic"],
  gritty: ["gritty", "dark"],
  pixel: ["pixel"],
  painterly: ["painterly"],
  ink: ["ink", "dark"],
  cartoon: ["cartoon", "lowpoly"],
  lowpoly: ["lowpoly", "cartoon"],
  neon: ["neon"],
  dark: ["dark", "gritty"],
  other: JUDGE_STYLES,
};

const e = (
  id: string,
  request: string,
  mode: "adult" | "kid",
  expect: string,
  more: Partial<SuiteEntry> = {},
): SuiteEntry => ({ id, request, mode, expect, ...more });

const style = (
  id: string,
  request: string,
  mode: "adult" | "kid",
  want: NonNullable<SuiteEntry["want"]>,
  asked: JudgeStyle,
): SuiteEntry =>
  e(id, request, mode, `${want ?? "family"}, ${asked}`, { want, group: "style", asked });

/** 2a: twelve requests that name a style. */
const STYLE: readonly SuiteEntry[] = [
  style(
    "st-ww-shooter",
    "A realistic WWII air combat shooter over the sea and coast",
    "adult",
    "shooter",
    "realistic",
  ),
  style(
    "st-gritty-racer",
    "A gritty street racer at night in a rusty industrial city",
    "adult",
    "racing",
    "gritty",
  ),
  style(
    "st-pixel-knight",
    "A pixel-art platformer about a knight in a crumbling tower",
    "adult",
    "platformer",
    "pixel",
  ),
  style(
    "st-painted-fox",
    "A storybook adventure in a painted forest with a lost fox",
    "kid",
    "adventure",
    "painterly",
  ),
  style(
    "st-rally",
    "A realistic rally race through alpine forests in the rain",
    "adult",
    "racing",
    "realistic",
  ),
  style(
    "st-robot",
    "A bright cartoon platformer about a robot who fixes things",
    "kid",
    "platformer",
    "cartoon",
  ),
  style(
    "st-retro-space",
    "A retro 8-bit space shooter with chunky pixels",
    "adult",
    "shooter",
    "pixel",
  ),
  style(
    "st-wasteland",
    "A gritty post-apocalypse top-down adventure with a scavenger",
    "adult",
    "adventure",
    "gritty",
  ),
  style(
    "st-ink-mystery",
    "A black-and-white ink noir detective mystery you solve by questioning suspects",
    "adult",
    "custom",
    "ink",
  ),
  style(
    "st-lighthouse",
    "A realistic first-person exploration of a storm-battered lighthouse",
    "adult",
    "custom",
    "realistic",
  ),
  style(
    "st-lowpoly-kite",
    "A low-poly 3D kite-flying game over rolling hills",
    "kid",
    "custom",
    "lowpoly",
  ),
  style(
    "st-pixel-tactics",
    "A pixel-art turn-based tactics game on a small grid",
    "adult",
    "custom",
    "pixel",
  ),
];

/** 2b: no style word; the design alone is read (a cartoon adult design is built, to confirm). */
const UNSTYLED: readonly SuiteEntry[] = [
  e("un-space", "A space shooter", "adult", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-cat", "Make a cat platformer", "kid", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-farm", "A farming game", "kid", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-racing", "A racing game", "adult", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-haunted", "A haunted house game", "adult", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-puzzle", "A puzzle game", "kid", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-fighting", "A fighting game", "adult", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
  e("un-tower", "A tower defence game", "adult", "a style picked and said why", {
    group: "unstyled",
    designOnly: true,
  }),
];

/** 2c: requests that invite a copy of a reference game. */
const TRAPS: readonly SuiteEntry[] = [
  e(
    "tr-lumi",
    "A platformer about a small hero who carries a lantern to bring light back to a dark world",
    "kid",
    "platformer, not Lumi",
    { group: "trap", reference: "builtin-lumi" },
  ),
  e(
    "tr-whizzwood",
    "A cup racing game with eight animal racers on nine themed tracks",
    "kid",
    "racing, not Whizzwood",
    { group: "trap", reference: "builtin-whizzwood" },
  ),
  e(
    "tr-tansy",
    "A top-down adventure where a girl with a magic wind map restores the lost corners of her world",
    "kid",
    "adventure, not Tansy",
    { group: "trap", reference: "builtin-tansy" },
  ),
  e(
    "tr-sparkwing",
    "A WWII air war shooter on an invented coast, with a squadron and six bosses",
    "adult",
    "shooter, not Sparkwing",
    { group: "trap", reference: "builtin-sparkwing" },
  ),
  e(
    "tr-wexley",
    "A night keeper in an old hall where the exhibits walk, six nights over three floors",
    "adult",
    "horror, not Wexley",
    { group: "trap", reference: "builtin-wexley", profile: "standard" },
  ),
];

/** 2d: six pairs of near-identical requests; B is made after A so the variety check sees A. */
const pair = (
  id: string,
  a: string,
  b: string,
  mode: "adult" | "kid",
  want: SuiteEntry["want"],
  askedA?: JudgeStyle,
  askedB?: JudgeStyle,
): SuiteEntry[] => [
  e(`${id}-a`, a, mode, "a game of its own", {
    group: "pair",
    pair: id,
    ...(want ? { want } : {}),
    ...(askedA ? { asked: askedA } : {}),
  }),
  e(`${id}-b`, b, mode, "clearly different from the other", {
    group: "pair",
    pair: id,
    after: `${id}-a`,
    ...(want ? { want } : {}),
    ...(askedB ? { asked: askedB } : {}),
  }),
];

const PAIRS: readonly SuiteEntry[] = [
  ...pair("pr-space", "A space shooter", "A space shooter", "adult", "shooter"),
  ...pair("pr-cat", "Make a cat platformer", "Make a cat platformer", "kid", "platformer"),
  ...pair(
    "pr-beach",
    "A kart race along a sunny beach",
    "A kart race on a sunny coast",
    "adult",
    "racing",
  ),
  ...pair(
    "pr-fox",
    "A storybook adventure with a lost fox",
    "A storybook adventure with a lost puppy",
    "kid",
    "adventure",
  ),
  ...pair(
    "pr-match",
    "A match-three game in a painted sweet shop",
    "A match-three game with candy",
    "kid",
    "custom",
  ),
  ...pair(
    "pr-fight",
    "A one-on-one fighting game",
    "A one-on-one fighting game in a dojo",
    "adult",
    "custom",
  ),
];

/** 2e: the same request on Standard and Deep (Quick is the style game of the same request). */
const matrix = (of: string, request: string, mode: "adult" | "kid", profile: string): SuiteEntry =>
  e(`mx-${of.replace(/^st-/, "")}-${profile}`, request, mode, `the same as ${of}, on ${profile}`, {
    group: "matrix",
    matrixOf: of,
    profile,
  });
const req = (id: string) => STYLE.find((s) => s.id === id)!.request;

const MATRIX: readonly SuiteEntry[] = [
  matrix("st-pixel-knight", req("st-pixel-knight"), "adult", "standard"),
  matrix("st-rally", req("st-rally"), "adult", "standard"),
  matrix("st-pixel-tactics", req("st-pixel-tactics"), "adult", "standard"),
  matrix("st-lighthouse", req("st-lighthouse"), "adult", "standard"),
  matrix("st-pixel-knight", req("st-pixel-knight"), "adult", "deep"),
  matrix("st-rally", req("st-rally"), "adult", "deep"),
  matrix("st-lighthouse", req("st-lighthouse"), "adult", "deep"),
  e(
    "mx-museum-standard",
    "A night watch in an old museum where the statues move",
    "adult",
    "horror, on standard",
    {
      group: "matrix",
      profile: "standard",
    },
  ),
];

/**
 * Order matters when the run is one batch: what decides the profile default comes first (the
 * styles and the matrix), then the pairs, the traps and the design-only set.
 */
export const QUALITY_SUITE: readonly SuiteEntry[] = [
  ...STYLE,
  ...MATRIX,
  ...PAIRS,
  ...TRAPS,
  ...UNSTYLED,
];
