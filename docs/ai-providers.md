# AI providers and accounts

## Summary

Nothing about the AI account is built into the device. In adult mode, an **AI accounts** screen lets the device's owner set up any of these, then pick a main provider and a fallback:

| Option | How it works | Notes |
| --- | --- | --- |
| Sign in with Claude (subscription) | The device shows a QR code and the address; the owner signs in on their phone at Anthropic's own page and types the code it gives | Runs the unmodified Claude Code / Agent SDK. For the owner's own personal use only (see below) |
| Claude API key | Pay-as-you-go key from the Claude Console | Set a monthly spending cap |
| OpenAI API key | Pay-as-you-go | OpenAI's own tool may also allow ChatGPT plan sign-in; check its current rules before relying on it |
| xAI API key | Pay-as-you-go | |
| Home PC | A local model (e.g. via Ollama) on a PC on the same Wi-Fi | Free; much stronger than the on-device model |
| On-device model | Small quantized model on the RK3588 NPU | Offline tweaks and simple edits only |

Keys are stored encrypted on the device and only ever sent to their own provider. Passwords never touch the device.

## Using a Claude subscription (checked 2026-12-09)

- Anthropic's Claude Code legal and compliance page does not prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription. Signed in this way, Agent SDK and `claude -p` usage draws from the subscription's limits.
- The same page says developers may not offer Claude.ai login in their own applications or route requests through Free, Pro, Max or Ultra plan credentials on behalf of their users. So subscription sign-in works for each owner's own device (yours, or your brother's with his own account), but not for a device that is sold.
- As of 2026-10-07, Max, Ultra and Team plans include monthly API credits that can cover an API-key setup.
- These rules change; re-check before relying on them:
  - https://code.claude.com/docs/en/legal-and-compliance
  - https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan

## How the sign-in works (session 23)

An adult presses **Sign in to Claude** on the AI accounts screen. The AI service runs Claude Code's own `claude auth login`, unmodified, and passes on only the address it prints (https, on Anthropic's hosts). The owner signs in on a phone and types the code on the console's keyboard. Forge never sees a password.

- The sign-in is stored as AI keys are: encrypted by the guard (device) or the shell (PC), and sent only to the AI service. While a task runs, the service holds it as a file in memory, because that is what the program reads; a refreshed one is written back to the store.
- **Sign out** runs `claude auth logout` and removes the stored copy, whatever the program answered.
- **Expiry:** a sign-in Anthropic refuses is marked ended. The fallback provider takes over, and adult screens say to sign in again.
- On a PC with no Forge sign-in, the provider still uses that PC's own Claude Code login (development only). The device uses Forge's and no other.
- The code is typed on the launcher's on-screen keyboard (session 23b), or a real one.

## Provider layer design

Built in Phase 0 session 4 (2026-12-10). Code: `ai-service/src/`.

### One request, one tool loop

`plan`, `build` and `refine` each run as a loop in which the model calls tools until the task is done or its budget runs out:

| Tool | Used by | What it does |
| --- | --- | --- |
| `propose_plan` | plan | Records the template, title and plain-words plan; ends the step |
| `get_template` | build | Returns a starter template recipe |
| `check_recipe` | build, refine | Validates and test-runs a draft without finishing |
| `patch_recipe` | refine | Applies JSON Patch operations to the current recipe, then checks it |
| `submit_recipe` | build, refine | Same checks; when they pass, the task is done |

The checks, in order: the kit's validator (`validateRecipe`), every `lib:` name in the asset catalog, the safety filter on every string a player will see (`collectPlayerText`), and the auto-test bot (`autoTest`, game-kit). The bot plays the game headless on the kit's fake world and reports crashes, unsafe starts (falling at once, winning or losing by standing still), goals it can't meet (out of reach, hidden for good, a time limit shorter than the route) and softlocks (needed things removed, pits with no way out). Any finding blocks the recipe and goes back to the model as "The test bot found problems"; notes don't block.

Budgets (`ai-service/src/budget.ts`): kid mode $0.75, 180 s, 12 turns; adult mode $2, 300 s, 20 turns. The loop stops at whichever runs out first.

### Runners and providers

| Provider id | Runner | Library | Notes |
| --- | --- | --- | --- |
| `claude-subscription` | Agent SDK runner | `@anthropic-ai/claude-agent-sdk` | The unmodified Agent SDK with the owner's own Claude Code sign-in. Our tools are its only tools (in-process MCP server); Claude Code's built-in tools, settings files, saved sessions, the user's other MCP servers (`strictMcpConfig`) and skills are off; any API key in the environment is removed so the subscription is used. Budget through `maxTurns`, `maxBudgetUsd` and an abort timer |
| `claude` | Messages runner (our loop) | `@anthropic-ai/sdk` | Default model `claude-opus-5-5`, adaptive thinking at medium effort, the stable instructions and the tool list cached, thinking blocks sent back unchanged, server-side refusal fallback (`fallbacks: "default"`) |
| `openai`, `xai`, `ollama` | Messages runner | `openai` | One OpenAI-compatible adapter (chat completions with function calling). xAI at `https://api.x.ai/v1`, Ollama at `OLLAMA_HOST/v1`. Default models in `providers/index.ts` are placeholders until each is tried: pass `--model` |

The service takes a main and a fallback provider. It moves to the fallback only when a provider is down (network, outage, rate limit, missing or bad key, not signed in), never because a recipe came out wrong.

Instructions (`prompts/`): a stable part, the same for every request and cached where the provider supports it (how recipes work, templates, the asset list, the recipe JSON Schema), then a kid or adult add-on, then the task. Kid mode also gets smaller budgets and the strict filter. The mode always comes from the shell; a missing or unknown mode is kid mode.

The safety filter (`safety/filter.ts`) is a stub: word and pattern lists, strict in kid mode (violence, gore, weapons, adult themes, rude words, personal details, links) and light in adult mode (sexual content, self-harm, hate). It runs on the request before any provider is called, on the plan, and on the game's player text. A real classifier replaces the lists later behind the same interface.

Keys come through a `KeySource`: `.env` in development, the shell's encrypted key store (`shell/src/accounts.ts`, AES-256-GCM; built in session 5). Errors are scrubbed of anything that looks like a key before they are returned.

### Trying it

```
pnpm make "A pixel-art platformer about a knight" --provider claude-subscription --mode kid
pnpm make:suite
```

Since session 14 `pnpm make` makes a game package: it asks its questions, shows the plan, builds (foundation, a task per level, whole-game checks, the look check and fix rounds, a checkpoint after every step) and writes `.forge/games/<id>/` with `<id>.forge.json` and `make-report.json`. `--resume` picks a stopped build up, `--no-look` skips the pictures, `--out` and `--compare` put it elsewhere. `pnpm make:suite` makes the measured set side by side into `.forge/make-runs/<date>/` with `report.md` (results in `docs/benchmark.md`). The old recipe maker is `pnpm make:recipe`.

Tested live so far: the Claude subscription (2026-12-10). "Make a cat platformer" gave a playable game in kid and in adult mode, passing every check first time, in about 30 s; it played in `pnpm play` with library models. The first runs reported about $2.30 a step (the SDK's list-price estimate, not a bill on a subscription) because Claude Code loaded the dev PC's own MCP connectors and skills into every request, about 270,000 extra tokens; with those off a whole plan and build is about $0.13 and mostly cache reads. The Claude API, OpenAI, xAI and Ollama adapters are covered by unit tests against canned responses only.

The game kit's instructions and docs are sent the same way to every provider, and the 20-request benchmark (session 7) will compare quality and cost per game across them.
