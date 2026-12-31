# Forge software architecture

How the simulator, shell, game kit, adapter and AI service fit together and talk to each other. Written in Phase 0, session 1 (2026-12-10). The module boundaries described here are enforced by lint (`eslint.config.js`) and proven by `tests/architecture.test.ts`.

## In one paragraph

Forge is one **Electron** app. Its main process (the **shell**) owns the screen, the profiles and every game. The launcher UI is one renderer. Each game runs in its **own locked-down renderer** with no network and no file access, loading the **Babylon adapter**, the **game kit** and that game's **recipe**. The **AI service** runs in a separate Node process: it is the only thing that talks to AI providers, and it gets the keys (and a Claude sign-in for Claude Code's own program, session 23) with each request. Everything the shell needs from the hardware (buttons, mic, battery, Wi-Fi, storage) comes through the **platform** interface, which the **simulator** implements on a PC and `device/` implements on Linux. The same shell code runs in both places.

From session 11, games are also **game packages**: data plus small code modules on the **Forge game library** (`game-lib/`). In the game renderer the library and the game's code run in a **Web Worker** and send a **scene** each step; an adapter draws it (`adapters/pixi/` for 2D, `adapters/babylon/` for 3D). Recipes keep running as before. See "Game runtime 2" below and [plans/session-10.md](plans/session-10.md).

On the device, adult mode and kid mode are also **separate Linux users**. The app runs as the user of the current mode, and a small root helper (the **guard**) holds what a kid-mode app must never reach: the PIN, the settings and approved lists, and the AI keys (session 9b; [os-image.md](os-image.md) has the details).

## Processes on the device

```mermaid
flowchart TB
  subgraph Session["App session (on the device: Linux user forge-adult or forge-kid, no network)"]
    Main["Shell main process<br/>windows · mode rules · time limits<br/>game manager · message router"]
    Launcher["Launcher renderer<br/>home · make · play · my games · settings"]
    Game["Game renderer (one per running game)<br/>adapter + game kit + recipe<br/>sandbox, no network, no files"]
    Retro["RetroArch (native process)<br/>on the device: in bubblewrap, no network"]
  end
  Guard["Guard (root helper, device only)<br/>PIN · mode · settings · approved lists<br/>history · AI keys · Claude sign-in · starts the sessions"]
  AI["AI service (own process; own Linux user on the device)<br/>pipeline · safety filter · auto-test bot · providers"]
  Platform["Platform service<br/>simulator on PC · Linux on device"]
  Droid["Waydroid (container, Phase 1)"]
  Cloud["AI providers<br/>Claude · OpenAI · xAI · home PC (Ollama)"]

  Launcher <-- "typed IPC" --> Main
  Game <-- "narrow game API" --> Main
  Main <-- "its own socket" --> Guard
  Main <-- "its own socket (MessagePort on a PC)" --> AI
  AI <-- "keys, per request" --> Guard
  Main <-- "platform interface" --> Platform
  Main -- "launch / stop" --> Retro
  Main -- "launch / stop" --> Droid
  AI -- "HTTPS" --> Cloud
```

On a PC (the simulator and `pnpm device`) there is no guard process: the same guard code runs inside shell main on the mode's data files, and shell main passes the keys to the AI service with each call.

| Process | Code | Can do | Cannot do |
| --- | --- | --- | --- |
| Shell main | `shell/` (main) | Open windows, start and stop games, read and write the active profile's data, enforce mode rules, launch RetroArch and Waydroid | Talk to AI providers. On the device, in kid mode: read the adult's games, the settings, the PIN or the keys (its Linux user can't, and the guard won't hand them over) |
| Launcher renderer | `shell/` (UI) | Show the UI, send typed requests to main | Use Node, files or the network directly |
| Game renderer | `adapters/babylon/` + `game-kit/` + recipe; or (session 11) an adapter + `game-lib/` + a game package, the game's code in a worker | Draw the game; receive input; ask main to save or exit | Use the network, files, Node, other games, or the AI service. A package's code can't reach the page, the engine or the game API at all, only the library |
| AI service | `ai-service/` (`src/remote/` is the part that crosses the process boundary) | Call AI providers with the keys it is given for that request; run the safety filter; validate recipes with `game-kit` | Touch the screen, games, or any data file. On the device it is its own Linux user with nothing under `/data`. The mode of a request comes from where it arrived (the socket), never from the message |
| Guard (device only) | `shell/src/guard/` (the logic, shared with the PC) and `device/helper/guard.ts` (the root process) | Keep the PIN, the mode, settings, approved lists, history, kid time used and the encrypted keys; check the PIN and switch sessions; link approved ROMs into the kid's folder | Use the network; draw anything; run games or the AI. Root, but with only two capabilities |
| RetroArch | Built from `os/package/forge-retroarch`; started by `emulator/` | Run one game with that mode's saves | Use the network (none in the program, none in its sandbox); see any other file on `/data` |
| Auto-test bot | `game-kit/` (bot), headless in the AI service on the kit's fake world; the Babylon adapter offers a Havok driver for the same bot | Drive a game with fake input and report crashes, softlocks, unwinnable levels | Anything a game can't |
| Forge Home, the PC helper (session 19, runs on the owner's PC, not the handheld) | `pc-helper/` (an Electron app with a tray; `scripts/serve.ts` is a headless copy for dev runs) | Read the PC's specs and recommend a model, run Ollama with that one model, answer a handheld's discovery broadcast, pair with a code, and serve the paired handheld's chat requests over pinned TLS on the home network | Reach the handheld (the handheld always calls it; the device accepts nothing), serve a cloud model, see which child made a game (a request carries only the content levels and age band), keep a handheld's token (it stores only its hash) |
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
| `adapters/babylon/` | `@forge/adapter-babylon` | Game renderer | `@forge/game-kit` (recipes), `@forge/game-lib` (3D game packages, session 12: `src/scene3d/`), `@babylonjs/*` | Any other `@forge/*` |
| `ai-service/` | `@forge/ai-service` | Node, in its own process (an Electron `utilityProcess` on a PC, a systemd service on the device) | `@forge/game-kit`, `@forge/game-lib` (builds, checks and playtests game packages, session 14), `@forge/art-kit` (paints them, session 15), `@forge/home-link` (finds, pairs with and calls the home PC, session 19), `@forge/platform` types, provider SDKs, Node | `@forge/shell`, adapters, `@forge/emulator`, engines |
| `art-kit/` (session 15) | `@forge/art-kit` | ai-service's sandboxed painter child, dev scripts | Nothing from Forge; plain TypeScript only (no canvas, no randomness of its own) | Engines, Node built-ins, the DOM, any other `@forge/*`. Only `ai-service` imports it |
| `platform/` | `@forge/platform` | Everywhere (types and small helpers) | Nothing heavy | Engines, simulator |
| `shell/` | `@forge/shell` | Electron main and launcher renderer | `@forge/platform`, `@forge/game-kit`, `@forge/game-lib` (package check and save rule), `@forge/ai-service` (types and client), `@forge/emulator`, `@forge/home-link` (the pairing record's shape, session 19) | Engines, `@forge/simulator` |
| `simulator/` | `@forge/simulator` | Electron on a PC | `@forge/platform`, `@forge/shell` | Engines |
| `device/` | `@forge/device` | Electron on the handheld (and in the OS image's VMs); `helper/` holds the guard and AI service entry points, which run as plain Node | `@forge/platform`, `@forge/shell`, `@forge/game-kit`, `@forge/ai-service`, `@forge/emulator`, `@forge/adapter-babylon`, `@forge/adapter-pixi`, `@forge/game-lib` (game page only) | Engines directly, `@forge/simulator`, `@forge/benchmark`, provider SDKs |
| `emulator/` | `@forge/emulator` | Shell main | `@forge/platform` | Engines, simulator |
| `benchmark/` | `@forge/benchmark` | Node (PC only) | Anything it needs to drive the full loop | Engines directly |
| `game-lib/` (session 11) | `@forge/game-lib` | Game worker, bot, ai-service | Nothing from Forge; plain TypeScript only | Engines, Node built-ins, the DOM, any other `@forge/*` |
| `adapters/pixi/` (session 11) | `@forge/adapter-pixi` | Game renderer (page side) | `@forge/game-lib`, `pixi.js` | Any other `@forge/*` |
| `home-link/` (session 19) | `@forge/home-link` | ai-service (the handheld's side), pc-helper (the PC's side), the shell (the pairing's shape) | Nothing from Forge; Node's `crypto`, `dgram` and `tls` | Engines, any other `@forge/*`, provider SDKs |
| `pc-helper/` (session 19) | `@forge/pc-helper` | Electron on the owner's PC (Forge Home), and its headless dev copy | `@forge/home-link`, `@forge/platform`, `electron`, Node | Engines, provider SDKs, every other `@forge/*` until Forge Studio (session 24) widens it. Nothing imports it |
| `spikes/` | `@forge/spike-*` | Browser dev pages and tests only; never shipped | Nothing from Forge; an engine only in the spike's `render/` folder | Engines outside `render/`, any `@forge/*`. Nothing may import a spike |

Rules that apply everywhere:
- **Only `adapters/` imports a game engine** (CLAUDE.md rule 2): Babylon.js for 3D, PixiJS for 2D. A future `adapters/three/` follows the same rule. A game package's code can't reach an engine: it runs in a worker that sees only the library. The one other place is a spike's `render/` folder, which never ships.
- **Only tests import the simulator.** Production code depends on `@forge/platform`, so it can't tell a PC from the device.
- **What the simulator and the device app share lives in neither.** The Electron host logic both need (the shell door, the play registry, game paths, window options, the input map, speech results) is `@forge/shell/host` (`shell/src/host/`); file storage is `@forge/platform/node`; the game renderer page and the two preloads are in `device/` and the simulator loads them from there.
- **The root helper stays small.** `device/helper/guard.ts` and `device/src/guard-host.ts` may not import Electron, the AI service, the game kit or an adapter (lint), so the one program that runs as root is the guard logic, a file store and a socket, and nothing else. The built `guard.mjs` is about 40 KB.
- **`game-kit` is the bottom layer.** It must run inside a sandboxed game, in the bot and in ai-service, so it can't use Node, the DOM directly or any other module.

`android/` (Phase 1) will follow the same rules as `emulator/`. `os/` and `hardware/` are not TypeScript and are outside the workspace.

## Contracts between modules

Each contract is a TypeScript type owned by one package. Messages that cross a process boundary are plain JSON with a `type` field and a version, and are checked at runtime on arrival.

| Contract | Owner | Used by | Shape (filled in by the session shown) |
| --- | --- | --- | --- |
| **Game recipe** | `game-kit` | ai-service (writes), adapter (runs), bot (tests), shell (stores) | JSON + JSON Schema + validator (`validateRecipe`), built from the part registry: template, kit parts and settings, level layout, "when X, do Y" rules, asset references. Versioned (`formatVersion`) with migrations so old games still load. Format 2 (session 7b) adds variables, conditions, levels, menus, save data and small scripts in the kit's own sandboxed interpreter with a step budget. Done in sessions 2 and 7b: see [recipe-format.md](recipe-format.md) |
| **Kit runtime API** | `game-kit` | Adapters | Frame in, commands out: each frame the adapter passes input and the player's physics state to `session.step` and carries out the commands (player velocity, teleport, move, show and hide, camera, sound, message, HUD, outcome). Also physics objects (spawn, push, bodies and contacts back), named animations and level load/unload, for later recipe formats. Defined in session 2, widened and implemented on Babylon + Havok in session 3 (`game-kit/src/runtime/commands.ts`, `adapters/babylon/`, see [recipe-format.md](recipe-format.md)) |
| **Platform interface** | `platform` | shell, emulator, simulator, device services | Input events (D-pad, ABXY, Start/Select, L/R, talk button, touch), mic audio stream, battery %, charging, temperature, fan, Wi-Fi state, storage, the active profile and switching it. Session 5 defined storage (a key/value store per profile), the clock and the encryption secret (`platform/src/types.ts`, with an in-memory platform for tests); session 6 added the buttons (`DEVICE_BUTTONS`, `onInput`), the mic type (16 kHz mono float PCM), thermal status and `onStatusChange`; the simulator's fake battery, heat and Wi-Fi live in `simulator/src/device.ts` |
| **AI service API** | `ai-service` | shell, benchmark | `createAiService({ main, fallback, keys })` gives `plan(request, mode)` → title, template and a plain-words plan; `build(plan, mode)` → a checked recipe; `refine(recipe, request, mode)` → a checked new recipe (the model edits with JSON Patch). Each returns cost, the provider used, the filter decision and a short log. Errors are typed (`AiError.kind`): `blocked`, `provider-down`, `invalid-after-retries`, `over-budget`, `refused`. A missing or unknown mode is kid mode. Built in session 4: see [ai-providers.md](ai-providers.md). The shell calls it through its `createAi` or `ai` option. Across the process boundary it is `@forge/ai-service/remote` (session 9b): one JSON message per request, `serveAi` on the service side and `remoteAi` on the shell side giving the same `AiService` back; error kinds and costs cross as data, and error text is scrubbed of keys before it leaves the service |
| **Game API** (sandbox preload) | `shell` | Game renderer | In: input events, pause, resume, and the last save data with the recipe. Out: `ready`, `save(data)`, `exit(result)`, `error`. `save` takes at most 32 named numbers; main passes it to the shell, which keeps it only for the running play, in the store of the mode it is played in (kid and adult saves never mix), and treats damaged save data as a fresh start. Test-only hooks (step frame, read state) are present only in the bot's renderer. *Sessions 3, 5, 7 and 7b* |
| **Guard protocol** | `shell` (`src/guard/`) | shell main, the device's guard helper and AI service | Everything the shell used to do straight on the adult's and the system's data is one interface (`Guard`): mode, PIN, settings, approved lists, history, kid time, AI accounts. `createLocalGuard` runs it in-process (PC); `createGuardServer` and `createRemoteGuard` carry it over a socket (device). The server takes `(role, request)` and the role is which socket the request came in on: `adult`, `kid` or `ai`. Access is one complete table (`GUARD_ACCESS`), so a new request without a decision does not compile; an unknown role, an unknown request and a request the role may not make all get the same refusal. Keys are in no answer to `adult` or `kid`. The wire is one JSON object per line with a size cap; a malformed line ends the connection. *Session 9b* |
| **Game package** (`game/1`) | `game-lib` (session 11) | ai-service (writes), shell (stores), game renderer and bot (run) | A folder: `forge-game.json` manifest, `text.json`, `data/*.json`, `src/*.ts`, the joined `game.js`, `assets/`. Checked by a Zod schema with hard limits. See [plans/session-10.md](plans/session-10.md#4-game-package-format-game1) |
| **Scene protocol** | `game-lib` (session 11; first cut in `spikes/dog-race/src/scene.ts`) | Game worker (sends), adapters (draw) | One plain message per step: camera, sprites (a look from the manifest or the built-in library), shapes, tile layers, text by key with number or key arguments, effects, sounds. The page checks every message on arrival and drops anything else as a fault (safety layer 4) |
| **General games** (`family: "custom"`) | `game-lib/src/general/` (session 14b, library 1.5) | ai-service (writes), worker and bot (run) | `defineGame(spec)`: plain-data state, `start`, `update`, `draw`, `world`, `status`, `pilot`, `facts`. Everything the game returns is cleaned and everything it draws goes through the scene builder, then the page's own check. The bot's extra calls (snapshot, restore, hash) are in `GeneralUnderTest` |
| **Build previews** | `ai-service` (`make/jobs.ts`) | shell (`builds.ts`) | A poll carries the newest game-so-far once: the bundle, the levels in it, how many are planned, and what the look check said. The shell checks the package again (hashes, schemas, text, code), decides for itself whether a kid may play it, and stores it in the build's own mode. `make.playPartial` plays it like any game |
| **Bot test interface** | `game-lib` (session 11; first cut in `spikes/dog-race/src/game.ts`) | Bot (headless in the AI service), Playwright runs in dev builds | `levels`, `start(level, { seed, assist })`, `step(pad)`, `status` (outcome, time, progress), `pilot`, `facts`, `scene`. On a real page only through a test preload that shell main loads in unpackaged, non-release builds in adult mode |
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

Target: a recipe under 30 seconds from request to playable; a game package's first level in about five minutes (session 14b, measured in [benchmark.md](benchmark.md)).

## Kid mode enforcement points

Kid mode is the stricter default. Every point below needs tests before it is called done (CLAUDE.md rule 3).

| Where | What it enforces | Built in |
| --- | --- | --- |
| OS | Adult and kid mode are separate, unprivileged, locked-down Linux users with separate data folders and no network. The PIN, settings, approved lists, history and AI keys are behind the root guard, which answers the kid's socket with kid-mode answers only and switches to adult mode only for the right PIN. The kid's ROM folder holds only approved games, and RetroArch runs in a sandbox with no network and one game. So kid mode can't read adult games, keys or settings even if the app is broken into | Sessions 9 and 9b, done (`tests/os.test.ts`, `shell/src/guard/*.test.ts`, `device/src/*.test.ts`, and the VM boot and wall tests on both targets) |
| Simulator | The same separation, as separate data files per profile under `.forge/simulator/`; only the launcher can use the shell door; a game window opens only for a play the shell issued | Session 6, done (`shell/src/host/ipc.test.ts`, `plays.test.ts`) |
| Shell main | PIN to leave kid mode; daily time limits; kid library shows only kid-made or adult-approved games; settings, dev tools and AI accounts hidden; sharing off or approved devices only | Session 5, done: default-deny request table, PIN with lockout, per-day time limit, kid library, approved lists, strict fallbacks (tests in `shell/src/*.test.ts`) |
| AI service | Strict on-device filter on requests and output; kid-specific instructions on every request; provider moderation; the mode always comes from the shell, never from the request text | Session 4 |
| game-kit / bot | Text and art in a game are checked before it can be played (`collectPlayerText` gives the filter every player-visible string; a test fails if a new free-text field is missed). The bot runs on every recipe the AI makes, in both modes, and a game it finds broken is never handed over | Sessions 2 and 7, done |
| Imports (session 20) | Only an adult imports (`import.*` is adult only; the AI service refuses `home.files`, `home.piece` and `home.fileDone` on the kid socket). Whatever arrives is approved for no child, and a ROM's id is taken off every child's list before its file appears. Claims inside a file (who made it, approvals, stamps) are ignored. The card is the adult's Linux user's alone | Session 20 (`shell/src/import/*.test.ts`, `shell/src/guard/guard.test.ts`, `tests/os.test.ts`, and the VM wall test) |
| Emulator | Kid mode lists and launches only adult-approved ROMs; an unapproved or missing ROM is the same "not found"; the launch re-checks the approval; RetroArch's own menu is unreachable in kid mode (no key, no button combo, kiosk mode), so it can't load another file; saves are separate per mode; the kid time limit counts retro play | Session 8, done (`emulator/src/*.test.ts`, `shell/src/retro.test.ts`) |
| Android | Only adult-approved apps are listed and can be launched | Phase 1 |
| Activity history | The adult can see what was asked for and made in kid mode | Session 5, done |
| Game packages | Code runs in a worker inside an SES compartment and can call only the library; the page shows only screened text (by key) and listed images and sounds; kid mode screens `text.json`, assets and the code (no banned forms, string literals only text keys or short ids) before play; step budget with a watchdog; the page test hook only in unpackaged, non-release builds in adult mode. A package's pictures (PNG) and models (`.glb`) reach the engine only through the adapters, decoded from the bundle's own hash-checked bytes (a `blob:` URL at most, never a path or a URL the package names); fonts come only from the built-in set in `assets/library/fonts/`, since a font can draw any picture for any letter; a kid-made package carries picture or model files only with the art check's stamp (next row) | Session 11, with tests for each layer; pictures, models and fonts session 13d |
| Pictures in a kid's game | Every picture and model is checked by code and by a vision judge; the guard keeps the stamp and only the AI service's socket can give one. One stamp must cover all of a game's files, for the current version of the check. Anything else, or no judge, means no files | Session 15 (`ai-service/src/make/artcheck/*.test.ts`, `shell/src/guard/guard.test.ts`, `shell/src/packages.test.ts`, and the live red-team set) |
| A kid's drawings | Kept in kid mode's own store with nothing but the pixels. Sent to no provider until an adult turns it on (off by default; a kid can't change it), and then checked before use. A drawing that is stopped gives a kind message, never what it was taken for. An adult can let one in by hand | Session 15 (`shell/src/drawings.test.ts`, `ai-service/src/make/hero.test.ts`) |
| Games of their own | Code the AI writes whole (session 14b) runs under the same walls: the sandbox, the static check, text by key only, and the scene check; a fault ends in a stopped game, never in something unscreened on screen. Synthesised sounds and songs are numbers within limits, with no words in them | Session 14b (`game-lib/src/general/safety.test.ts`) |
| Playing a build early | In kid mode a preview is playable only with a look-check verdict that lists nothing unsuitable for the pictures it has now; none, a damaged one or an unknown mode means an adult decides. Time limits, the package check and per-mode stores apply as to any game | Session 14b (`shell/src/builds.test.ts`, `ai-service/src/make/custom.test.ts`, `remote/jobs.test.ts`) |

If any of these can't decide (missing data, a crash, an unknown mode), it falls back to the kid-mode behaviour.

## How a game gets its pictures and models (session 15)

- **Drawing and medium are separate.** A subject is drawn as code or as vector shapes; the *medium* (gouache, ink, oil, pixel, realistic and others, twelve in all, `art-kit/`) decides how it is put on paper. The design's style picks the medium, its colours and its paper (`ai-service/src/art/style.ts`), so one game looks like one hand made it.
- **Two passes.** Code repaints everything in the game in its medium at once, with no AI. Beside the levels, up to 4 artists at a time (opus) draw what carries the game, the hero first: a 2D subject as drawing code, a 3D one as sculpting code that becomes a `.glb`. Each artist sees its own picture and draws again. The finish waits a limited time for them; what is late or fails keeps the repainted version. Art never fails a build.
- **The bot plays the bare game.** The draft never holds a picture, so a checkpoint is small, and pictures can't change how a game plays.
- **AI-written drawing code runs only in the painter child** (`ai-service/src/art/child.ts`): SES, no network or files, limits on time and memory. Its output is checked as a package's files are.
- **The kid art check** (`ai-service/src/make/artcheck/`): every picture and model of a kid's game is looked at by code (faint marks, stray parts) and by a vision judge, a model from several sides. What passes is stamped. The stamp goes from the AI service straight to the guard, and kid mode plays a game with files only if one stamp covers all of them, or an adult let a file in by hand. No judge, no pictures: the game stays as vectors.
- **Draw your own hero.** A drawing is 512 x 512 numbered pixels (`game-lib/src/looks/drawing.ts`), kept per mode by the shell with no name or metadata. The service cleans it, cuts it into a moving puppet (2D) or a paper figure (3D), or has an artist draw it again to match. A kid's drawing is sent to the AI provider only once an adult has turned that on; the AI service takes that setting from the guard, never from the request. Until then an adult can let a drawing in by hand, and it is used just as drawn.
- **Outside picture services**: the interface and a fake only (`ai-service/src/art/provider.ts`), never in kid mode. What comes in is read to pixels and written again by us.

## Game runtime 2 (sessions 10 to 13)

Planned in session 10 ([plans/session-10.md](plans/session-10.md)); the dog-race spike (`spikes/dog-race/`) proves the shape.

```mermaid
flowchart LR
  subgraph Renderer["Game renderer (sandboxed, as today)"]
    subgraph Worker["Web Worker, SES compartment"]
      Lib["Forge game library<br/>(game-lib)"]
      Code["Game code + data<br/>(game.js, data/*.json)"]
    end
    Page["Page: scene check<br/>adapter (Pixi 2D / Babylon 3D)"]
  end
  Main["Shell main"]
  Page -- "pad, each frame" --> Worker
  Worker -- "scene, each step" --> Page
  Page <-- "game API (ready, save, exit)" --> Main
```

- The worker steps at a fixed 60 Hz and is deterministic for a seed, so the bot runs the same `game.js` headless in Node.
- The page checks every scene: text only by key from the screened `text.json`, looks and sounds only from the manifest or the built-in library. Anything else is dropped and counted.
- The worker has no DOM, no game API, no network, storage, clock or `Math.random`; the library gives a seeded random and the game clock.
- A worker that misses its step budget 30 frames in a row is stopped, and the shell shows "this game stopped".

### Game packages in the shell and at the door (session 11)

- `game.play` answers `kind: "recipe"` with `recipe`, or `kind: "package"` with the checked `package` bundle. The play registry (`shell/src/host/plays.ts`) keeps whichever it is; the game door serves `forge-game://game/package.json` only for a package play and `/recipe.json` only for a recipe play (the other is 404).
- The shell library stores a version as a recipe or `{ kind: "package", bundle }`. Both are checked when saved and when loaded (`checkPackage`); one that fails is left out of every list. `madeIn` is the store's, never the bundle's. Nothing a kid-mode request can do stores a package.
- **Built-in games** (`games/<id>/`) are built into the app (`device/dist/app/games/` when packaged, built from source at start-up in the simulator) and passed to the shell as `builtinGames`. They are adult games with the id `builtin-<id>`, read-only (no refine, undo or delete), and reach kid mode only through the `games` approval list.
- **Package saves** (`saves/<gameId>` in the store of the mode played in) follow `cleanPackageSave` (at most 4 KB; numbers, booleans and short ids; three levels); anything else is a fresh start. Recipe saves keep the 32-number rule.
- **CSP, package plays only:** the game page and everything but the worker script carry `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'` (no eval); the worker script (`/assets/worker-<hash>.js`, `/device/game/worker.ts` in dev) carries `script-src 'self' 'unsafe-eval'; connect-src 'none'`, because SES evaluates the game's code in a compartment. Recipe plays are unchanged.
- **Test hook:** `testHookAllowed({ packaged, release, mode })` (`shell/src/host/test-hook.ts`) is true only for an unpackaged, non-release build in adult mode. Shell main picks `game-test-preload` only then; the page opens the bot interface only if `window.forgeGameTest` exists. `pnpm device:build --release` leaves the preload file out, and `os/scripts/build.sh --variant release` removes it again.
- The game page: `device/game/main.ts` fetches `/package.json`; a package runs through the adapter its manifest's `dimension` names: `@forge/adapter-pixi` for `2d` (`runPackagePage`; platformer side views, adventure top views (session 13) and shooter aerial views (session 13b)) and `@forge/adapter-babylon` for `3d` (`runPackagePage3d`, session 12), each with the worker, page host, renderer and pad; a recipe runs through the Babylon adapter as before. The adapter is loaded on demand, so a 2D game never loads Babylon and a 3D one never loads PixiJS.

## Simulator vs device

| Part | PC simulator (Phase 0) | Device |
| --- | --- | --- |
| App | Electron window showing a 1280×720 device frame with on-screen buttons | The same app full screen under `cage`, started at boot |
| Shell, game kit, adapter, AI service | The real code | The same code |
| Buttons and touch | Keyboard, mouse, or any USB or Xbox controller, mapped to the device buttons | Real buttons through Linux input, touchscreen |
| Talk button and mic | A key or controller button, and the PC mic | Real button and MEMS mics |
| Battery, heat, fan, Wi-Fi | Fake values with sliders, to test low-battery, hot and offline screens | Real sensors (power supply, thermal and network services) |
| Profiles | Separate data files, one guard inside the app | Separate Linux users, one app session each; the guard is a root helper and switches between them |
| GPU | The PC's GPU | Mali-G610 (real speed is tested only on the dev board) |
| AI service | Its own process (Electron `utilityProcess`), started by the app | Its own Linux user and systemd service, the only Forge program with a network |
| AI providers | The same providers; keys from `.env` in development | Keys stored encrypted in the guard's root-only folder |

## Getting games and ROMs onto the device (session 20)

The shell's `import/` does all of it, in the adult app: `sniff.ts` knows a file by its content, `zip.ts` unpacks safely (an entry's path never becomes a destination), `importer.ts` scans, copies and places. A host passes it `importHost({ romsDir, card })`; `Platform.card()` is the inserted card's folder. The launcher asks with `import.sources`, `import.scan`, `import.start`, `import.status` and `import.cancel`, all adult only.

Everything is written to `<roms>/.staging` first, checked, and only then renamed into place. An import never overwrites a file. A game bundle goes through the same `checkPackage` as any package and is stored as an adult game, marked `imported`.

From the home PC the handheld still only calls. The adult app has the files and no network; the AI service has the network and no files, so it is only a pipe: `home.files` (the list), `home.piece` (at most 1 MiB, one at a time in memory) and `home.fileDone`, adult socket only, over the pinned channel of `home-link/` (`/v1/files`). The shell writes the file, resumes a half one and throws away one whose SHA-256 isn't the offered one. Forge Home offers only regular files the owner added on its Send page, checked again each time they are listed or read, and the handheld names a file by id, never by path.

## Updating (session 21)

The one path from the network to a root install, so it adds no listener, bus name, setuid program or new right. The shell's `updates/` does the adult's side: it looks only when asked, reads a bundle a piece at a time from a source (the microSD card or Forge Home; `UpdateSource` is the interface an update server would implement), and writes it into the adult's own folder. It asks the guard three things, `update.status`, `update.install` and `update.restart`, which are the adult socket's alone and take no field. The guard starts fixed root units that verify and install (`device/src/update-install.ts`) and restart. Nothing of it runs while a game or retro game does, a low battery holds it back, and kid mode has none of it. See [plans/session-21.md](plans/session-21.md) and [os-image.md](os-image.md).

## Recovery (session 22)

Recovery is the factory system started with its own systemd target, so nothing of the normal system runs: no guard, AI service, app session or network. `main.mjs` (`device/electron/entry.ts`) starts the recovery screen (`recovery-main.ts`, the page in `device/recovery/`) instead of the launcher when `FORGE_RECOVERY_SOCKET` is set; the screen is its own user and only asks. The root helper (`device/helper/recovery.ts` on `device/src/recovery/`: `core.ts` decides, `system.ts` binds RAUC, the bootloader's environment, the data partition and the card) answers on that user's one socket, checks the PIN and the recovery code with the guard's own records (`@forge/shell/guard`), and never changes the mode, the settings, the children or the approved lists. A factory reset from the launcher is `reset.factory` (adult socket only): the guard checks the PIN and starts a fixed unit that leaves the request for recovery. See [os-image.md](os-image.md#recovery-and-factory-reset-session-22).

## Security

- **Keys** are stored encrypted at rest: in the shell's store on a PC, in the guard's root-only folder on the device. They are handed to the AI service with each request and to nothing else: never to the launcher, a game or a kid session. In development they come from `.env`, which is gitignored. Keys are never logged, printed or sent anywhere but their own provider (CLAUDE.md rule 4).
- **On the device, who is asking is decided by the operating system.** Each caller of the guard and the AI service has its own socket file that only its Linux user can open. The mode is never read from a message.
- **Games** have no network, no files, no Node and no access to other games or the AI service. They talk only to shell main through the game API.
- **The app itself has no network on the device.** Only the AI service does. RetroArch has none either: it is built without networking code and runs in a sandbox with an empty network namespace.
- **Screening happens on the device first.** Speech becomes text on the device, and the safety filter runs before any request leaves it.
- **The launcher** has no direct network or file access either; everything goes through typed messages to shell main.
- **Recovery and reset** need the adult PIN or the recovery code (a hash in the guard, its own lock), except for a data partition nothing can read; the wipe reads back as zeros (session 22).
- **Updates** come only from signed A/B bundles; a system that doesn't bring the launcher up is rolled back (session 9, done: see [os-image.md](os-image.md)). The boot chain itself is not verified yet (Phase 1).

## Folder layout inside a package

Each package keeps its source in `src/`, with `index.ts` as its public entry point and tests next to the code as `*.test.ts`. Packages export TypeScript source directly (no build step) until Electron packaging is added. Repo-wide tests, like the architecture test, live in `tests/`.

## Deferred and open

- **Electron packaging for ARM64 Linux** under `cage`, and the boot path into it: done for the VMs in session 9 (`device/`, `os/`, see [os-image.md](os-image.md)); the dev board is Phase 1.
- **Verified boot** (signed boot chain, checked system partition): Phase 1, because the root of trust is the RK3588 hardware.
- **Speech to text** on the PC runs Whisper tiny.en locally in a hidden simulator page (done, session 6). The model downloads once (about 40 MB) and is then cached; the on-device model for the real hardware is Phase 1.
- **AI service in its own process:** done in session 9b, on the PC (Electron `utilityProcess`) and on the device (its own user and service). The canned AI (`FORGE_FAKE_AI=1`) still runs in-process.
- **The kid time limit on the device** is counted by the app; the guard only keeps the minutes used. The OS wall covers data, keys and the network, not the clock.
- **The key-encryption secret** is a root-only file until the hardware's secure storage (Phase 1).
- **The on-device model on the NPU** and how offline mode picks between it and the home PC: Phase 1.
- **Waydroid** integration: Phase 1.
- **RetroArch on the device:** in the OS image since session 9b, built without networking, with seven cores, always inside bubblewrap, and proved in both VMs with a test game. Still open for the dev board (Phase 1): the device gamepad's evdev codes (`emulator/src/controls.ts`), sound, and the cores that need the real GPU (N64, Dreamcast, PSP). RetroArch's menu combo values are written for the 1.x releases and should be checked against the installed version.
- **TypeScript 7:** the repo uses TypeScript 6.0 because typescript-eslint doesn't support 7 yet. Move up once it does.
