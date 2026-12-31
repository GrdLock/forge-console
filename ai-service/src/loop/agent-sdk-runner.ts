/**
 * Claude subscription sign-in: the unmodified Claude Agent SDK runs the loop with the
 * owner's own Claude login (docs/ai-providers.md). Our tools are its only tools, served from
 * an in-process MCP server; Claude Code's built-in tools, settings files and saved sessions
 * are all off. Any API key in the environment is removed so the subscription is used.
 *
 * With a sign-in of Forge's own (session 23) the program reads it from a private folder for the
 * length of the run; without one, a PC's own Claude Code login serves.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type SDKUserMessage,
  createSdkMcpServer,
  query,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { ProviderDownError, scrubSecrets } from "../providers/types.ts";
import type { ClaudeLogin } from "../signin/holder.ts";
import { subscriptionEnv } from "../signin/program.ts";
import { callTool } from "../tools.ts";
import { type Cost, NO_COST } from "../types.ts";
import { priceOf } from "../budget.ts";
import type { RunRequest, RunResult, Runner } from "./runner.ts";

const SERVER = "forge";

export interface AgentSdkOptions {
  /** A model alias or id; leave out for the account's default. */
  readonly model?: string;
  /** For tests: stand-ins for the SDK's `query` and `createSdkMcpServer`. */
  readonly query?: typeof query;
  readonly createServer?: typeof createSdkMcpServer;
  /** Forge's stored sign-in; left out, the program uses the login the PC already has. */
  readonly login?: ClaudeLogin;
}

/** The sign-in has ended, or nobody signed in: said to an adult, never with any detail. */
export const SIGN_IN_ENDED = "Your Claude sign-in has ended. Sign in again in AI accounts.";
export const NOT_SIGNED_IN = "Nobody is signed in to Claude. Sign in in AI accounts.";

/**
 * What the program reports when it is the provider that failed, not the work: the fallback
 * provider takes the task. (It marks such a run "success" with an error flag, then throws.)
 */
const DOWN: Readonly<Record<string, string>> = {
  authentication_failed: "not signed in",
  oauth_org_not_allowed: "this account may not use Claude Code",
  account_on_hold: "the account is on hold",
  verification_required: "the account needs verifying on claude.ai",
  billing_error: "there is a billing problem",
  rate_limit: "the plan's limit is reached",
  overloaded: "Claude is overloaded",
  server_error: "Claude can't be reached",
};

export function agentSdkRunner(options: AgentSdkOptions = {}): Runner {
  const run = options.query ?? query;
  const makeServer = options.createServer ?? createSdkMcpServer;
  return {
    label: `claude-subscription:${options.model ?? "default"}`,
    async run(req: RunRequest): Promise<RunResult> {
      const started = performance.now();
      const log: string[] = [];
      let done = false;
      const tools = req.tools.map((t) =>
        tool(t.name, t.description, t.input, async (args) => {
          // the SDK can't be told a task is over, so a tool that ended it ends every later call:
          // the API runner stops there, and so must this one, whatever the model does next
          if (done)
            return {
              content: [{ type: "text" as const, text: 'This task is over. Reply with "done".' }],
              isError: true,
            };
          const out = await callTool(req.tools, t.name, args);
          log.push(`${t.name}: ${out.isError ? "failed" : out.done ? "done" : "ok"}`);
          if (out.done) done = true;
          return {
            content: [
              { type: "text" as const, text: out.content },
              ...(out.images ?? []).map((data) => ({
                type: "image" as const,
                data,
                mimeType: "image/png",
              })),
            ],
            isError: out.isError,
          };
        }),
      );
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), req.budget.maxSeconds * 1000);
      req.signal?.addEventListener("abort", () => abort.abort());
      const lease = options.login ? await options.login.open() : undefined;
      if (lease === null) {
        clearTimeout(timer);
        throw new ProviderDownError(NOT_SIGNED_IN);
      }
      // An empty working folder, so no project files or instructions are picked up.
      const cwd = mkdtempSync(join(tmpdir(), "forge-ai-"));

      let cost: Cost = NO_COST;
      let seen: Seen = { cost: NO_COST, ids: new Set() };
      let end: RunResult["end"] = "stopped";
      let detail: string | undefined;
      let gotResult = false;
      let down: string | undefined;
      const unavailable = (why: string) =>
        new ProviderDownError(
          why === "authentication_failed" && lease
            ? SIGN_IN_ENDED
            : `Claude (subscription) is not available: ${DOWN[why]}`,
        );
      try {
        const messages = run({
          prompt: req.images?.length ? withImages(req.prompt, req.images) : req.prompt,
          options: {
            systemPrompt: `${req.system.stable}\n\n${req.system.extra}`,
            mcpServers: { [SERVER]: makeServer({ name: SERVER, tools, alwaysLoad: true }) },
            tools: [],
            allowedTools: req.tools.map((t) => `mcp__${SERVER}__${t.name}`),
            permissionMode: "dontAsk",
            settingSources: [],
            // Only our tool server and no skills: the user's own MCP connectors, plugins and
            // skills would otherwise add their tool lists to every request (and its cost).
            strictMcpConfig: true,
            skills: [],
            persistSession: false,
            maxTurns: req.budget.maxTurns,
            maxBudgetUsd: req.budget.maxUsd,
            abortController: abort,
            cwd,
            env: subscriptionEnv(lease?.configDir),
            ...(process.env.FORGE_CLAUDE_CODE
              ? { pathToClaudeCodeExecutable: process.env.FORGE_CLAUDE_CODE }
              : {}),
            ...(options.model ? { model: options.model } : {}),
            ...(req.effort ? { effort: req.effort } : {}),
            ...(req.think === false ? { thinking: { type: "disabled" as const } } : {}),
          },
        });
        for await (const message of messages) {
          if (message.type === "assistant") {
            down = message.error && message.error in DOWN ? message.error : undefined;
            // counted as the run goes, so a run stopped by the time budget (no result message
            // comes then) still reports what it used; the result message replaces this
            for (const b of message.message.content)
              req.onPiece?.(b.type, JSON.stringify(b).length);
            seen = seenPlus(seen, message.message as AssistantLike);
            cost = seen.cost;
            continue;
          }
          if (message.type !== "result") continue;
          gotResult = true;
          // modelUsage covers every call the cost does; `usage` is the main loop's last turn.
          const all = Object.values(message.modelUsage ?? {});
          const sum = (pick: (u: (typeof all)[number]) => number): number =>
            all.reduce((n, u) => n + pick(u), 0);
          cost = {
            usd: message.total_cost_usd,
            inputTokens: sum(
              (u) => u.inputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens,
            ),
            outputTokens: sum((u) => u.outputTokens),
            cachedInputTokens: sum((u) => u.cacheReadInputTokens),
            turns: message.num_turns,
            seconds: 0,
          };
          if (message.subtype === "error_max_turns") {
            end = "over-budget";
            detail = `used all ${req.budget.maxTurns} turns`;
          } else if (message.subtype === "error_max_budget_usd") {
            end = "over-budget";
            detail = `spent the $${req.budget.maxUsd} budget`;
          } else if (message.subtype !== "success") {
            detail = `the agent stopped: ${message.subtype}`;
          }
        }
      } catch (e) {
        if (down && !done) throw unavailable(down);
        if (abort.signal.aborted && !done) {
          end = "over-budget";
          detail = `ran for ${req.budget.maxSeconds} seconds`;
        } else if (
          !done &&
          (gotResult || /maximum number of turns|max(imum)? budget/i.test(String(e)))
        ) {
          // the SDK throws after a result that ended the run on a limit: the step's budget, not
          // the provider (the fallback wouldn't do better, and the cost so far is kept)
          end = "over-budget";
          detail ??= `stopped at a limit: ${scrubSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200)}`;
        } else if (!done) {
          // Not signed in, Claude Code missing, or the service is down: try the fallback.
          throw new ProviderDownError(
            `Claude (subscription) is not available: ${scrubSecrets(e instanceof Error ? e.message : String(e))}`,
          );
        }
      } finally {
        clearTimeout(timer);
        rmSync(cwd, { recursive: true, force: true });
        await lease?.release(down === "authentication_failed" && !done);
      }
      if (done) end = "done";
      else if (down) throw unavailable(down);
      return {
        end,
        cost: { ...cost, seconds: (performance.now() - started) / 1000 },
        log,
        ...(detail && !done ? { detail } : {}),
      };
    },
  };
}

interface AssistantLike {
  readonly id?: string;
  readonly model?: string;
  readonly usage?: {
    readonly input_tokens?: number;
    readonly output_tokens?: number;
    readonly cache_read_input_tokens?: number | null;
    readonly cache_creation_input_tokens?: number | null;
  };
}
interface Seen {
  readonly cost: Cost;
  readonly ids: Set<string>;
}

/**
 * Usage of one more assistant message, priced from the table. A reply that comes as several
 * messages (one per content block) carries the same id and usage, so it is counted once.
 */
export function seenPlus(seen: Seen, m: AssistantLike): Seen {
  if (!m.usage || (m.id && seen.ids.has(m.id))) return seen;
  if (m.id) seen.ids.add(m.id);
  const u = {
    inputTokens: m.usage.input_tokens ?? 0,
    outputTokens: m.usage.output_tokens ?? 0,
    cacheReadTokens: m.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: m.usage.cache_creation_input_tokens ?? 0,
  };
  const c = seen.cost;
  return {
    ids: seen.ids,
    cost: {
      ...c,
      usd: c.usd + priceOf(m.model ?? "", u),
      inputTokens: c.inputTokens + u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens,
      outputTokens: c.outputTokens + u.outputTokens,
      cachedInputTokens: c.cachedInputTokens + u.cacheReadTokens,
      turns: c.turns + 1,
    },
  };
}

/** The prompt as one streamed user message with the pictures before the text. */
async function* withImages(text: string, images: readonly string[]): AsyncIterable<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    session_id: "",
    message: {
      role: "user",
      content: [
        ...images.map((data) => ({
          type: "image" as const,
          source: { type: "base64" as const, media_type: "image/png" as const, data },
        })),
        { type: "text" as const, text },
      ],
    },
  };
}
