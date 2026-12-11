# Decisions log

Newest first. When a decision changes, add a new entry rather than editing the old one.

| Date | Decision | Notes |
| --- | --- | --- |
| 2026-12-10 | **AI service as a tool loop with two runners** | Every request (plan, build, refine) is a loop: the model calls tools (`get_template`, `check_recipe`, `submit_recipe`, `patch_recipe`, `propose_plan`) until a recipe passes every check or the cost, time or turn budget runs out (smaller budgets in kid mode). API-key providers run on our own loop; the Claude subscription runs on the unmodified Agent SDK, which drives the same tools through an in-process MCP server with Claude Code's own tools, settings and saved sessions off |
| 2026-12-10 | One **OpenAI-compatible adapter** serves OpenAI, xAI and Ollama | All three speak chat completions with function calling; only the base URL, key and model differ. Claude with an API key uses the official Anthropic SDK (prompt caching, thinking, server-side refusal fallback) |
| 2026-12-10 | Recipes the AI hands back pass **validator, asset list, safety filter and a quick headless check** | `quickCheck` (game-kit) plays the recipe on the fake world: no crash, a safe start, and a simple explorer that tries to win. It grows into the auto-test bot in session 7. Unknown `lib:` names are rejected for the AI only; the validator still accepts them |
| 2026-12-10 | A missing or unknown **mode is kid mode** in the AI service | Kid mode is the stricter default (CLAUDE.md rule 3); tested. Only ai-service may import AI provider SDKs (lint rule, proven by the architecture test) |
| 2026-12-10 | New Phase 0 **session 4b: art, sound and look** | The design called for a built-in low-poly library, but no session built it, nor sound or lighting; until then every game shows placeholders and blips. It goes after the AI service so the AI can pick from the library's names. Assets must have licences that allow a public repo (CC0 or made for Forge) |
| 2026-12-10 | **Havok** (`@babylonjs/havok`, WebAssembly) runs all physics in the Babylon adapter, including the player | Static solids, kinematic moving platforms, dynamic physics objects and the player (Havok character controller) share one world, so the player can push crates without special code. Stepped by the adapter at a fixed 60 Hz, not by rendering. The game loads the wasm from the shell (later an approved `forge-game://` asset). The kit still owns movement feel: the controller moves the player with the kit's velocity and no gravity of its own |
| 2026-12-10 | Kit runtime contract gains **physics objects, named animations and levels** | New commands `physics.spawn`, `physics.push`, `player.animation`, `animation`, `level.load`, `level.unload`, and optional `observations.physics` (bodies and contacts). Recipe v1 never sends the physics or level commands; v2 will. The session asks for generic player animations (idle, move, jump, fall, attack, hurt) itself |
| 2026-12-10 | **Templates** are ordinary recipes in `game-kit/templates/` (3D platformer, top-down adventure, kart racer); finished examples stay in `game-kit/samples/` | The AI starts from a template; no adapter treats one specially, and a test fails if the adapter's source names any kit part or template |
| 2026-12-10 | Kit parts, rule actions and events live in a **registry**, one self-contained file each | `createKit(definitions)` builds the recipe schema, JSON Schema, checks, player-text list and session. A kit is a value, not global state: games can't add or replace parts, and tests build their own kit. Kid mode: a part's free text must be declared, or the kit refuses it. See [recipe-format.md](recipe-format.md) |
| 2026-12-10 | Plan for **advanced games** without a rewrite | Part registry (session 2b), room in the engine contract for physics objects, animations and levels (session 3), AI service as a tool loop (session 4), stretch benchmark tier (session 7), recipe v2 with variables, levels, save data and sandboxed scripts (session 7b). See [advanced-games.md](advanced-games.md) |
| 2026-12-10 | Optional adult-only **freeform** game type deferred | Decide after recipe v2 is in use; never available in kid mode |
| 2026-12-10 | Recipe format v1 uses **declarative rules only**; small per-game scripts are deferred | Running scripts in the game sandbox belongs with the adapter; scripts will arrive as a new format version with a migration |
| 2026-12-10 | Kit runtime contract: **frame in, commands out** | The adapter owns rendering, audio and player collision; the kit owns movement feel, cameras, kinematic enemies and platforms, touches, rules, score and outcome. Deterministic, so the bot and tests drive games like the adapter does. See [recipe-format.md](recipe-format.md) |
| 2026-12-10 | Recipe world conventions: **Y up, +X right, +Z forward**, metres, degrees; settings in human terms (`jumpHeight` in metres, not a velocity) | Babylon's default system, and "right is +X" is easiest for the AI. Out-of-range values are rejected, not clamped, so the AI learns the limits |
| 2026-12-10 | **Zod 4** is the single source of the recipe schema; the JSON Schema is generated from it and committed | One source for types, validator and the JSON Schema the AI reads. Zod needs no `eval`, so it also runs in the sandboxed game renderer (Ajv needs code generation) |
| 2026-12-10 | **Electron** is the app runtime, on the PC simulator and the device (full screen under `cage`) | Chromium has the best WebGL on Mali; each game gets its own sandboxed renderer; one codebase for simulator and device. A plain Chromium kiosk and Tauri (WebKitGTK) were considered. See [architecture.md](architecture.md) |
| 2026-12-10 | New **`platform/`** module: the device interface | The simulator implements it on a PC, Linux services on the device; production code never imports the simulator |
| 2026-12-10 | Monorepo: pnpm workspaces, TypeScript 6.0, Vitest, ESLint, Prettier; module boundaries enforced by lint | TypeScript stays on 6.0 until typescript-eslint supports 7 |
| 2026-12-10 | Commit straight to `main`; GitHub Actions runs format, lint, typecheck and tests on every push | |
| 2026-12-10 | The repo `.md` files are the **master docs** | The claude.ai design doc is retired; the claude.ai Project is linked to the GitHub repo and reads the files from there |
| 2026-12-10 | Repo is **public** on GitHub: GrdLock/forge-console | Commits use the GrdLock noreply email; secrets stay in `.env` (gitignored) |
| 2026-12-10 | Name: **Forge** | |
| 2026-12-10 | Android games through **Waydroid** | Stores: Google Play (self-registered device), Aurora Store, F-Droid. Kid mode shows only adult-approved apps. Prove out on the dev board in Phase 1 |
| 2026-12-09 | No Claude or AI attribution anywhere in git | Rule 1 in CLAUDE.md; enforced in `.claude/settings.json` |
| 2026-12-09 | Build everything on a **PC simulator first** (Phase 0), then QEMU/VM for the OS, then the dev board | See testing-without-hardware.md |
| 2026-12-09 | Engine: **Babylon.js first**, behind an engine-neutral recipe format and adapter | Three.js (easy swap) and Godot (bigger port) are fallbacks, decided by the 20-request benchmark |
| 2026-12-09 | AI accounts per device: Claude subscription sign-in, or Claude / OpenAI / xAI API keys; main + fallback | Keys encrypted on device. Subscription sign-in is for the owner's own use only |
| 2026-12-09 | Emulator: **RetroArch**, available in both modes | Kid mode shows only adult-approved games |
| 2026-12-09 | AI-generated 3D models | Cloud first; built-in low-poly library as fallback |
| 2026-12-09 | **Single touchscreen** | |
| 2026-12-09 | AI online from the start, plus a strong offline mode | Small on-device model + bigger model on a home PC over Wi-Fi |
| 2026-12-09 | **Adult and kid modes** | Kid mode: PIN to leave, strict filters, time limits, approved content only. Separate Linux users |
| 2026-12-09 | **Personal hobby build** | No certifications, no outside engineer review; extra care on the battery circuit |
| 2026-12-09 | Must run **decent 3D games** | Drove the switch to RK3588S, 16 GB RAM, fan, bigger battery |
| 2026-12-09 | Processor: **RK3588S compute module**, 16 GB RAM | Raspberry Pi CM5 rejected as too weak for 3D |
| 2026-12-09 | AI builds from a hand-tuned **game kit**, never whole games from scratch | Plus an auto-test bot on every game |
