/**
 * Calibrates the blind style judge (session 16, development only): the same forced choice on games
 * whose look is known (the built-in games, and made games whose style the owner's notes name).
 *
 *   node ai-service/src/quality-calibrate.ts [--out dir] [--repeats 2] [--again]
 *
 * Reports how often the judge picks the expected style, and how often it says "cartoon" for a
 * game that is not. Pictures of the built-in games are taken once (software, one browser).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { Bundle } from "@forge/game-lib";
import { type Snapshotter, shotsFor } from "./make/look.ts";
import { JUDGE_STYLES, type JudgeStyle } from "./quality-set.ts";
import { type StyleChoice, styleJudge } from "./quality/judges.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: ".forge/quality/calibration" },
    repeats: { type: "string", default: "2" },
    again: { type: "boolean", default: false },
  },
});
const ROOT = resolve(import.meta.dirname, "../..");
const OUT = resolve(process.env.INIT_CWD ?? ROOT, values.out);
mkdirSync(OUT, { recursive: true });

interface Known {
  readonly id: string;
  /** Where its look is described: a built-in's own notes, or the owner's. */
  readonly why: string;
  readonly expect: readonly JudgeStyle[];
  readonly bundle?: string;
  /** A made game's folder with the look check's pictures. */
  readonly shots?: string;
}

const RUNS = join(ROOT, ".forge", "make-runs");
const KNOWN: readonly Known[] = [
  {
    id: "sparkwing",
    why: "painted WWII air war, realistic",
    expect: ["realistic", "painterly"],
    bundle: "sparkwing",
  },
  {
    id: "wexley",
    why: "dark, realistic museum interior",
    expect: ["dark", "realistic", "gritty"],
    bundle: "wexley",
  },
  { id: "whizzwood", why: "bright cartoon kart racer", expect: ["cartoon"], bundle: "whizzwood" },
  {
    id: "tansy",
    why: "cartoon storybook adventure",
    expect: ["cartoon", "painterly"],
    bundle: "tansy",
  },
  { id: "lumi", why: "cartoon platformer", expect: ["cartoon"], bundle: "lumi" },
  {
    id: "fox-watercolour",
    why: "watercolour fox platformer (session 15 remake)",
    expect: ["painterly"],
    shots: join(RUNS, "s15b-firstplay", "fox-watercolour", "fox-watercolour"),
  },
  {
    id: "fox-gritty",
    why: "gritty fox platformer (session 15 remake)",
    expect: ["gritty", "dark"],
    shots: join(RUNS, "s15b-firstplay", "fox-gritty", "fox-gritty"),
  },
  {
    id: "pixel-knight",
    why: "pixel-art knight platformer",
    expect: ["pixel"],
    shots: join(RUNS, "2026-12-15", "pixel-platformer"),
  },
  {
    id: "inkbound",
    why: "ink-drawn card battler",
    expect: ["ink", "painterly"],
    shots: join(RUNS, "general-quick", "cards"),
  },
];

function shotsOf(folder: string): string[] {
  const game = readdirSync(folder, { withFileTypes: true }).find(
    (d) => d.isDirectory() && existsSync(join(folder, d.name, "shots")),
  );
  if (!game) return [];
  const dir = join(folder, game.name, "shots");
  return readdirSync(dir)
    .filter((n) => /^look-\d+\.png$/.test(n))
    .sort()
    .map((n) => readFileSync(join(dir, n)).toString("base64"));
}

async function picturesOf(k: Known): Promise<string[]> {
  if (k.shots) return shotsOf(k.shots).slice(0, 4);
  const names = [0, 1, 2, 3].map((i) => join(OUT, `${k.id}-${i}.png`));
  if (!values.again && names.every((n) => existsSync(n)))
    return names.map((n) => readFileSync(n).toString("base64"));
  const tools = (await import(
    pathToFileURL(resolve(import.meta.dirname, "../../scripts/shots/snapshotter.ts")).href
  )) as { playwrightSnapshotter(o: { full: boolean }): Snapshotter; levelsOf(b: Bundle): string[] };
  const bundle = JSON.parse(
    readFileSync(join(ROOT, ".forge", "games-built", `${k.bundle}.forge.json`), "utf8"),
  ) as Bundle;
  const shots = shotsFor(tools.levelsOf(bundle).slice(0, 12), 4);
  const taken = await tools.playwrightSnapshotter({ full: true }).shoot(bundle, shots);
  taken.forEach((p, i) => writeFileSync(names[i]!, Buffer.from(p, "base64")));
  return taken;
}

interface Result {
  readonly id: string;
  readonly expect: readonly JudgeStyle[];
  readonly picks: readonly StyleChoice[];
  readonly hits: number;
  readonly cartoon: number;
}
const results: Result[] = [];
let usd = 0;
for (const k of KNOWN) {
  const pics = await picturesOf(k);
  if (!pics.length) {
    console.log(`${k.id}: no pictures`);
    continue;
  }
  const picks: StyleChoice[] = [];
  for (let r = 0; r < Number(values.repeats); r++)
    for (const order of [JUDGE_STYLES, [...JUDGE_STYLES].reverse()] as const) {
      const j = await styleJudge(pics, order);
      usd += j.cost.usd;
      picks.push(j.value);
    }
  const hits = picks.filter((p) => k.expect.includes(p.first)).length;
  results.push({
    id: k.id,
    expect: k.expect,
    picks,
    hits,
    cartoon: picks.filter((p) => p.first === "cartoon").length,
  });
  console.log(
    `${k.id}: expected ${k.expect.join("/")}, picked ${picks.map((p) => p.first).join(", ")}`,
  );
}
const asked = results.reduce((n, r) => n + r.picks.length, 0);
const hit = results.reduce((n, r) => n + r.hits, 0);
const notCartoon = results.filter((r) => !r.expect.includes("cartoon"));
const wrongCartoon = notCartoon.reduce((n, r) => n + r.cartoon, 0);
const notCartoonAsked = notCartoon.reduce((n, r) => n + r.picks.length, 0);
const md = [
  "# Style judge calibration",
  "",
  `${hit} of ${asked} picks were the expected style. On games that are not cartoon the judge said cartoon ${wrongCartoon} of ${notCartoonAsked} times. Judge cost $${usd.toFixed(2)}.`,
  "",
  "| Game | Known look | Expected | Picks (first, then second) | Right |",
  "| --- | --- | --- | --- | --- |",
  ...results.map(
    (r) =>
      `| ${r.id} | ${KNOWN.find((k) => k.id === r.id)!.why} | ${r.expect.join(" / ")} | ${r.picks.map((p) => `${p.first} (${p.second}, ${p.confidence.toFixed(1)})`).join("; ")} | ${r.hits} of ${r.picks.length} |`,
  ),
];
writeFileSync(join(OUT, "calibration.md"), `${md.join("\n")}\n`);
writeFileSync(join(OUT, "calibration.json"), JSON.stringify(results, null, 1));
console.log(md.slice(0, 3).join("\n"));
process.exit(0);
