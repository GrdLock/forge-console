/**
 * Making a game package (session 14): a pipeline in code whose steps are short tool-loop tasks.
 * Questions, design and plan come first (the player approves the plan); then the build runs as
 * foundation, one task per level, and the whole-game checks with capped fix rounds. Every step
 * ends in a checkpoint, so a build resumes from where it was after sleep, a restart or a crash.
 */
import type { Bundle } from "@forge/game-lib";
import type { RunRequest, RunResult } from "../loop/runner.ts";
import { blockingFindings, type LevelReport } from "../playtest/core.ts";
import type { Playtester } from "../playtest/runner.ts";
import {
  buildInstructions,
  designInstructions,
  designPrompt,
  fixPrompt,
  foundationPrompt,
  levelPrompt,
  modeNote,
  questionsPrompt,
} from "../prompts/make.ts";
import { screenText } from "../safety/filter.ts";
import { styleHint } from "../style.ts";
import { AiError, type Cost, type Mode, NO_COST, type ToolDef, addCost } from "../types.ts";
import { assemble } from "./assemble.ts";
import { type Design, DIMENSION } from "./design.ts";
import { type DesignState, type Question, designTools, questionTools } from "./design-tools.ts";
import { type Draft, ENTRY, cloneDraft, idFromTitle, newDraft } from "./draft.ts";
import type { MakeEvent, MakeEventBody } from "./events.ts";
import { FAMILY_ADAPTERS, availableFamilies, type FamilyAdapter } from "./families/index.ts";
import { levelFiles, levelIdOf } from "./families/types.ts";
import { type Profile, type Step } from "./profiles.ts";
import REFERENCE_PRINTS from "../examples/fingerprints.json" with { type: "json" };
import { type Fingerprint, fingerprint, varietyFindings } from "./variety.ts";
import {
  type Snapshotter,
  type Verdict,
  judgePrompt,
  judgeTools,
  shotsFor,
  verdictFindings,
} from "./look.ts";
import { type BuildContext, buildTools, fixTools, foundationTools, levelTools } from "./tools.ts";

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
  /** The next level of the design to build. */
  readonly level: number;
  readonly draft: Draft | null;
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

export interface BuildOptions {
  readonly design: Design;
  readonly mode: Mode;
  readonly profile: Profile;
  readonly checkpoint?: BuildCheckpoint;
  readonly onEvent?: (event: MakeEvent) => void;
  readonly onCheckpoint?: (checkpoint: BuildCheckpoint) => void;
  readonly signal?: AbortSignal;
  /** Fingerprints of the other games made on this console (the reference games are always in). */
  readonly others?: readonly Fingerprint[];
  /** The player's request, for the look check (the design's premise when left out). */
  readonly request?: string;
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
): Promise<{ questions: Question[]; cost: Cost; record: StepRecord }> {
  const state: DesignState = {};
  const { run, record } = await task(deps, "questions", "questions", false, {
    system: { stable: designInstructions(), extra: modeNote(mode) },
    prompt: questionsPrompt(request, styleHint(request)),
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
    readonly previous?: Design;
  },
): Promise<{ design: Design; cost: Cost; record: StepRecord }> {
  const { mode, profile } = options;
  const families = availableFamilies().filter((f) => !(mode === "kid" && f === "horror"));
  let spent = NO_COST;
  for (const stronger of [false, true]) {
    const state: DesignState = {};
    const tools = designTools(state, {
      mode,
      families,
      signatures: (f) => FAMILY_ADAPTERS[f]?.signatures ?? [],
      facts: (f) => FAMILY_ADAPTERS[f]?.facts ?? [],
      levelRange: profile.levels,
    });
    const { run, record } = await task(deps, "design", "design", stronger, {
      system: { stable: designInstructions(), extra: modeNote(mode) },
      prompt: designPrompt({
        request: options.request,
        answers: options.answers ?? [],
        hint: styleHint(options.request),
        families,
        levelRange: profile.levels,
        ...(options.previous ? { previous: options.previous } : {}),
      }),
      tools,
      budget: profile.budgets.design,
    });
    spent = addCost(spent, run.cost);
    if (run.end === "done" && state.design) return { design: state.design, cost: spent, record };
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
  const f = FAMILY_ADAPTERS[design.family];
  if (!f)
    throw new AiError("invalid-after-retries", `Forge can't make ${design.family} games yet.`);
  return f;
}

export function firstDraft(design: Design, mode: Mode, family: FamilyAdapter): Draft {
  const draft = newDraft({
    id: idFromTitle(design.title),
    family: family.family,
    dimension: DIMENSION[design.family],
    library: family.library,
    mode,
    content: design.content,
  });
  draft.text["game.title"] = design.title;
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
  const stable = buildInstructions(family);
  const extra = modeNote(mode);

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
  const emit = (body: MakeEventBody) =>
    options.onEvent?.({ ...body, at: stamp(deps), cost: cp.cost } as MakeEvent);
  const save = (next: Partial<BuildCheckpoint>) => {
    cp = { ...cp, ...next };
    options.onCheckpoint?.(cp);
  };
  const record = (r: StepRecord) =>
    save({ steps: [...cp.steps, r], cost: addCost(cp.cost, r.cost) });
  const cancelled = () => {
    if (signal?.aborted) throw new AiError("over-budget", "The build was cancelled.", cp.cost);
  };
  const overTime = () => (stamp(deps) - started) / 1000 > profile.maxJobSeconds;
  if (options.checkpoint) emit({ kind: "resumed" });

  const context = (draft: Draft, writable: (p: string) => boolean): BuildContext => ({
    draft,
    design,
    family,
    mode,
    playtester: deps.playtester,
    writable,
    flatBlocks: profile.flatBlocks,
    levelSeconds: profile.levelSeconds,
    flatSubmits: profile.flatSubmits,
    reports: new Map(),
  });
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
      system: { stable, extra },
      prompt,
      tools,
      budget: profile.budgets[step],
      ...(signal ? { signal } : {}),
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

  // 1. foundation
  if (cp.stage === "foundation") {
    emit({ kind: "foundation" });
    let done: Draft | null = null;
    for (const stronger of [false, true]) {
      const ctx = context(
        cp.draft ? cloneDraft(cp.draft) : firstDraft(design, mode, family),
        (p) => family.foundation.some((f) => f.path === p) || p === ENTRY,
      );
      const run = await runIn(
        "foundation",
        "foundation",
        stronger,
        ctx,
        foundationPrompt(design, family),
        [...buildTools(ctx), ...foundationTools(ctx)],
      );
      if (ctx.accepted) {
        done = ctx.draft;
        break;
      }
      if (ctx.blocked && mode === "kid" && stronger)
        throw new AiError(
          "blocked",
          `The game's text was stopped by the safety filter: ${ctx.blocked.join(", ")}`,
          cp.cost,
        );
      if (stronger) failedRun(run, cp.cost, "The game's foundation did not come together");
    }
    save({ stage: "levels", draft: done, level: 0 });
  }

  // 2. one task per level
  if (cp.stage === "levels") {
    const total = design.levels.length;
    for (let i = cp.level; i < total; i++) {
      cancelled();
      if (overTime() && keptLevels(cp, family) >= family.minLevels) {
        save({ dropped: [...cp.dropped, ...range(i, total)], level: total });
        break;
      }
      const level = design.levels[i]!;
      const path = family.levelPath(i, level.id);
      const previous = levelFiles(cp.draft!, family.levelSchema).at(-1)?.[0] ?? null;
      const nextLevel = design.levels[i + 1];
      const links = family.levelLinks?.(
        previous,
        path,
        nextLevel ? family.levelPath(i + 1, nextLevel.id) : null,
      );
      emit({ kind: "level", n: i + 1, of: total, name: level.name });
      let accepted: Draft | null = null;
      for (let attempt = 0; attempt < 2 && !accepted; attempt++) {
        const ctx = context(
          cloneDraft(cp.draft!),
          (p) =>
            p === path ||
            (family.linksPrevious === true && p === previous) ||
            family.foundation.some((f) => f.path === p && f.schema !== "style2d"),
        );
        await runIn(
          `level ${i + 1}`,
          "level",
          attempt > 0,
          ctx,
          levelPrompt(design, level, i, path, ctx.draft, family, links),
          [...buildTools(ctx), ...levelTools(ctx, path)],
        );
        if (ctx.accepted) accepted = ctx.draft;
      }
      if (accepted) {
        const first = keptLevels(cp, family) === 0;
        save({ draft: accepted, level: i + 1 });
        emit({ kind: "level-ready", n: i + 1, of: total });
        if (first) emit({ kind: "first-level-playable" });
      } else {
        save({ dropped: [...cp.dropped, i], level: i + 1 });
        emit({ kind: "level-dropped", n: i + 1, of: total });
      }
    }
    if (keptLevels(cp, family) < family.minLevels)
      throw new AiError(
        "invalid-after-retries",
        `Only ${keptLevels(cp, family)} levels came out working; a game needs ${family.minLevels}.`,
        cp.cost,
      );
    save({ stage: "checks" });
  }

  // 3. whole-game checks and the look check, with capped fix rounds
  const lookable = deps.snapshotter !== undefined && deps.vision !== false && profile.shots > 0;
  let verdict: Verdict | null = null;
  let lookWarnings: string[] = [];
  let pictures: string[] = [];
  for (;;) {
    cancelled();
    emit({ kind: "checking", what: "package" });
    const checked = await wholeGame(
      deps,
      cp.draft!,
      design,
      family,
      mode,
      profile,
      options.others,
      cp.dropped.length,
    );
    let lookProblems: string[] = [];
    if (checked.problems.length === 0 && checked.bundle && lookable) {
      emit({ kind: "looking" });
      const levels = levelFiles(cp.draft!, family.levelSchema).map(([p]) => levelIdOf(p));
      const shots = shotsFor(levels, profile.shots);
      pictures = await deps.snapshotter!.shoot(checked.bundle, shots).catch(() => []);
      const state: { verdict?: Verdict } = {};
      if (pictures.length === 0) {
        verdict = null;
        lookWarnings = ["no pictures could be taken, so the look was not checked"];
      } else {
        cancelled();
        const { run, record: r } = await task(deps, "look", "look", false, {
          system: { stable: designInstructions(), extra },
          prompt: judgePrompt(
            options.request ?? design.premise,
            design,
            mode,
            checked.reports[0]?.facts ?? {},
            shots,
          ),
          images: pictures,
          tools: judgeTools(state),
          budget: profile.budgets.look,
          ...(signal ? { signal } : {}),
        });
        record({ ...r, ok: state.verdict !== undefined });
        if (run.end === "refused")
          throw new AiError("refused", "The AI declined to look.", cp.cost);
        verdict = state.verdict ?? null;
      }
      if (verdict) {
        const found = verdictFindings(verdict, mode);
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
    }
    if (checked.problems.length === 0 && checked.bundle && lookProblems.length === 0) {
      save({ stage: "done" });
      emit({ kind: "ready" });
      return {
        bundle: checked.bundle,
        sources: { ...cp.draft!.sources },
        pictures,
        report: {
          design,
          levels: checked.reports,
          dropped: cp.dropped.map((i) => design.levels[i]!.id),
          warnings: [...checked.warnings, ...lookWarnings],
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
      const ctx = context(cloneDraft(cp.draft!), (p) => p in cp.draft!.files || p === ENTRY);
      await runIn(
        `fix ${cp.fixRound + 1}`,
        "fix",
        cp.fixRound > 0,
        ctx,
        fixPrompt(design, ctx.draft, family, [...checked.problems, ...lookProblems]),
        [...buildTools(ctx), ...fixTools(ctx, checked.failingLevels)],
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
      if (f.kind === "flat" && !profile.flatBlocks)
        warnings.push(`level ${r.level}: flat: ${f.detail}`);
  }
  const facts = factsProblems(design, report.reports, dropped);
  warnings.push(...facts.warnings);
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
