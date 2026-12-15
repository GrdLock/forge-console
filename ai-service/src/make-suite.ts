/**
 * The measured set (session 14): requests made end to end with real AI through `pnpm make`, one
 * folder each, and a report of what came out (development only):
 *
 *   pnpm make:suite [--provider claude-subscription] [--profile standard] [--only a,b]
 *                   [--concurrency 2] [--out .forge/make-runs/<date>] [--report-only]
 *
 * Questions are answered with each first option (as a player who just presses A would).
 * `space-b` waits for `space-a`, so the variety check can compare the two. The report
 * (`report.md`, `report.json`) has per game: the family, style and title, levels kept, what the
 * bot found per level, the look check's verdict, warnings, cost and time.
 */
import { spawn } from "node:child_process";
import {
  createWriteStream,
  rmSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "../..");

export interface SuiteEntry {
  readonly id: string;
  readonly request: string;
  readonly mode: "adult" | "kid";
  /** What the game should be: its family, and what to look for. */
  readonly expect: string;
  /** Another entry that must be made first (the variety check compares them). */
  readonly after?: string;
}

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
}
interface MakeReport {
  readonly design: { title: string; family: string; style: { style: string }; levels: unknown[] };
  readonly levels: readonly LevelReport[];
  readonly dropped: readonly string[];
  readonly warnings: readonly string[];
  readonly steps: readonly { step: string; ok: boolean; seconds: number }[];
  readonly cost: { usd: number; turns: number };
  readonly look: { matchesRequest: string; styleMatches: boolean } | null;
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

export function reportMd(
  rows: readonly SuiteRow[],
  options: { provider: string; profile: string },
): string {
  const total = rows.reduce((n, r) => n + r.usd, 0);
  const made = rows.filter((r) => r.ok).length;
  const lines = [
    `# Make suite: ${options.provider}, ${options.profile} profile`,
    "",
    `${made} of ${rows.length} games made, $${total.toFixed(2)} in all (the subscription's figure is an estimate).`,
    "",
    "| Game | Mode | Made | Family / style | Title | Levels kept | Bot per level | Fix rounds | Look | Cost | Time |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.mode} | ${r.ok ? "yes" : `no: ${cell(r.error)}`} | ${cell(r.family ?? "")}${r.style ? ` / ${r.style}` : ""} | ${cell(r.title ?? "")} | ${r.levels ?? ""} | ${cell(r.bot ?? "")} | ${r.fixRounds ?? ""} | ${cell(r.look ?? "")} | $${r.usd.toFixed(2)} | ${r.minutes.toFixed(0)} min |`,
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

async function runOne(
  entry: SuiteEntry,
  runDir: string,
  args: { provider: string; profile: string },
): Promise<SuiteRow> {
  const dir = join(runDir, entry.id);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, "failed.json"), { force: true }); // a rerun's own result counts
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
        args.profile,
        "--provider",
        args.provider,
        "--out",
        dir,
        "--compare",
        runDir,
      ],
      {
        cwd: join(ROOT, "ai-service"),
        env: {
          ...process.env,
          INIT_CWD: ROOT,
          // each game's screenshot page on its own port, so games made side by side don't clash
          FORGE_SHOTS_PORT: String(5190 + SUITE.findIndex((e) => e.id === entry.id)),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("close", () => done());
  });
  log.end();
  const row = rowOf(entry, dir, (Date.now() - t0) / 60000);
  writeFileSync(join(runDir, `${entry.id}.row.json`), JSON.stringify(row));
  console.log(
    `${entry.id}: ${row.ok ? `made "${row.title}"` : row.error} ($${row.usd.toFixed(2)}, ${row.minutes.toFixed(0)} min)`,
  );
  return row;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "claude-subscription" },
      profile: { type: "string", default: "standard" },
      only: { type: "string" },
      concurrency: { type: "string", default: "2" },
      out: { type: "string" },
      "report-only": { type: "boolean", default: false },
    },
  });
  const day = new Date().toISOString().slice(0, 10);
  const runDir = resolve(
    process.env.INIT_CWD ?? ROOT,
    values.out ?? join(".forge", "make-runs", day),
  );
  mkdirSync(runDir, { recursive: true });
  const only = values.only?.split(",").map((s) => s.trim());
  const entries = SUITE.filter((e) => !only || only.includes(e.id));
  const args = { provider: values.provider, profile: values.profile };

  const rows = new Map<string, SuiteRow>();
  if (values["report-only"]) {
    // only games with no saved row are read again (their time is unknown then)
    for (const e of entries)
      if (!existsSync(join(runDir, `${e.id}.row.json`)))
        rows.set(e.id, rowOf(e, join(runDir, e.id), 0));
  } else {
    console.log(`Making ${entries.length} games into ${runDir}`);
    const waiting = [...entries];
    const running = new Map<string, Promise<void>>();
    const limit = Math.max(1, Number(values.concurrency) || 1);
    while (waiting.length || running.size) {
      const next = waiting.findIndex(
        (e) => !e.after || rows.has(e.after) || !entries.some((x) => x.id === e.after),
      );
      if (next >= 0 && running.size < limit) {
        const e = waiting.splice(next, 1)[0]!;
        running.set(
          e.id,
          runOne(e, runDir, args).then((row) => {
            rows.set(e.id, row);
            running.delete(e.id);
          }),
        );
        continue;
      }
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
  const ordered = SUITE.map((e) => {
    const saved = join(runDir, `${e.id}.row.json`);
    return (
      rows.get(e.id) ??
      (existsSync(saved) ? (JSON.parse(readFileSync(saved, "utf8")) as SuiteRow) : before.get(e.id))
    );
  }).filter((r): r is SuiteRow => r !== undefined);
  writeFileSync(join(runDir, "report.json"), `${JSON.stringify(ordered, null, 2)}\n`);
  writeFileSync(join(runDir, "report.md"), reportMd(ordered, args));
  console.log(`\nReport: ${join(runDir, "report.md")}`);
}

if (import.meta.main) await main();
