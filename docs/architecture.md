# Forge software architecture

How the simulator, shell, game kit, adapter and AI service fit together and talk to each other. Written in Phase 0, session 1 (2026-12-10). The module boundaries described here are enforced by lint (`eslint.config.js`) and proven by `tests/architecture.test.ts`.

## In one paragraph

Forge is one **Electron** app. Its main process (the **shell**) owns the screen, the profiles and every other process. The launcher UI is one renderer. Each game runs in its **own locked-down renderer** with no network and no file access, loading the **Babylon adapter**, the **game kit** and that game's **recipe**. The **AI service** runs in a separate Node process: it is the only thing that talks to AI providers and the only thing that holds keys. Everything the shell needs from the hardware (buttons, mic, battery, Wi-Fi, storage) comes through the **platform** interface, which the **simulator** implements on a PC and Linux services implement on the device. The same shell code runs in both places.

## Processes on the device

```mermaid
flowchart TB
  subgraph Electron["Forge app (Electron, full screen under cage)"]
    Main["Shell main process<br/>windows · profiles · PIN · time limits<br/>approved lists · game manager · message router"]
    Launcher["Launcher renderer<br/>home · make · play · my games · settings"]
    Game["Game renderer (one per running game)<br/>adapter + game kit + recipe<br/>sandbox, no network, no files"]
    AI["AI service (utilityProcess)<br/>pipeline · safety filter · providers · keys"]
    Bot["Auto-test bot (hidden game renderer)<br/>same sandbox, driven by the bot"]
  end
  Platform["Platform service<br/>simulator on PC · Linux services on device"]
  Retro["RetroArch (native process)"]
  Droid["Waydroid (container, Phase 1)"]
  Cloud["AI providers<br/>Claude · OpenAI · xAI · home PC (Ollama)"]

  Launcher <-- "typed IPC" --> Main
  Game <-- "narrow game API" --> Main
  Bot <-- "narrow game API + test hooks" --> Main
  Main <-- "MessagePort" --> AI
  Main <-- "platform interface" --> Platform
  Main -- "launch / stop" --> Retro
  Main -- "launch / stop" --> Droid
  AI -- "HTTPS" --> Cloud
```

| Process | Code | Can do | Cannot do |
| --- | --- | --- | --- |
| Shell main | `shell/` (main) | Open windows, start and stop games, read and write the active profile's data, enforce mode rules, launch RetroArch and Waydroid | Talk to AI providers; hold API keys |
| Launcher renderer | `shell/` (UI) | Show the UI, send typed requests to main | Use Node, files or the network directly |
| Game renderer | `adapters/babylon/` + `game-kit/` + recipe | Draw the game; receive input; ask main to save or exit | Use the network, files, Node, other games, or the AI service |
| AI service | `ai-service/` | Call AI providers; read its own encrypted key store; run the safety filter; validate recipes with `game-kit` | Touch the screen, files outside its store, or games |
| Auto-test bot | `game-kit/` (bot), headless in the AI service on the kit's fake world; the Babylon adapter offers a Havok driver for the same bot | Drive a game with fake input and report crashes, softlocks, unwinnable levels | Anything a game can't |
| Platform service | `simulator/` on PC; `device/` (reading Linux) on the device | Report buttons, touch, mic audio, battery, heat, Wi-Fi, storage; switch the OS user | Anything game- or AI-related |

How a game renderer is locked down (built in sessions 3 and 5):
- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and a preload that exposes only the game API below.
- Its own Electron session with every network request cancelled and no permissions granted, except the gamepad.
- Content is served from a custom `forge-game://<game-id>/` protocol that can only read that one game's recipe, the kit, the adapter and approved assets. The Havok physics WebAssembly file is one of those assets: the shell hands its URL to `loadHavok`.
- A crash or hang kills only that renderer. The shell shows "this game stopped" and offers to send it back to the AI to fix.

## Module map and allowed dependencies

| Module | Package | Runs in | May import | May not import |
| --- | --- | --- | --- | --- |
| `game-kit/` | `@forge/game-kit` | Game renderer, bot, ai-service (validation) | Nothing from Forge; plain TypeScript only | Engines, Node built-ins, any other `@forge/*` |
| `adapters/babylon/` | `@forge/adapter-babylon` | Game renderer | `@forge/game-kit`, `@babylonjs/*` | Any other `@forge/*` |
| `ai-service/` | `@forge/ai-service` | Node (`utilityProcess`) | `@forge/game-kit`, `@forge/platform` types, provider SDKs, Node | `@forge/shell`, adapters, `@forge/emulator`, engines |
| `platform/` | `@forge/platform` | Everywhere (types and small helpers) | Nothing heavy | Engines, simulator |
| `shell/` | `@forge/shell` | Electron main and launcher renderer | `@forge/platform`, `@forge/game-kit`, `@forge/ai-service` (types and client), `@forge/emulator` | Engines, `@forge/simulator` |
| `simulator/` | `@forge/simulator` | Electron on a PC | `@forge/platform`, `@forge/shell` | Engines |
| `device/` | `@forge/device` | Electron on the handheld (and in the OS image's VMs) | `@forge/platform`, `@forge/shell`, `@forge/game-kit`, `@forge/ai-service`, `@forge/adapter-babylon` (game page only) | Engines directly, `@forge/simulator`, `@forge/benchmark`, provider SDKs |
| `emulator/` | `@forge/emulator` | Shell main | `@forge/platform` | Engines, simulator |
| `benchmark/` | `@forge/benchmark` | Node (PC only) | Anything it needs to drive the full loop | Engines directly |

Rules that apply everywhere:
- **Only `adapters/` imports a game engine** (CLAUDE.md rule 2). A future `adapters/three/` follows the same rule.
- **Only tests import the simulator.** Production code depends on `@forge/platform`, so it can't tell a PC from the device.
- **What the simulator and the device app share lives in neither.** The Electron host logic both need (the shell door, the play registry, game paths, window options, the input map, speech results) is `@forge/shell/host` (`shell/src/host/`); file storage is `@forge/platform/node`; the game renderer page and the two preloads are in `device/` and the simulator loads them from there.
- **`game-kit` is the bottom layer.** It must run inside a sandboxed game, in the bot and in ai-service, so it can't use Node, the DOM directly or any other module.

`android/` (Phase 1) will follow the same rules as `emulator/`. `os/` and `hardware/` are not TypeScript and are outside the workspace.

## Contracts between modules

Each contract is a TypeScript type owned by one package. Messages that cross a process boundary are plain JSON with a `type` field and a version, and are checked at runtime on arrival.

| Contract | Owner | Used by | Shape (filled in by the session shown) |
| --- | --- | --- | --- |
| **Game recipe** | `game-kit` | ai-service (writes), adapter (runs), bot (tests), shell (stores) | JSON + JSON Schema + validator (`validateRecipe`), built from the part registry: template, kit parts and settings, level layout, "when X, do Y" rules, asset references. Versioned (`formatVersion`) with migrations so old games still load. Format 2 (session 7b) adds variables, conditions, levels, menus, save data and small scripts in the kit's own sandboxed interpreter with a step budget. Done in sessions 2 and 7b: see [recipe-format.md](recipe-format.md) |
| **Kit runtime API** | `game-kit` | Adapters | Frame in, commands out: each frame the adapter passes input and the player's physics state to `session.step` and carries out the commands (player velocity, teleport, move, show and hide, camera, sound, message, HUD, outcome). Also physics objects (spawn, push, bodies and contacts back), named animations and level load/unload, for later recipe formats. Defined in session 2, widened and implemented on Babylon + Havok in session 3 (`game-kit/src/runtime/commands.ts`, `adapters/babylon/`, see [recipe-format.md](recipe-format.md)) |
| **Platform interface** | `platform` | shell, emulator, simulator, device services | Input events (D-pad, ABXY, Start/Select, L/R, talk button, touch), mic audio stream, battery %, charging, temperature, fan, Wi-Fi state, storage, the active profile and switching it. Session 5 defined storage (a key/value store per profile), the clock and the encryption secret (`platform/src/types.ts`, with an in-memory platform for tests); session 6 added the buttons (`DEVICE_BUTTONS`, `onInput`), the mic type (16 kHz mono float PCM), thermal status and `onStatusChange`; the simulator's fake battery, heat and Wi-Fi live in `simulator/src/device.ts` |
| **AI service API** | `ai-service` | shell, benchmark | `createAiService({ main, fallback, keys })` gives `plan(request, mode)` → title, template and a plain-words plan; `build(plan, mode)` → a checked recipe; `refine(recipe, request, mode)` → a checked new recipe (the model edits with JSON Patch). Each returns cost, the provider used, the filter decision and a short log. Errors are typed (`AiError.kind`): `blocked`, `provider-down`, `invalid-after-retries`, `over-budget`, `refused`. A missing or unknown mode is kid mode. Built in session 4: see [ai-providers.md](ai-providers.md). The shell calls `createAiService` through its `createAi` option; the MessagePort wrapper comes with the Electron wiring in session 6 |
| **Game API** (sandbox preload) | `shell` | Game renderer | In: input events, pause, resume, and the last save data with the recipe. Out: `ready`, `save(data)`, `exit(result)`, `error`. `save` takes at most 32 named numbers; main passes it to the shell, which keeps it only for the running play, in the store of the mode it is played in (kid and adult saves never mix), and treats damaged save data as a fresh start. Test-only hooks (step frame, read state) are present only in the bot's renderer. *Sessions 3, 5, 7 and 7b* |
| **Shell IPC** | `shell` | Launcher renderer, simulator | Typed request and response messages between the launcher and main: state, list and play games, list and play retro games (`retro.list`, `retro.play`; the host then asks `shell.retroLaunch(playId)` and runs RetroArch), make (plan then build), refine, undo, delete, enter kid or adult mode, set PIN, settings, approvals, history, AI accounts. Every response is `{ ok, data }` or `{ ok: false, code, message }`. The mode is never in a request: shell main knows it. Defined in `shell/src/protocol.ts`, handled in `shell/src/shell.ts`. Done in session 5 (Electron carries it in session 6) |

## The create, play, refine loop

```mermaid
sequenceDiagram
  actor Player
  participant P as Platform
  participant S as Shell main
  participant AI as AI service
  participant K as game-kit (validator)
  participant B as Auto-test bot
  participant G as Game renderer

  Player->>P: Hold talk button and speak
  P->>S: Audio
  S->>S: Speech to text on the device (audio never leaves)
  S->>AI: plan(text, mode)
  AI->>AI: On-device safety filter (strict in kid mode)
  AI->>AI: Provider call with kit docs and mode instructions
  AI-->>S: Plan in plain words
  S-->>Player: "A cat who jumps on clouds… Want that?"
  Player->>S: Yes
  S->>AI: build(plan, mode)
  AI->>K: Validate recipe
  K-->>AI: Errors, if any (AI retries quietly)
  AI-->>S: Valid recipe
  S->>B: Run the recipe headless
  B-->>S: Pass, or crash / softlock / unwinnable
  Note over S,AI: Failures go back to the AI quietly, up to a retry limit
  S->>G: Start the game in its sandbox
  Player->>G: Play
  Player->>S: "Make the jump higher"
  S->>AI: refine(recipe, text, mode)
  AI-->>S: Recipe diff, validated and bot-tested the same way
  S->>S: Save the new version (unlimited undo)
  S->>G: Reload the game
```

Target: under 30 seconds from request to playable.

## Kid mode enforcement points

Kid mode is the stricter default. Every point below needs tests before it is called done (CLAUDE.md rule 3).

| Where | What it enforces | Built in |
| --- | --- | --- |
| OS | The app runs as one unprivileged, locked-down Linux user that can write only its own data (session 9, done: `tests/os.test.ts` and the VM boot test). Adult and kid as separate Linux users with separate home folders, so kid mode can't read adult games, keys or settings even if the app is broken into | Session 9b |
| Simulator | The same separation, as separate data files per profile under `.forge/simulator/`; only the launcher can use the shell door; a game window opens only for a play the shell issued | Session 6, done (`shell/src/host/ipc.test.ts`, `plays.test.ts`) |
| Shell main | PIN to leave kid mode; daily time limits; kid library shows only kid-made or adult-approved games; settings, dev tools and AI accounts hidden; sharing off or approved devices only | Session 5, done: default-deny request table, PIN with lockout, per-day time limit, kid library, approved lists, strict fallbacks (tests in `shell/src/*.test.ts`) |
| AI service | Strict on-device filter on requests and output; kid-specific instructions on every request; provider moderation; the mode always comes from the shell, never from the request text | Session 4 |
| game-kit / bot | Text and art in a game are checked before it can be played (`collectPlayerText` gives the filter every player-visible string; a test fails if a new free-text field is missed). The bot runs on every recipe the AI makes, in both modes, and a game it finds broken is never handed over | Sessions 2 and 7, done |
| Emulator | Kid mode lists and launches only adult-approved ROMs; an unapproved or missing ROM is the same "not found"; the launch re-checks the approval; RetroArch's own menu is unreachable in kid mode (no key, no button combo, kiosk mode), so it can't load another file; saves are separate per mode; the kid time limit counts retro play | Session 8, done (`emulator/src/*.test.ts`, `shell/src/retro.test.ts`) |
| Android | Only adult-approved apps are listed and can be launched | Phase 1 |
| Activity history | The adult can see what was asked for and made in kid mode | Session 5, done |

If any of these can't decide (missing data, a crash, an unknown mode), it falls back to the kid-mode behaviour.

## Simulator vs device

| Part | PC simulator (Phase 0) | Device |
| --- | --- | --- |
| App | Electron window showing a 1280×720 device frame with on-screen buttons | The same app full screen under `cage`, started at boot |
| Shell, game kit, adapter, AI service | The real code | The same code |
| Buttons and touch | Keyboard, mouse, or any USB or Xbox controller, mapped to the device buttons | Real buttons through Linux input, touchscreen |
| Talk button and mic | A key or controller button, and the PC mic | Real button and MEMS mics |
| Battery, heat, fan, Wi-Fi | Fake values with sliders, to test low-battery, hot and offline screens | Real sensors (power supply, thermal and network services) |
| Profiles | Separate data folders | Separate Linux users |
| GPU | The PC's GPU | Mali-G610 (real speed is tested only on the dev board) |
| AI providers | The same providers; keys from `.env` in development | Keys stored encrypted on the device |

## Security

- **Keys** live only in the AI service's store, encrypted at rest. In development they come from `.env`, which is gitignored. Keys are never logged, printed or sent anywhere but their own provider (CLAUDE.md rule 4).
- **Games** have no network, no files, no Node and no access to other games or the AI service. They talk only to shell main through the game API.
- **Screening happens on the device first.** Speech becomes text on the device, and the safety filter runs before any request leaves it.
- **The launcher** has no direct network or file access either; everything goes through typed messages to shell main.
- **Updates** come only from signed A/B bundles; a system that doesn't bring the launcher up is rolled back (session 9, done: see [os-image.md](os-image.md)). The boot chain itself is not verified yet (Phase 1).

## Folder layout inside a package

Each package keeps its source in `src/`, with `index.ts` as its public entry point and tests next to the code as `*.test.ts`. Packages export TypeScript source directly (no build step) until Electron packaging is added. Repo-wide tests, like the architecture test, live in `tests/`.

## Deferred and open

- **Electron packaging for ARM64 Linux** under `cage`, and the boot path into it: done for the VMs in session 9 (`device/`, `os/`, see [os-image.md](os-image.md)); the dev board is Phase 1.
- **Verified boot** (signed boot chain, checked system partition): Phase 1, because the root of trust is the RK3588 hardware.
- **Speech to text** on the PC runs Whisper tiny.en locally in a hidden simulator page (done, session 6). The model downloads once (about 40 MB) and is then cached; the on-device model for the real hardware is Phase 1.
- **AI service in its own process:** the simulator runs `createAiService` inside Electron main for now. Moving it to a `utilityProcess` behind a MessagePort (keys still encrypted in the shell's store, passed per call) is open: session 9b, together with the separate adult and kid Linux users. The device app does the same as the simulator for now.
- **The on-device model on the NPU** and how offline mode picks between it and the home PC: Phase 1.
- **Waydroid** integration: Phase 1.
- **RetroArch on the device:** the runner, config and a joypad profile are done and tested with a stand-in executable; a real RetroArch with real cores, the device gamepad's evdev codes (`emulator/src/controls.ts`) and the network and file wall around the process need RetroArch in the Linux image (session 9b) and the dev board (Phase 1). The device app has no retro games yet. RetroArch's menu combo values are written for the 1.x releases and should be checked against the installed version.
- **TypeScript 7:** the repo uses TypeScript 6.0 because typescript-eslint doesn't support 7 yet. Move up once it does.
