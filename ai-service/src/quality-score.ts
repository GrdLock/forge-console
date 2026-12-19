/**
 * Scores the quality tier (session 16, development only):
 *
 *   node ai-service/src/quality-score.ts <run folder[:profile]>… [--out dir]
 *        [--judges style,art,pairs,depth | none] [--again] [--set quality|families|general|art]
 *
 * Reads the games each folder holds (the suite's layout, or any folder of `make-report.json`s),
 * works out the gates, cost and time without any AI call, and with `--judges` also runs the blind
 * judges (style forced choice, art, pair difference, depth of games of their own) on the pictures
 * the look check kept. Judgments are cached in the out folder, so a second run judges the same
 * ones; `--again` asks again. Writes `quality.json` and `quality.md`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import REFERENCE_PRINTS from "./examples/fingerprints.json" with { type: "json" };
import type { Fingerprint } from "./make/variety.ts";
import { conceptDistance, conceptPasses } from "./make/concept.ts";
import { styleHint } from "./style.ts";
import { type Cost, NO_COST, addCost } from "./types.ts";
import { ACCEPT, JUDGE_STYLES, type JudgeStyle, QUALITY_SUITE } from "./quality-set.ts";
import {
  ART_QUESTIONS,
  type ArtScores,
  artJudge,
  depthJudge,
  designSummary,
  pairJudge,
  type PairVerdict,
  styleJudge,
  stylePasses,
  type StyleChoice,
  type DepthVerdict,
} from "./quality/judges.ts";
import {
  type Card,
  type GameRecord,
  cardOf,
  loadGames,
  lookPictures,
  passes,
  profileSummaries,
} from "./quality/card.ts";
import { qualityMd } from "./quality/report.ts";
import { GENERAL_SUITE, SUITE, ART_SUITE } from "./make-suite.ts";

export interface Judgment {
  style?: { choices: [StyleChoice, StyleChoice]; asked: string; pass: boolean };
  art?: ArtScores;
  depth?: DepthVerdict;
}
export interface PairJudgment {
  a: string;
  b: string;
  orders: [PairVerdict, PairVerdict];
  concept: { findings: readonly string[]; passes: boolean };
}
export interface QualityData {
  readonly cards: readonly Card[];
  readonly judgments: Readonly<Record<string, Judgment>>;
  readonly pairs: Readonly<Record<string, PairJudgment>>;
  readonly judgeUsd: number;
}

const STYLE_OF: Record<string, JudgeStyle> = {
  cartoon: "cartoon",
  realistic: "realistic",
  gritty: "gritty",
  pixel: "pixel",
  painterly: "painterly",
  dark: "dark",
  minimal: "neon",
};

const keyOf = (g: GameRecord) => `${g.source}/${g.id}`;

/** The style a game's request names: the suite's own word, or the words of the request. */
export function askedOf(g: GameRecord): JudgeStyle | null {
  const a = g.entry?.asked as JudgeStyle | undefined;
  if (a) return a;
  const hint = styleHint(g.request);
  return hint ? (STYLE_OF[hint.style] ?? null) : null;
}

const cardKey = (c: Card) => keyOf(c.game);
const mean = (s: ArtScores) =>
  Object.keys(ART_QUESTIONS).reduce((n, k) => n + s[k as keyof typeof ART_QUESTIONS], 0) /
  Object.keys(ART_QUESTIONS).length;
export const artMean = mean;

async function some<T>(list: readonly T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < list.length) await f(list[i++]!);
    }),
  );
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      judges: { type: "string", default: "none" },
      again: { type: "boolean", default: false },
      set: { type: "string", default: "quality" },
      pair: { type: "string", multiple: true },
    },
  });
  const here = process.env.INIT_CWD ?? process.cwd();
  const suite =
    values.set === "quality" ? [...QUALITY_SUITE] : [...SUITE, ...GENERAL_SUITE, ...ART_SUITE];
  const folders = positionals.map((p) => {
    const [dir, profile] = p.split(":") as [string, string | undefined];
    return { dir: resolve(here, dir), profile };
  });
  if (!folders.length) throw new Error("give at least one run folder (folder[:profile])");
  const out = resolve(here, values.out ?? join(folders[0]!.dir, "quality"));
  mkdirSync(out, { recursive: true });

  const games = folders.flatMap((f) => loadGames(f.dir, suite, f.profile));
  const prints = [
    ...(REFERENCE_PRINTS as Fingerprint[]),
    ...games.map((g) => g.report.fingerprint),
  ];
  const cards = games.map((g) => cardOf(g, prints));

  const judgeFile = join(out, "judgments.json");
  const saved = existsSync(judgeFile)
    ? (JSON.parse(readFileSync(judgeFile, "utf8")) as {
        judgments: Record<string, Judgment>;
        pairs: Record<string, PairJudgment>;
        judgeUsd: number;
      })
    : { judgments: {}, pairs: {}, judgeUsd: 0 };
  const judgments = saved.judgments;
  const pairs = saved.pairs;
  let spent: Cost = { ...NO_COST, usd: saved.judgeUsd };
  const save = () =>
    writeFileSync(judgeFile, JSON.stringify({ judgments, pairs, judgeUsd: spent.usd }, null, 1));

  const which = new Set(values.judges === "none" ? [] : values.judges.split(","));
  const withPictures = cards
    .map((c) => ({ c, pics: lookPictures(c.game).slice(0, 5) }))
    .filter((x) => x.pics.length > 0);
  const picsOf = new Map(withPictures.map((x) => [cardKey(x.c), x.pics]));

  // style (forced choice, both orders of the list) and art
  if (which.has("style") || which.has("art"))
    await some(withPictures, 2, async ({ c, pics }) => {
      const k = cardKey(c);
      const j = (judgments[k] ??= {});
      const asked = askedOf(c.game);
      try {
        if (which.has("style") && asked && (values.again || !j.style)) {
          const forward = await styleJudge(pics, JUDGE_STYLES);
          const backward = await styleJudge(pics, [...JUDGE_STYLES].reverse());
          spent = addCost(addCost(spent, forward.cost), backward.cost);
          j.style = {
            choices: [forward.value, backward.value],
            asked,
            pass:
              stylePasses(forward.value, ACCEPT[asked]) &&
              stylePasses(backward.value, ACCEPT[asked]),
          };
        }
        if (which.has("art") && (values.again || !j.art)) {
          const a = await artJudge(
            pics,
            `${c.game.report.design.style.style} (${c.game.report.design.style.note})`,
          );
          spent = addCost(spent, a.cost);
          j.art = a.value;
        }
      } catch (e) {
        console.log(`${k}: ${String(e)}`);
      }
      save();
      console.log(`${k}: judged`);
    });

  // depth of games of their own
  if (which.has("depth"))
    await some(
      withPictures.filter((x) => x.c.game.report.design.family === "custom"),
      2,
      async ({ c, pics }) => {
        const k = cardKey(c);
        const j = (judgments[k] ??= {});
        if (j.depth && !values.again) return;
        const numbers = c.game.report.levels
          .map(
            (l) =>
              `${l.level}: ${l.won ? `won in ${l.seconds ?? "?"} s` : "not won"}; unassisted ${l.general?.unassisted ? (l.general.unassisted.won ? "won" : l.general.unassisted.lost ? "lost" : "neither") : "?"}, hurt ${l.general?.unassisted?.hurt ?? "?"}; facts ${JSON.stringify(l.general?.facts ?? {})}`,
          )
          .join("\n");
        try {
          const d = await depthJudge(designSummary(c.game.report.design), numbers, pics);
          spent = addCost(spent, d.cost);
          j.depth = d.value;
        } catch (e) {
          console.log(`${k}: ${String(e)}`);
        }
        save();
      },
    );

  // pairs: two games of one pair id, in both orders
  const named: [string, string, string][] = [
    ...new Set(cards.map((c) => c.game.entry?.pair).filter((p): p is string => !!p)),
  ].map((id) => [id, `${id}-a`, `${id}-b`] as [string, string, string]);
  // ad hoc pairs from the command line: --pair idA:idB
  for (const p of values.pair ?? []) {
    const [x, y] = p.split(":") as [string, string];
    named.push([`${x}+${y}`, x, y]);
  }
  for (const [id, aId, bId] of named) {
    const a = cards.find((c) => c.game.id === aId);
    const b = cards.find((c) => c.game.id === bId);
    if (!a || !b) continue;
    const concept = conceptDistance(a.game.report.design, b.game.report.design, true);
    const had = pairs[id];
    const base = { findings: concept.findings, passes: conceptPasses(concept) };
    if (which.has("pairs") && (values.again || !had)) {
      const pa = picsOf.get(cardKey(a)) ?? [];
      const pb = picsOf.get(cardKey(b)) ?? [];
      const sa = designSummary(a.game.report.design);
      const sb = designSummary(b.game.report.design);
      try {
        const one = await pairJudge({ summary: sa, pictures: pa }, { summary: sb, pictures: pb });
        const two = await pairJudge({ summary: sb, pictures: pb }, { summary: sa, pictures: pa });
        spent = addCost(addCost(spent, one.cost), two.cost);
        pairs[id] = { orders: [one.value, two.value], concept: base, a: aId, b: bId };
      } catch (e) {
        console.log(`${id}: ${String(e)}`);
      }
      save();
    } else if (had) pairs[id] = { ...had, concept: base, a: aId, b: bId };
  }

  const data: QualityData = { cards, judgments, pairs, judgeUsd: spent.usd };
  writeFileSync(
    join(out, "quality.json"),
    `${JSON.stringify(
      {
        games: cards.map((c) => ({
          id: cardKey(c),
          profile: c.game.profile,
          gates: c.gates,
          passes: passes(c.gates),
          usd: c.cost.total.usd,
          apiLow: c.cost.total.apiLow,
          apiHigh: c.cost.total.apiHigh,
          firstPlay: c.firstPlay,
          finished: c.finished,
          varietyAgainst: c.varietyAgainst,
        })),
        profiles: profileSummaries(cards),
        judgments,
        pairs,
        judgeUsd: spent.usd,
      },
      null,
      1,
    )}\n`,
  );
  writeFileSync(join(out, "quality.md"), qualityMd(data));
  console.log(
    `\nReport: ${join(out, "quality.md")} (${cards.length} games, judges $${spent.usd.toFixed(2)})`,
  );
}

if (import.meta.main) {
  await main();
  process.exit(0);
}
