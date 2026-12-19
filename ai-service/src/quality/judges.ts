/**
 * The quality tier's blind judges (session 16, development only): each is shown pictures (and, for
 * pairs and depth, a short account of the design) and told nothing about the request, so it can't
 * say what it was told to say. Opus, both orders, strict.
 */
import { z } from "zod";
import { agentSdkRunner } from "../loop/agent-sdk-runner.ts";
import { type Cost, NO_COST, addCost } from "../types.ts";
import type { Design } from "../make/design.ts";
import { JUDGE_STYLES, type JudgeStyle } from "../quality-set.ts";

export const ART_QUESTIONS = {
  style: "the style shows: it plainly looks made in the style asked for",
  drawn: "drawn well: forms, light and detail, not flat shapes, blobs or bare boxes",
  clear: "recognisable: each thing is plainly what it is meant to be",
  hero: "the hero and the dangers are easy to see against what is behind them",
  places: "places differ from each other and feel like somewhere",
  text: "words and numbers are easy to read, with nothing on top of them",
} as const;

export const ART_SYSTEM = `You are the art director of a games magazine, scoring how games look. Be strict and use the whole scale:
5: an artist clearly made this; it could be sold as it is.
4: good, with small faults.
3: fine for a small free game; plain, but it holds together.
2: weak: flat or blobby shapes, placeholder art, a style only hinted at by its colours.
1: broken, empty or unreadable.
Coloured circles and rectangles standing for things are 2 at best for "drawn", however tidy. Score only what you see.`;

/** What a judge call spent. */
export interface Judged<T> {
  readonly value: T;
  readonly cost: Cost;
}

async function ask<T>(options: {
  system: string;
  prompt: string;
  images: readonly string[];
  tool: string;
  input: z.ZodRawShape;
}): Promise<Judged<T>> {
  let got: T | undefined;
  const run = () =>
    agentSdkRunner({ model: "opus" }).run({
      system: { stable: options.system, extra: `Call ${options.tool} once.` },
      prompt: options.prompt,
      images: [...options.images],
      tools: [
        {
          name: options.tool,
          description: "Your answer.",
          input: options.input,
          run: (a) => {
            got = a as unknown as T;
            return { content: "ok", done: true };
          },
        },
      ],
      budget: { maxTurns: 6, maxUsd: 2, maxSeconds: 300 },
      effort: "medium",
    });
  let cost = NO_COST;
  // a judge that answers nothing is asked once more
  for (let i = 0; i < 2 && got === undefined; i++) cost = addCost(cost, (await run()).cost);
  if (got === undefined) throw new Error(`${options.tool}: no answer`);
  return { value: got, cost };
}

// ---- style: a forced choice -----------------------------------------------------------------

const STYLE_WORDS: Record<JudgeStyle, string> = {
  realistic: "realistic: lifelike light, detail and proportions, a real-world look",
  gritty: "gritty: worn, dirty, harsh, rusted or scarred, muted and rough",
  pixel: "pixel: visible chunky pixels and a small palette, like an old console",
  painterly: "painterly: brush, watercolour or gouache, soft painted edges",
  ink: "ink: black-and-white or two-colour line and wash drawing, like comic or etching",
  cartoon: "cartoon: bright, rounded, outlined, friendly shapes",
  lowpoly: "lowpoly: faceted flat-shaded 3D forms",
  neon: "neon: glowing lines or shapes on a dark ground, minimal",
  dark: "dark: night, shadow and gloom, a moody low-light look",
  other: "other: none of these",
};

export interface StyleChoice {
  readonly first: JudgeStyle;
  readonly second: JudgeStyle;
  readonly confidence: number;
  readonly why: string;
}

/** The judge sees only pictures and the list (in `order`), never the request. */
export function styleJudge(
  pictures: readonly string[],
  order: readonly JudgeStyle[] = JUDGE_STYLES,
): Promise<Judged<StyleChoice>> {
  const style = z.enum(JUDGE_STYLES as unknown as [JudgeStyle, ...JudgeStyle[]]);
  return ask<StyleChoice>({
    system:
      "You are shown pictures from one video game. Say which look the game is drawn in. Judge the pictures as drawn, not what the game is about.",
    prompt: `${pictures.length} pictures from one game. Pick the look from this list, and a second choice:\n${order.map((s) => `- ${STYLE_WORDS[s]}`).join("\n")}\nGive your confidence (0 to 1) that your first choice is right.`,
    images: pictures,
    tool: "pick",
    input: {
      first: style,
      second: style,
      confidence: z.number().min(0).max(1),
      why: z.string().max(300),
    },
  });
}

/** Whether a choice meets the style asked: the first choice, or the second when unsure. */
export function stylePasses(choice: StyleChoice, accept: readonly JudgeStyle[]): boolean {
  return (
    accept.includes(choice.first) || (accept.includes(choice.second) && choice.confidence < 0.7)
  );
}

// ---- art ---------------------------------------------------------------------------------------

export type ArtScores = Record<keyof typeof ART_QUESTIONS, number> & { why: string };

export function artJudge(
  pictures: readonly string[],
  styleAsked: string,
): Promise<Judged<ArtScores>> {
  const shape = Object.fromEntries(
    Object.entries(ART_QUESTIONS).map(([k, q]) => [k, z.number().int().min(1).max(5).describe(q)]),
  );
  return ask<ArtScores>({
    system: ART_SYSTEM,
    prompt: `${pictures.length} pictures from one game, in order. The style asked for: ${styleAsked}. Score each question:\n${Object.entries(
      ART_QUESTIONS,
    )
      .map(([k, q]) => `- ${k}: ${q}`)
      .join("\n")}`,
    images: pictures,
    tool: "score",
    input: { ...shape, why: z.string().max(500).describe("The main faults, plainly") },
  });
}

// ---- pairs -------------------------------------------------------------------------------------

/** A short account of a design, with no title lines that could give the pair away. */
export const designSummary = (d: Design): string =>
  [
    `Title: ${d.title}`,
    `Premise: ${d.premise}`,
    `Hero and cast: ${d.cast.map((c) => `${c.name} (${c.role})`).join("; ") || "none"}`,
    `Setting: ${d.world.setting}; tone: ${d.world.tone}`,
    `Style: ${d.style.style} (${d.style.note})`,
    `Levels: ${d.levels.map((l) => `${l.name} [${l.signature}]`).join("; ")}`,
  ].join("\n");

export interface PairVerdict {
  /** 5: clearly different games; 1: versions of one game. */
  readonly different: number;
  readonly why: string;
}

export function pairJudge(
  first: { summary: string; pictures: readonly string[] },
  second: { summary: string; pictures: readonly string[] },
): Promise<Judged<PairVerdict>> {
  return ask<PairVerdict>({
    system:
      "You are shown two video games, each with a short account and some pictures. Decide whether they are clearly different games, or two versions of one idea. Judge the ideas, worlds, characters, levels and the look together. Two games of one kind (two shooters) are different if their worlds, heroes, ideas and look differ.",
    prompt: `Game one:\n${first.summary}\n\nGame two:\n${second.summary}\n\nThe first ${first.pictures.length} pictures are game one, the next ${second.pictures.length} are game two. Score 5 if they are clearly different games, 4 if different with some likeness, 3 if unsure, 2 if they look like versions of one game, 1 if one is nearly a copy of the other.`,
    images: [...first.pictures, ...second.pictures],
    tool: "judge",
    input: { different: z.number().int().min(1).max(5), why: z.string().max(400) },
  });
}

// ---- depth of a game of its own ----------------------------------------------------------------

export interface DepthVerdict {
  readonly depth: number;
  readonly why: string;
}

export function depthJudge(
  summary: string,
  numbers: string,
  pictures: readonly string[],
): Promise<Judged<DepthVerdict>> {
  return ask<DepthVerdict>({
    system:
      "You rate how deep a small video game is from its design, the bot's numbers per level and some pictures. Be strict and use the whole scale: 5 means a player would keep going for an hour; 3 a pleasant short game with a little variety; 1 a toy with one idea repeated.",
    prompt: `${summary}\n\nWhat the bot measured per level (its time to win in game seconds, whether an unassisted run won or lost, how often it was hurt, the facts the game reports):\n${numbers}\n\nDo the levels differ and build on each other? Is there a reason to keep playing? Score 1 to 5.`,
    images: pictures,
    tool: "rate",
    input: { depth: z.number().int().min(1).max(5), why: z.string().max(400) },
  });
}

/**
 * Whether a judge's pick counts as cartoon the request did not ask for. Only a request for cartoon
 * or low-poly (which the judge reads as each other, in 3D) may get a cartoon pick; for every other
 * request, or none, a cartoon pick is unasked, with zero tolerance.
 */
export const unaskedCartoon = (asked: string | null, picks: readonly StyleChoice[]): boolean =>
  asked !== "cartoon" && asked !== "lowpoly" && picks.some((p) => p.first === "cartoon");
