/** Our own tool loop over a chat provider: ask, run the tools it calls, repeat. */
import { priceOf, type Price, PRICES } from "../budget.ts";
import type { ChatMessage, Provider, ToolResult } from "../providers/types.ts";
import { callTool, toolJsonSchema } from "../tools.ts";
import { type Cost, NO_COST } from "../types.ts";
import type { RunRequest, RunResult, Runner } from "./runner.ts";
import { shrinkToFit } from "./shrink.ts";

export interface MessagesRunnerOptions {
  readonly prices?: Readonly<Record<string, Price>>;
  /** For tests. */
  readonly now?: () => number;
}

export function messagesRunner(provider: Provider, options: MessagesRunnerOptions = {}): Runner {
  const now = options.now ?? (() => performance.now());
  const prices = options.prices ?? PRICES;
  return {
    label: `${provider.id}:${provider.model}`,
    async run(req: RunRequest): Promise<RunResult> {
      const started = now();
      const tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: toolJsonSchema(t),
      }));
      const messages: ChatMessage[] = [
        { role: "user", text: req.prompt, ...(req.images?.length ? { images: req.images } : {}) },
      ];
      const log: string[] = [];
      let cost: Cost = NO_COST;
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), req.budget.maxSeconds * 1000);
      const signal = req.signal ? AbortSignal.any([req.signal, timeout.signal]) : timeout.signal;
      const elapsed = () => (now() - started) / 1000;
      const finish = (end: RunResult["end"], detail?: string): RunResult => ({
        end,
        cost: { ...cost, seconds: elapsed() },
        log,
        ...(detail ? { detail } : {}),
      });

      try {
        for (;;) {
          if (cost.turns >= req.budget.maxTurns)
            return finish("over-budget", `used all ${req.budget.maxTurns} turns`);
          if (cost.usd >= req.budget.maxUsd)
            return finish("over-budget", `spent $${cost.usd.toFixed(3)} of $${req.budget.maxUsd}`);
          if (elapsed() >= req.budget.maxSeconds)
            return finish("over-budget", `ran for ${req.budget.maxSeconds} seconds`);

          let response;
          try {
            if (provider.contextTokens) {
              const fit = shrinkToFit(
                `${req.system.stable}\n\n${req.system.extra}`,
                tools,
                messages,
                provider.contextTokens,
              );
              if (fit !== messages) {
                log.push(`older turns shortened to fit ${provider.contextTokens} tokens`);
                messages.splice(0, messages.length, ...fit);
              }
            }
            response = await provider.chat({
              system: req.system,
              messages,
              tools,
              signal,
              ...(req.think === false ? { think: false } : {}),
            });
          } catch (e) {
            if (timeout.signal.aborted)
              return finish("over-budget", `ran for ${req.budget.maxSeconds} seconds`);
            throw e;
          }
          const u = response.usage;
          cost = {
            ...cost,
            usd: cost.usd + priceOf(provider.model, u, prices),
            inputTokens: cost.inputTokens + u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens,
            outputTokens: cost.outputTokens + u.outputTokens,
            cachedInputTokens: cost.cachedInputTokens + u.cacheReadTokens,
            turns: cost.turns + 1,
          };
          messages.push({
            role: "assistant",
            text: response.text,
            toolCalls: response.toolCalls,
            ...(response.raw !== undefined ? { raw: response.raw } : {}),
          });

          if (response.stop === "refusal") return finish("refused", "the model declined");
          if (response.toolCalls.length === 0) {
            if (response.stop === "max_tokens") {
              log.push("reply cut off; asking to continue with tools");
              messages.push({
                role: "user",
                text: "Your reply was cut off. Use the tools to continue.",
              });
              continue;
            }
            log.push("model stopped without finishing");
            return finish("stopped", "the model stopped without finishing");
          }

          const results: ToolResult[] = [];
          let done = false;
          for (const call of response.toolCalls) {
            const out = await callTool(req.tools, call.name, call.input);
            log.push(`${call.name}: ${out.isError ? "failed" : out.done ? "done" : "ok"}`);
            results.push({
              id: call.id,
              content: out.content,
              isError: out.isError,
              ...(out.images ? { images: out.images } : {}),
            });
            if (out.done) done = true;
          }
          messages.push({ role: "tool", results });
          if (done) return finish("done");
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
