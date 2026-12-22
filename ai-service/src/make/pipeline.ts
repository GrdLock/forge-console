/**
 * Making a game package (session 14): a pipeline in code whose steps are short tool-loop tasks.
 * Questions, design and plan come first (the player approves the plan); then the build runs as
 * a first slice, the other levels, and the whole-game checks with capped fix rounds. Every step
 * ends in a checkpoint, so a build resumes from where it was after sleep, a restart or a crash.
 *
 * Session 14b: code writes a skeleton from the design; the rules (with the first level) and the
 * art are then made side by side, and the player can play that first level while the others are
 * made, several at once. Each time the game gains a level it is handed out as a preview.
 */
import { AXES, type Axis, fits, type Levels, lowest, STRICT } from "@forge/game-lib/content";
import {
  type Bundle,
  type Look,
  type LooksFile,
  type Model,
  type PackageModelsFile,
} from "@forge/game-lib";
import type { RunRequest, RunResult } from "../loop/runner.ts";
import { blockingFindings, type LevelReport } from "../playtest/core.ts";
import type { Playtester } from "../playtest/runner.ts";
import {
  buildInstructions,
  designInstructions,
  artPrompt,
  codeFixPrompt,
  corePrompt,
  isArtFile,
  designPrompt,
  fixPrompt,
  foundationPrompt,
  levelPrompt,
  type Audience,
  modeNote,
  ownFixPrompt,
  ownLevelPrompt,
  questionsPrompt,
} from "../prompts/make.ts";
import { screenText } from "../safety/filter.ts";
import { styleHint } from "../style.ts";
import { AiError, type Cost, type Mode, NO_COST, type ToolDef, addCost } from "../types.ts";
import { assemble } from "./assemble.ts";
import { ART_SCHEMAS, artLeft } from "./art.ts";
import { type Design, dimensionOf, familyAllowed } from "./design.ts";
import { type GamePick, designMatches, pickNote } from "./pick.ts";
import { type DesignState, type Question, designTools, questionTools } from "./design-tools.ts";
import { type Draft, ENTRY, cloneDraft, idFromTitle, newDraft } from "./draft.ts";
import type { MakeEvent, MakeEventBody } from "./events.ts";
import {
  FAMILY_ADAPTERS,
  adapterFor,
  availableFamilies,
  type FamilyAdapter,
} from "./families/index.ts";
import { familySkeleton } from "./families/skeleton.ts";
import { joinDrafts } from "./join.ts";
import { levelFiles, levelIdOf } from "./families/types.ts";
import type { AskJudge, StampArt } from "./artcheck/index.ts";
import {
  PAINTERS_AT_ONCE,
  PAINTER_PLAN,
  type Subject,
  drawSubject,
  drawWithViews,
  groundOf,
  placeSubjects,
  subjectsOf,
} from "./painters.ts";
import { modelsToSculpt, sculptSubject } from "./sculptors.ts";
import { drawingForAi } from "../art/drawn.ts";
import { type Hero, drawingAsHero, heroLookIds, heroModelId } from "./hero.ts";
import { placesOf } from "../art/places.ts";
import {
  type Artist,
  type Drawing,
  type Dressed,
  lookMark,
  looksToDraw,
  studioFor,
} from "./studio.ts";
import { type Profile, type Step } from "./profiles.ts";
import REFERENCE_PRINTS from "../examples/fingerprints.json" with { type: "json" };
import { type Fingerprint, fingerprint, varietyFindings, hash } from "./variety.ts";
import type { MadeBefore } from "./before.ts";
import {
  type Snapshotter,
  type Verdict,
  judgePrompt,
  judgeTools,
  shotsFor,
  raisedBySeen,
  verdictFindings,
} from "./look.ts";
import {
  type BuildContext,
  artTools,
  buildTools,
  coreTools,
  fixTools,
  foundationTools,
  levelTools,
} from "./tools.ts";

/** What the pipeline needs from outside: a way to run a task, and the playtester. */
export interface MakeDeps {
  /**
   * Runs one task's tool loop on the model for `step` (`stronger` after a failed attempt), moving
   * to the fallback provider when the main one is down. Throws `AiError("provider-down")`.
   */
  runTask(
    step: Step,
    stronger: boolean,
    request: RunRequest,
  ): Promise<{ run: RunResult; provider: string }>;
  readonly playtester: Playtester;
  readonly now?: () => number;
  /** Pictures of the game for the look check; without it (or `vision` false) there is none. */
  readonly snapshotter?: Snapshotter;
  /** Whether the provider for the look step can see pictures. */
  readonly vision?: boolean;
  /** Paints the game's pictures; without it a game keeps its vector looks. */
  readonly artist?: Artist;
}

export interface StepRecord {
  readonly step: string;
  readonly ok: boolean;
  readonly seconds: number;
  readonly cost: Cost;
  readonly provider: string;
  readonly log: readonly string[];
  readonly detail?: string;
}

/** Where a build is: plain JSON, kept by whoever runs the job (the shell keeps it per mode). */
export interface BuildCheckpoint {
  readonly v: 1;
  readonly design: Design;
  readonly mode: Mode;
  readonly profile: Profile["id"];
  readonly stage: "foundation" | "levels" | "checks" | "done";
  /** The next level of the design to build (session 14's order); `built` says which are done. */
  readonly level: number;
  /** Design levels that are made (their indexes); levels are made side by side (session 14b). */
  readonly built?: readonly number[];
  /**
   * What the look check said before a kid could play the game so far, and a hash of the pictures
   * it was about: once those change, it is asked again.
   */
  readonly firstLook?: { readonly verdict: Verdict; readonly art: string };
  readonly draft: Draft | null;
  /** The artists' drawing code, by look (session 15). The pictures are painted from it again. */
  readonly drawings?: Readonly<Record<string, Drawing>>;
  /** Design levels that were dropped (their indexes). */
  readonly dropped: readonly number[];
  readonly fixRound: number;
  /**
   * Whether a fix round has had the look check's notes. The look check runs only once the other
   * checks pass, often after the last fix round: it then gets one round of its own.
   */
  readonly lookFixed?: boolean;
  readonly cost: Cost;
  readonly steps: readonly StepRecord[];
}

export interface BuildReport {
  readonly design: Design;
  readonly levels: readonly LevelReport[];
  readonly dropped: readonly string[];
  readonly warnings: readonly string[];
  readonly steps: readonly StepRecord[];
  readonly cost: Cost;
  /** The game's fingerprint (hashes only), for the variety check of games made after it. */
  readonly fingerprint: Fingerprint;
  /**
   * The look check's verdict, or null when there was none (no snapshotter or no vision): a kid
   * game with no look check needs an adult's approval before a kid plays it.
   */
  readonly look: Verdict | null;
}

export interface BuildResult {
  readonly bundle: Bundle;
  /** The code modules as written (the bundle holds them compiled). */
  readonly sources: Readonly<Record<string, string>>;
  readonly report: BuildReport;
  /** The look check's last pictures (PNG, base64), if it ran. */
  readonly pictures: readonly string[];
}

/** The game so far: a whole, valid package holding the levels that are done. */
export interface Preview {
  readonly bundle: Bundle;
  readonly levels: readonly string[];
  readonly of: number;
  /**
   * The look check's verdict on its first level, or null when nobody looked. A kid may play a
   * preview only with a verdict that found nothing unsuitable (the shell holds it to that).
   */
  readonly look: Verdict | null;
}

/** Whether a kid may play a preview without a grown-up having looked (the same rule everywhere). */
export const kidMayPreview = (look: Verdict | null, levels: Levels = STRICT): boolean => {
  if (look === null || !Array.isArray(look.unsuitable) || look.unsuitable.length !== 0)
    return false;
  // what the judge read off the pictures must also sit inside the child's settings
  const read = Object.fromEntries(AXES.map((a) => [a, look.seen?.[a] ?? 0])) as Record<
    Axis,
    number
  >;
  return fits(levels, read).ok;
};

export interface BuildOptions {
  readonly design: Design;
  readonly mode: Mode;
  /** Kid mode: the child's levels and age band (Strict when left out). */
  readonly audience?: Audience;
  readonly profile: Profile;
  readonly checkpoint?: BuildCheckpoint;
  readonly onEvent?: (event: MakeEvent) => void;
  readonly onCheckpoint?: (checkpoint: BuildCheckpoint) => void;
  readonly onPreview?: (preview: Preview) => void;
  /** Kid mode: keeps word of the picture files the art check passed. Without it there are none. */
  readonly onChecked?: StampArt;
  readonly signal?: AbortSignal;
  /** Fingerprints of the other games made on this console (the reference games are always in). */
  readonly others?: readonly Fingerprint[];
  /** The player's request, for the look check (the design's premise when left out). */
  readonly request?: string;
  /** The player's own drawing, to be the hero. */
  readonly hero?: Hero;
  /**
   * The most the build may spend in dollars. Like the time cap it is checked between steps: past
   * it no more levels or fix rounds start and the game is finished with what it has (a step
   * already running still ends with its own budget).
   */
  readonly maxUsd?: number;
}

const stamp = (deps: MakeDeps) => (deps.now ?? Date.now)();

/** One task: run its loop, record it. */
async function task(
  deps: MakeDeps,
  name: string,
  step: Step,
  stronger: boolean,
  request: RunRequest,
): Promise<{ run: RunResult; record: StepRecord }> {
  const t0 = stamp(deps);
  const { run, provider } = await deps.runTask(step, stronger, request);
  return {
    run,
    record: {
      step: name,
      ok: run.end === "done",
      seconds: Math.round((stamp(deps) - t0) / 100) / 10,
      cost: run.cost,
      provider,
      log: run.log,
      ...(run.detail ? { detail: run.detail } : {}),
    },
  };
}

// ---- questions, design, plan -------------------------------------------------------------------

export async function askQuestions(
  deps: MakeDeps,
  request: string,
  mode: Mode,
  profile: Profile,
  pick?: GamePick,
): Promise<{ questions: Question[]; cost: Cost; record: StepRecord }> {
  const state: DesignState = {};
  const { run, record } = await task(deps, "questions", "questions", false, {
    system: { stable: designInstructions(), extra: modeNote(mode) },
    prompt: questionsPrompt(request, styleHint(request), pickNote(pick)),
    tools: questionTools(state, mode),
    budget: profile.budgets.questions,
  });
  // a step that goes wrong here costs nothing to skip: design from the request alone
  return { questions: run.end === "done" ? (state.questions ?? []) : [], cost: run.cost, record };
}

export async function designGame(
  deps: MakeDeps,
  options: {
    readonly request: string;
    readonly answers?: readonly { readonly question: string; readonly answer: string }[];
    readonly mode: Mode;
    readonly profile: Profile;
    /** Kid mode: the child's levels and age band (Strict when left out). */
    readonly audience?: Audience;
    readonly previous?: Design;
    /** Games already made here in this mode (screened by the caller). */
    readonly madeBefore?: readonly MadeBefore[];
    /** What the player chose first: the family offered is only theirs (still allowed for the mode). */
    readonly pick?: GamePick;
  },
): Promise<{ design: Design; cost: Cost; record: StepRecord }> {
  const { mode, profile } = options;
  const audience: Audience | undefined =
    mode === "kid" ? (options.audience ?? { levels: STRICT, band: "a child" }) : undefined;
  const available = availableFamilies();
  const allowed = available.filter((f) =>
    familyAllowed(f as Design["family"], mode, available, audience?.levels),
  );
  // a chosen kind of game is the only one offered; if it can't be made here, say so plainly
  const families = options.pick ? allowed.filter((f) => f === options.pick!.family) : allowed;
  if (options.pick && families.length === 0)
    throw new AiError(
      "blocked",
      mode === "kid"
        ? "That kind of game isn't one a child can make here."
        : "That kind of game can't be made on this device yet.",
    );
  let spent = NO_COST;
  for (const stronger of [false, true]) {
    const state: DesignState = {};
    const tools = designTools(state, {
      mode,
      families,
      signatures: (f) => FAMILY_ADAPTERS[f]?.signatures ?? [],
      facts: (f) => FAMILY_ADAPTERS[f]?.facts ?? [],
      levelRange: profile.levels,
      ...(audience ? { levels: audience.levels } : {}),
      ...(options.madeBefore?.length ? { madeBefore: options.madeBefore } : {}),
      ...(profile.id === "local" ? { smallModel: true } : {}),
    });
    const { run, record } = await task(deps, "design", "design", stronger, {
      system: { stable: designInstructions(), extra: modeNote(mode, audience) },
      prompt: designPrompt({
        request: options.request,
        answers: options.answers ?? [],
        hint: styleHint(options.request),
        families,
        levelRange: profile.levels,
        ...(options.pick ? { chosen: pickNote(options.pick) } : {}),
        ...(options.previous ? { previous: options.previous } : {}),
        ...(options.madeBefore?.length ? { madeBefore: options.madeBefore } : {}),
      }),
      tools,
      budget: profile.budgets.design,
    });
    spent = addCost(spent, run.cost);
    // a game of its own must also have the dimension the player chose
    if (run.end === "done" && state.design && designMatches(state.design, options.pick))
      return { design: state.design, cost: spent, record };
    if (run.end === "refused") throw new AiError("refused", "The AI declined this request.", spent);
    if (state.blocked && !state.design)
      throw new AiError(
        "blocked",
        `The design was stopped by the safety filter: ${state.blocked.join(", ")}`,
        spent,
      );
    if (stronger) failedRun(run, spent, "No design came out");
  }
  throw new AiError("invalid-after-retries", "No design came out.", spent);
}

function failedRun(run: RunResult, spent: Cost, what: string): never {
  if (run.end === "refused") throw new AiError("refused", "The AI declined this request.", spent);
  if (run.end === "over-budget")
    throw new AiError("over-budget", `${what}: ${run.detail ?? "budget used up"}`, spent);
  throw new AiError(
    "invalid-after-retries",
    `${what}${run.detail ? ` (${run.detail})` : ""}.`,
    spent,
  );
}

// ---- the build ---------------------------------------------------------------------------------

export function familyOf(design: Design): FamilyAdapter {
  const f = adapterFor(design);
  if (!f)
    throw new AiError("invalid-after-retries", `Forge can't make ${design.family} games yet.`);
  return f;
}

export function firstDraft(
  design: Design,
  mode: Mode,
  family: FamilyAdapter,
  levels?: Levels,
): Draft {
  const draft = newDraft({
    id: idFromTitle(design.title),
    family: family.family,
    dimension: dimensionOf(design),
    library: family.library,
    mode,
    content: design.content,
  });
  if (levels) draft.levels = levels;
  draft.text["game.title"] = design.title;
  if (family.skeleton) family.skeleton(design, draft);
  else familySkeleton(family, design, draft);
  return draft;
}

/** Problems with the facts the design expects (from the request) against what the bot saw. */
/** A family's word for its levels: each is counted from the levels made, like `levels`. */
const LEVEL_COUNTS: ReadonlySet<string> = new Set([
  "levels",
  "nights",
  "stages",
  "tracks",
  "chapters",
]);

export function factsProblems(
  design: Design,
  reports: readonly LevelReport[],
  /** Levels left out because they never worked: a fix round can't bring them back. */
  dropped = 0,
): {
  problems: string[];
  warnings: string[];
} {
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const e of design.expect) {
    if (LEVEL_COUNTS.has(e.fact)) {
      const n = reports.length;
      if (e.op === ">=" ? n < e.value : n !== e.value) {
        const text = `the request implies ${e.fact} ${e.op} ${e.value}, but the game has ${n}`;
        // short only because levels were dropped: say so, but don't send it to a fix round
        if (dropped > 0 && n + dropped >= e.value)
          warnings.push(`${text} (${dropped} left out because it never worked)`);
        else problems.push(text);
      }
      continue;
    }
    const values = reports
      .map((r) => r.facts[e.fact])
      .filter((v): v is number => typeof v === "number");
    if (values.length === 0) {
      warnings.push(`no level reports the fact "${e.fact}"`);
      continue;
    }
    const met = e.op === ">=" ? Math.max(...values) >= e.value : values.includes(e.value);
    if (!met)
      problems.push(
        `the request implies ${e.fact} ${e.op} ${e.value}, but the game has ${Math.max(...values)}`,
      );
  }
  return { problems, warnings };
}

export async function buildGame(deps: MakeDeps, options: BuildOptions): Promise<BuildResult> {
  const { design, mode, profile, signal } = options;
  const family = familyOf(design);
  const started = stamp(deps);
  const own = family.ownCode === true;
  const audience: Audience | undefined =
    mode === "kid" ? (options.audience ?? { levels: STRICT, band: "a child" }) : undefined;
  /** Read afresh each time: a running job's audience can be lowered by a later poll. */
  const kidLevels = (): Levels | undefined => audience?.levels;
  const extra = modeNote(mode, audience);

  let cp: BuildCheckpoint = options.checkpoint ?? {
    v: 1,
    design,
    mode,
    profile: profile.id,
    stage: "foundation",
    level: 0,
    draft: null,
    dropped: [],
    fixRound: 0,
    cost: NO_COST,
    steps: [],
  };
  if (cp.mode !== mode)
    throw new AiError("invalid-after-retries", "That build belongs to another mode.");
  // a resumed build keeps the lower of the levels it started with and the child's levels now
  if (kidLevels() && cp.draft)
    cp.draft.levels = lowest(cp.draft.levels ?? kidLevels()!, kidLevels()!);
  const emit = (body: MakeEventBody) =>
    options.onEvent?.({ ...body, at: stamp(deps), cost: cp.cost } as MakeEvent);
  const save = (next: Partial<BuildCheckpoint>) => {
    cp = { ...cp, ...next };
    options.onCheckpoint?.(cp);
  };
  const record = (r: StepRecord) =>
    save({ steps: [...cp.steps, r], cost: addCost(cp.cost, r.cost) });
  const cancelled = () => {
    if (stop.aborted) throw new AiError("over-budget", "The build was cancelled.", cp.cost);
  };
  const overTime = () =>
    (stamp(deps) - started) / 1000 > profile.maxJobSeconds ||
    (options.maxUsd !== undefined && cp.cost.usd >= options.maxUsd);
  if (options.checkpoint) emit({ kind: "resumed" });

  /** A draft carries the lower of its levels and the audience's now (the check reads them). */
  const withLevels = (draft: Draft): Draft => {
    const now = kidLevels();
    if (now) draft.levels = lowest(draft.levels ?? now, now);
    return draft;
  };
  const context = (draft: Draft, writable: (p: string) => boolean): BuildContext => ({
    draft: withLevels(draft),
    design,
    family,
    mode,
    playtester: deps.playtester,
    writable,
    flatBlocks: profile.flatBlocks,
    levelSeconds: profile.levelSeconds,
    flatSubmits: profile.flatSubmits,
    reports: new Map(),
    ...(profile.id === "local" ? { smallModel: true } : {}),
    ...(profile.id === "local" && family.family === "platformer" ? { mendRows: true } : {}),
    ...(design.custom ? { expectFacts: design.custom.facts } : {}),
  });
  /** Runs tasks side by side; when one fails for good the others are stopped, then it fails. */
  const halt = new AbortController();
  const stop = signal ? AbortSignal.any([signal, halt.signal]) : halt.signal;
  const together = async <T>(jobs: readonly (() => Promise<T>)[]): Promise<T[]> => {
    let first: { error: unknown } | undefined;
    const done = await Promise.all(
      jobs.map((job) =>
        job().catch((error: unknown) => {
          first ??= { error };
          halt.abort();
          return undefined;
        }),
      ),
    );
    if (first) throw first.error;
    return done as T[];
  };
  const runIn = async (
    name: string,
    step: Step,
    stronger: boolean,
    ctx: BuildContext,
    prompt: string,
    tools: ToolDef[],
  ) => {
    cancelled();
    const { run, record: r } = await task(deps, name, step, stronger, {
      system: {
        stable: buildInstructions(family, step === "art" ? "art" : "code", profile.id === "local"),
        extra,
      },
      prompt,
      tools,
      budget: profile.budgets[step],
      signal: stop,
    });
    const failure = ctx.accepted ? undefined : ctx.lastFailure?.slice(0, 2000);
    record({
      ...r,
      ok: ctx.accepted === true,
      ...(failure ? { detail: [r.detail, failure].filter(Boolean).join("\n") } : {}),
    });
    if (run.end === "refused")
      throw new AiError("refused", "The AI declined this request.", cp.cost);
    return run;
  };

  const built = () => cp.built ?? range(0, cp.level).filter((i) => !cp.dropped.includes(i));
  const pathOf = (i: number) => family.levelPath(i, design.levels[i]!.id);
  const total = design.levels.length;

  /** The look check on some pictures of a bundle: a verdict, or why there is none. */
  let noPictures = "";
  const judge = async (
    bundle: Bundle,
    levels: readonly string[],
    count: number,
    facts: Readonly<Record<string, unknown>>,
  ): Promise<{ verdict: Verdict | null; pictures: string[] }> => {
    const shots = shotsFor(levels, count);
    // a busy machine can miss the page's own deadline: one more try before giving up on pictures
    const shoot = () => deps.snapshotter!.shoot(bundle, shots);
    const taken = await shoot()
      .catch(() => (cancelled(), shoot()))
      .catch((e: unknown) => {
        cancelled();
        noPictures = ` (${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 120)})`;
        return [];
      });
    if (taken.length === 0) return { verdict: null, pictures: [] };
    cancelled();
    const state: { verdict?: Verdict } = {};
    const { run, record: r } = await task(deps, "look", "look", false, {
      system: { stable: designInstructions(), extra },
      prompt: judgePrompt(
        options.request ?? design.premise,
        design,
        mode,
        facts,
        shots,
        kidLevels(),
      ),
      images: taken,
      tools: judgeTools(state),
      budget: profile.budgets.look,
      signal: stop,
    });
    record({ ...r, ok: state.verdict !== undefined });
    if (run.end === "refused") throw new AiError("refused", "The AI declined to look.", cp.cost);
    return { verdict: state.verdict ?? null, pictures: taken };
  };
  const canLook = deps.snapshotter !== undefined && deps.vision !== false;
  const artCheck: AskJudge = async (r) => {
    const { record: done } = await task(deps, "art check", "look", false, {
      system: { stable: r.system, extra: "" },
      prompt: r.prompt,
      images: r.images,
      tools: r.tools,
      budget: profile.budgets.look,
      signal: stop,
    });
    record(done);
  };
  const studio = studioFor(deps.artist, {
    design,
    ...(options.hero?.how === "drawn"
      ? {
          hero: drawingAsHero(
            options.hero,
            design,
            mode !== "adult",
            deps.vision !== false ? artCheck : undefined,
          ),
        }
      : {}),
    family,
    mode,
    profile: profile.id,
    ...(options.request ? { request: options.request } : {}),
    drawings: () => cp.drawings ?? {},
    ...(deps.vision !== false && options.onChecked
      ? {
          onChecked: options.onChecked,
          look: artCheck,
        }
      : {}),
  });

  /**
   * Hands out the game so far. In kid mode the first level is looked at first, once; with no
   * verdict, or one that found something unsuitable, the preview says so and waits for an adult.
   * `early` is a first level the bot has finished but its task is still making richer: it is
   * handed out under the same rules, and the finished one replaces it.
   */
  let handedOut = false;
  let previews: Promise<void> = Promise.resolve();
  const preview = (early?: Draft): Promise<void> => {
    previews = previews.then(async () => {
      const draft = early ?? cp.draft;
      if (!draft || cancelledNow()) return;
      const ready = await assemble(draft, design, family);
      if (!ready.bundle) return;
      const levels = levelFiles(draft, family.levelSchema).map(([p]) => levelIdOf(p));
      // a game starts at its first level: nothing is handed out until that one is settled
      if (!draft.files[pathOf(0)] && !cp.dropped.includes(0)) return;
      const art = artPrint(draft);
      if (mode === "kid" && cp.firstLook?.art !== art && canLook) {
        const seen = await judge(ready.bundle, levels.slice(0, 1), 1, {});
        if (seen.verdict) save({ firstLook: { verdict: seen.verdict, art } });
      }
      const look = cp.firstLook?.art === art ? cp.firstLook.verdict : null;
      const ok = mode === "adult" || kidMayPreview(look, kidLevels());
      // a kid's first play is the plain game: pictures join once they were checked
      const dressed = mode === "adult" ? await studio.dress(draft, PREVIEW_WAIT_MS) : undefined;
      options.onPreview?.({ bundle: dressed?.bundle ?? ready.bundle, levels, of: total, look });
      if (ok && !handedOut) {
        handedOut = true;
        emit({ kind: "first-level-playable" });
      }
      emit({ kind: "preview", levels: levels.length, of: total, ok });
    });
    return previews;
  };
  const cancelledNow = () => stop.aborted;

  /**
   * The AI's own drawings of what carries the game, beside the levels. Each joins the game when
   * it is done; none can fail the build or hold up a level.
   */
  let artists: Promise<void> = Promise.resolve();
  let sent = false;
  /** Set once the game is being finished: no drawing joins it after that. */
  let closed = false;
  let enough = new AbortController();
  let again = false;
  /** A fix round gave someone another shape, so their drawing no longer fits: once more. */
  const sendAgain = (draft: Draft): boolean => {
    if (again || !sent || overTime() || cancelledNow() || !lostDrawings(draft)) return false;
    again = true;
    sent = false;
    closed = false;
    enough = new AbortController();
    sendArtists(draft);
    return true;
  };
  const sendArtists = (draft: Draft): void => {
    if (sent || !studio.open || deps.vision === false) return;
    sent = true;
    const mine = enough;
    const gone = () => closed || mine !== enough;
    const plan = PAINTER_PLAN[profile.id];
    const looks = (
      studio.models
        ? (Object.values(draft.files).find((f) => f.schema === "models")?.value ?? {})
        : looksToDraw(draft, family.family)
    ) as Record<string, Look | Model>;
    const { hero } = options;
    const heroId =
      hero &&
      (studio.models
        ? heroModelId(design, looks as PackageModelsFile)
        : heroLookIds(design, looks as LooksFile)[0]);
    const left = (
      studio.models
        ? modelsToSculpt(design, looks as PackageModelsFile, plan.drawings)
        : [
            ...subjectsOf(design, looks as LooksFile, plan.drawings),
            ...placeSubjects(
              design,
              placesOf(family.family, draft.sources, Object.values(draft.files)),
              plan.places,
            ),
          ]
    ).filter((s) => hero?.how !== "drawn" || s.id !== heroId);
    const have = (id: string) => {
      const d = cp.drawings?.[id];
      return d?.of === lookMark(looks[id]!) ? d.source : undefined;
    };
    let made = 0;
    const over = () => gone() || mine.signal.aborted || cancelledNow() || overTime();
    const draw = async (s: Subject, like?: string): Promise<string | undefined> => {
      if (over()) return undefined;
      const drawn =
        hero?.how === "match" && s.id === heroId ? drawingForAi(hero.drawing) : undefined;
      const source = await drawOne(s, looks[s.id]!, plan.redraws, like, drawn).catch(
        () => undefined,
      );
      if (!source || gone() || cancelledNow()) return undefined;
      made++;
      save({ drawings: { ...cp.drawings, [s.id]: { source, of: lookMark(looks[s.id]!) } } });
      if (!like) emit({ kind: "painted", name: s.name });
      if (cp.draft) studio.begin(cp.draft);
      return source;
    };
    const worker = async (): Promise<void> => {
      for (let s = left.shift(); s; s = left.shift()) await drawWithViews(s, have, draw);
    };
    artists = Promise.all(Array.from({ length: PAINTERS_AT_ONCE }, worker)).then(() => {
      // one more version of the game so far, with all the drawings in
      if (made && cp.stage === "levels" && mode === "adult")
        return preview().catch(() => undefined);
      return undefined;
    });
  };
  const lostDrawings = (draft: Draft): boolean => {
    const looks: Record<string, Look | Model> = studio.models
      ? ((Object.values(draft.files).find((f) => f.schema === "models")?.value ?? {}) as Record<
          string,
          Model
        >)
      : looksToDraw(draft, family.family);
    return Object.entries(cp.drawings ?? {}).some(
      ([id, d]) => looks[id] !== undefined && lookMark(looks[id]) !== d.of,
    );
  };
  const drawOne = async (
    s: Subject,
    look: Look | Model,
    redraws: number,
    like?: string,
    drawn?: string,
  ): Promise<string | undefined> => {
    emit({ kind: "painting", name: s.name });
    const run = async (request: Omit<RunRequest, "budget" | "signal">) => {
      const { record: done } = await task(deps, `painting ${s.id}`, "paint", false, {
        ...request,
        budget: profile.budgets.paint,
        signal: AbortSignal.any([stop, enough.signal]),
      });
      record(done);
    };
    const kid = mode !== "adult";
    if (studio.models)
      return sculptSubject(s, look as Model, {
        studio: studio.models,
        sheet: studio.sheet,
        design,
        redraws,
        kid,
        ...(drawn ? { drawn } : {}),
        run,
      });
    return drawSubject(s, look as Look, {
      studio,
      design,
      redraws,
      ground: groundOf(
        Object.values(cp.draft?.files ?? {}).map((f) => f.value),
        studio.sheet,
      ),
      kid,
      ...(like ? { like } : {}),
      ...(drawn ? { drawn } : {}),
      run,
    });
  };
  /** Waits a while for the artists, then stops those still at work. */
  const finishArtists = async (): Promise<void> => {
    const within = (ms: number) =>
      new Promise<void>((r) => {
        const timer = setTimeout(r, ms);
        void artists.finally(() => (clearTimeout(timer), r()));
      });
    await within(PAINTERS_WAIT_MS[profile.id]);
    enough.abort();
    await within(5000);
    closed = true;
  };

  /** Draws what is still a stand-in, beside other work; what it doesn't get to stays on the list. */
  const drawOn = async (name: string, base: Draft): Promise<Draft> => {
    const left = artLeft(base);
    const ctx = context(cloneDraft(base), (p) => isArtFile(family, p));
    if (left.length)
      await runIn(name, "art", false, ctx, artPrompt(design, family, left), artTools(ctx));
    studio.begin(ctx.draft);
    sendArtists(ctx.draft);
    return ctx.draft;
  };

  /** One try at a level on a draft; the caller joins it to the game when it was accepted. */
  const tryLevel = async (i: number, base: Draft, attempt: number, failure?: string) => {
    const level = design.levels[i]!;
    const path = pathOf(i);
    const previous = levelFiles(base, family.levelSchema).at(-1)?.[0] ?? null;
    const nextLevel = design.levels[i + 1];
    const links = family.levelLinks?.(previous, path, nextLevel ? pathOf(i + 1) : null);
    const ctx = context(
      cloneDraft(base),
      (p) =>
        p === path ||
        (!own &&
          ((family.linksPrevious === true && p === previous) ||
            family.foundation.some((f) => f.path === p && f.schema !== "style2d"))),
    );
    // the first level is played as soon as the bot finishes it, while its task makes it richer
    if (i === 0) ctx.onFinished = (d) => void preview(d);
    // a first try that keeps failing the bot holds up first play: the stronger model starts afresh
    if (i === 0 && attempt === 0) ctx.stuckAfter = STUCK_AFTER;
    await runIn(
      `level ${i + 1}`,
      "level",
      attempt > 0,
      ctx,
      own
        ? ownLevelPrompt(design, level, i, path, ctx.draft, family, failure)
        : levelPrompt(design, level, i, path, ctx.draft, family, links),
      [
        ...buildTools(ctx).filter(
          (t) => !["write_code", "patch_code"].includes(t.name) && (!own || t.name !== "need_art"),
        ),
        ...levelTools(ctx, path),
      ],
    );
    return ctx;
  };

  // 1. the first slice: the rules, then the first level on them, beside the art
  if (cp.stage === "foundation") {
    emit({ kind: "foundation" });
    const base = cp.draft ? cloneDraft(cp.draft) : firstDraft(design, mode, family, kidLevels());
    const path = pathOf(0);

    /** The rules, tried twice: the second try carries on from what the first one left. */
    const rules = async (): Promise<Draft> => {
      let draft = cloneDraft(base);
      let failure: string | undefined;
      for (const stronger of [false, true]) {
        const ctx = context(
          draft,
          (p) =>
            !isArtFile(family, p) &&
            (own
              ? p === path || p.startsWith("src/") || family.extraData?.(p) === "custom.data"
              : family.foundation.some((f) => f.path === p) || p === ENTRY),
        );
        const run = own
          ? await runIn("core", "core", stronger, ctx, corePrompt(design, family, path, failure), [
              ...buildTools(ctx),
              ...coreTools(ctx, path),
            ])
          : await runIn(
              "foundation",
              "foundation",
              stronger,
              ctx,
              foundationPrompt(design, family, ctx.draft),
              [...buildTools(ctx), ...foundationTools(ctx)],
            );
        if (ctx.accepted) return ctx.draft;
        if (ctx.blocked && mode === "kid" && stronger)
          throw new AiError(
            "blocked",
            `The game's text was stopped by the safety filter: ${ctx.blocked.join(", ")}`,
            cp.cost,
          );
        if (stronger)
          failedRun(
            run,
            cp.cost,
            own
              ? "The game's first level did not come together"
              : "The game's foundation did not come together",
          );
        draft = ctx.draft;
        failure = ctx.lastFailure?.slice(0, 2000) ?? "it was not finished";
      }
      return draft;
    };
    /** The rules and level 1 (a game of its own writes both at once). */
    const playable = async (): Promise<{ draft: Draft; first: boolean }> => {
      if (own) {
        emit({ kind: "level", n: 1, of: total, name: design.levels[0]!.name });
        return { draft: await rules(), first: true };
      }
      const draft = await rules();
      emit({ kind: "level", n: 1, of: total, name: design.levels[0]!.name });
      for (const attempt of [0, 1]) {
        const ctx = await tryLevel(0, draft, attempt);
        if (ctx.accepted) return { draft: ctx.draft, first: true };
      }
      return { draft, first: false };
    };
    // One model on one home PC answers one task at a time: side by side would only make both
    // wait, and the first level is what the player is waiting for, so it goes first.
    const [made, drawn] = (
      profile.parallel > 1
        ? await together<unknown>([playable, () => drawOn("art", base)])
        : [await playable(), await drawOn("art", base)]
    ) as [Awaited<ReturnType<typeof playable>>, Draft];
    save({
      stage: "levels",
      draft: joinDrafts(base, [drawn, made.draft]),
      level: 1,
      built: made.first ? [0] : [],
      dropped: made.first ? [] : [0],
    });
    emit(
      made.first
        ? { kind: "level-ready", n: 1, of: total }
        : { kind: "level-dropped", n: 1, of: total },
    );
    if (made.first) await preview();
  }

  // 2. the other levels, several at once where they don't depend on each other
  if (cp.stage === "levels") {
    const codeRequests: { index: number; level: string; change: string }[] = [];
    const tried = new Map<number, string>();
    // a resumed build still owes the drawings it hadn't finished
    sendArtists(cp.draft!);

    const makeLevel = async (i: number): Promise<void> => {
      emit({ kind: "level", n: i + 1, of: total, name: design.levels[i]!.name });
      for (let attempt = 0; attempt < 2; attempt++) {
        const base = cp.draft!;
        const ctx = await tryLevel(i, base, attempt, tried.get(i));
        if (ctx.accepted) {
          // other levels may have been finished meanwhile: join this one to the game as it is now
          save({
            draft: joinDrafts(base, [cp.draft!, ctx.draft]),
            built: [...built(), i].sort((a, b) => a - b),
            level: Math.max(cp.level, i + 1),
          });
          emit({ kind: "level-ready", n: i + 1, of: total });
          void preview().catch(() => undefined);
          return;
        }
        if (ctx.needsCode && !codeRequests.some((r) => r.index === i)) {
          codeRequests.push({ index: i, level: levelIdOf(pathOf(i)), change: ctx.needsCode });
          return;
        }
        tried.set(i, ctx.lastFailure?.slice(0, 1500) ?? "it was not finished");
      }
      save({ dropped: [...cp.dropped, i], level: Math.max(cp.level, i + 1) });
      emit({ kind: "level-dropped", n: i + 1, of: total });
    };

    /** Stand-ins left over from the slice, or asked for by the rules task. */
    const drawRest = async (): Promise<void> => {
      const base = cp.draft!;
      if (!artLeft(base).length) return;
      const drawn = await drawOn("art (rest)", base);
      save({ draft: joinDrafts(base, [cp.draft!, drawn]) });
    };

    const runLevels = async (wanted: readonly number[], extra: (() => Promise<void>)[] = []) => {
      const jobs: (() => Promise<void>)[] = [
        ...extra,
        ...wanted.map((i) => async () => {
          if (overTime() && built().length >= family.minLevels) {
            save({ dropped: [...cp.dropped, i], level: Math.max(cp.level, i + 1) });
            emit({ kind: "level-dropped", n: i + 1, of: total });
            return;
          }
          await makeLevel(i);
        }),
      ];
      const lanes = family.linksPrevious ? 1 : Math.max(1, profile.parallel);
      const worker = async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          cancelled();
          await job();
        }
      };
      await together(Array.from({ length: lanes }, () => worker));
    };

    const left = () =>
      range(0, total).filter((i) => !built().includes(i) && !cp.dropped.includes(i));
    await runLevels(left(), [drawRest]);

    if (codeRequests.length) {
      // the code is changed once, with every request together, and those levels are tried again
      emit({ kind: "code" });
      const ctx = context(
        cloneDraft(cp.draft!),
        (p) => p.startsWith("src/") || (p in cp.draft!.files && !p.startsWith("data/levels/")),
      );
      await runIn("code", "fix", false, ctx, codeFixPrompt(design, ctx.draft, codeRequests), [
        ...buildTools(ctx),
        ...fixTools(
          ctx,
          levelFiles(ctx.draft, family.levelSchema).map(([p]) => levelIdOf(p)),
        ),
      ]);
      if (ctx.accepted) save({ draft: ctx.draft });
      await runLevels(left());
    }
    await previews.catch(() => undefined);
    if (keptLevels(cp, family) < family.minLevels)
      throw new AiError(
        "invalid-after-retries",
        `Only ${keptLevels(cp, family)} levels came out working; a game needs ${family.minLevels}.`,
        cp.cost,
      );
    save({ stage: "checks" });
  }

  // 3. whole-game checks and the look check, with capped fix rounds
  const lookable = canLook && profile.shots > 0;
  let verdict: Verdict | null = null;
  let lookWarnings: string[] = [];
  let pictures: string[] = [];
  let dressed: Dressed | undefined;
  /** Set when a kid's game looked wrong with its pictures on: it goes on without them. */
  let plain = false;
  let plainWhy: string[] = [];
  for (;;) {
    cancelled();
    emit({ kind: "checking", what: "package" });
    withLevels(cp.draft!);
    const checked = await wholeGame(
      deps,
      cp.draft!,
      design,
      family,
      mode,
      profile,
      options.others,
      cp.dropped.length,
      cp.fixRound >= profile.fixRounds || overTime(),
    );
    let lookProblems: string[] = [];
    if (checked.problems.length === 0 && checked.bundle) {
      sendArtists(cp.draft!);
      await finishArtists();
      if (sendAgain(cp.draft!)) await finishArtists();
      cancelled();
    }
    if (checked.problems.length === 0 && checked.bundle)
      dressed =
        plain || (mode !== "adult" && !lookable)
          ? undefined
          : await studio.dress(cp.draft!, FINAL_WAIT_MS);
    if (checked.problems.length === 0 && checked.bundle && lookable) {
      emit({ kind: "looking" });
      const levels = levelFiles(cp.draft!, family.levelSchema).map(([p]) => levelIdOf(p));
      const seen = await judge(
        dressed?.shown ?? dressed?.bundle ?? checked.bundle,
        levels,
        profile.shots,
        checked.reports[0]?.facts ?? {},
      );
      pictures = seen.pictures;
      verdict = seen.verdict;
      if (pictures.length === 0)
        lookWarnings = [`no pictures could be taken, so the look was not checked${noPictures}`];
      // pictures that pass one by one can still add up to something else
      if (mode === "kid" && dressed && !(verdict && kidMayPreview(verdict, kidLevels()))) {
        plain = true;
        plainWhy = [
          `its pictures were left off: ${
            verdict
              ? verdict.unsuitable.join("; ")
              : "nobody could look at the whole game with them"
          }`,
        ];
        continue;
      }
      if (verdict) {
        const found = verdictFindings(verdict, mode, own, kidLevels());
        // the higher reading wins: the game now declares what the pictures showed
        const raised = raisedBySeen(cp.draft!.content, verdict.seen);
        if (JSON.stringify(raised) !== JSON.stringify(cp.draft!.content))
          save({ draft: { ...cp.draft!, content: raised } });
        lookProblems = found.problems;
        lookWarnings = found.warnings;
      }
      // look problems get fix rounds like any other; once those are used up, an adult's game
      // keeps them as warnings, and a kid's game with something unsuitable is not kept
      if (
        lookProblems.length &&
        ((cp.fixRound >= profile.fixRounds && cp.lookFixed) || overTime())
      ) {
        const unsuitable = lookProblems.filter((p) => p.startsWith("not for a child: "));
        if (mode === "kid" && unsuitable.length)
          throw new AiError(
            "blocked",
            `The look check found things not suitable for a child: ${unsuitable.join("; ")}`,
            cp.cost,
          );
        lookWarnings = [...lookWarnings, ...lookProblems];
        lookProblems = [];
      }
    } else if (
      checked.problems.length === 0 &&
      checked.bundle &&
      !canLook &&
      deps.snapshotter &&
      profile.shots > 0 &&
      pictures.length === 0
    ) {
      // a model that can't see (a home PC's): pictures for the record, for the adult who has to
      // look at a kid's game and for the judges, but no verdict, so a kid's game still waits
      const levels = levelFiles(cp.draft!, family.levelSchema).map(([p]) => levelIdOf(p));
      pictures = await deps.snapshotter
        .shoot(checked.bundle, shotsFor(levels, profile.shots))
        .catch(() => []);
    }
    if (checked.problems.length === 0 && checked.bundle && lookProblems.length === 0) {
      save({ stage: "done" });
      emit({ kind: "ready" });
      return {
        bundle: dressed?.bundle ?? checked.bundle,
        sources: { ...cp.draft!.sources },
        pictures,
        report: {
          design,
          levels: checked.reports,
          dropped: cp.dropped.map((i) => design.levels[i]!.id),
          warnings: [
            ...checked.warnings,
            ...lookWarnings,
            ...plainWhy,
            ...(dressed?.warnings ?? []),
          ],
          steps: cp.steps,
          cost: cp.cost,
          fingerprint: fingerprint(checked.bundle),
          look: verdict,
        },
      };
    }
    const lookRound = lookProblems.length > 0 && !cp.lookFixed;
    if ((cp.fixRound < profile.fixRounds || lookRound) && !overTime()) {
      emit({ kind: "fixing", round: cp.fixRound + 1 });
      const ctx = context(
        cloneDraft(cp.draft!),
        (p) => p in cp.draft!.files || p === ENTRY || (own && p.startsWith("src/")),
      );
      await runIn(
        `fix ${cp.fixRound + 1}`,
        "fix",
        cp.fixRound > 0,
        ctx,
        (own ? ownFixPrompt : fixPrompt)(design, ctx.draft, family, [
          ...checked.problems,
          ...lookProblems,
        ]),
        [
          ...buildTools(ctx),
          ...(own ? artTools(ctx).filter((t) => t.name === "write_art") : []),
          // a change to a game's own code can break any level, so all of them are played again
          ...fixTools(
            ctx,
            own
              ? levelFiles(ctx.draft, family.levelSchema).map(([p]) => levelIdOf(p))
              : checked.failingLevels,
          ),
        ],
      );
      save({
        fixRound: cp.fixRound + 1,
        ...(lookProblems.length ? { lookFixed: true } : {}),
        ...(ctx.accepted ? { draft: ctx.draft } : {}),
      });
      continue;
    }
    // out of fix rounds: drop the levels that still fail, if enough are left
    const failing = new Set(checked.failingLevels);
    if (failing.size && checked.otherProblems.length === 0) {
      const draft = cloneDraft(cp.draft!);
      const droppedNow: number[] = [];
      for (const [p] of levelFiles(draft, family.levelSchema)) {
        if (!failing.has(levelIdOf(p))) continue;
        delete draft.files[p];
        const index = design.levels.findIndex((l, i) => family.levelPath(i, l.id) === p);
        if (index >= 0) droppedNow.push(index);
      }
      if (levelFiles(draft, family.levelSchema).length >= family.minLevels) {
        save({ draft, dropped: [...cp.dropped, ...droppedNow], fixRound: cp.fixRound });
        for (const i of droppedNow)
          emit({ kind: "level-dropped", n: i + 1, of: design.levels.length });
        continue;
      }
    }
    throw new AiError(
      "invalid-after-retries",
      `The game still has problems after ${profile.fixRounds} fix rounds: ${checked.problems.slice(0, 3).join("; ")}`,
      cp.cost,
    );
  }
}

/** Playtests in a row the bot fails on the first level's first try before it is made afresh. */
export const STUCK_AFTER = 3;

/** How long a game handed out waits for pictures still being painted: first play comes first. */
const PREVIEW_WAIT_MS = 6_000;
/** The finished game waits longer; what isn't painted by then stays as it was drawn. */
const FINAL_WAIT_MS = 120_000;

/** A hash of everything that decides how a game looks. */
/** How long a finished game waits for drawings that are still being made. */
const PAINTERS_WAIT_MS: Readonly<Record<Profile["id"], number>> = {
  quick: 150_000,
  standard: 480_000,
  deep: 900_000,
  local: 0,
};

const artPrint = (draft: Draft): string =>
  hash(
    JSON.stringify(
      Object.entries(draft.files)
        .filter(([, f]) => ART_SCHEMAS.has(f.schema))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

function keptLevels(cp: BuildCheckpoint, family: FamilyAdapter): number {
  return cp.draft ? levelFiles(cp.draft, family.levelSchema).length : 0;
}

interface WholeGame {
  readonly bundle?: Bundle;
  readonly problems: string[];
  readonly warnings: string[];
  readonly reports: LevelReport[];
  /** Levels with a blocking finding (a fix replays these). */
  readonly failingLevels: string[];
  /** Problems that are not about one level. */
  readonly otherProblems: string[];
}

/** Every check on the whole game: assemble, the bot on every level, the facts. */
export async function wholeGame(
  deps: MakeDeps,
  draft: Draft,
  design: Design,
  family: FamilyAdapter,
  mode: Mode,
  profile: Profile,
  others: readonly Fingerprint[] = [],
  dropped = 0,
  /** Out of fix rounds: a game that plays is kept, and what the plan promised beyond it is said. */
  settle = false,
): Promise<WholeGame> {
  const built = await assemble(draft, design, family);
  if (!built.bundle)
    return {
      problems: [...built.problems],
      warnings: [],
      reports: [],
      failingLevels: [],
      otherProblems: [...built.problems],
    };
  const report = await deps.playtester.run({
    bundle: built.bundle,
    // the game's own levels (a racing game also lists each track in its other classes)
    levels: levelFiles(draft, family.levelSchema).map(([p]) => levelIdOf(p)),
    gentle: mode === "kid",
    maxSeconds: profile.levelSeconds,
    ...(design.custom ? { expectFacts: design.custom.facts } : {}),
  });
  if (report.error)
    return {
      problems: [`the game did not run: ${report.error}`],
      warnings: [],
      reports: [],
      failingLevels: [],
      otherProblems: [`the game did not run: ${report.error}`],
    };
  const failing: string[] = [];
  const levelProblems: string[] = [];
  const warnings: string[] = [];
  for (const r of report.reports) {
    const blocking = blockingFindings(r, profile.flatBlocks);
    if (!r.won || blocking.length) {
      failing.push(r.level);
      levelProblems.push(
        `level ${r.level}: ${blocking.map((f) => `${f.kind}: ${f.detail}`).join("; ") || "the bot did not finish it"}`,
      );
    }
    for (const f of r.findings)
      if (!blocking.includes(f)) warnings.push(`level ${r.level}: ${f.kind}: ${f.detail}`);
  }
  const facts = factsProblems(design, report.reports, dropped);
  warnings.push(...facts.warnings);
  if (settle) warnings.push(...facts.problems.splice(0));
  for (const i of artLeft(draft)) warnings.push(`${i.kind} ${i.id} is still a plain stand-in`);
  const copies = varietyFindings(fingerprint(built.bundle), [
    ...(REFERENCE_PRINTS as Fingerprint[]),
    ...others,
  ]).map((f) => f.detail);
  const problems = [...levelProblems, ...facts.problems, ...copies];
  return {
    bundle: built.bundle,
    problems,
    warnings,
    reports: [...report.reports],
    failingLevels: failing,
    otherProblems: [...facts.problems, ...copies],
  };
}

/** The plan a player reads, screened again in its mode. */
export function planOf(
  design: Design,
  mode: Mode,
): { title: string; summary: string; style: string } {
  const plan = {
    title: design.title,
    summary: design.summary,
    style: `${design.style.style} (${design.style.note})`,
  };
  for (const t of Object.values(plan)) {
    const d = screenText(t, mode);
    if (!d.allowed)
      throw new AiError(
        "blocked",
        `The plan was stopped by the safety filter: ${d.reasons.join(", ")}`,
      );
  }
  return plan;
}
