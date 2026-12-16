/**
 * Scores how made games look (session 15, development only):
 *
 *   node ai-service/src/art-score.ts score <game.forge.json…> [--out dir] [--again]
 *   node ai-service/src/art-score.ts compare <old.forge.json> <new.forge.json> […pairs] [--out dir]
 *
 * `score` gives each game 1 to 5 on six questions, strictly (5 is "an artist made this").
 * `compare` is blind: the same moments of the same game, old art and new, in both orders.
 * Pictures are kept in the out folder, so a second run judges the same ones.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import type { Bundle } from "@forge/game-lib";
import { encodePng, sheet } from "@forge/art-kit";
import { z } from "zod";
import { readPicture } from "./art/png.ts";
import { agentSdkRunner } from "./loop/agent-sdk-runner.ts";
import { type Snapshotter, shotsFor } from "./make/look.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: ".forge/art-score" },
    shots: { type: "string", default: "4" },
    again: { type: "boolean", default: false },
  },
});
const [what = "score", ...files] = positionals;
const OUT = resolve(values.out);
mkdirSync(OUT, { recursive: true });

export const QUESTIONS = {
  style: "the style shows: it plainly looks made in the style asked for",
  drawn: "drawn well: forms, light and detail, not flat shapes, blobs or bare boxes",
  clear: "recognisable: each thing is plainly what it is meant to be",
  hero: "the hero and the dangers are easy to see against what is behind them",
  places: "places differ from each other and feel like somewhere",
  text: "words and numbers are easy to read, with nothing on top of them",
} as const;
type Scores = Record<keyof typeof QUESTIONS, number>;
interface Row {
  readonly id: string;
  readonly title: string;
  readonly style: string;
  readonly scores: Scores;
  readonly why: string;
}

const tools = (await import(
  pathToFileURL(resolve(import.meta.dirname, "../../scripts/shots/snapshotter.ts")).href
)) as { playwrightSnapshotter(o: { full: boolean }): Snapshotter; levelsOf(b: Bundle): string[] };
const snapshotter = tools.playwrightSnapshotter({ full: true });

const idOf = (file: string) => {
  const up = dirname(resolve(file));
  const run =
    basename(up) === "games-built" ? "builtin" : `${basename(dirname(up))}-${basename(up)}`;
  return `${run}-${basename(file).replace(".forge.json", "")}`;
};
const deflate = (d: Uint8Array) => deflateSync(d, { level: 6 });

interface Game {
  readonly id: string;
  readonly title: string;
  readonly style: string;
  readonly pictures: string[];
}
const TIMES: Record<string, string> = {
  "builtin-sparkwing": "realistic, a painted WWII air war",
  "builtin-wexley": "dark and realistic, an old museum at night",
  "builtin-lumi": "cartoon",
  "builtin-tansy": "cartoon storybook",
  "builtin-whizzwood": "cartoon",
};
async function load(file: string): Promise<Game> {
  const id = idOf(file);
  const bundle = JSON.parse(readFileSync(file, "utf8")) as Bundle;
  const levels = tools.levelsOf(bundle).slice(0, 12);
  const shots = shotsFor(levels, Number(values.shots));
  const names = shots.map((s, i) => join(OUT, `${id}-${i}.png`));
  if (values.again || !names.every((n) => existsSync(n))) {
    const shoot = () => snapshotter.shoot(bundle, shots);
    const taken = await shoot().catch(shoot);
    taken.forEach((p, i) => writeFileSync(names[i]!, Buffer.from(p, "base64")));
  }
  const report = join(dirname(file), bundle.manifest.id, "make-report.json");
  const style = existsSync(report)
    ? (
        JSON.parse(readFileSync(report, "utf8")) as {
          design: { style: { style: string; note: string } };
        }
      ).design.style
    : undefined;
  return {
    id,
    title: bundle.manifest.title,
    style: style ? `${style.style} (${style.note})` : (TIMES[id] ?? "not said"),
    pictures: names.map((n) => readFileSync(n).toString("base64")),
  };
}

const scoreShape = Object.fromEntries(
  Object.entries(QUESTIONS).map(([k, q]) => [k, z.number().int().min(1).max(5).describe(q)]),
);

async function scoreOne(g: Game): Promise<Row> {
  let got: (Scores & { why: string }) | undefined;
  await agentSdkRunner({ model: "opus" }).run({
    system: {
      stable: `You are the art director of a games magazine, scoring how games look. Be strict and use the whole scale:
5: an artist clearly made this; it could be sold as it is.
4: good, with small faults.
3: fine for a small free game; plain, but it holds together.
2: weak: flat or blobby shapes, placeholder art, a style only hinted at by its colours.
1: broken, empty or unreadable.
Coloured circles and rectangles standing for things are 2 at best for "drawn", however tidy. Score only what you see.`,
      extra: "Call score once.",
    },
    prompt: `Four pictures from one game, in order. The style asked for: ${g.style}. Score each question:\n${Object.entries(
      QUESTIONS,
    )
      .map(([k, q]) => `- ${k}: ${q}`)
      .join("\n")}`,
    images: g.pictures,
    tools: [
      {
        name: "score",
        description: "The scores.",
        input: { ...scoreShape, why: z.string().max(500).describe("The main faults, plainly") },
        run: (a) => {
          got = a as unknown as Scores & { why: string };
          return { content: "ok", done: true };
        },
      },
    ],
    budget: { maxTurns: 6, maxUsd: 2, maxSeconds: 300 },
    effort: "medium",
  });
  if (!got) throw new Error(`${g.id}: no score`);
  const { why, ...scores } = got;
  return { id: g.id, title: g.title, style: g.style, scores, why };
}

const mean = (s: Scores) =>
  Object.values(s).reduce((a, b) => a + b, 0) / Object.keys(QUESTIONS).length;

/** Runs jobs a few at a time, in order. */
async function some<T, R>(list: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < list.length) {
        const k = i++;
        out[k] = await f(list[k]!);
      }
    }),
  );
  return out;
}

if (what === "score") {
  // one browser at a time: it is what keeps a PC busy
  const loaded = await some(files, 1, (f) =>
    load(f).catch((e: unknown) => {
      console.log(`${f}: no pictures (${String(e).split("\n")[0]})`);
      return null;
    }),
  );
  const games = loaded.filter((g) => g !== null);
  const rows = await some(games, 4, scoreOne);
  writeFileSync(join(OUT, "scores.json"), JSON.stringify(rows, null, 1));
  console.log(`| Game | ${Object.keys(QUESTIONS).join(" | ")} | Mean |`);
  console.log(`| --- |${" --- |".repeat(Object.keys(QUESTIONS).length + 1)}`);
  for (const r of [...rows].sort((a, b) => mean(b.scores) - mean(a.scores)))
    console.log(
      `| ${r.id} | ${Object.keys(QUESTIONS)
        .map((k) => r.scores[k as keyof Scores])
        .join(" | ")} | ${mean(r.scores).toFixed(1)} |`,
    );
  for (const r of rows) console.log(`${r.id}: ${r.why}`);
  const pics = games.flatMap((g) => g.pictures.map((p) => readPicture(Buffer.from(p, "base64"))));
  writeFileSync(
    join(OUT, "sheet.png"),
    encodePng(
      sheet(pics, { columns: Number(values.shots), cell: 400, ground: "#202028" }),
      deflate,
    ),
  );
} else if (what === "compare") {
  let won = 0;
  const pairs = Array.from({ length: files.length >> 1 }, (_, i) => [
    files[i * 2]!,
    files[i * 2 + 1]!,
  ]);
  const loaded = await some(pairs, 1, async ([a, b]) => [await load(a!), await load(b!)] as const);
  const results = await some(loaded, 3, async ([old, now]) => {
    const pick = async (x: Game, y: Game): Promise<{ better: string; why: string }> => {
      let got: { better: string; why: string } | undefined;
      const n = x.pictures.length;
      await agentSdkRunner({ model: "opus" }).run({
        system: {
          stable:
            "You are an art director. One game was painted twice, and you see the same moments of both. Pick the version you would sell: better drawn, truer to the style asked for, and still easy to play.",
          extra: "Call choose once.",
        },
        prompt: `The style asked for: ${old.style}. The first ${n} pictures are version "a", the next ${n} are version "b", the same moments in the same order.`,
        images: [...x.pictures, ...y.pictures],
        tools: [
          {
            name: "choose",
            description: "Your choice.",
            input: { better: z.enum(["a", "b"]), why: z.string().max(300) },
            run: (v) => {
              got = v as { better: string; why: string };
              return { content: "ok", done: true };
            },
          },
        ],
        budget: { maxTurns: 6, maxUsd: 2, maxSeconds: 300 },
        effort: "medium",
      });
      if (!got) throw new Error(`${old.id}: no choice`);
      return got;
    };
    // a judge that answers nothing is asked once more
    const one = await pick(old, now).catch(() => pick(old, now));
    const two = await pick(now, old).catch(() => pick(now, old));
    const wins = (one.better === "b" ? 1 : 0) + (two.better === "a" ? 1 : 0);
    console.log(`${old.title}: new art won ${wins} of 2. ${one.why} / ${two.why}`);
    won += wins === 2 ? 1 : 0;
    const pics = [...old.pictures, ...now.pictures].map((p) =>
      readPicture(Buffer.from(p, "base64")),
    );
    writeFileSync(
      join(OUT, `pair-${old.id}.png`),
      encodePng(
        sheet(pics, { columns: old.pictures.length, cell: 480, ground: "#202028" }),
        deflate,
      ),
    );
    return { game: old.id, wins, why: [one.why, two.why] };
  });
  writeFileSync(join(OUT, "pairs.json"), JSON.stringify(results, null, 1));
  console.log(`the new art wins ${won} of ${pairs.length} (a win is both orders)`);
}
process.exit(0);
