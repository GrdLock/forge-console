/**
 * Benchmark reports: one JSON file (everything, for comparing later) and one Markdown file
 * (for reading) per run, and a table comparing saved runs.
 */
import type { RequestResult } from "./run.ts";
import { type Summary, type TierScore, failureOf, GATE, TARGET_SECONDS } from "./score.ts";

export interface RunInfo {
  /** e.g. 2026-12-11T0930-claude-subscription-haiku */
  readonly id: string;
  /** ISO time the run started. */
  readonly date: string;
  readonly provider: string;
  readonly model: string;
  /** The recipe format version the kit wrote at the time. */
  readonly formatVersion: number;
}

export interface SavedRun {
  readonly info: RunInfo;
  readonly summary: Summary;
  readonly results: readonly RequestResult[];
}

const usd = (n: number | null) => (n === null ? "–" : `$${n.toFixed(3)}`);

function tierLines(name: string, t: TierScore | null, gate: boolean | null): string[] {
  if (!t) return [];
  const lines = [
    `### ${name}`,
    "",
    `- Playable: **${t.playable} / ${t.requests}** (${t.passRate}%)${gate === null ? "" : gate ? ` — meets the Phase 1 gate (${GATE})` : ` — below the Phase 1 gate (${GATE})`}`,
    `- ${name === "Stretch tier" ? "Feature score" : "Fit score"}: ${t.score} / 100`,
    `- Cost: ${usd(t.usd)} in all, ${usd(t.usdPerGame)} per game, ${usd(t.usdPerPlayable)} per playable game`,
    `- Time: median ${t.medianSeconds} s, 90th percentile ${t.p90Seconds} s; ${t.underTarget} playable within ${TARGET_SECONDS} s`,
  ];
  const failures = Object.entries(t.failures);
  if (failures.length)
    lines.push(`- Not playable: ${failures.map(([k, n]) => `${k} × ${n}`).join(", ")}`);
  return [...lines, ""];
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function toMarkdown(run: SavedRun): string {
  const { info, summary, results } = run;
  const rows = results.map((r) => {
    const checks = r.checks.filter((c) => c.passed).length;
    const why = failureOf(r);
    const detail = r.error?.message ?? r.findings[0]?.message ?? r.notes[0] ?? "";
    return `| ${r.id} | ${r.tier} | ${r.mode} | ${r.playable ? "yes" : "no"} | ${checks}/${r.checks.length} | ${usd(r.cost.usd)} | ${r.seconds.toFixed(0)} s | ${r.cost.turns} | ${cell(why ?? "")} | ${cell(detail.slice(0, 160))} |`;
  });
  return [
    `# Benchmark run ${info.id}`,
    "",
    `Provider **${info.provider}**, model **${info.model}**, recipe format ${info.formatVersion}, started ${info.date}.`,
    "",
    ...tierLines("Core tier", summary.core, summary.gate),
    ...tierLines("Stretch tier", summary.stretch, null),
    "### Requests",
    "",
    "| Request | Tier | Mode | Playable | Checks | Cost | Time | Turns | Failure | Detail |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

/** A table of saved runs, oldest first. */
export function compareRuns(runs: readonly SavedRun[]): string {
  const sorted = [...runs].sort((a, b) => a.info.date.localeCompare(b.info.date));
  const t = (s: TierScore | null, f: (s: TierScore) => string) => (s ? f(s) : "–");
  return [
    "| Run | Model | Format | Core playable | Fit | Cost per game | Cost per playable | Median time | Stretch playable | Stretch score |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...sorted
      .map(({ info, summary: { core, stretch } }) =>
        [
          info.id,
          `${info.provider} ${info.model}`,
          String(info.formatVersion),
          t(core, (s) => `${s.playable}/${s.requests}`),
          t(core, (s) => String(s.score)),
          t(core, (s) => usd(s.usdPerGame)),
          t(core, (s) => usd(s.usdPerPlayable)),
          t(core, (s) => `${s.medianSeconds} s`),
          t(stretch, (s) => `${s.playable}/${s.requests}`),
          t(stretch, (s) => String(s.score)),
        ].join(" | "),
      )
      .map((line) => `| ${line} |`),
    "",
  ].join("\n");
}
