/**
 * What a build costs and how long it takes, per profile and family (session 16), for the plan
 * screen of session 17. The figures are the low and high of the quality tier's measured games
 * (`docs/benchmark.md`, "Session 16"), in dollars on the Agent SDK's own estimate (the API-price
 * estimate runs about 75 to 80 percent of it) and in minutes until the game is finished. A family
 * with no measured game in a profile says so (`measured: false`) and takes the profile's whole
 * range, so the screen never promises less than was seen.
 */

export type EstimateProfile = "quick" | "standard" | "deep";

export interface Estimate {
  readonly usdLow: number;
  readonly usdHigh: number;
  readonly minutesLow: number;
  readonly minutesHigh: number;
  readonly measured: boolean;
}

type Range = readonly [usdLow: number, usdHigh: number, minLow: number, minHigh: number];

const OVERALL: Record<EstimateProfile, Range> = {
  quick: [2.3, 9.4, 4, 38],
  standard: [10.5, 26.6, 13, 70],
  deep: [17.1, 23.4, 23, 132],
};

const MEASURED: Record<EstimateProfile, Record<string, Range>> = {
  quick: {
    platformer: [2.8, 4.9, 17, 38],
    racing: [2.3, 4.6, 4, 6],
    adventure: [4.7, 9.4, 14, 32],
    shooter: [3.5, 7, 8, 18],
    custom: [2.4, 4.3, 4, 11],
  },
  standard: {
    platformer: [10.8, 10.8, 70, 70],
    racing: [10.8, 10.8, 13, 13],
    horror: [13.5, 26.6, 27, 58],
    custom: [10.5, 10.9, 20, 21],
  },
  deep: {
    platformer: [19.6, 19.6, 132, 132],
    racing: [17.1, 17.1, 23, 23],
    custom: [23.4, 23.4, 35, 35],
  },
};

/** Low and high dollars and minutes for a profile and family (an unknown family gets the whole range). */
export function estimateBuild(profile: EstimateProfile, family: string): Estimate {
  const own = MEASURED[profile][family];
  const [usdLow, usdHigh, minutesLow, minutesHigh] = own ?? OVERALL[profile];
  return { usdLow, usdHigh, minutesLow, minutesHigh, measured: own !== undefined };
}

/** The per-game cap that a monthly cap implies, for a number of games a month. */
export function perGameCap(monthlyUsd: number, gamesPerMonth: number): number {
  return gamesPerMonth > 0 ? Math.round((monthlyUsd / gamesPerMonth) * 100) / 100 : 0;
}

/** The 90th percentile of what a game cost in the quality tier, per profile (session 16, dollars). */
export const P90_USD: Readonly<Record<EstimateProfile, number>> = {
  quick: 6.97,
  standard: 26.62,
  deep: 23.4,
};

/** A rough "about N minutes" for a plain screen: the middle of the range, to the nearest 5 (at least 5). */
export function roughMinutes(e: Pick<Estimate, "minutesLow" | "minutesHigh">): number {
  return Math.max(5, Math.round((e.minutesLow + e.minutesHigh) / 2 / 5) * 5);
}

export interface Coverage {
  /** What one game of this profile may cost: the monthly cap spread over the games, never under the 90th percentile. */
  readonly perGameUsd: number;
  /** What is left of this month's cap. */
  readonly leftUsd: number;
  /** The build fits in what is left of the month. */
  readonly covered: boolean;
}

/**
 * Whether a build is covered by the adult's monthly cap (the rule session 16 settled): the
 * per-game cap is the monthly cap divided by the games expected, raised to the profile's 90th
 * percentile, and a build is covered only while that cap fits in what is left of the month.
 * So $5 a month never covers a Quick game, and $20 does until $13.03 is spent.
 */
export function coverage(
  profile: EstimateProfile,
  monthlyUsd: number,
  gamesPerMonth: number,
  spentUsd: number,
): Coverage {
  const perGameUsd = Math.max(perGameCap(monthlyUsd, gamesPerMonth), P90_USD[profile]);
  const leftUsd = Math.max(0, Math.round((monthlyUsd - spentUsd) * 100) / 100);
  return { perGameUsd, leftUsd, covered: perGameUsd <= leftUsd };
}

/**
 * The kinds of game the home PC route offers (session 19), as family and dimension. A small local
 * model is offered only what the end-to-end run saw it finish; the launcher greys the rest with
 * "Needs the internet" while the home PC is the route. A game of its own counts per dimension.
 */
export const LOCAL_FAMILIES: Readonly<Record<"2d" | "3d", readonly string[]>> = {
  "2d": ["platformer", "shooter", "custom"],
  "3d": [],
};

export const madeLocally = (family: string, dimension: "2d" | "3d"): boolean =>
  LOCAL_FAMILIES[dimension].includes(family);

/** Minutes a local build took in the end-to-end run, per family (low, high); unmeasured: none. */
export const LOCAL_MINUTES: Readonly<Record<string, readonly [number, number]>> = {};

/** "About N minutes" for a local build: measured where it was, else a cautious hour. */
export function localEstimate(family: string): Estimate {
  const m = LOCAL_MINUTES[family];
  return {
    usdLow: 0,
    usdHigh: 0,
    minutesLow: m?.[0] ?? 30,
    minutesHigh: m?.[1] ?? 90,
    measured: m !== undefined,
  };
}
