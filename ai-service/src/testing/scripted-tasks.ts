/**
 * A stand-in for the model in pipeline tests: each task is a little script that calls the task's
 * tools in order (through `callTool`, as a runner would), so the pipeline, the tools and the
 * checks run for real while nothing calls a provider.
 */
import type { RunRequest, RunResult } from "../loop/runner.ts";
import type { MakeDeps } from "../make/pipeline.ts";
import type { Step } from "../make/profiles.ts";
import type { Playtester } from "../playtest/runner.ts";
import { callTool } from "../tools.ts";
import { NO_COST } from "../types.ts";

export type Call = readonly [tool: string, args: Record<string, unknown>];
/** A task's calls, or a function of the prompt (and attempt) that gives them. */
export type TaskScript = (prompt: string, stronger: boolean) => readonly Call[];

export interface ScriptedDeps extends MakeDeps {
  /** Every task run: its step, whether it was the stronger try, and the tool results. */
  readonly runs: { step: Step; stronger: boolean; prompt: string; results: string[] }[];
}

export function scriptedDeps(
  scripts: Partial<Record<Step, TaskScript>>,
  playtester: Playtester,
): ScriptedDeps {
  const runs: ScriptedDeps["runs"] = [];
  return {
    runs,
    playtester,
    now: () => 0,
    async runTask(step, stronger, request: RunRequest) {
      const script = scripts[step];
      const results: string[] = [];
      runs.push({ step, stronger, prompt: request.prompt, results });
      let done = false;
      for (const [name, args] of script ? script(request.prompt, stronger) : []) {
        const out = await callTool(request.tools, name, args);
        results.push(`${name}: ${out.isError ? "ERROR " : ""}${out.content}`);
        if (out.done) {
          done = true;
          break;
        }
      }
      const run: RunResult = {
        end: done ? "done" : "stopped",
        cost: { ...NO_COST, turns: results.length, usd: 0.01 },
        log: results.map((r) => r.split(":")[0]!),
      };
      return { run, provider: "scripted" };
    },
  };
}
