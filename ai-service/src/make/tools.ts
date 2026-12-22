/**
 * The tools a model gets while it builds a game package (session 14). They all work on the task's
 * draft in memory, check what they are given at once, and answer in plain words the model can act
 * on. The same `ToolDef` shape as the recipe tools, so both runners serve them unchanged.
 */
import { DATA_SCHEMAS, TEXT_KEY, stringsThatCouldBeText } from "@forge/game-lib";
import { typecheckModules, staticCheck } from "@forge/game-lib/build";
import { z } from "zod";
import EXCERPTS from "../examples/excerpts.json" with { type: "json" };
import { applyPatch, patchOpSchema } from "../patch.ts";
import { blockingFindings, type LevelReport, type PlaytestReport } from "../playtest/core.ts";
import type { Playtester } from "../playtest/runner.ts";
import { guideLookup, guideTitles } from "../prompts/guide.ts";
import { screenText } from "../safety/filter.ts";
import type { Mode, ToolDef, ToolOutcome } from "../types.ts";
import { assemble, missingFor } from "./assemble.ts";
import type { Design } from "./design.ts";
import {
  ART_FILES,
  ART_KINDS,
  type ArtKind,
  addStandIn,
  artLeft,
  settleArt,
  storeArt,
} from "./art.ts";
import { type Draft, ENTRY, cloneDraft } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import { levelFiles, levelIdOf } from "./families/types.ts";
import { hasNulls, withoutNulls } from "./no-nulls.ts";

/** What a build task's tools share. */
export interface BuildContext {
  draft: Draft;
  readonly design: Design;
  readonly family: FamilyAdapter;
  readonly mode: Mode;
  readonly playtester: Playtester;
  /** Data files this task may write (foundation files, its level, or files a fix names). */
  readonly writable: (path: string) => boolean;
  /** Whether `flat` findings stop a level (the profile's choice). */
  readonly flatBlocks: boolean;
  /** The bot's time limit per level, in game seconds. */
  readonly levelSeconds: number;
  /** Level submits in which `flat` still refuses the level. */
  readonly flatSubmits: number;
  /** Submits so far in this task. */
  submits?: number;
  /** Set by the submit tool when the task's work is accepted. */
  accepted?: boolean;
  /** The last playtest report per level, for the pipeline's record. */
  readonly reports: Map<string, LevelReport>;
  /** The last check that failed only because of the safety filter. */
  blocked?: string[];
  /** The last check that failed, for the step's record. */
  lastFailure?: string;
  /**
   * Pad a level's short rows with open air to the widest one before checking it (the local
   * profile, session 19: a small model can't count to 37). Only open air is added, so the level
   * the model drew is unchanged, and the bot still plays it.
   */
  readonly mendRows?: boolean;
  /** A small local model writes the game (session 19): its tool results say what comes next. */
  readonly smallModel?: boolean;
  /** Facts every level must report (a game of its own names them in its design). */
  readonly expectFacts?: readonly string[];
  /** What a level needs from the code that the code can't do (`needs_code`). */
  needsCode?: string;
  /**
   * Called once, the first time the bot finishes the task's levels with nothing left that would
   * stop them but `flat` findings: a version good enough to play while the task makes it richer.
   */
  onFinished?: (draft: Draft) => void;
  /** Set once `onFinished` has been called. */
  finished?: boolean;
  /**
   * Playtests in a row the bot may fail to finish before the task gives up and the level is tried
   * afresh on the stronger model (the first level's first try: first play waits on it). Only
   * until the bot first finishes it.
   */
  stuckAfter?: number;
  /** Playtests in a row the bot did not finish. */
  unfinished?: number;
}

const ok = (content: string) => ({ content });
const err = (content: string) => ({ content, isError: true });

function zodProblems(error: z.ZodError, path: string): string {
  return error.issues
    .slice(0, 6)
    .map((i) => `- ${path}${i.path.length ? ` at ${i.path.join(".")}` : ""}: ${i.message}`)
    .join("\n");
}

/** The schema of a data path for this family, or null if the family has no such file. */
export function schemaFor(family: FamilyAdapter, path: string): string | null {
  const f = family.foundation.find((x) => x.path === path);
  if (f) return f.schema;
  const levelDir = family.levelPath(0, "x").replace(/[^/]+$/, "");
  if (
    path.startsWith(levelDir) &&
    /^[a-z0-9][a-z0-9._-]{0,39}\.json$/.test(path.slice(levelDir.length))
  )
    return family.levelSchema;
  return family.extraData?.(path) ?? null;
}

/** Checks one data file on its own: schema, no sentences, kid mode's picture rule. */
export function dataProblems(schema: string, value: unknown, mode: Mode, path: string): string[] {
  const zod = DATA_SCHEMAS[schema];
  if (!zod) return [`${path}: no data schema "${schema}"`];
  const r = zod.safeParse(value);
  if (!r.success)
    return [`${path} does not fit its schema (${schema}):\n${zodProblems(r.error, path)}`];
  const text = stringsThatCouldBeText(value);
  if (text.length)
    return [
      `${path} has strings that could be words (data holds ids, keys and colours only; put words in text.json and use their keys): ${text
        .slice(0, 4)
        .map((s) => JSON.stringify(s.slice(0, 30)))
        .join(", ")}`,
    ];
  if (mode === "kid" && schema === "images" && JSON.stringify(value).includes('"asset"'))
    return [`kid mode: ${path} can't use picture files; use pixels images`];
  if (mode === "kid" && schema === "models" && JSON.stringify(value).includes('"gltf"'))
    return [`kid mode: ${path} can't use model files; use the library's models`];
  return [];
}

export function playtestText(report: PlaytestReport, flatBlocks: boolean): string {
  if (report.error) return `The game did not run: ${report.error}`;
  return report.reports
    .map((r) => {
      const blocking = blockingFindings(r, flatBlocks);
      const head = `Level ${r.level}: ${r.won ? `the bot finished it in ${r.seconds} s` : "the bot did not finish it"}${blocking.length ? "" : " (accepted)"}`;
      const findings = r.findings.map(
        (f) => `- ${f.kind}${blocking.includes(f) ? "" : " (a warning)"}: ${f.detail}`,
      );
      const loose = `Without the assist the bot ${r.unassisted.won ? "also finished" : "did not finish"} (hurt ${r.unassisted.hurt} times).`;
      const depth = r.depth
        ? `Depth: ${Object.entries(r.depth)
            .filter(([k]) => !["width", "height"].includes(k))
            .map(([k, v]) => `${k} ${Array.isArray(v) ? v.join("/") || "-" : String(v)}`)
            .join(", ")}`
        : "";
      const facts = r.general
        ? `The game says: ${Object.entries(r.facts)
            .slice(0, 12)
            .map(([k, v]) => `${k} ${String(v)}`)
            .join(", ")}.`
        : "";
      return [head, ...findings, loose, depth, facts].filter(Boolean).join("\n");
    })
    .join("\n\n");
}

export function buildTools(ctx: BuildContext): ToolDef[] {
  const readGuide: ToolDef = {
    name: "read_guide",
    description: "Read a section of the Forge game library guide by its heading.",
    input: { section: z.string().min(1).max(80).describe("A heading or part of one") },
    run({ section }) {
      const found = guideLookup(section as string);
      return found
        ? ok(found)
        : err(`No section like that. Headings: ${guideTitles().join(" | ")}`);
    },
  };

  const listFiles: ToolDef = {
    name: "list_files",
    description: "List the package's files so far, with their sizes.",
    input: {},
    run() {
      const lines = [
        `text.json: ${Object.keys(ctx.draft.text).length} keys`,
        ...Object.entries(ctx.draft.files).map(
          ([p, f]) => `${p} (${f.schema}): ${JSON.stringify(f.value).length} bytes`,
        ),
        ...Object.keys(ctx.draft.sources).map((p) => `${p}: code`),
      ];
      return ok(lines.join("\n"));
    },
  };

  const readFile: ToolDef = {
    name: "read_file",
    description: "Read one of the package's files: text.json, a data file or a code module.",
    input: { path: z.string().min(1).max(120) },
    run({ path }) {
      const p = path as string;
      if (p === "text.json") return ok(JSON.stringify(ctx.draft.text));
      if (ctx.draft.files[p]) return ok(JSON.stringify(ctx.draft.files[p].value));
      if (ctx.draft.sources[p] !== undefined) return ok(ctx.draft.sources[p]);
      return err(`No file ${p}. Use list_files.`);
    },
  };

  const writeData: ToolDef = {
    name: "write_data",
    description:
      "Write a whole data file (JSON). It is checked against its schema at once; a file that fails is not stored.",
    input: {
      path: z.string().min(1).max(120).describe("e.g. data/looks.json or data/levels/01-gate.json"),
      json: z.record(z.string(), z.unknown()).describe("The file's whole content"),
    },
    run({ path, json }) {
      const p = path as string;
      const schema = schemaFor(ctx.family, p);
      if (!schema)
        return err(
          `${p} is not a file this game has. Files: ${ctx.family.foundation.map((f) => f.path).join(", ")}, and levels as ${ctx.family.levelPath(0, "<id>")}.`,
        );
      if (!ctx.writable(p)) return err(notYours(ctx, p));
      let mended = ctx.mendRows ? padRows(json) : { value: json, padded: 0 };
      let problems = dataProblems(schema, mended.value, ctx.mode, p);
      if (problems.length && hasNulls(mended.value)) {
        const bare = withoutNulls(mended.value);
        if (!dataProblems(schema, bare, ctx.mode, p).length) {
          mended = { ...mended, value: bare };
          problems = [];
        }
      }
      if (problems.length) return err(problems.join("\n"));
      const before = ctx.draft.files[p]?.value;
      if (before !== undefined && JSON.stringify(before) === JSON.stringify(mended.value))
        return ok(
          `${p} is already exactly this; nothing changed. If it is finished, call your task's submit tool (submit_level, submit_foundation, submit_fix…) to have it checked.`,
        );
      ctx.draft.files[p] = { schema, value: mended.value };
      settleArt(ctx.draft, p, before);
      const stored = mended.padded
        ? `Stored ${p} (${mended.padded} short rows padded with open air to the widest).`
        : `Stored ${p}.`;
      // a small model may keep rewriting a file that is already good: say what comes next
      return ok(
        ctx.smallModel ? `${stored} When it is finished, call your task's submit tool.` : stored,
      );
    },
  };

  const patchData: ToolDef = {
    name: "patch_data",
    description:
      "Change one data file with JSON Patch operations (add, remove, replace; paths are JSON Pointers like /rows/3 or /movers/0/speed), then check it.",
    input: { path: z.string().min(1).max(120), ops: z.array(patchOpSchema).min(1).max(100) },
    run({ path, ops }) {
      const p = path as string;
      const file = ctx.draft.files[p];
      if (!file) return err(`No file ${p}.`);
      if (!ctx.writable(p)) return err(notYours(ctx, p));
      const patched = applyPatch(file.value, ops as z.output<typeof patchOpSchema>[]);
      if (!patched.ok) return err(patched.error);
      const value = ctx.mendRows ? padRows(patched.value).value : patched.value;
      const problems = dataProblems(file.schema, value, ctx.mode, p);
      if (problems.length) return err(problems.join("\n"));
      ctx.draft.files[p] = { schema: file.schema, value };
      settleArt(ctx.draft, p, file.value);
      return ok(`Patched ${p}.`);
    },
  };

  const writeText: ToolDef = {
    name: "write_text",
    description:
      "Add or replace entries in text.json (key to the words a player sees). Each is screened as it arrives.",
    input: {
      entries: z
        .record(z.string(), z.string().max(400))
        .describe('e.g. { "level.01-gate.title": "The Gate", "ui.start": "Start" }'),
    },
    run({ entries }) {
      const refused: string[] = [];
      let stored = 0;
      for (const [key, value] of Object.entries(entries as Record<string, string>)) {
        if (!TEXT_KEY.test(key)) {
          refused.push(`"${key}" is not a valid key (lower case, digits, . _ -)`);
          continue;
        }
        const screened = screenText(value, ctx.mode, ctx.draft.levels?.language ?? 0);
        if (!screened.allowed) {
          refused.push(`${key}: not allowed in ${ctx.mode} mode (${screened.reasons.join(", ")})`);
          ctx.blocked = [...(ctx.blocked ?? []), ...screened.reasons];
          continue;
        }
        ctx.draft.text[key] = value;
        stored++;
      }
      return refused.length
        ? err(`Stored ${stored}. Refused:\n${refused.map((r) => `- ${r}`).join("\n")}`)
        : ok(`Stored ${stored} entries.`);
    },
  };

  const writeCode: ToolDef = {
    name: "write_code",
    description:
      "Write a code module (TypeScript). It is checked at once: imports only forge:lib and the game's own modules, string literals only text keys or short ids, and a type check against the library.",
    input: { path: z.string().regex(/^src\/[a-z0-9-]+\.ts$/), source: z.string().max(60000) },
    run({ path, source }) {
      const p = path as string;
      if (!ctx.writable(p) && p !== ENTRY) return err(notYours(ctx, p));
      return storeCode(ctx, p, source as string);
    },
  };

  const patchCode: ToolDef = {
    name: "patch_code",
    description:
      "Change a code module by replacing exact pieces of it, then check it as write_code does. Each `find` must appear exactly once. Much quicker than writing the module again.",
    input: {
      path: z.string().regex(/^src\/[a-z0-9-]+\.ts$/),
      edits: z
        .array(z.object({ find: z.string().min(1).max(8000), replace: z.string().max(20000) }))
        .min(1)
        .max(40),
    },
    run({ path, edits }) {
      const p = path as string;
      const before = ctx.draft.sources[p];
      if (before === undefined) return err(`No module ${p}.`);
      let source: string = before;
      if (!ctx.writable(p) && p !== ENTRY) return err(notYours(ctx, p));
      const list = edits as { find: string; replace: string }[];
      for (const [i, e] of list.entries()) {
        const parts: string[] = source.split(e.find);
        if (parts.length !== 2)
          return err(
            `Edit ${i + 1}: the text to find appears ${parts.length - 1} times in ${p}; nothing was changed.`,
          );
        source = parts.join(e.replace);
      }
      return storeCode(ctx, p, source);
    },
  };

  const needArt: ToolDef = {
    name: "need_art",
    description: `Add an id the ids sheet lacks (kinds: ${ART_KINDS.join(", ")}). A plain stand-in is there at once, so you can use the id; it is drawn later from what you say.`,
    input: {
      kind: z.enum(ART_KINDS),
      id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
      what: z.string().min(3).max(200).describe("What it looks or sounds like"),
      w: z.number().min(0.1).max(60).optional().describe("Width: tiles (looks), metres (models)"),
      h: z.number().min(0.1).max(60).optional(),
      d: z.number().min(0.1).max(60).optional(),
    },
    run(args) {
      const item = args as unknown as Parameters<typeof addStandIn>[1];
      const screened = screenText(item.what, ctx.mode);
      if (!screened.allowed)
        return err(`Not allowed in ${ctx.mode} mode (${screened.reasons.join(", ")}).`);
      return addStandIn(ctx.draft, item, ctx.design.style.palette)
        ? ok(`Added ${item.kind} ${item.id}.`)
        : ok(`${item.kind} ${item.id} is already there.`);
    },
  };

  const missing: ToolDef = {
    name: "missing",
    description:
      "What the game still lacks before levels can be built: required files, text keys the game shows and looks it draws.",
    input: {},
    run() {
      const lost = [
        ...ctx.family.foundation
          .filter((f) => f.required && !ctx.draft.files[f.path])
          .map((f) => `${f.path} (${f.what})`),
        ...(ctx.draft.sources[ENTRY] === undefined
          ? [`${ENTRY} (the ${ctx.family.define} call)`]
          : []),
      ];
      const gaps = [
        ...(lost.length ? [`Files not written yet: ${lost.join(", ")}`] : []),
        ...missingFor(ctx.draft, ctx.family),
        ...(["game.title", "game.description"].filter((k) => !ctx.draft.text[k]).length
          ? ["text.json needs game.title and game.description"]
          : []),
      ];
      return ok(gaps.length ? gaps.join("\n") : "Nothing is missing.");
    },
  };

  const examples =
    (EXCERPTS as Record<string, { system: string; what: string; json: string }[]>)[
      ctx.family.family
    ] ?? [];
  const getExample: ToolDef = {
    name: "get_example",
    description: `A short piece of a built-in game showing how one system is written, with its names replaced by placeholders. Systems: ${examples.map((e) => e.system).join(", ") || "(none for this kind of game)"}.`,
    input: { system: z.string().min(1).max(40) },
    run({ system }) {
      const e = examples.find((x) => x.system === system);
      if (!e)
        return err(
          `No example for "${system}". Systems: ${examples.map((x) => x.system).join(", ")}`,
        );
      return ok(
        `${e.what}. This shows how the data is written, nothing more: don't reuse its layout, its look or its shape; the game you are making has its own.\n${e.json}`,
      );
    },
  };

  return [
    readGuide,
    listFiles,
    readFile,
    writeData,
    patchData,
    writeText,
    writeCode,
    patchCode,
    needArt,
    ...(ctx.family.ownCode ? [] : [missing]),
    ...(examples.length ? [getExample] : []),
  ];
}

/** Checks a module with the rest of the code and stores it: imports, strings, types. */
function storeCode(ctx: BuildContext, p: string, source: string): { content: string } {
  const sources = { ...ctx.draft.sources, [p]: source };
  const found = staticCheck(sources, {
    textKeys: new Set(Object.keys(ctx.draft.text)),
    mode: "source",
  });
  const problems = found.length
    ? found.map((f) => `- ${f.file}:${f.line}: ${f.message}`)
    : typecheckModules(sources).map((t) => `- ${t.file}:${t.line}: ${t.message}`);
  if (!problems.length) {
    ctx.draft.sources[p] = source;
    return ok(`Stored ${p}.`);
  }
  if (!ctx.family.ownCode) return err(problems.slice(0, 8).join("\n"));
  // a long module is kept as it is, so the next call can patch it instead of sending it all again
  ctx.draft.sources[p] = source;
  return err(
    `Stored ${p}, but it doesn't pass its checks yet (fix it with patch_code):\n${problems.slice(0, 16).join("\n")}`,
  );
}

/** One entry of an art file, checked on its own. */
function artProblem(kind: ArtKind, id: string, entry: unknown, mode: Mode): string | null {
  const { path, schema } = ART_FILES[kind];
  return dataProblems(schema, { [id]: entry }, mode, `${path} ${id}`)[0] ?? null;
}

/** The art task's tools: entries of the sheet, stored one by one, so one mistake costs one entry. */
export function artTools(ctx: BuildContext): ToolDef[] {
  const kinds = ctx.family.art;
  const leftText = () => {
    const left = artLeft(ctx.draft);
    return left.length
      ? `Still to do: ${left.map((i) => `${i.kind} ${i.id}`).join(", ")}.`
      : "Everything in the sheet is done.";
  };
  return [
    {
      name: "write_art",
      description: `Write entries of one kind (${kinds.join(", ")}): an object of id to entry, in that kind's schema. Good entries are stored and bad ones come back with the reason. Send every entry of a kind in one call, and several kinds side by side.`,
      input: {
        kind: z.enum(ART_KINDS),
        entries: z.record(z.string(), z.unknown()),
      },
      run({ kind, entries }) {
        const k = kind as ArtKind;
        if (!kinds.includes(k)) return err(`This game has no ${k}.`);
        const good: Record<string, unknown> = {};
        const bad: string[] = [];
        for (const [id, entry] of Object.entries(entries as Record<string, unknown>)) {
          const problem = artProblem(k, id, entry, ctx.mode);
          if (problem) bad.push(problem);
          else good[id] = entry;
        }
        storeArt(ctx.draft, k, good);
        const head = `Stored ${Object.keys(good).length} of ${k}.`;
        if (bad.length) return err(`${head} Not stored:\n${bad.join("\n")}\n${leftText()}`);
        return ok(`${head} ${leftText()}`);
      },
    },
    ...buildTools(ctx).filter((t) =>
      ["write_data", "patch_data", "read_file", "read_guide"].includes(t.name),
    ),
    {
      name: "submit_art",
      description: "Finish the art task. It is accepted when every id in the sheet is done.",
      input: {},
      run() {
        const left = artLeft(ctx.draft);
        if (left.length) {
          ctx.lastFailure = leftText();
          return err(`Not accepted. ${leftText()}`);
        }
        ctx.accepted = true;
        return { content: 'Accepted. You are done; reply with "done".', done: true };
      },
    },
  ];
}

/** The core task's tools: the rules and the first level, tried as often as needed. */
export function coreTools(ctx: BuildContext, path: string): ToolDef[] {
  const id = levelIdOf(path);
  const ready = (): string | null =>
    !ctx.draft.files[path]
      ? `Write ${path} first.`
      : ctx.draft.sources[ENTRY] === undefined
        ? `Write ${ENTRY} first.`
        : null;
  const missingText = () => missingFor(ctx.draft, ctx.family);
  return [
    {
      name: "try_game",
      description: `Build the game and have the test bot play ${id}: does it run, can it be won, do the buttons do anything, is it quick enough, does it draw only what it may. Use it as soon as the code is written, and after each fix.`,
      input: {},
      async run() {
        const not = ready();
        if (not) return err(not);
        const r = await checkAndPlay(ctx, [id], false);
        return r.ok ? ok(r.text) : err(r.text);
      },
    },
    {
      name: "submit_core",
      description: `Submit the rules and ${id}. It is checked like try_game; if nothing blocks it, the task is done.`,
      input: {},
      async run() {
        const not = ready();
        if (not) return err(not);
        const gaps = missingText();
        if (gaps.length) return err(`Not accepted:\n${gaps.map((g) => `- ${g}`).join("\n")}`);
        ctx.submits = (ctx.submits ?? 0) + 1;
        const r = await checkAndPlay(ctx, [id], false);
        if (!r.ok) return err(`Not accepted.\n${r.text}`);
        // a level over in seconds comes back once: the code may be fine, but it is no game yet
        const short = tooShort(ctx, r.reports);
        if (short) return err(`Not accepted yet: ${short}.\n${r.text}`);
        ctx.accepted = true;
        return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
      },
    },
  ];
}

/**
 * Why a level the bot clears in seconds comes back, the first time only: some kinds of level are
 * quick for a perfect player, and a level must never be lost over it.
 */
function tooShort(ctx: BuildContext, reports: readonly LevelReport[]): string | null {
  if ((ctx.submits ?? 0) > 1) return null;
  return reports.flatMap((r) => r.findings).find((f) => f.kind === "short")?.detail ?? null;
}

/** Runs the whole package's checks and the playtest of `levels`; plain text for the model. */
async function checkAndPlay(
  ctx: BuildContext,
  levels: readonly string[],
  flatBlocks = ctx.flatBlocks,
): Promise<{ text: string; ok: boolean; reports: LevelReport[] }> {
  const built = await assemble(ctx.draft, ctx.design, ctx.family);
  if (built.blocked) ctx.blocked = [...built.blocked];
  if (!built.bundle) ctx.lastFailure = built.problems.join("\n");
  if (!built.bundle)
    return {
      text: `The package does not build yet:\n${built.problems.map((p) => `- ${p}`).join("\n")}`,
      ok: false,
      reports: [],
    };
  if (levels.length === 0)
    return { text: "The package builds and passes its checks.", ok: true, reports: [] };
  const report = await ctx.playtester.run({
    bundle: built.bundle,
    levels,
    gentle: ctx.mode === "kid",
    maxSeconds: ctx.levelSeconds,
    ...(ctx.expectFacts?.length ? { expectFacts: ctx.expectFacts } : {}),
  });
  for (const r of report.reports) ctx.reports.set(r.level, r);
  const ok =
    !report.error &&
    levels.every((l) => {
      const r = report.reports.find((x) => x.level === l);
      return r !== undefined && r.won && blockingFindings(r, flatBlocks).length === 0;
    });
  // finished by the bot with only flat findings left: playable now, richer later
  const playable =
    !report.error &&
    levels.every((l) => {
      const r = report.reports.find((x) => x.level === l);
      return r !== undefined && r.won && blockingFindings(r, false).length === 0;
    });
  if (playable && !ctx.finished && ctx.onFinished) {
    ctx.finished = true;
    ctx.onFinished(cloneDraft(ctx.draft));
  }
  let text = playtestText(report, flatBlocks);
  if (playable && !ok && !ctx.flatBlocks)
    text += `\n\nThe bot finishes this level and only flat findings are left. Fix what you can in a few edits, then submit: after ${ctx.flatSubmits} refused submits a flat finding is only a warning.`;
  if (!ok) ctx.lastFailure = text;
  return { text, ok, reports: [...report.reports] };
}

/**
 * Counts playtests the bot did not finish; once there are `stuckAfter` in a row, ends the task
 * unaccepted so the level is tried afresh. The bot's bar is not changed, only who meets it.
 */
function stuck(
  ctx: BuildContext,
  r: { text: string; reports: readonly LevelReport[] },
): ToolOutcome | undefined {
  // a package that doesn't build is not a playtest: it neither counts nor resets
  if (r.reports.length === 0) return undefined;
  ctx.unfinished = r.reports.every((x) => x.won) ? 0 : (ctx.unfinished ?? 0) + 1;
  // a level the bot has finished once is never thrown away: it is handed out and kept
  if (ctx.stuckAfter === undefined || ctx.finished || ctx.unfinished < ctx.stuckAfter)
    return undefined;
  ctx.lastFailure = r.text;
  return {
    content: `The bot has not finished this level in ${ctx.unfinished} playtests in a row, so it will be made afresh. This task is over: reply with "done".\n${r.text}`,
    isError: true,
    done: true,
  };
}

/** `playtest_level` and `submit_level` for one level's task (`path` is its file). */
export function levelTools(ctx: BuildContext, path: string): ToolDef[] {
  const id = levelIdOf(path);
  const exists = () => ctx.draft.files[path] !== undefined;
  const strictFlat = () => ctx.flatBlocks || (ctx.submits ?? 0) < ctx.flatSubmits;
  return [
    {
      name: "playtest_level",
      description: `Have the test bot play ${id}: the level check, a run with and without the assist, the depth report against its challenge band, and the scene check. Use it as often as you like.`,
      input: {},
      async run() {
        if (!exists()) return err(`Write ${path} first.`);
        const r = await checkAndPlay(ctx, [id], strictFlat());
        if (!r.ok) return stuck(ctx, r) ?? err(r.text);
        // a small local model can playtest a good level again and again and never submit it:
        // a playtest that would pass submit_level is the submit (session 19)
        if (ctx.smallModel && !tooShort(ctx, r.reports)) {
          ctx.submits = (ctx.submits ?? 0) + 1;
          ctx.accepted = true;
          return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
        }
        return ok(r.text);
      },
    },
    {
      name: "submit_level",
      description: `Submit ${id}. It is checked like playtest_level; if nothing blocks it, the task is done.`,
      input: {},
      async run() {
        if (!exists()) return err(`Write ${path} first.`);
        const strict = strictFlat();
        ctx.submits = (ctx.submits ?? 0) + 1;
        const r = await checkAndPlay(ctx, [id], strict);
        const given = r.ok ? undefined : stuck(ctx, r);
        if (given) return given;
        if (!r.ok)
          return err(
            `Not accepted.${strict && !ctx.flatBlocks ? " A flat level is refused for now: make it longer, taller and richer as the findings say." : ""}\n${r.text}`,
          );
        const short = tooShort(ctx, r.reports);
        if (short) return err(`Not accepted yet: ${short}.\n${r.text}`);
        ctx.accepted = true;
        return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
      },
    },
    ...(ctx.family.ownCode
      ? [
          {
            name: "needs_code",
            description:
              "Only when this level can't work as designed without a change to the game's code (a rule it lacks, a bug that stops it): say exactly what must change. The code is changed by another task and you get the level again. This ends the task.",
            input: { change: z.string().min(10).max(600) },
            run({ change }: Record<string, unknown>) {
              ctx.needsCode = change as string;
              return { content: 'Noted. You are done; reply with "done".', done: true };
            },
          } satisfies ToolDef,
        ]
      : []),
  ];
}

/** `submit_foundation`: everything but the levels is there and the package builds. */
export function foundationTools(ctx: BuildContext): ToolDef[] {
  return [
    {
      name: "submit_foundation",
      description:
        "Submit the foundation (everything but the levels). It is accepted when nothing is missing and the package builds.",
      input: {},
      async run() {
        const lost = ctx.family.foundation
          .filter((f) => f.required && !ctx.draft.files[f.path])
          .map((f) => f.path);
        const gaps = [
          ...(lost.length ? [`files not written: ${lost.join(", ")}`] : []),
          ...(ctx.draft.sources[ENTRY] === undefined ? [`${ENTRY} is not written`] : []),
          ...missingFor(ctx.draft, ctx.family),
        ];
        if (gaps.length) return err(`Not accepted:\n${gaps.map((g) => `- ${g}`).join("\n")}`);
        const r = await checkAndPlay(ctx, []);
        if (!r.ok) return err(`Not accepted.\n${r.text}`);
        ctx.accepted = true;
        return { content: 'Accepted. You are done; reply with "done".', done: true };
      },
    },
  ];
}

/** `submit_fix`: the whole package builds and the named levels pass. */
export function fixTools(ctx: BuildContext, levels: readonly string[]): ToolDef[] {
  // a level the fix edits is played again too, even when the problems named none (a look round)
  const files = () => levelFiles(ctx.draft, ctx.family.levelSchema);
  const before = new Map(files().map(([p, f]) => [p, JSON.stringify(f.value)]));
  const toPlay = () => [
    ...new Set([
      ...levels,
      ...files()
        .filter(([p, f]) => before.get(p) !== JSON.stringify(f.value))
        .map(([p]) => levelIdOf(p)),
    ]),
  ];
  return [
    {
      name: "playtest_level",
      description: "Have the test bot play one level (as in the level tasks).",
      input: { level: z.string().min(1).max(40) },
      async run({ level }) {
        const r = await checkAndPlay(ctx, [level as string]);
        return r.ok ? ok(r.text) : err(r.text);
      },
    },
    {
      name: "submit_fix",
      description:
        "Submit the fix. The package is built and checked, and the levels named in the problems and every level you changed are played again; if nothing blocks, the task is done.",
      input: {},
      async run() {
        const r = await checkAndPlay(ctx, toPlay());
        if (!r.ok) return err(`Not accepted.\n${r.text}`);
        ctx.accepted = true;
        return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
      },
    },
  ];
}

/**
 * A level whose `rows` differ in width, with the short ones padded on the right with spaces (open
 * air in a platformer level). Anything else comes back as it was.
 */
export function padRows(json: unknown): { value: unknown; padded: number } {
  if (typeof json !== "object" || json === null || Array.isArray(json))
    return { value: json, padded: 0 };
  const rows = (json as { rows?: unknown }).rows;
  if (!Array.isArray(rows) || !rows.every((r) => typeof r === "string"))
    return { value: json, padded: 0 };
  const w = Math.max(...(rows as string[]).map((r) => r.length));
  const padded = (rows as string[]).filter((r) => r.length < w).length;
  if (!padded) return { value: json, padded: 0 };
  return { value: { ...json, rows: (rows as string[]).map((r) => r.padEnd(w, " ")) }, padded };
}

/** Why a task can't write a file, with the files it does write (a small model needs telling). */
function notYours(ctx: BuildContext, p: string): string {
  const mine = ctx.family.foundation.map((f) => f.path).filter((f) => ctx.writable(f));
  return mine.length
    ? `This task doesn't write ${p}; another task does. This task writes: ${mine.join(", ")}.`
    : `This task doesn't write ${p}; another task does.`;
}
