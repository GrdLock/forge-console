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
import type { Mode, ToolDef } from "../types.ts";
import { assemble, missingFor } from "./assemble.ts";
import type { Design } from "./design.ts";
import { type Draft, ENTRY } from "./draft.ts";
import type { FamilyAdapter } from "./families/types.ts";
import { levelIdOf } from "./families/types.ts";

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
  return null;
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
        (f) => `- ${f.kind}${f.kind === "flat" && !flatBlocks ? " (a warning)" : ""}: ${f.detail}`,
      );
      const loose = `Without the assist the bot ${r.unassisted.won ? "also finished" : "did not finish"} (hurt ${r.unassisted.hurt} times).`;
      const depth = r.depth
        ? `Depth: ${Object.entries(r.depth)
            .filter(([k]) => !["width", "height"].includes(k))
            .map(([k, v]) => `${k} ${Array.isArray(v) ? v.join("/") || "-" : String(v)}`)
            .join(", ")}`
        : "";
      return [head, ...findings, loose, depth].filter(Boolean).join("\n");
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
      if (!ctx.writable(p)) return err(`This task doesn't write ${p}.`);
      const problems = dataProblems(schema, json, ctx.mode, p);
      if (problems.length) return err(problems.join("\n"));
      ctx.draft.files[p] = { schema, value: json };
      return ok(`Stored ${p}.`);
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
      if (!ctx.writable(p)) return err(`This task doesn't write ${p}.`);
      const patched = applyPatch(file.value, ops as z.output<typeof patchOpSchema>[]);
      if (!patched.ok) return err(patched.error);
      const problems = dataProblems(file.schema, patched.value, ctx.mode, p);
      if (problems.length) return err(problems.join("\n"));
      ctx.draft.files[p] = { schema: file.schema, value: patched.value };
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
        const screened = screenText(value, ctx.mode);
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
    input: { path: z.string().regex(/^src\/[a-z0-9-]+\.ts$/), source: z.string().max(20000) },
    run({ path, source }) {
      const p = path as string;
      if (!ctx.writable(p) && p !== ENTRY) return err(`This task doesn't write ${p}.`);
      const sources = { ...ctx.draft.sources, [p]: source as string };
      const found = staticCheck(sources, {
        textKeys: new Set(Object.keys(ctx.draft.text)),
        mode: "source",
      });
      if (found.length)
        return err(
          found
            .slice(0, 8)
            .map((f) => `- ${f.file}:${f.line}: ${f.message}`)
            .join("\n"),
        );
      const types = typecheckModules(sources);
      if (types.length)
        return err(
          types
            .slice(0, 8)
            .map((t) => `- ${t.file}:${t.line}: ${t.message}`)
            .join("\n"),
        );
      ctx.draft.sources[p] = source as string;
      return ok(`Stored ${p}.`);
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
    missing,
    getExample,
  ];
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
  });
  for (const r of report.reports) ctx.reports.set(r.level, r);
  const ok =
    !report.error &&
    levels.every((l) => {
      const r = report.reports.find((x) => x.level === l);
      return r !== undefined && r.won && blockingFindings(r, flatBlocks).length === 0;
    });
  const text = playtestText(report, flatBlocks);
  if (!ok) ctx.lastFailure = text;
  return { text, ok, reports: [...report.reports] };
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
        return r.ok ? ok(r.text) : err(r.text);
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
        if (!r.ok)
          return err(
            `Not accepted.${strict && !ctx.flatBlocks ? " A flat level is refused for now: make it longer, taller and richer as the findings say." : ""}\n${r.text}`,
          );
        ctx.accepted = true;
        return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
      },
    },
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
        "Submit the fix. The package is built and checked and the levels named in the problems are played again; if nothing blocks, the task is done.",
      input: {},
      async run() {
        const r = await checkAndPlay(ctx, levels);
        if (!r.ok) return err(`Not accepted.\n${r.text}`);
        ctx.accepted = true;
        return { content: `Accepted.\n${r.text}\nYou are done; reply with "done".`, done: true };
      },
    },
  ];
}
