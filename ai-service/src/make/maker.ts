/**
 * The service side of making packages (session 14): which provider and model run each step, with
 * the fallback provider when the main one is down, and the screened request in front of it all.
 * `createMaker` gives the steps the shell and the CLI call: questions, design (and the plan from
 * it) and build.
 */
import type { Audience } from "../prompts/make.ts";
import type { KeySource } from "../keys.ts";
import type { RunRequest, Runner } from "../loop/runner.ts";
import { type ProviderChoice, createRunner } from "../providers/index.ts";
import { ProviderDownError } from "../providers/types.ts";
import { childPlaytester, type Playtester } from "../playtest/runner.ts";
import { screenText } from "../safety/filter.ts";
import { AiError, type Cost, type Mode, NO_COST, addCost, normalizeMode } from "../types.ts";
import type { GamePick } from "./pick.ts";
import type { Design } from "./design.ts";
import type { Question } from "./design-tools.ts";
import {
  type BuildCheckpoint,
  type BuildResult,
  type MakeDeps,
  type Preview,
  askQuestions,
  buildGame,
  designGame,
  planOf,
} from "./pipeline.ts";
import type { MakeEvent } from "./events.ts";
import type { Fingerprint } from "./variety.ts";
import { type MadeBefore, screenedBefore } from "./before.ts";
import { referenceEntries } from "./references.ts";
import type { Drawing } from "@forge/game-lib";
import { type DrawingSeen, type Hero, drawingFault, lookAtDrawing } from "./hero.ts";
import { type HeroChange, type HeroFiles, changeHero } from "./hero-change.ts";
import type { Snapshotter } from "./look.ts";
import { painterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import type { AskJudge, StampArt } from "./artcheck/index.ts";
import type { Artist } from "./studio.ts";
import { CLAUDE_IDS, type Profile, type Step, profileFor } from "./profiles.ts";

export interface MakerConfig {
  readonly main: ProviderChoice;
  readonly fallback?: ProviderChoice;
  readonly keys: KeySource;
  /** Kid mode: the active child's levels and age band, fresh from the guard (Strict when left out). */
  readonly audience?: Audience;
  /** One model for every step (`--model`); otherwise the profile picks per step. */
  readonly model?: string;
  readonly playtester?: Playtester;
  /** Pictures for the look check (Playwright on a PC, a hidden window on the device). */
  readonly snapshotter?: Snapshotter;
  /** Paints the pictures; `false` keeps the vector looks (`--no-art`). */
  readonly artist?: Artist | false;
  /** For tests: build runners some other way. */
  readonly createRunner?: (choice: ProviderChoice, keys: KeySource) => Runner;
}

/** The model a provider runs for a step, from the profile's alias. */
export function modelFor(
  choice: ProviderChoice,
  alias: "opus" | "sonnet" | "haiku",
  override?: string,
): string | undefined {
  if (override) return override;
  if (choice.model) return choice.model;
  if (choice.id === "claude-subscription") return alias;
  if (choice.id === "claude") return CLAUDE_IDS[alias];
  return undefined; // the provider's own default
}

export interface Plan {
  readonly title: string;
  readonly summary: string;
  readonly style: string;
}

export interface Maker {
  questions(
    request: string,
    mode: Mode | undefined,
    profile?: string,
    pick?: GamePick,
  ): Promise<{
    questions: Question[];
    cost: Cost;
  }>;
  design(
    request: string,
    mode: Mode | undefined,
    options?: {
      readonly answers?: readonly { readonly question: string; readonly answer: string }[];
      readonly profile?: string;
      readonly previous?: Design;
      /** Games already made here in this mode (session 16); screened again here. */
      readonly madeBefore?: readonly MadeBefore[];
      /** What the player chose first (2D or 3D, the kind of game, a look). */
      readonly pick?: GamePick;
    },
  ): Promise<{ design: Design; plan: Plan; cost: Cost; provider: string }>;
  build(
    design: Design,
    mode: Mode | undefined,
    options?: {
      readonly profile?: string;
      readonly checkpoint?: BuildCheckpoint;
      readonly onEvent?: (event: MakeEvent) => void;
      readonly onCheckpoint?: (checkpoint: BuildCheckpoint) => void;
      readonly signal?: AbortSignal;
      readonly others?: readonly Fingerprint[];
      readonly request?: string;
      /** Pictures for this build's look check (a job asks the shell for them). */
      readonly snapshotter?: Snapshotter;
      /** Keeps word of the files the art check passed in a kid's game. */
      readonly onChecked?: StampArt;
      /** Called with the game so far each time more of it can be played. */
      readonly onPreview?: (preview: Preview) => void;
      /** The player's own drawing, to be the hero. */
      readonly hero?: Hero;
      readonly maxUsd?: number;
      /** A job's own audience (lowered by later polls); otherwise the config's. */
      readonly audience?: Audience;
    },
  ): Promise<BuildResult>;
  /**
   * Looks at a player's drawing: what it shows and where its parts are, and for a child whether
   * it may be used. `fault` is for the log; the player is told `kindWords`.
   */
  drawing(
    drawing: Drawing,
    mode: Mode | undefined,
  ): Promise<DrawingSeen & { readonly fault?: string; readonly cost: Cost }>;
  /** A game made earlier gets the drawing as its hero: the part of it that changes. */
  hero(
    hero: Hero,
    mode: Mode | undefined,
    options: {
      readonly design: Design;
      readonly files: HeroFiles;
      readonly others?: readonly string[];
      readonly onChecked?: StampArt;
      readonly signal?: AbortSignal;
    },
  ): Promise<HeroChange>;
}

export function createMaker(config: MakerConfig): Maker {
  const make = config.createRunner ?? createRunner;
  const playtester = config.playtester ?? childPlaytester();
  const artist =
    config.artist === false
      ? undefined
      : (config.artist ?? { painter: painterPool(), store: pictureStore() });

  const depsFor = (
    profile: Profile,
    snapshotter = config.snapshotter,
  ): MakeDeps & { lastProvider: () => string } => {
    let last = "";
    return {
      playtester,
      ...(artist ? { artist } : {}),
      ...(snapshotter ? { snapshotter } : {}),
      // a local model sees no pictures unless it was set up as a vision model
      vision: config.main.id !== "ollama" && config.main.id !== "home-pc",
      lastProvider: () => last,
      async runTask(step: Step, stronger: boolean, request: RunRequest) {
        const alias = stronger ? profile.stronger : profile.models[step];
        const effort = stronger ? undefined : profile.efforts?.[step];
        const quiet = !stronger && profile.noThinking?.includes(step);
        const choices = [config.main, ...(config.fallback ? [config.fallback] : [])];
        const reasons: string[] = [];
        let spent = NO_COST;
        for (const choice of choices) {
          try {
            const model = modelFor(choice, alias, config.model);
            const runner = make(model ? { id: choice.id, model } : { id: choice.id }, config.keys);
            const run = await runner.run({
              ...request,
              ...(effort ? { effort } : {}),
              ...(quiet ? { think: false } : {}),
            });
            spent = addCost(spent, run.cost);
            last = runner.label;
            return { run, provider: runner.label };
          } catch (e) {
            if (!(e instanceof ProviderDownError)) throw e;
            reasons.push(e.message);
          }
        }
        throw new AiError("provider-down", reasons.join("; "), spent);
      },
    };
  };

  const screen = (request: string, mode: Mode) => {
    const d = screenText(request, mode);
    if (!d.allowed)
      throw new AiError(
        "blocked",
        `The request was stopped by the safety filter: ${d.reasons.join(", ")}`,
      );
  };

  return {
    async questions(request, rawMode, profileId, pick) {
      const mode = normalizeMode(rawMode);
      screen(request, mode);
      const profile = profileFor(profileId, mode);
      const out = await askQuestions(depsFor(profile), request, mode, profile, pick);
      return { questions: out.questions, cost: out.cost };
    },

    async design(request, rawMode, options = {}) {
      const mode = normalizeMode(rawMode);
      screen(request, mode);
      for (const a of options.answers ?? []) screen(`${a.question} ${a.answer}`, mode);
      const profile = profileFor(options.profile, mode);
      const deps = depsFor(profile);
      // only this mode's own games, screened again in this mode, reach the model
      const before = [
        ...screenedBefore(referenceEntries(), mode),
        ...screenedBefore(options.madeBefore ?? [], mode),
      ];
      const out = await designGame(deps, {
        request,
        mode,
        profile,
        ...(config.audience ? { audience: config.audience } : {}),
        ...(options.answers ? { answers: options.answers } : {}),
        ...(options.previous ? { previous: options.previous } : {}),
        ...(before.length ? { madeBefore: before } : {}),
        ...(options.pick ? { pick: options.pick } : {}),
      });
      return {
        design: out.design,
        plan: planOf(out.design, mode),
        cost: out.cost,
        provider: deps.lastProvider(),
      };
    },

    async build(design, rawMode, options = {}) {
      const mode = normalizeMode(rawMode);
      const profile = profileFor(options.profile ?? options.checkpoint?.profile, mode);
      // the plan the player accepted is screened again in the mode it is built in
      planOf(design, mode);
      return buildGame(depsFor(profile, options.snapshotter ?? config.snapshotter), {
        design,
        mode,
        profile,
        ...((options.audience ?? config.audience)
          ? { audience: (options.audience ?? config.audience)! }
          : {}),
        ...(options.checkpoint ? { checkpoint: options.checkpoint } : {}),
        ...(options.onEvent ? { onEvent: options.onEvent } : {}),
        ...(options.onCheckpoint ? { onCheckpoint: options.onCheckpoint } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.others ? { others: options.others } : {}),
        ...(options.request ? { request: options.request } : {}),
        ...(options.onPreview ? { onPreview: options.onPreview } : {}),
        ...(options.onChecked ? { onChecked: options.onChecked } : {}),
        ...(options.hero ? { hero: options.hero } : {}),
        ...(options.maxUsd ? { maxUsd: options.maxUsd } : {}),
      });
    },

    async drawing(drawing, rawMode) {
      const mode = normalizeMode(rawMode);
      const profile = profileFor(undefined, mode);
      const deps = depsFor(profile);
      let cost = NO_COST;
      const look: AskJudge = async (r) => {
        const { run } = await deps.runTask("look", false, {
          system: { stable: r.system, extra: "" },
          prompt: r.prompt,
          images: r.images,
          tools: r.tools,
          budget: profile.budgets.look,
        });
        cost = addCost(cost, run.cost);
      };
      const seen = await lookAtDrawing(drawing, mode, look);
      const fault = mode === "adult" ? undefined : await drawingFault(drawing, seen.joints, look);
      // what a stopped drawing shows is not said either
      return fault ? { fault, cost } : { ...seen, cost };
    },

    async hero(hero, rawMode, options) {
      const mode = normalizeMode(rawMode);
      const profile = profileFor(undefined, mode);
      return changeHero(
        { ...depsFor(profile), ...(artist ? { artist } : {}) },
        { ...options, hero, mode, profile },
      );
    },
  };
}
