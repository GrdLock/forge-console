# Session 10 plan: game runtime 2 and the Forge game library

Written 2026-12-11. Plan-mode session of [game-quality-plan.md](../game-quality-plan.md). It decides how games become code plus data on a Forge game library, which 2D engine draws them, how such games stay safe in kid mode and how the bot plays them. It ends with a small 2D dog-race spike. The library itself is built in sessions 11 to 13.

## Context

- Phase 0 games are recipes: JSON that picks kit parts, lays out a level and adds rules (`game-kit/`), drawn by the Babylon adapter. The dog race came out as a car on a bare square track, with no rivals and no challenge, because nothing in the kit could make rivals or a real track.
- Dead Hours (`D:\Games\NewHorrorGame`, read, not changed) shows the target shape. About 5,700 lines of JavaScript, and most of it is general systems: a grid with sight and A*, a night director, animatronic brains, puzzles, power, saves, input, menus, procedural art and sound. The game itself is mostly data: `game/content.js` (six nights of tasks, wake rules, siege timelines), `game/story.js` (all text), `world/mapdata.js` (the map), `core/config.js` (every tuning number). Adding a night is data. It has three test layers: a static validator (everything reachable, every route exists), behaviour tests in the real loop, and a bot that plays all six nights through the real interaction code, with a per-task solution table (`SOL`).
- What Dead Hours does that Forge can't copy: its systems call Babylon directly, and its bot needs headless Chromium. Forge needs games the AI writes, that a kid can play safely, and that the bot can test cheaply on every build, on the device, without a browser.

## Decisions

### 1. Simulation and drawing are split: the game runs in a worker, an adapter draws it

A game is two halves that never share code:

- **The simulation:** the Forge game library plus the game's own code modules and data. Plain TypeScript with no engine, no DOM and no network. It runs at a fixed 60 Hz step, deterministic for a given seed and input. Each step takes input in and gives a **scene** out: what to draw (sprites, shapes, tile layers, text by key, camera, effects) and what to play (sounds, music). In the game renderer it runs in a **Web Worker**; in the bot and tests it runs in plain Node.
- **The adapter:** draws a scene. `adapters/pixi/` for 2D, `adapters/babylon/` for 3D (it gains a scene renderer beside the recipe runtime). The adapter owns everything visual-only: interpolation, particles, screen shake, filters, fonts.

This is the existing kit contract ("frame in, commands out") grown up, and it is what lets the rest of the plan work:

- **The bot plays the real game headless**, in Node, at hundreds of frames a second, in the AI service on every build. No browser, as today's `autoTest`.
- **Kid-mode safety is enforced at one narrow boundary** (the scene message), not by trusting the code (decision 5).
- **One library serves 2D and 3D.** The same entities, AI, racing lines, quests and saves feed either adapter; 3D scenes add meshes, models and lights. 2D and 3D are equal by construction.
- **Rule 2 holds without change in spirit**: only `adapters/` touches an engine, and game code can't even reach one.

Cost: the scene protocol is a small renderer abstraction we must design and keep, and drawing lags the simulation by up to one frame (16 ms). Both are acceptable; the spike measures the lag.

Rejected: game code calling the engine directly through library wrappers (Dead Hours' shape). Richer at first, but the bot then needs a browser, kid-mode text can't be checked, and every game is tied to one engine.

### 2. 2D engine: PixiJS 8

With the split, the 2D engine only draws, so the question is the best 2D renderer, not the best framework.

| | PixiJS 8.23 | Phaser 4.3 | Babylon.js 9 (2D) |
| --- | --- | --- | --- |
| What it is | 2D renderer: sprites, batching, text, filters, particles, masks | Full framework: renderer, loop, scenes, physics, input, tweens, loader | 3D engine with sprite managers, GUI and an orthographic camera |
| Size (minimal bundle, measured with esbuild, minified, gzipped) | 580 KB, **170 KB gz** | 1.58 MB, 429 KB gz | Already in the app (adapter), but 2D adds little of its own |
| Fit with decision 1 | Exactly the half we need | Most of it (loop, physics, scenes, input) would be unused or fight the library, which must own logic to run headless | Weak 2D: no tilemap, text through GUI textures, no 2D batching tuned for thousands of sprites |
| Mali-G610 (RK3588) | WebGL 2 with batching; WebGPU later. Built for phones; a 720p 2D game is light | Same WebGL path, more overhead | Fine for 3D; a poor 2D path |
| Electron sandbox | Pure browser code; runs in the sandboxed renderer. Uses `new Function` for shader uniforms; `pixi.js/unsafe-eval` removes that, so the game page can forbid eval | Pure browser code; one `new Function` | Already runs there |
| Licence | MIT | MIT | Apache-2.0 |
| Extras we'll want | `@pixi/tilemap`, bitmap text, `ParticleContainer`, filters | Has everything, in its own way | — |

Excalibur (BSD-2) and KAPLAY (MIT) were looked at too: both are frameworks with their own loops, like Phaser, and smaller communities.

**PixiJS 8**, behind `adapters/pixi/`. Babylon stays the 3D engine. Fallback if Pixi disappoints on the dev board: Phaser as a renderer only, behind the same scene protocol, so games don't change.

### 3. Racing (session 12) is 3D, on the library

- Racing logic is on the ground plane (track spline, racing lines, rivals, laps, positions, items), so it's the same code in 2D and 3D. The 2D spike builds and proves that logic first.
- Kids asking for a race expect a chase camera, not a top-down view. The failed dog race was a 3D kart game.
- It makes session 12 the first 3D game on the library, so the Babylon scene renderer and "2D and 3D are equal" are proved by the third session, not left for later. The platformer (11) and adventure (13) are 2D.
- Fallback: if the Babylon scene renderer slips, session 12 ships the same game top-down on Pixi first (the logic doesn't change) and the 3D view follows.

Agreed at review (2026-12-11): 3D, with the top-down Pixi fallback above.

### 4. Game package format (`game/1`)

A game is a folder, stored by the shell per mode as recipes are today. Every file is checked before play.

```
<game-id>/
  forge-game.json     the manifest
  text.json           every string a player can see, by key
  data/*.json         content: levels, tracks, waves, quests, dialogue, tuning
  src/*.ts            the game's code modules (kept for refining)
  game.js             the code, types stripped and joined into one module (what runs)
  assets/             the game's own sprites, sheets, tiles, sounds (session 15)
```

**Manifest** (`forge-game.json`), checked by a Zod schema in the library, like the recipe schema:

| Field | What it is |
| --- | --- |
| `format` | `"game/1"` |
| `id`, `title`, `description` | Title 40 characters, description 200, both also in `text.json` for screening |
| `dimension` | `"2d"` or `"3d"`: which adapter draws it |
| `family` | `platformer`, `racing`, `adventure`… (the starting skeleton; the library has one per family) |
| `library` | Library version it was written for (`"1.x"`); the shell refuses a newer major than it has |
| `entry` | The module that exports the game (`src/main.ts`) |
| `modules` | Each code module with its sha256; `game.js` has one too |
| `data` | Each data file and the library schema that checks it (`racing.track`, `platformer.level`, `dialogue.tree`…) |
| `assets` | Each asset: kind, file or `lib:<name>`, size, sha256 |
| `save` | What the game keeps between plays (decision 5) |
| `content` | The content levels the game declares (scariness, violence…), for kid-mode settings in session 18 |
| `madeIn` | `adult` or `kid`, set by the shell, never by the AI |

Limits (rejected, not clamped, so the AI learns them): code 200 KB, one data file 256 KB, text 64 KB and 2,000 keys, assets 20 MB, the whole package 32 MB.

**Code modules** are TypeScript, written against the library's typed API, and may import only the library (`forge:lib`, `forge:lib/racing`…) and each other. The AI service type-checks them against the library's declarations (good error messages back to the model), strips the types and joins them into `game.js`. The game renderer and the bot load only `game.js`.

**A game's code** exports one value built by the library:

```ts
import { defineGame } from "forge:lib";
import { raceLevel } from "forge:lib/racing";
export default defineGame({
  levels: data.tracks.map((t) => raceLevel(t, { rivals: data.rivals, pickups: "bone" })),
  // optional: hooks the library calls (onPickup, onLap, onFinish…), custom entity brains
});
```

Most games are mostly data plus a few hooks, as Dead Hours is.

**Recipe v2 games keep working.** A recipe stays one JSON file, the shell tells the two apart by shape, and recipes keep running on `game-kit/` and the Babylon recipe runtime, unchanged; the golden traces still guard them. The AI stops making new recipe games once AI service 2 lands (session 14); refining an old recipe game keeps using the recipe tools. No converter is planned: nothing about recipes is broken, they are just shallow.

### 5. Safety model: how code games stay safe in kid mode

Code games are allowed in kid mode (that is the point), with the same strict filters. Safety comes in layers, and the line that must hold is layer 4.

1. **The sandboxed renderer, unchanged.** Own process, `sandbox: true`, context isolation, no Node, an in-memory session (`forge-game-<playId>`) whose network requests are all cancelled, content only from `forge-game://` for that one game, and on the device the mode's own Linux user with no network. A crash or hang kills only that renderer.
2. **The game code runs in a worker, not the page.** The worker has no DOM, no `forgeGame` API, no canvas of the page. Before the game loads, the worker's start-up code removes what a game has no use for (`fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`, `indexedDB`, `caches`, `Worker`, `OffscreenCanvas`, `Date`, `Math.random`), and then runs `game.js` inside a **Hardened JavaScript (SES) compartment** (`ses`, Apache-2.0, pinned to an exact version: 2.4.1 when this was written) whose only globals are the library and a few safe built-ins. The library gives the game a seeded random and the game clock, so play is deterministic.
3. **What code may call is the library, and only the library.** The library's API is the whole capability list: spawn and move entities, read input, play sounds by name, show text by key, change level, save, end the game. No way to make raw strings visible, open anything, or reach another game.
4. **One narrow boundary: the scene message.** The page (the adapter's host) accepts from the worker only scene messages, checked on arrival like every cross-process message in Forge. Text in a scene is a key from `text.json` plus numbers (`{ text: "hud.lap", n: [2, 3] }` shows "Lap 2 of 3"); a raw string is dropped and counted as a fault. Images and sounds are only those listed in the manifest (already screened) or the built-in library. So even code that escaped layers 2 and 3 could not show the kid a word or a picture that wasn't screened.
5. **Every visible thing is screened before play.** In kid mode the AI service runs the strict filter on all of `text.json` (as `collectPlayerText` does for recipes), the art check on every generated asset (session 15), and the static code check: imports only from the library and the game's own modules; no `eval`, `Function`, `globalThis`, `constructor`, `__proto__`, `import()` or tagged templates; **every string literal in code must be a text key or a short id** (`/^[a-z0-9._-]{1,40}$/`). Text can't hide in code, so the filter sees all of it.
6. **Budgets.** A step may use at most 8 ms of the 16 ms frame (the library measures; the host kills a worker that misses 30 frames in a row and shows "this game stopped"). Entity, sprite and sound counts are capped by the library. Save data is at most 4 KB of numbers, booleans and short ids (up from recipe saves' 32 named numbers, which stay as they are for recipes), kept per game and per mode, as today; damaged saves are a fresh start.
7. **The bot and the vision check before the kid sees it** (decision 6; vision in session 14).

Unchanged shell rules: kid mode plays only kid-made or approved games, kids refine only their own, the time limit counts play, the mode never comes from a request, and anything that can't decide falls back to kid behaviour. Session 18 adds per-child content levels; the manifest's `content` field is where a game declares its levels.

What this rules out for good: a game that talks to the network, reads files, shows unscreened text or images, or changes another game. What it doesn't rule out: a game that is unpleasant within screened content (the vision check and content settings are for that), or one that is slow (budgets, then "this game stopped").

### 6. Bot test interface

Every game exposes the same small interface, most of it given by the library, so the bot (`game-lib/src/bot/`, engine-neutral like today's) can play any game:

```ts
interface GameUnderTest {
  levels(): string[];                       // ids, in play order
  start(level: string, options: { seed: number; assist?: { invulnerable?: boolean } }): void;
  step(input: PadState): void;              // one fixed 1/60 s tick, nothing drawn
  status(): { outcome: "playing" | "won" | "lost"; level: string; time: number; progress: number };
  pilot(): PadState;                        // the game's own autopilot for this moment
  facts(): Record<string, number | string | boolean>;   // what the game has, for request checks
  scene(): Scene;                           // what would be drawn (screenshots, checks)
}
```

- **`progress`** is 0 to 1 within a level (laps done, distance to the goal, quest steps), from the family's systems. The bot calls it a softlock when progress doesn't rise for a set time while the pilot plays.
- **`pilot`** comes from the library per family: the racing pilot drives the racing line (the same code as the rivals), the platformer pilot follows a reach map over the tilemap (today's bot idea, moved), the adventure pilot walks A* paths to the next quest step and solves puzzles from a solution table (Dead Hours' `SOL`). A game with custom mechanics adds hints in code.
- **`facts`** are counts and flags that answer "is what the kid asked for there?": `rivals: 3`, `vehicles.car: 1`, `pickups.bone: 24`, `laps: 3`. The AI service compares them with the plan, for free, before any vision check.
- **What the bot checks:** no exception; a safe start; every level can be won by the pilot within its time; no softlock; the step budget; every text key, data file and asset the game uses exists; and, when `assist.invulnerable` is off, that the level can also be lost (it is a game, not a walk).
- Headless, the bot runs `game.js` in Node in the same SES compartment.
- **The test hook on a real page.** A dev build in adult mode can expose the same interface on the game page, so a Playwright run can play the real renderer, as Dead Hours' `playtest.mjs` does. It is never a URL flag a game or page can set: shell main decides when it opens the game window, and only when all three hold: the app is not packaged (`app.isPackaged` is false), the build is not a release build, and the mode (which the shell knows, never a request) is adult. Main then loads a separate test preload; without it the page has no hook to expose, whatever its URL says. Kid mode, packaged apps and release images never get it. Session 11 adds a test that proves each of the three conditions shuts it off.

### 7. New modules and rule 2

| Module | Package | What | May import |
| --- | --- | --- | --- |
| `game-lib/` | `@forge/game-lib` | The Forge game library: core, family systems, the scene protocol, package schema, static code check, bot | Nothing from Forge; no engine, no Node built-ins, no DOM (like `game-kit`) |
| `adapters/pixi/` | `@forge/adapter-pixi` | Draws 2D scenes; the worker host page code | `@forge/game-lib`, `pixi.js` |
| `adapters/babylon/` | (exists) | Adds a 3D scene renderer beside the recipe runtime (session 12) | Adds `@forge/game-lib` |
| `spikes/` | `@forge/spike-*` | Throwaway experiments, never shipped or imported | Engine-neutral, except a `render/` folder per spike in its own lint area |

`game-kit/` stays as it is, for recipes. Lint gets a `game-lib` area (the `game-kit` rules), Pixi joins the engine list, the adapters' allow-list grows by `@forge/game-lib`, and the architecture test proves each rule fires.

**Rule 2 new wording:** "Games are engine-neutral. The AI writes game packages (data plus code modules on the Forge game library, `game-lib/`) and, for older games, recipes (`game-kit/`). Engine calls (PixiJS for 2D, Babylon.js for 3D) live only in `adapters/`, and game code can't reach an engine: it runs in a worker that sees only the library. Nothing else imports an engine directly." (Spikes' `render/` folders are the only other place, and they never ship; the lint config says so.)

## The library's systems, in the order the reference games need them

From the Direction section of the game-quality plan, plus the core every game needs. Each system is data-driven: a Zod schema for its data, sane defaults, and docs and an example for the AI.

**Session 11: core and the 2D platformer**

1. Core: fixed-step loop, seeded random, timers and tweens, events, game state and flags
2. Input: the device pad (D-pad, ABXY, L/R, Start), buffering, positions not letters
3. Scene protocol and the Pixi adapter: sprites and sprite sheets, shapes, tile layers, text by key, camera, effects, sounds, music; the worker host
4. Text table: keys, number fields, plurals
5. Entities: components, spawning, pools, tags, priorities
6. 2D collision: boxes, circles, tile collision, one-way platforms, slopes, triggers
7. Tilemaps: layers and tile properties from data
8. Platformer movement (the kit's tuned feel, moved over: coyote time, jump buffer, jump cut)
9. Cameras: follow with dead zone, bounds, look-ahead, shake
10. Sprite animation states (idle, run, jump, fall, hurt)
11. Particles and game feel: hit stop, squash, flashes, dust, confetti
12. Entities and AI opponents, first kinds: patrol, chase, jumper, shooter, boss phases
13. Pickups, hazards, checkpoints
14. Levels and a world map
15. Menus and HUD: title, pause, level select, results, options
16. Audio: sound events, music per level (CC0 library first)
17. Saves: progress, best times, settings
18. Currencies (coins) and unlocks (levels, characters, skins)
19. Difficulty: assist options (more health, slower enemies, skip a level)
20. Endings: finale, boss, credits
21. Bot: the interface above, the platformer pilot, static package checks

**Session 12: racing (3D), reusing everything above**

22. Tracks: a closed spline with width, surfaces, walls, scenery from data
23. Racing lines and rival AI: lines per track, skill and personality per rival, rubber banding, overtaking
24. Vehicles and runners: car, kart and creature (a dog) movement on the plane, drift, bumps
25. Laps, checkpoints, positions, countdown, finish and results
26. Boosts and items along the track
27. Championship: a series of races with points
28. Upgrades and a shop (currencies from 18)
29. Babylon scene renderer: meshes and models, chase camera, lights, the 3D side of the protocol
30. Racing pilot

**Session 13: top-down adventure**

31. Pathing: grid A* and sight lines (Dead Hours' `grid.js`, generalised)
32. Top-down movement and combat
33. Dialogue: trees by text key, choices, conditions
34. Inventory and items
35. Quests: steps, flags, rewards
36. Puzzles: switches, keys and doors, codes, push blocks, with solution tables for the bot
37. Rooms, doors and a map
38. Adventure pilot

**Later (horror first, from Dead Hours):** a director with schedules and timelines, stealth and hearing, lights and power, NPC schedules; then shooter and puzzle families.

## Sessions 11 to 13 in outline

- **11: 2D runtime, library core, platformer.** Build `game-lib/` (systems 1 to 21), `adapters/pixi/`, the worker host and SES, the game renderer page choosing recipe or package, the shell storing packages, `pnpm play` listing packages, and a hand-built original 2D platformer (8 to 12 levels, a world map, a boss, unlocks), mostly data. Done when the game-quality plan's reference-game rules hold (bot finishes every level; 60 fps at 1280×720; playtested).
  - **Kid-mode tests come with the safety layers (CLAUDE.md rule 3)**, at least: a raw string in a scene is dropped and counted as a fault; an asset or sound not in the manifest or the built-in library is refused; the static code check refuses each banned form (`eval`, `Function`, `globalThis`, `constructor`, `__proto__`, `import()`, tagged templates, an import from outside the library and the game) and a string literal that is not a text key or short id; a worker that misses its step budget is stopped and the game ends with "this game stopped"; a damaged save is a fresh start; the test hook is absent in kid mode, in a packaged app and in a release build.
- **12: racing in 3D.** Systems 22 to 30 and the Babylon scene renderer; an original racing game with 6 to 8 themed tracks, rivals with personalities, a championship and upgrades. The spike's track, rival and lap code is the starting point.
- **13: top-down adventure in 2D.** Systems 31 to 38; an original adventure with a few areas, dialogue, an inventory, quests and puzzles.

Each one plans first (Opus), then builds (Sonnet), and none of them touches the AI service; session 14 teaches the AI to write packages, using these three games as its examples.

## The spike (this session, after approval)

A dog race in 2D on PixiJS, runnable in the browser. It proves the split (decision 1), the engine (decision 2), the racing logic (decision 3) and the bot interface (decision 6) on a real request, and nothing more: no package loader, no shell, no AI, no real art. Its worker calls SES `lockdown()` before loading the simulation, to show the simulation runs on hardened built-ins; compartments wait for session 11.

- **Where:** `spikes/dog-race/`, its own workspace package. `src/` is the simulation (engine-neutral, no DOM: lint as `game-kit`); `render/` draws it with Pixi (its own lint area); `dev/` is a Vite page that runs the simulation in a worker and the renderer on the page.
- **What's in it:** a closed track built from a spline (curves, a hairpin, a long straight), drawn as road with kerbs and grass; the player's dog; three rival dogs that follow a racing line with different skill; a car that is quick on straights and slow in corners; bones along the track (each one a short speed burst and a count); a 3-2-1 countdown, 3 laps, live positions, and a results screen with places. Text comes from a small text table by key. Shapes only, no art.
- **Controls:** arrows or WASD steer and run, Space for a bone burst if saved; a gamepad works too.
- **Tests:** Vitest runs the simulation headless through the bot interface: the pilot finishes the race; every rival and the car finish; laps and positions are right; bones are collected and respawn; same seed, same result. The spike also reports how long a step takes.
- **Run:** `pnpm spike:dog-race`, then open http://localhost:5175 (a `.claude/launch.json` entry too).

Then the docs: `architecture.md`, `decisions.md`, `design.md`, the game-quality plan's later rows if these decisions change them, and `CLAUDE.md` (decisions, repo map, rule 2's wording).

### What the spike showed

- Built in `spikes/dog-race/` as planned; `pnpm spike:dog-race`, then http://localhost:5175. The debug line at the bottom right shows frame rate, step time, the input-to-scene delay, scene faults and whether SES is on.
- **Step time:** about 0.015 ms a step on the PC, max under 1 ms, over a whole race of about 9,400 steps (5 racers, about 28 bones). The simulation is nowhere near the 8 ms budget.
- **The bot:** the pilot (the rival driver) reaches the podium on the test seed; all four rivals finish three laps; dogs collect bones and the car never does; the same seed plays the same race; the time limit loses; a pilot that does nothing is found as a softlock. 17 tests.
- **The scene check:** a raw string, an unknown key, a string argument and an unknown look are each dropped and counted.
- **Racing feel:** across five seeds the races are close (the first four usually within about ten seconds), and the car wins some and loses some: fast on the straights, slow in the hairpin.
- The page's input-to-scene delay is shown live; it was not measured on the dev board.

## Risks

| Risk | How we'll know | What we do |
| --- | --- | --- |
| One frame of lag between simulation and drawing feels sluggish in a platformer | The spike measures it; session 11 tries it with a tight jump | Run the step on the page's thread with the same boundary checks for latency-critical games, keeping the worker for the watchdog; or step the worker at input time |
| SES (lockdown and compartments) costs too much or fights the build | Session 11's first day | The boundary (layer 4) and the static check (layer 5) still hold; drop to a plain worker with the globals removed |
| The scene protocol grows into a whole engine API | Session 11 keeps a list of what each family needed | Keep visual-only work in adapters as named effects; add to the protocol only what a reference game needs |
| AI-written TypeScript against a big library comes out worse than recipes did | Session 14's benchmark | Families give working skeletons; most games are data; type errors go back to the model; the cheapest model that passes, a bigger one after failures |
| Pixi on the Mali driver has a bug we can't see on a PC | The dev board (Phase 1) | Phaser as renderer only behind the same protocol; games don't change |
| A 3D racing game is too much for one session | Session 12's plan | Ship it top-down on Pixi first; the logic is the same |
| Two runtimes (recipes and packages) to maintain | Ongoing | Recipes are frozen: bug fixes only; golden traces guard them |

## Agreed at review

Reviewed by the coordinating session on 2026-12-11 and approved with these points, all written in above: racing is 3D with the top-down fallback; `ses` is added in the game worker at a pinned version; the test hook is decided by shell main and never available in kid mode, packaged apps or release builds; session 11's outline lists the kid-mode tests that come with the safety layers; the save limit for packages is 4 KB.
