# ai-service

The only process that talks to AI providers or holds keys. Plans, builds and refines game recipes as a tool loop, with a safety filter and a budget on every request. Built in Phase 0 session 4; see [docs/ai-providers.md](../docs/ai-providers.md).

| File | What it is |
| --- | --- |
| `src/service.ts` | `createAiService`: `plan`, `build`, `refine`, main and fallback providers, typed errors |
| `src/tools.ts`, `src/checks.ts`, `src/patch.ts` | The tools the model calls and the checks behind them |
| `src/loop/` | The runners: our own messages loop, and the Agent SDK runner for Claude subscription sign-in |
| `src/providers/` | Claude (API key) and the OpenAI-compatible adapter (OpenAI, xAI, Ollama) |
| `src/prompts/` | Stable instructions, kid and adult add-ons, task prompts |
| `src/safety/filter.ts` | The stub safety filter |
| `src/budget.ts`, `src/keys.ts` | Budgets and prices; where keys come from |
| `src/cli.ts` | `pnpm make "<request>"` for development |
