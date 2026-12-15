/**
 * A trace of what the model did in a build: one line per tool call, with when it came back, how
 * big the input was and what the tool answered. The AI's own loop hides this, and without it a
 * build that fails its checks over and over looks the same as a slow one. Dev scripts only.
 */
import { appendFileSync, writeFileSync } from "node:fs";
import type { Runner } from "./loop/runner.ts";

export const startTrace = (file: string): void => {
  writeFileSync(file, "");
};

export function traced(runner: Runner, file: string, started: number): Runner {
  let runs = 0;
  const write = (line: string) => {
    const at = String(Math.round((Date.now() - started) / 1000));
    appendFileSync(file, `[${at}s] ${line}\n`);
  };
  return {
    label: runner.label,
    async run(request) {
      const task = request.tools.find((t) => /^(submit|propose)_/.test(t.name))?.name ?? "task";
      const tag = `${task}#${String(++runs)}`;
      write(`${tag} starts (${runner.label}, ${request.effort ?? "default"} effort)`);
      const tools = request.tools.map((t) => ({
        ...t,
        async run(input: Record<string, unknown>) {
          const out = await t.run(input);
          const path = typeof input.path === "string" ? ` ${input.path}` : "";
          const size = String(JSON.stringify(input).length);
          write(`${tag} ${t.name}${path} (${size} chars) => ${out.content.slice(0, 1500)}`);
          return out;
        },
      }));
      const result = await runner.run({
        ...request,
        tools,
        onPiece: (kind, chars) => {
          if (kind !== "tool_use") write(`${tag} ${kind}, ${String(chars)} chars`);
        },
      });
      const why = result.detail ? ` (${result.detail})` : "";
      const { turns, outputTokens, usd } = result.cost;
      write(
        `${tag} ends: ${result.end}${why}, ${String(turns)} turns, ${String(outputTokens)} out, $${usd.toFixed(2)}`,
      );
      return result;
    },
  };
}
