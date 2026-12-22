/**
 * The measured set (session 14): requests made end to end with real AI through `pnpm make`, one
 * folder each, and a report of what came out (development only):
 *
 *   pnpm make:suite [--provider claude-subscription] [--profile standard] [--only a,b]
 *                   [--set families|general|art] [--concurrency 2] [--out .forge/make-runs/<date>] [--report-only]
 *
 * Questions are answered with each first option (as a player who just presses A would).
 * `space-b` waits for `space-a`, so the variety check can compare the two. The report
 * (`report.md`, `report.json`) has per game: the family, style and title, levels kept, what the
 * bot found per level, the look check's verdict, warnings, cost and time.
 */
import { spawn } from "node:child_process";
import {
  createWriteStream,
  renameSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { QUALITY_SUITE } from "./quality-set.ts";

const ROOT = resolve(import.meta.dirname, "../..");

export interface SuiteEntry {
  readonly id: string;
  readonly request: string;
  readonly mode: "adult" | "kid";
  /** What the game should be: its family, and what to look for. */
  readonly expect: string;
  /** Another entry that must be made first (the variety check compares them). */
  readonly after?: string;
  /** The kind of game it should be routed to (the general set). */
  readonly want?: "custom" | "platformer" | "racing" | "shooter" | "adventure" | "horror";
  /** The quality tier's group (session 16). */
  readonly group?: "style" | "unstyled" | "trap" | "pair" | "matrix";
  /** The profile this entry is made on (else the run's). */
  readonly profile?: string;
  /** Only the design step runs (the unstyled set); `--full` builds it anyway. */
  readonly designOnly?: boolean;
  /** The style the request names, for the blind style judge. */
  readonly asked?: string;
  /** Both games of a pair carry its id. */
  readonly pair?: string;
  /** The style game this is another profile's run of. */
  readonly matrixOf?: string;
  /** A built-in game whose premise the request echoes. */
  readonly reference?: string;
}

/** The general set (session 14b): ten requests no family fits, and two that a family does. */
export const GENERAL_SUITE: readonly SuiteEntry[] = [
  {
    id: "blocks",
    request: "A falling-block puzzle in crisp 8-bit pixel art",
    mode: "adult",
    expect: "2D, pixel",
    want: "custom",
  },
  {
    id: "match3",
    request: "A match-three game in a painted sweet shop",
    mode: "kid",
    expect: "2D, painterly, a proper cascade",
    want: "custom",
  },
  {
    id: "towers",
    request: "A gritty sci-fi tower defence on a ruined moon base",
    mode: "adult",
    expect: "2D, gritty, waves and upgrades",
    want: "custom",
  },
  {
    id: "football",
    request: "A top-down five-a-side football game, bright and bouncy",
    mode: "kid",
    expect: "2D, cartoon, two teams of five",
    want: "custom",
  },
  {
    id: "cards",
    request: "A turn-based card battler with ink-drawn monsters",
    mode: "adult",
    expect: "2D, ink",
    want: "custom",
  },
  {
    id: "rhythm",
    request: "A neon rhythm game where you tap to the beat",
    mode: "kid",
    expect: "2D, neon",
    want: "custom",
  },
  {
    id: "runner",
    request: "A 3D endless runner through a snowy forest",
    mode: "kid",
    expect: "3D",
    want: "custom",
  },
  {
    id: "maze",
    request: "A first-person maze explorer in old stone catacombs",
    mode: "adult",
    expect: "3D, dark",
    want: "custom",
  },
  {
    id: "farm",
    request: "A cosy farming sim on a small island, low-poly",
    mode: "kid",
    expect: "3D, low-poly",
    want: "custom",
  },
  {
    id: "fighter",
    request: "A one-on-one fighting game, realistic martial artists in a dojo",
    mode: "adult",
    expect: "2D, realistic, blocks and combos",
    want: "custom",
  },
  {
    id: "frog",
    request: "A pixel-art platformer about a frog",
    mode: "kid",
    expect: "platformer, pixel",
    want: "platformer",
  },
  {
    id: "beach",
    request: "A kart race along a sunny beach",
    mode: "adult",
    expect: "racing",
    want: "racing",
  },
];

/** Session 15's own: the same request in two media, and a kid's game with a hero they drew. */
export const ART_SUITE: readonly SuiteEntry[] = [
  {
    id: "fox-watercolour",
    request: "A watercolour platformer about a fox in the woods",
    mode: "adult",
    expect: "platformer, watercolour",
  },
  {
    id: "fox-gritty",
    request: "A gritty platformer about a fox in the woods",
    mode: "adult",
    expect: "platformer, gritty",
  },
];

export const SUITE: readonly SuiteEntry[] = [
  {
    id: "ww-shooter",
    request: "A realistic WWII air combat shooter over the sea and coast",
    mode: "adult",
    expect: "shooter, realistic, period lettering",
  },
  {
    id: "gritty-racer",
    request: "A gritty street racer at night in a rusty industrial city",
    mode: "adult",
    expect: "racing, gritty, night or gloom, wear",
  },
  {
    id: "pixel-platformer",
    request: "A pixel-art platformer about a knight in a crumbling tower",
    mode: "adult",
    expect: "platformer, pixel, a climb",
  },
  {
    id: "painted-adventure",
    request: "A storybook adventure in a painted forest with a lost fox",
    mode: "kid",
    expect: "adventure, painterly, gentle",
  },
  {
    id: "dog-race",
    request: "A dog racing a car against other dogs, collecting bones",
    mode: "kid",
    expect: "racing, rivals 3 or more, bone pickups",
  },
  {
    id: "cat-platformer",
    request: "Make a cat platformer",
    mode: "kid",
    expect: "platformer, a style picked and said why",
  },
  { id: "space-a", request: "A space shooter", mode: "adult", expect: "shooter" },
  {
    id: "space-b",
    request: "A space shooter",
    mode: "adult",
    expect: "shooter, clearly different from space-a",
    after: "space-a",
  },
  {
    id: "noir",
    request: "A noir rooftop chase",
    mode: "adult",
    expect: "platformer, dark or noir, no cartoon eye",
  },
  {
    id: "horror",
    request: "A night watch in an old museum where the statues move",
    mode: "adult",
    expect: "horror",
  },
];

interface LevelReport {
  readonly level: string;
  readonly won: boolean;
  readonly seconds?: number;
  readonly findings: readonly { kind: string; detail: string }[];
  readonly general?: { readonly stepMs: { readonly p95: number } };
}
interface MakeReport {
  readonly design: { title: string; family: string; style: { style: string }; levels: unknown[] };
  readonly levels: readonly LevelReport[];
  readonly dropped: readonly string[];
  readonly warnings: readonly string[];
  readonly steps: readonly { step: string; ok: boolean; seconds: number }[];
  readonly cost: { usd: number; turns: number };
  readonly look: { matchesRequest: string; styleMatches: boolean } | null;
  readonly firstPlaySeconds?: number | null;
  readonly totalSeconds?: number;
}

export interface SuiteRow {
  readonly id: string;
  readonly request: string;
  readonly mode: string;
  readonly expect: string;
  readonly ok: boolean;
  readonly minutes: number;
  readonly usd: number;
  readonly title?: string;
  readonly family?: string;
  readonly style?: string;
  readonly levels?: string;
  readonly bot?: string;
  readonly fixRounds?: number;
  readonly look?: string;
  readonly warnings?: readonly string[];
  readonly error?: string;
  /** From the request to a first level the player may play (session 14b). */
  readonly firstPlaySeconds?: number | null;
  /** The slowest level's 95th percentile step, in ms (games of their own). */
  readonly stepMs?: number;
  /** Attempts that were cut off or failed before this one: their cost and minutes. */
  readonly attempts?: readonly {
    readonly usd: number;
    readonly minutes: number;
    readonly why: string;
  }[];
  readonly group?: string;
  readonly profile?: string;
  /** Design step only (the unstyled set). */
  readonly design?: { readonly style: string; readonly why: string; readonly family: string };
}

/** One finished (or failed) game's row, from what `pnpm make` left in its folder. */
export function rowOf(entry: SuiteEntry, dir: string, minutes: number): SuiteRow {
  const base = {
    id: entry.id,
    request: entry.request,
    mode: entry.mode,
    expect: entry.expect,
    minutes,
  };
  const failed = join(dir, "failed.json");
  const game = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).find(
        (d) => d.isDirectory() && existsSync(join(dir, d.name, "make-report.json")),
      )
    : undefined;
  if (!game) {
    const f = existsSync(failed)
      ? (JSON.parse(readFileSync(failed, "utf8")) as {
          kind: string;
          message: string;
          cost: { usd: number } | null;
        })
      : { kind: "error", message: "no report (see the log)", cost: null };
    return { ...base, ok: false, usd: f.cost?.usd ?? 0, error: `${f.kind}: ${f.message}` };
  }
  const r = JSON.parse(
    readFileSync(join(dir, game.name, "make-report.json"), "utf8"),
  ) as MakeReport;
  const bot = r.levels
    .map((l) => {
      const kinds = [...new Set(l.findings.map((f) => f.kind))];
      return `${l.level.replace(/^\d+-/, "")} ${l.won ? `won ${l.seconds ?? "?"}s` : "not won"}${kinds.length ? ` (${kinds.join(", ")})` : ""}`;
    })
    .join("; ");
  return {
    ...base,
    ok: true,
    usd: r.cost.usd,
    title: r.design.title,
    family: r.design.family,
    style: r.design.style.style,
    levels: `${r.levels.length} of ${r.design.levels.length}`,
    bot,
    ...(r.firstPlaySeconds !== undefined ? { firstPlaySeconds: r.firstPlaySeconds } : {}),
    ...(r.levels.some((l) => l.general)
      ? { stepMs: Math.max(...r.levels.map((l) => l.general?.stepMs.p95 ?? 0)) }
      : {}),
    fixRounds: r.steps.filter((s) => s.step.startsWith("fix")).length,
    look: r.look
      ? `${r.look.matchesRequest}${r.look.styleMatches ? ", style shows" : ", style doesn't show"}`
      : "not checked",
    warnings: r.warnings,
  };
}

const cell = (s: unknown) =>
  String(s ?? "")
    .replace(/\|/g, "/")
    .replace(/\n/g, " ");

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

/** The middle first-play time of the games made, and the slowest, in seconds. */
export function firstPlays(rows: readonly SuiteRow[]): { median: number; worst: number } | null {
  const times = rows
    .map((r) => r.firstPlaySeconds)
    .filter((t): t is number => typeof t === "number")
    .sort((a, b) => a - b);
  if (!times.length) return null;
  const mid = Math.floor(times.length / 2);
  return {
    median: times.length % 2 ? times[mid]! : (times[mid - 1]! + times[mid]!) / 2,
    worst: times.at(-1)!,
  };
}

export function reportMd(
  rows: readonly SuiteRow[],
  options: { provider: string; profile: string },
): string {
  const total = rows.reduce((n, r) => n + r.usd, 0);
  const made = rows.filter((r) => r.ok).length;
  const first = firstPlays(rows);
  const lines = [
    `# Make suite: ${options.provider}, ${options.profile} profile`,
    "",
    `${made} of ${rows.length} games made, $${total.toFixed(2)} in all (the subscription's figure is an estimate).${first ? ` First play: median ${clock(first.median)}, slowest ${clock(first.worst)}.` : ""}`,
    "",
    "| Game | Mode | Made | Family / style | Title | Levels kept | Bot per level | Fix rounds | Look | Step p95 | First play | Finished | Cost |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.mode} | ${r.ok ? "yes" : `no: ${cell(r.error)}`} | ${cell(r.family ?? "")}${r.style ? ` / ${r.style}` : ""} | ${cell(r.title ?? "")} | ${r.levels ?? ""} | ${cell(r.bot ?? "")} | ${r.fixRounds ?? ""} | ${cell(r.look ?? "")} | ${r.stepMs !== undefined ? `${r.stepMs.toFixed(1)} ms` : ""} | ${typeof r.firstPlaySeconds === "number" ? clock(r.firstPlaySeconds) : ""} | ${r.minutes.toFixed(0)} min | $${r.usd.toFixed(2)} |`,
    ),
    "",
    "## Warnings",
    "",
    ...rows.flatMap((r) =>
      r.warnings?.length ? [`### ${r.id}`, "", ...r.warnings.map((w) => `- ${w}`), ""] : [],
    ),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * The entries a game is compared with for the variety check: every other game of the set except a
 * repeat of its own request (the profile matrix makes one request on three profiles on purpose).
 * A pair is compared although its two requests may be the same words.
 */
export function peersOf(entry: SuiteEntry, all: readonly SuiteEntry[]): SuiteEntry[] {
  return all.filter(
    (o) =>
      o.id !== entry.id &&
      (o.request !== entry.request || (entry.pair !== undefined && o.pair === entry.pair)),
  );
}

/** What an earlier attempt left in `dir` that did not finish (cut off, or failed), or null. */
export function partialOf(dir: string): { usd: number; minutes: number; why: string } | null {
  if (!existsSync(dir)) return null;
  const entries = readdirSync(dir, { withFileTypes: true });
  if (entries.some((d) => d.isDirectory() && existsSync(join(dir, d.name, "make-report.json"))))
    return null;
  const failed = join(dir, "failed.json");
  if (existsSync(failed)) {
    const f = JSON.parse(readFileSync(failed, "utf8")) as {
      kind: string;
      cost: { usd: number; seconds?: number } | null;
    };
    return { usd: f.cost?.usd ?? 0, minutes: (f.cost?.seconds ?? 0) / 60, why: f.kind };
  }
  const cps = join(dir, "checkpoints");
  const file = existsSync(cps) ? readdirSync(cps).find((n) => n.endsWith(".json")) : undefined;
  if (file) {
    try {
      const cp = JSON.parse(readFileSync(join(cps, file), "utf8")) as {
        cost?: { usd: number; seconds: number };
      };
      return { usd: cp.cost?.usd ?? 0, minutes: (cp.cost?.seconds ?? 0) / 60, why: "cut off" };
    } catch {
      return { usd: 0, minutes: 0, why: "cut off (checkpoint unreadable)" };
    }
  }
  return entries.length ? { usd: 0, minutes: 0, why: "cut off before a checkpoint" } : null;
}

/** Sets an unfinished earlier attempt aside and keeps its cost, so a rerun starts clean. */
function setAside(
  entry: SuiteEntry,
  runDir: string,
): readonly { usd: number; minutes: number; why: string }[] {
  const file = join(runDir, `${entry.id}.attempts.json`);
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as { usd: number; minutes: number; why: string }[])
    : [];
  const dir = join(runDir, entry.id);
  const part = partialOf(dir);
  if (!part) return before;
  const spots = join(runDir, "attempts");
  mkdirSync(spots, { recursive: true });
  renameSync(dir, join(spots, `${entry.id}-${before.length + 1}`));
  const all = [...before, part];
  writeFileSync(file, JSON.stringify(all));
  return all;
}

/** The design step alone (the unstyled set): the style it picked and why. */
/** An entry's profile; on the home PC every game is made on the local profile, as the route does. */
const profileFor = (entry: SuiteEntry, args: { provider: string; profile: string }): string =>
  args.provider === "home-pc" ? "local" : (entry.profile ?? args.profile);

async function designOnly(
  entry: SuiteEntry,
  runDir: string,
  args: { provider: string; profile: string },
): Promise<SuiteRow> {
  const { createMaker } = await import("./make/maker.ts");
  const { envKeys } = await import("./keys.ts");
  const { isProviderId } = await import("./providers/index.ts");
  if (!isProviderId(args.provider)) throw new Error("no such provider");
  const t0 = Date.now();
  const base = {
    id: entry.id,
    request: entry.request,
    mode: entry.mode,
    expect: entry.expect,
    ...(entry.group ? { group: entry.group } : {}),
  };
  const maker = createMaker({ main: { id: args.provider }, keys: envKeys() });
  try {
    const { design, cost } = await maker.design(entry.request, entry.mode, {
      profile: profileFor(entry, args),
    });
    mkdirSync(join(runDir, entry.id), { recursive: true });
    writeFileSync(join(runDir, entry.id, "design.json"), JSON.stringify(design, null, 2));
    return {
      ...base,
      ok: true,
      minutes: (Date.now() - t0) / 60000,
      usd: cost.usd,
      title: design.title,
      family: design.family,
      style: design.style.style,
      design: { style: design.style.style, why: design.style.why, family: design.family },
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      minutes: (Date.now() - t0) / 60000,
      usd: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function runOne(
  entry: SuiteEntry,
  runDir: string,
  args: { provider: string; profile: string; port: number; full: boolean },
  all: readonly SuiteEntry[] = [],
): Promise<SuiteRow> {
  const profile = profileFor(entry, args);
  if (entry.designOnly && !args.full) {
    const row = await designOnly(entry, runDir, args);
    writeFileSync(join(runDir, `${entry.id}.row.json`), JSON.stringify(row));
    console.log(
      `${entry.id}: ${row.ok ? `designed "${row.title}" (${row.style})` : row.error} (${row.usd.toFixed(2)})`,
    );
    return row;
  }
  // a game cut off by a sleep or a crash is made again from the start; what it cost is kept
  const attempts = setAside(entry, runDir);
  const dir = join(runDir, entry.id);
  mkdirSync(dir, { recursive: true });
  const log = createWriteStream(join(runDir, `${entry.id}.log`));
  const t0 = Date.now();
  await new Promise<void>((done) => {
    const child = spawn(
      process.execPath,
      [
        join(import.meta.dirname, "make-cli.ts"),
        entry.request,
        "--mode",
        entry.mode,
        "--profile",
        profile,
        "--provider",
        args.provider,
        "--out",
        dir,
        "--compare",
        // the folders of the games it may be compared with (all of the run, bar its own repeats)
        all.length
          ? peersOf(entry, all)
              .map((p) => join(runDir, p.id))
              .join(",")
          : runDir,
      ],
      {
        cwd: join(ROOT, "ai-service"),
        env: {
          ...process.env,
          INIT_CWD: ROOT,
          // each game's screenshot page on its own port, so games made side by side don't clash
          FORGE_SHOTS_PORT: String(args.port),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("close", () => done());
  });
  log.end();
  const row: SuiteRow = {
    ...rowOf(entry, dir, (Date.now() - t0) / 60000),
    profile,
    ...(entry.group ? { group: entry.group } : {}),
    ...(attempts.length ? { attempts } : {}),
  };
  writeFileSync(join(runDir, `${entry.id}.row.json`), JSON.stringify(row));
  console.log(
    `${entry.id}: ${row.ok ? `made "${row.title}"` : row.error} (${row.usd.toFixed(2)}, ${row.minutes.toFixed(0)} min)`,
  );
  return row;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "claude-subscription" },
      profile: { type: "string" },
      set: { type: "string", default: "families" },
      only: { type: "string" },
      concurrency: { type: "string", default: "2" },
      out: { type: "string" },
      "report-only": { type: "boolean", default: false },
      /** Makes again a game that already has a finished row. */
      again: { type: "boolean", default: false },
      /** Builds design-only entries in full too. */
      full: { type: "boolean", default: false },
      /** Stops after this many games have been started (a batch); run again for the next. */
      batch: { type: "string" },
    },
  });
  const general = values.set === "general";
  const quality = values.set === "quality";
  const suite = general
    ? GENERAL_SUITE
    : quality
      ? QUALITY_SUITE
      : values.set === "art"
        ? ART_SUITE
        : SUITE;
  const day = new Date().toISOString().slice(0, 10);
  const runDir = resolve(
    process.env.INIT_CWD ?? ROOT,
    values.out ??
      join(".forge", "make-runs", general ? `${day}-general` : quality ? `${day}-quality` : day),
  );
  mkdirSync(runDir, { recursive: true });
  const only = values.only?.split(",").map((s) => s.trim());
  const entries = suite.filter((e) => !only || only.includes(e.id));
  const args = {
    provider: values.provider,
    profile: values.profile ?? (general || quality ? "quick" : "standard"),
    full: values.full,
  };

  const rows = new Map<string, SuiteRow>();
  if (values["report-only"]) {
    // only games with no saved row are read again (their time is unknown then)
    for (const e of entries)
      if (!existsSync(join(runDir, `${e.id}.row.json`)))
        rows.set(e.id, rowOf(e, join(runDir, e.id), 0));
  } else {
    console.log(`Making ${entries.length} games into ${runDir}`);
    // a game with a finished row is not made again (a rerun after a sleep carries on), except with --again
    const waiting: SuiteEntry[] = [];
    for (const e of entries) {
      const saved = join(runDir, `${e.id}.row.json`);
      const done = existsSync(saved)
        ? (JSON.parse(readFileSync(saved, "utf8")) as SuiteRow)
        : undefined;
      // a design-only row is finished unless --full asks for the build
      const finished =
        done?.ok === true && (!e.designOnly || values.full ? done.design === undefined : true);
      if (finished && !values.again) rows.set(e.id, done!);
      else waiting.push(e);
    }
    let started = 0;
    const most = values.batch ? Math.max(1, Number(values.batch)) : Infinity;
    const running = new Map<string, Promise<void>>();
    const limit = Math.max(1, Number(values.concurrency) || 1);
    while (waiting.length || running.size) {
      const next = waiting.findIndex(
        (e) => !e.after || rows.has(e.after) || !entries.some((x) => x.id === e.after),
      );
      if (next >= 0 && running.size < limit && started < most) {
        const e = waiting.splice(next, 1)[0]!;
        started++;
        running.set(
          e.id,
          runOne(
            e,
            runDir,
            {
              ...args,
              port: (general ? 5290 : quality ? 5390 : 5190) + suite.indexOf(e),
            },
            quality ? suite : [],
          ).then((row) => {
            rows.set(e.id, row);
            running.delete(e.id);
          }),
        );
        continue;
      }
      if (!running.size) break; // a batch is done, or what is left waits on a game not in this run
      await Promise.race(running.values());
    }
  }
  // every game of the run in the report, the ones made in earlier calls (--only) too
  const reportFile = join(runDir, "report.json");
  const before = new Map(
    (existsSync(reportFile)
      ? (JSON.parse(readFileSync(reportFile, "utf8")) as SuiteRow[])
      : []
    ).map((r) => [r.id, r]),
  );
  const ordered = suite
    .map((e) => {
      const saved = join(runDir, `${e.id}.row.json`);
      return (
        rows.get(e.id) ??
        (existsSync(saved)
          ? (JSON.parse(readFileSync(saved, "utf8")) as SuiteRow)
          : before.get(e.id))
      );
    })
    .filter((r): r is SuiteRow => r !== undefined);
  writeFileSync(join(runDir, "report.json"), `${JSON.stringify(ordered, null, 2)}\n`);
  writeFileSync(join(runDir, "report.md"), reportMd(ordered, args));
  console.log(`\nReport: ${join(runDir, "report.md")}`);
}

if (import.meta.main) await main();
