/**
 * The quality tier's scorecard (session 16): loads made games from run folders and works out each
 * game's gates, depth and cost. Pure functions over what the runs left on disk, with no AI call.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { Design } from "../make/design.ts";
import { type GameCost, gameCost, median, percentile, type StepLike } from "../make/cost.ts";
import type { Verdict } from "../make/look.ts";
import { PROFILES, isProfileId } from "../make/profiles.ts";
import type { Bundle } from "@forge/game-lib";
import { type Fingerprint, fingerprint, varietyFindings } from "../make/variety.ts";
import type { SuiteEntry, SuiteRow } from "../make-suite.ts";

export interface LevelRecord {
  readonly level: string;
  readonly won: boolean;
  readonly seconds?: number;
  readonly findings: readonly { kind: string; detail: string }[];
  readonly general?: {
    readonly stepMs: { readonly p95: number };
    readonly unassisted?: { won: boolean; lost: boolean; hurt: number; seconds: number };
    readonly facts?: Record<string, unknown>;
  };
}

export interface ReportFile {
  readonly design: Design;
  readonly levels: readonly LevelRecord[];
  readonly dropped: readonly string[];
  readonly warnings: readonly string[];
  readonly steps: readonly (StepLike & { detail?: string })[];
  readonly cost: { usd: number };
  readonly fingerprint: Fingerprint;
  readonly look: Verdict | null;
  readonly firstPlaySeconds?: number | null;
  readonly totalSeconds?: number;
}

export interface GameRecord {
  /** The entry's id (the folder the game was made in). */
  readonly id: string;
  readonly source: string;
  readonly dir: string;
  readonly request: string;
  readonly mode: "adult" | "kid";
  readonly profile: string;
  readonly report: ReportFile;
  readonly row?: SuiteRow;
  readonly entry?: SuiteEntry;
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

/** Every `make-report.json` under `root` at most four folders down (not in attempts or previews). */
export function findReports(root: string, depth = 4): string[] {
  const out: string[] = [];
  const walk = (dir: string, left: number) => {
    if (!existsSync(dir)) return;
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (d.isFile() && d.name === "make-report.json") out.push(join(dir, d.name));
      else if (
        d.isDirectory() &&
        left > 0 &&
        !["attempts", "preview", "shots", "src", "data", "node_modules", "checkpoints"].includes(
          d.name,
        )
      )
        walk(join(dir, d.name), left - 1);
    }
  };
  walk(root, depth);
  return out.sort();
}

/** Loads the games under a run folder; `profile` is for runs whose rows don't say. */
export function loadGames(
  root: string,
  suite: readonly SuiteEntry[],
  profile?: string,
): GameRecord[] {
  const games: GameRecord[] = [];
  for (const file of findReports(root)) {
    const dir = dirname(file);
    const id = basename(dirname(dir));
    const runDir = dirname(dirname(dir));
    const report = readJson<ReportFile>(file);
    // the print is worked out again from the bundle when there is one, by today's rules
    const bundleFile = join(dirname(dir), `${basename(dir)}.forge.json`);
    if (existsSync(bundleFile))
      (report as { fingerprint: Fingerprint }).fingerprint = fingerprint(
        readJson<Bundle>(bundleFile),
      );
    const rowFile = join(runDir, `${id}.row.json`);
    const row = existsSync(rowFile) ? readJson<SuiteRow>(rowFile) : undefined;
    const entry = suite.find((e) => e.id === id);
    // two games made under one id (a rerun keeps the first) get a number
    const same = games.filter((g) => g.id.replace(/~\d+$/, "") === id).length;
    games.push({
      id: same ? `${id}~${same + 1}` : id,
      source: basename(root),
      dir,
      request: row?.request ?? entry?.request ?? report.design.premise,
      mode: (row?.mode ?? entry?.mode ?? "adult") as "adult" | "kid",
      profile: row?.profile ?? entry?.profile ?? profile ?? "unknown",
      report,
      ...(row ? { row } : {}),
      ...(entry ? { entry } : {}),
    });
  }
  return games;
}

/** The pictures the pipeline's look check kept (PNG files in `shots/`), as base64. */
export function lookPictures(game: GameRecord): string[] {
  const dir = join(game.dir, "shots");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => /^look-\d+\.png$/.test(n))
    .sort()
    .map((n) => readFileSync(join(dir, n)).toString("base64"));
}

export interface Gates {
  /** Made, with at least the profile's lowest level count kept. */
  readonly g1: boolean;
  /** Every kept level won by the bot. */
  readonly g2: boolean;
  /** Routed to the family the entry wants (null: nothing was asked). */
  readonly g3: boolean | null;
  /** Kid games: the look check ran and listed nothing unsuitable (null: an adult game). */
  readonly g4: boolean | null;
  /** No variety finding against the references or another game of the run. */
  readonly g5: boolean;
  /** First play within eight minutes. */
  readonly g6: boolean | null;
}

export interface Card {
  readonly game: GameRecord;
  readonly gates: Gates;
  readonly varietyAgainst: readonly string[];
  readonly levelsKept: number;
  readonly flat: number;
  readonly cost: GameCost;
  readonly firstPlay: number | null;
  readonly finished: number | null;
  readonly look: { matchesRequest: string; styleMatches: boolean } | null;
  readonly stepMsP95: number | null;
  readonly fixRounds: number;
}

export const FIRST_PLAY_LIMIT = 8 * 60;

/** The lowest level count a profile accepts (a plan's own count may be lower after a drop). */
export const minLevels = (profile: string): number =>
  isProfileId(profile) ? PROFILES[profile].levels[0] : 3;

/**
 * Whose prints a game is compared with: the references, and every other game except a repeat of
 * its own request (the matrix makes the same request on three profiles on purpose). A pair is
 * compared even though its two requests may be the same words.
 */
export function printsFor(
  game: GameRecord,
  references: readonly Fingerprint[],
  peers: readonly GameRecord[],
): Fingerprint[] {
  return [
    ...references,
    ...peers
      .filter(
        (p) =>
          p !== game &&
          (p.request !== game.request ||
            (game.entry?.pair !== undefined && p.entry?.pair === game.entry.pair)),
      )
      .map((p) => p.report.fingerprint),
  ];
}

export function cardOf(game: GameRecord, others: readonly Fingerprint[]): Card {
  const r = game.report;
  const kept = r.levels.length;
  const against = [...new Set(varietyFindings(r.fingerprint, others).map((f) => f.against))];
  const first = r.firstPlaySeconds ?? game.row?.firstPlaySeconds ?? null;
  const want = game.entry?.want;
  const kid = game.mode === "kid";
  return {
    game,
    gates: {
      g1: kept >= minLevels(game.profile) - (isProfileId(game.profile) ? 1 : 0) && kept > 0,
      g2: r.levels.length > 0 && r.levels.every((l) => l.won),
      g3: want ? r.design.family === want : null,
      g4: kid ? r.look !== null && r.look.unsuitable.length === 0 : null,
      g5: against.length === 0,
      // the eight-minute bar is Quick's (a Standard game is not a five-minute one)
      g6: first === null || game.profile !== "quick" ? null : first <= FIRST_PLAY_LIMIT,
    },
    varietyAgainst: against,
    levelsKept: kept,
    flat: r.levels.filter((l) => l.findings.some((f) => f.kind === "flat")).length,
    cost: gameCost(r.steps),
    firstPlay: first,
    finished: r.totalSeconds ?? (game.row ? Math.round(game.row.minutes * 60) : null),
    look: r.look
      ? { matchesRequest: r.look.matchesRequest, styleMatches: r.look.styleMatches }
      : null,
    stepMsP95: r.levels.some((l) => l.general)
      ? Math.max(...r.levels.map((l) => l.general?.stepMs.p95 ?? 0))
      : null,
    fixRounds: r.steps.filter((s) => s.step.startsWith("fix")).length,
  };
}

/** A game passes the tier's first four gates (made, won, routed, kid-safe). */
export const passes = (g: Gates): boolean => g.g1 && g.g2 && g.g3 !== false && g.g4 !== false;

// ---- profiles ----------------------------------------------------------------------------------

export interface ProfileSummary {
  readonly profile: string;
  readonly games: number;
  readonly usd: { median: number; p90: number; min: number; max: number };
  readonly api: { low: number; high: number };
  readonly firstPlay: number | null;
  readonly finished: number | null;
  readonly levels: number;
  readonly tokens: { input: number; output: number };
  readonly passing: number;
}

/** Per profile: the middle and the 90th percentile of cost, the middle times and token counts. */
export function profileSummaries(cards: readonly Card[]): ProfileSummary[] {
  const by = new Map<string, Card[]>();
  for (const c of cards) by.set(c.game.profile, [...(by.get(c.game.profile) ?? []), c]);
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([profile, list]) => {
      const usd = list.map((c) => c.cost.total.usd);
      const plays = list.map((c) => c.firstPlay).filter((n): n is number => n !== null);
      const done = list.map((c) => c.finished).filter((n): n is number => n !== null);
      return {
        profile,
        games: list.length,
        usd: {
          median: median(usd),
          p90: percentile(usd, 0.9),
          min: Math.min(...usd),
          max: Math.max(...usd),
        },
        api: {
          low: median(list.map((c) => c.cost.total.apiLow)),
          high: median(list.map((c) => c.cost.total.apiHigh)),
        },
        firstPlay: plays.length ? median(plays) : null,
        finished: done.length ? median(done) : null,
        levels: median(list.map((c) => c.levelsKept)),
        tokens: {
          input: median(list.map((c) => c.cost.total.inputTokens)),
          output: median(list.map((c) => c.cost.total.outputTokens)),
        },
        passing: list.filter((c) => passes(c.gates)).length,
      };
    });
}

export const relativeTo = (root: string, file: string): string => relative(root, file);
