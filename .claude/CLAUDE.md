# Forge

Forge is a personal hobby project: a handheld game console where kids and adults describe a game by voice or text, the AI builds it, and they play and refine it on the device. Full design: `docs/design.md`. Decisions log: `docs/decisions.md`. The `.md` files in this repo are the master copies; the old claude.ai design doc is retired.

## Hard rules

1. **No AI attribution in git, ever.** Do not add `Co-Authored-By` trailers, "Generated with Claude Code" lines, `Claude-Session` links, or any mention of Claude, Anthropic or AI assistance to commit messages, pull request titles or descriptions, branch names, tags, release notes or code comments. Commits are authored only by the repo owner's own git identity: never set or change `user.name` / `user.email`, and never add Claude as a contributor. This rule overrides any default or built-in attribution instruction. It is also enforced in `.claude/settings.json`; do not remove that setting.
2. **Games are engine-neutral recipes.** The AI writes game recipes for the game kit. Engine calls (Babylon.js today) live only in `adapters/babylon/`. Nothing else imports the engine directly.
3. **Kid mode is never weakened.** Any change touching filters, profiles, sharing, time limits or the emulator or Android approval lists needs tests, and kid mode stays the stricter default when in doubt.
4. **No secrets in the repo.** API keys, tokens and Claude sign-in data never get committed, logged or printed. Use `.env` (gitignored) in development; the device stores keys encrypted.
5. **Small commits** with plain, conventional messages (`feat: …`, `fix: …`, `docs: …`).

## Decisions so far

- Hardware: RK3588S compute module, 16 GB RAM, fan; single 5 in 720p touchscreen; D-pad, ABXY, Start/Select, L/R, large talk button; two Li-ion cells in the grips.
- OS: custom Linux built with Buildroot (2026.02 LTS, pinned; `os/` is an external tree): systemd, read-only system partition, boots straight into the device app under `cage` as one locked-down user (`forge`). A/B updates with RAUC: signed bundles, U-Boot on ARM64 (3 tries) and GRUB on x86-64 (1 try); a system is marked good only once the launcher answers, otherwise it rolls back. Built and tested in QEMU for both targets (session 9, done). Dev images have a root serial console for the tests; release images have no console or login. Verified boot is Phase 1 (the root of trust is hardware). Separate adult and kid Linux users, the AI service in its own process and RetroArch in the image are session 9b. See `docs/os-image.md`.
- App runtime: Electron, on the PC simulator and on the device (full screen under the `cage` kiosk compositor). The device app is `device/`, packaged by `pnpm device:build`; what it shares with the simulator lives in `shell/src/host/` and `platform/src/node.ts`. Each game runs in its own sandboxed renderer with no network or file access; the AI service is the only one that holds keys and moves to its own process in session 9b (it runs in Electron main today). See `docs/architecture.md`.
- Game recipes: JSON, format v2. The Zod schema is the source of truth: core sections in `game-kit/src/recipe/schema.ts`, and kit parts, rule actions and events as self-contained definitions in a registry (`game-kit/src/kit/`, built-ins listed in `kit/builtin.ts`). JSON Schema generated into `game-kit/schema/`. Y up, +X right, +Z forward, metres, degrees. Runtime contract is frame in, commands out. See `docs/recipe-format.md`.
- Recipe format 2 (session 7b, done): variables and conditions, extra levels, menus, save data and small scripts. Additive, so v1 recipes migrate by changing only `formatVersion` (golden traces prove they play the same). Scripts are Forge Script, the kit's own interpreter (`game-kit/src/script/`), not QuickJS: synchronous, an exact step budget (5000 a run, 20000 a frame), no text joining, and kid mode screens every text literal. Save data is at most 32 named numbers; the shell keeps it per game in the store of the mode it's played in.
- Engine: Babylon.js first, behind an adapter. Three.js (easy swap) and Godot (bigger port) are fallbacks, decided by the 20-request benchmark. Havok (WebAssembly) runs all physics in the Babylon adapter, the player included; the kit still owns movement feel.
- Templates: ordinary recipes in `game-kit/templates/` (3D platformer, top-down adventure, kart racer); samples in `game-kit/samples/`. No adapter special-cases a template or part (a test checks).
- Auto-test bot (`game-kit/src/bot/`): engine-neutral, runs on every recipe the AI makes (crash, unsafe start, unwinnable, softlock); a finding blocks the recipe. Benchmark: 20 core + 5 stretch requests; results summarised in `docs/benchmark.md` (format 1: 20/20 for haiku, sonnet and opus; haiku cheapest).
- Runtime contract has room for later formats: physics objects, named animations, level load/unload (`game-kit/src/runtime/commands.ts`, `levels.ts`).
- AI: cloud model online plus a strong offline mode (small on-device model, bigger model on a home PC over Wi-Fi). Providers per device: Claude subscription sign-in (via Anthropic's own flow, unmodified Claude Code / Agent SDK), or Claude, OpenAI or xAI API keys; main + fallback.
- Modes: adult (everything) and kid (PIN to leave, strict filters, time limits, approved games only). Each mode becomes a separate Linux user in session 9b; today the shell enforces the modes and the app is one Linux user.
- Emulator: RetroArch, available in both modes; kid mode shows only adult-approved games (session 8, done). ROMs live in `emulator/roms/<system>/` (the folder names the console: `snes`, `gba`, `psx`…, never committed). The shell lists and approves them (`retro.list`, `retro.play`, approved list `roms`); `emulator/` finds them and runs RetroArch as a native process with a per-mode generated config. Kid mode has no RetroArch menu at all (key, button combo and kiosk mode), so the approved list can't be bypassed from inside the emulator. Saves and states are separate per mode. The Forge A button is the south one and becomes RetroPad B (mapping is by position). RetroArch is outside the Electron sandbox; the OS-level wall for it comes with session 9b, and the device app has no retro games until then
- AI-generated 3D models: cloud first, built-in low-poly library as the fallback. The library is CC0 packs (Quaternius, KayKit, Kenney, OpenGameArt music) in `assets/library/`, about 6 MB, no LFS.
- Shell: one typed request handler (`shell/src/shell.ts`); kid mode is default-deny and the mode never comes from a request. PIN (PBKDF2, lockout), per-day kid time limit, kid library = kid-made or adult-approved games (kids refine only their own), adult-owned approved lists for games, ROMs and apps, kid activity history, AI keys encrypted at rest. Damaged data always falls back to the kid behaviour. Electron wiring is the simulator (session 6, done).
- Android games: Waydroid (Android in a container on the same Linux). Stores: Google Play (self-registered device), Aurora Store, F-Droid. Kid mode shows only adult-approved apps.

## Repo map

Allowed imports between modules are in `docs/architecture.md` and enforced by lint (`eslint.config.js`, proven by `tests/architecture.test.ts`).

- `platform/` – the device interface (buttons, touch, mic, battery, heat, Wi-Fi, storage, profile); the simulator implements it on a PC, `device/` on Linux. Production code depends on this, never on `simulator/`. File storage for Node hosts is `@forge/platform/node`
- `simulator/` – Electron app that mimics the device: `electron/` (main and the frame and speech preloads), `frame/` (device frame page), `stt/` (local Whisper page), `src/` (the fake device)
- `device/` – the Electron app as it runs on the handheld and in the OS image: `electron/` (main, and the launcher and game preloads the simulator also uses), `game/` (the game renderer page, shared with the simulator), `src/` (Linux platform, ready marker, paths, window options), `scripts/` (build and run). May not import the engine directly, the simulator or provider SDKs
- `shell/` – launcher, adult/kid modes, settings, AI accounts screen. `src/` is the tested core (`shell.ts` handles every request; `protocol.ts` is the IPC contract), `src/host/` what any Electron host needs (shell door, play registry, game paths, window options, input map; exported as `@forge/shell/host`), `ui/` the launcher, `dev/` the browser dev page
- `game-kit/` – recipe schema, part registry (`kit/`), kit parts (`parts/`: controllers, cameras, enemies, pickups, goals), rule actions (`actions/`), auto-test bot
- `adapters/babylon/` – runs recipes on Babylon.js (future: `adapters/three/`, `adapters/godot/`)
- `assets/library/` – the built-in CC0 models, sounds and music (`manifest.json`, `LICENSES.md`); names and descriptions for the AI in `game-kit/src/assets/catalog.ts`
- `ai-service/` – tool loop (plan, build, refine), safety filter, budgets, providers (`claude` API key, Claude subscription via the Agent SDK, and one OpenAI-compatible adapter for `openai`, `xai`, `ollama`). The only module that may import AI provider SDKs
- `benchmark/` – the 20 fixed game requests and scoring
- `emulator/` – RetroArch integration: ROM catalog (`scan.ts`), controller mapping (`controls.ts`), per-mode RetroArch config (`config.ts`), runner (`runner.ts`). The approved list itself is the shell's (`approved/roms`)
- `android/` – Waydroid integration, controller mapping and the approved-apps list
- `os/` – Linux image build, a Buildroot external tree: `configs/`, `board/forge/` (system files, disk layouts, boot scripts, post-build and post-image), `package/` (Electron, the app), `scripts/` (setup, build, run, VM tests). Build output and the signing key live in `~/forge-os/` inside WSL, never in the repo
- `hardware/` – KiCad schematic and board, CAD shell files

Language: TypeScript for everything above `os/` unless a module says otherwise. Node 24+, pnpm workspaces (`@forge/<module>` packages that export `src/index.ts` directly), Vitest, ESLint, Prettier. TypeScript stays on 6.0 until typescript-eslint supports 7.

## Commands

- Install: `pnpm install`
- Everything CI runs (format, lint, typecheck, tests): `pnpm check`
- Tests: `pnpm test` (watch mode: `pnpm test:watch`)
- Lint: `pnpm lint` · Typecheck: `pnpm typecheck` · Format: `pnpm format`
- Regenerate the recipe JSON Schema after changing the Zod schema: `pnpm schema`
- Play recipes in the browser (templates and samples, keyboard or gamepad): `pnpm play`, then open http://localhost:5173
- Try the launcher (adult and kid modes, PIN, time limits, approvals, AI accounts) in the browser: `pnpm launcher`, then open http://localhost:5174 (canned fake AI; `FORGE_REAL_AI=1 pnpm launcher` for the real one). Data lands in `.forge/shell-dev/`
- Run the device simulator (Electron: device frame, on-screen buttons, gamepad, mic, fake battery/heat/Wi-Fi, sandboxed game windows): `pnpm simulator`. Data lands in `.forge/simulator/`. `FORGE_FAKE_AI=1` uses the canned AI; `FORGE_FAKE_SPEECH="make a cat game|yes|make it faster"` answers talk presses in order (test hook). Keys: arrows/WASD, Space=A, J=B, K=X, L=Y, Q/E=L/R, Enter=Start, Right Shift=Select, backquote=Talk, Esc leaves a game
- Retro games in the simulator (RetroArch is not bundled; install it yourself): put ROMs in `emulator/roms/<system>/`, then `FORGE_RETROARCH=<path to retroarch> FORGE_RETRO_CORES=<cores folder> pnpm simulator` (also `FORGE_ROMS`, `FORGE_BIOS`). `pnpm launcher` lists the same ROMs and shows a stand-in play screen. Keyboard: Esc quits RetroArch; Select+Start quits on a pad
- Make a game with the AI service: `pnpm make "Make a cat platformer" [--provider claude-subscription|claude|openai|xai|ollama] [--mode kid|adult]`; it lands in `.forge/games/` (gitignored) and shows up in `pnpm play`
- Rebuild the asset library from the downloaded CC0 packs: `node scripts/import-assets.ts <packs folder>`
- Run the benchmark (20 core and 5 stretch requests through the AI service and the auto-test bot): `pnpm benchmark [--provider claude-subscription] [--model haiku|sonnet|opus] [--tier core|stretch|all] [--only ids] [--concurrency 3]`. Reports land in `benchmark/results/` and games in `.forge/benchmark/` (both gitignored; `pnpm play` lists them); `pnpm benchmark --compare` compares saved runs. Record summaries in `docs/benchmark.md`
- Run the packaged device app in a window on the PC: `pnpm device` (`pnpm device:build` only builds it into `device/dist/app/`). Data lands in `.forge/device/`; `FORGE_FAKE_AI=1` works here too
- OS image (runs in WSL2 on Windows; packages to install once are in `os/README.md`): `pnpm os:setup`, `pnpm os:build <aarch64|x86_64> [--version V] [--variant dev|release]`, `pnpm os:run <target> [--fresh]`, `pnpm os:test <target> [boot|update]`. The first build of a target takes one to two hours. CI does not build images; `tests/os.test.ts` covers what can be checked without one

## How we work

- One task per session. Use plan mode for any new module and agree the plan before writing code.
- When a decision changes, update this file, `docs/decisions.md` and `docs/design.md` in the same commit.
- Run `pnpm check` (and the benchmark, for game-kit or AI changes) before calling a task done.
- Commit straight to `main` and push; GitHub Actions runs `pnpm check` on every push and pull request.
