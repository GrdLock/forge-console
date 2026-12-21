/**
 * The tools the model calls during a request. They are the same for every provider: the
 * messages loop calls them directly, the Agent SDK through an in-process MCP server.
 */
import { type Recipe, TEMPLATES } from "@forge/game-kit";
import { z } from "zod";
import { type CheckResult, checkRecipeJson } from "./checks.ts";
import { applyPatch, patchOpSchema } from "./patch.ts";
import type { Plan } from "./prompts/index.ts";
import { PLAN_STYLES, type PlanStyle, type StyleHint } from "./style.ts";
import type { Mode, ToolDef } from "./types.ts";
import { INVALID_JSON } from "./providers/lenient-json.ts";

/** What a request's tools have produced so far. */
export interface ToolState {
  plan?: Plan;
  /** The latest draft the model sent or patched. */
  draft?: unknown;
  /** The recipe submit_recipe accepted. */
  accepted?: Recipe;
  /** The last check that failed only because of the safety filter. */
  blocked?: string[];
  /** Submissions that failed. */
  failedSubmits: number;
}

export const newToolState = (draft?: unknown): ToolState =>
  draft === undefined ? { failedSubmits: 0 } : { draft, failedSubmits: 0 };

const recipeInput = {
  recipe: z
    .record(z.string(), z.unknown())
    .describe("The whole game recipe as a JSON object (see the recipe JSON Schema)"),
};

function report(result: CheckResult, state: ToolState): void {
  if (result.blocked) state.blocked = result.blocked;
  else if (result.ok) delete state.blocked;
}

const getTemplate: ToolDef = {
  name: "get_template",
  description: "Get a starter template recipe by name.",
  input: { name: z.string().describe("Template name, e.g. platformer-3d") },
  run({ name }) {
    const t = TEMPLATES[name as string];
    if (!t)
      return {
        content: `No template "${String(name)}". Templates: ${Object.keys(TEMPLATES).join(", ")}`,
        isError: true,
      };
    return { content: JSON.stringify(t) };
  },
};

function checkTool(state: ToolState, mode: Mode): ToolDef {
  return {
    name: "check_recipe",
    description:
      "Validate and test-run a draft recipe without finishing. Returns problems to fix, or 'All checks passed'.",
    input: recipeInput,
    run({ recipe }) {
      state.draft = recipe;
      const result = checkRecipeJson(recipe, mode);
      report(result, state);
      return { content: result.report, isError: !result.ok };
    },
  };
}

function submitTool(state: ToolState, mode: Mode): ToolDef {
  return {
    name: "submit_recipe",
    description:
      "Submit the finished recipe. It is checked like check_recipe; if it passes, the task is done.",
    input: recipeInput,
    run({ recipe }) {
      state.draft = recipe;
      const result = checkRecipeJson(recipe, mode);
      report(result, state);
      if (!result.ok || !result.recipe) {
        state.failedSubmits++;
        return { content: `Not accepted. ${result.report}`, isError: true };
      }
      state.accepted = result.recipe;
      return { content: `Accepted. ${result.report} You are done; reply with "done".`, done: true };
    },
  };
}

function patchTool(state: ToolState, mode: Mode): ToolDef {
  return {
    name: "patch_recipe",
    description:
      "Change the current recipe with JSON Patch operations (add, remove, replace), then check it. Paths are JSON Pointers like /player/controller/jumpHeight or /entities/2. Use submit_recipe with the result when it passes, or call patch_recipe again.",
    input: { ops: z.array(patchOpSchema).min(1).max(100) },
    run({ ops }) {
      if (state.draft === undefined) return { content: "There is no recipe yet.", isError: true };
      const patched = applyPatch(state.draft, ops as z.output<typeof patchOpSchema>[]);
      if (!patched.ok) return { content: patched.error, isError: true };
      state.draft = patched.value;
      const result = checkRecipeJson(patched.value, mode);
      report(result, state);
      return {
        content: `Patched. ${result.report}\nCurrent recipe:\n${JSON.stringify(patched.value)}`,
        isError: !result.ok,
      };
    },
  };
}

function planTool(state: ToolState, hint: StyleHint | null): ToolDef {
  return {
    name: "propose_plan",
    description: "Propose the game plan to the player. This finishes the planning step.",
    input: {
      template: z.string().describe("The starter template to build from"),
      style: z
        .enum(PLAN_STYLES)
        .optional()
        .describe(
          "The art style, from the request (an era, a named look); cartoon is one choice, never the default",
        ),
      styleNote: z
        .string()
        .max(40)
        .optional()
        .describe("A few words on the style, for example 'WWII period' (needed for custom)"),
      title: z.string().min(1).max(40).describe("A short game title"),
      summary: z
        .string()
        .min(1)
        .max(240)
        .describe(
          "One or two short sentences in plain words, ending with a question like 'Want that?'",
        ),
    },
    run({ template, title, summary, style, styleNote }) {
      if (!TEMPLATES[template as string])
        return {
          content: `Unknown template. Pick one of: ${Object.keys(TEMPLATES).join(", ")}`,
          isError: true,
        };
      // a provider that leaves the style out gets what the request suggests, else custom
      const chosen = (style as PlanStyle | undefined) ?? hint?.style ?? "custom";
      const note = (styleNote as string | undefined) ?? (style ? undefined : hint?.note);
      state.plan = {
        template: template as string,
        title: title as string,
        summary: summary as string,
        style: chosen,
        ...(note ? { styleNote: note.slice(0, 40) } : {}),
      };
      return { content: 'Plan recorded. You are done; reply with "done".', done: true };
    },
  };
}

export const planTools = (state: ToolState, hint: StyleHint | null = null): ToolDef[] => [
  planTool(state, hint),
];

export const buildTools = (state: ToolState, mode: Mode): ToolDef[] => [
  getTemplate,
  checkTool(state, mode),
  submitTool(state, mode),
];

export const refineTools = (state: ToolState, mode: Mode): ToolDef[] => [
  patchTool(state, mode),
  checkTool(state, mode),
  submitTool(state, mode),
];

/** Check a tool's arguments against its input shape. */
export function parseArgs(
  tool: ToolDef,
  args: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const parsed = z.strictObject(tool.input).safeParse(args ?? {});
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    error: `Bad arguments for ${tool.name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(input)"} ${i.message}`).join("; ")}`,
  };
}

/** Run a tool call from any runner: check the arguments, run it, never throw. */
export async function callTool(
  tools: readonly ToolDef[],
  name: string,
  args: unknown,
): Promise<{ content: string; isError: boolean; done: boolean; images?: readonly string[] }> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { content: `There is no tool called ${name}.`, isError: true, done: false };
  const unread = unreadArgs(args);
  if (unread !== undefined)
    return {
      content: `Your call's arguments were not valid JSON, so ${name} did not run. Send the call again with the arguments as one JSON object (double quotes, no trailing commas, no comments). They began: ${unread.slice(0, 160)}`,
      isError: true,
      done: false,
    };
  const parsed = parseArgs(tool, args);
  if (!parsed.ok) return { content: parsed.error, isError: true, done: false };
  try {
    const out = await tool.run(parsed.value);
    return {
      content: out.content,
      isError: out.isError ?? false,
      done: out.done ?? false,
      ...(out.images?.length ? { images: out.images } : {}),
    };
  } catch (e) {
    return {
      content: `The tool failed: ${e instanceof Error ? e.message : String(e)}`,
      isError: true,
      done: false,
    };
  }
}

/** JSON Schema for a tool's input, for providers that take one. */
export const toolJsonSchema = (tool: ToolDef): Record<string, unknown> =>
  z.toJSONSchema(z.strictObject(tool.input), { io: "input" }) as Record<string, unknown>;

/** The raw text of a call whose arguments the provider could not read (see `lenient-json.ts`). */
function unreadArgs(args: unknown): string | undefined {
  if (typeof args !== "object" || args === null) return undefined;
  const keys = Object.keys(args);
  if (keys.length !== 1 || keys[0] !== INVALID_JSON) return undefined;
  return String((args as Record<string, unknown>)[INVALID_JSON] ?? "");
}
