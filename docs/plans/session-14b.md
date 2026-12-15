# Session 14b plan: any game, quickly

Written 2026-12-15. Row 14b of [game-quality-plan.md](../game-quality-plan.md). Today Forge can make a game only if it is one of five families, and nothing is playable for 6 to 12 minutes. This session adds a **general route**: for a request no family fits, the AI writes the game's own code and data on general library building blocks. It also adds a **quick build** where the first level or round is playable in about 5 minutes and the rest builds while the player plays it, on both routes.

## Context

What session 14 measured (`docs/benchmark.md`, "Session 14", and the step logs in `.forge/make-runs/2026-12-15/*/make-report.json`):

- 10 of 10 requests made playable games, but every one was a platformer, racer, adventure, shooter or horror game. `designSchema.family` allows only those five. Anything else is squeezed into one of them, or the design fails (`familyOf` in `ai-service/src/make/pipeline.ts`: "Forge can't make … games yet").
- **Time to the first playable level was 6.0 to 11.5 minutes**, and the whole build took 12 to 93 minutes of step time. Most of the wait for first play is the foundation task (3 to 8 minutes, one long run on opus that writes looks, themes, text, tuning and code one after the other), then level 1 (0.3 to 8 minutes), plus the design (1 to 3 minutes). Levels are built one after another, even where they don't depend on each other. Each level that never works costs up to 2 × 15 minutes.
- `first-level-playable` and `level-ready` are emitted already, but the shell can't play a build early: `make.playPartial` was left out of session 14.

What the library has that a general game can use (`game-lib/src/`):

| Exists | Where | Good enough for a general game? |
| --- | --- | --- |
| A fixed 60 Hz worker under SES, a seeded random, deterministic steps, a watchdog | `host/worker-core.ts`, `core/random.ts`, `core/math.ts` | Yes, unchanged |
| The pad and a reader (held, pressed, released, axes) | `core/input.ts` | Yes |
| Timers and easings | `core/timers.ts` | Closures, so a game's state can't be copied. Needs a data form |
| A* paths, flood fill and sight lines on grids | `core/grid.ts` | Yes; to be exported to game code |
| The 2D scene: a tile level (side, top or aerial view) with decals, sprites with looks, bullet groups, text by key with number arguments, HUD icons, effects, sounds, music, fades and lights | `scene/protocol.ts`, `scene/check.ts` | Mostly. Missing: a plain board view, filled panels and meters, and sprites in screen space |
| The 3D scene: an environment (sky, ground, fog, weather, scatter), roads, scenery batches of models, an interior of cells (floors, walls, doors, lamps, furniture), objects with models, 3D effects, a free camera, text and HUD | `scene/protocol3d.ts`, `scene/check3d.ts` | Mostly. Missing: static blocks and a ground grid for arenas, pitches, fields and courses. An interior already makes a maze |
| Vector looks, `pixels` pictures, `style.json`, themes and parallax backgrounds; 3D models made of parts, 12 surface kinds, moods and wear | `looks/`, `models/`, `world3d/` | Yes |
| 46 built-in sounds and 23 built-in music loops | `audio/library.ts` | Too few to suit every game. A made game can't add sound files of its own (no tool adds assets until session 15) |
| Saves (4 KB of numbers, booleans and short ids) | `package/save.ts` | Yes |
| The bot interface (`levels start step status pilot facts scene depth`) and `playLevel` | `bot/` | Yes, but each family brings its own pilot, progress and depth report. A general game has none of these |
| The static check, the type check against `forge:lib` declarations, text screening, the scene boundary | `build/`, `scene/` | Yes, unchanged. They already cover arbitrary game code |
| The manifest's `family` enum already has `"custom"` (used only by test bundles; the worker has no runtime for it) | `package/schema.ts`, `testing-bundle.ts` | The place for the general route |

Code a game writes today is one line, a `define…` call (`api.ts`). The worker picks a runtime by family (`host/runtimes.ts`). A general game needs real game code, with the library as its toolbox. Dead Hours (`D:\Games\NewHorrorGame`, read only) is the model for that. It is about 5,400 lines: one `Game` object with plain-data state (`S`, copied by `snap()` for checkpoints), systems built once (input, save, audio synth, grid, director with phases, puzzles), content as data (`content.js`, `story.js`, `mapdata.js`), its own static validator (`tools/validate.mjs`: flood fills and paths) and a playtest bot (`tools/playtest.mjs`: plays every night, fails on any console error). The general route gives the AI that shape: **systems from the library, a small game of its own on top, state as plain data, levels as data, and a contract that lets the bot drive it.**

## Decisions for this session

1. **The general route is the manifest's `family: "custom"`, run by a new library runtime.** `defineGame({...})` in `forge:lib` takes the game's own functions (start, update, draw, status, pilot, facts) and its declarations (controls, goals, levels). `RUNTIMES.custom` wraps them in the standard screens, the save, the bot interface and the scene builder. The worker, the SES compartment, the page and the scene check are unchanged. Game code gets no capability a family runtime doesn't have.
2. **A general game's state is plain data.** Numbers, booleans, short-id strings, arrays and objects, with no functions and no cycles, up to a size cap. The library keeps the random seed and the timers inside it. Then the library can copy it, hash it, save it and snapshot it, and that gives four things: a search pilot that needs no game-specific code, a check that input reaches the game, a determinism check, and checkpoints. Dead Hours' `S` and `snap()` work the same way.
3. **The building blocks are plain functions on plain data,** in `game-lib/src/general/`, exported through `forge:lib` (and typed in the generated declarations). Engine-neutral, with no DOM, Node or engine (rule 2, enforced by the existing `game-lib` lint area).
4. **Levels are data; mechanics are code.** The design lists every mechanic the arc uses. One core task writes them all, and each level is a data file (`custom.level`) that combines them, as the families do. Data strings follow the code's rule: text keys or short ids only, so no text hides in data.
5. **The bot gets a general playtest.** It looks for crashes, scene faults, slow steps, nondeterminism, stuck states, input that changes nothing, a goal that can't be reached or scored, and a random-input fuzz run. A general game declares its goal per level and gives a pilot in one of three ways: its own code, the library's search over its state, or a scripted input plan. The vision check is session 14's, unchanged.
6. **Routing is part of the design and is measured.** The design chooses a family only when the request's core loop *is* that family's core loop, and `custom` otherwise. The prompt gives every family a short "fits when / doesn't fit when" rubric. A real-AI routing suite checks the choice on about 30 example requests.
7. **First play comes first, on both routes.** Every profile builds in the order design → slice (foundation plus level 1, with its parts run side by side) → first play → the other levels side by side → whole-game checks, look, fixes. The design fixes the ids of looks, themes and text keys up front, so parallel tasks write separate files that fit together. Code writes everything it can from the design (manifest, `style.json`, the standard screens' text keys, colours from the palette). The Quick profile aims at **first play in about 5 minutes** on the Claude subscription.
8. **The shell can play a build early.** `make.playPartial` (left over from session 14) plays the build's newest playable bundle, called a *preview*. New levels appear between plays, never during one. Saves carry over to the finished game when the level ids match.
9. **Sound and music can be data.** `sfx.json` (synth parameters) and `songs.json` (patterns of notes for a fixed set of instruments) are new data schemas. The adapters synthesise them with WebAudio when the game loads. A made game gets sounds that suit it with no asset files, in both modes, because the data is only notes and parameters.
10. **Examples, not templates, for the general route too.** No reference game covers `custom`. This session writes four small **sample games** by hand in `game-lib/samples/`. They prove the building blocks and supply excerpts by system. None of them is in the measured set's genres. The variety check also compares a made custom game's code with the samples.

## 1. General building blocks in the library

All of them are new files in `game-lib/src/general/`, exported from `api.ts`, with unit tests. Every function takes and returns plain data and is deterministic. "Reuses" means it wraps or moves existing code rather than copying it.

| Block | File | What a game gets | Reuses |
| --- | --- | --- | --- |
| Game definition and runtime | `runtime.ts` | `defineGame`, `RUNTIMES.custom`, the step loop, the standard screens, save glue and the bot interface (below) | `core/runtime.ts` types |
| State | `state.ts` | `copyState`, `hashState`, `checkPlain` (no functions, cycles or long strings; at most 50,000 values), `rand(state)`, `randInt`, `pick`, `shuffle`, all drawing from `state.$rng` | `core/random.ts` |
| Timers and tweens as data | `clock.ts` | `after(state, id, s)`, `every`, `due(state, id)`, `tween(state, id, from, to, s, ease)`, `value`; kept in `state.$timers` | `core/timers.ts` easings |
| State machines | `fsm.ts` | `{ state, t }` records: `go(m, next)`, `time(m)`, `is(m, s)`, `onEnter` checks; for a fighter's moves, an enemy's brain, a round's phases | |
| Input | `input.ts` | the pad reader as data (`pressed`, `held`, `released`, `axis`, repeat after a delay for menus, a short input buffer for fighting and rhythm games) | `core/input.ts` |
| Grids and boards | `board.ts` | flat `w × h` arrays: `get set inside neighbours`, runs of N in a row (match-three), gravity and refill by column, line clears (falling blocks), piece shapes and rotation with wall kicks, regions by flood, swaps | `core/grid.ts` |
| Tilemaps | `tilemap.ts` | rows of characters to codes and markers, as platformer layouts do; `solidAt`, `cellOf`, `markers('S')` | platformer `parse.ts` ideas |
| 2D bodies and collision | `body2d.ts` | boxes and circles: move and collide against a tilemap (solid, one-way, slopes off) and against other bodies, gravity, friction, bounce, swept so fast bodies can't pass through walls; `overlap`, `query(rect)`, triggers | |
| 3D bodies and collision | `body3d.ts` | spheres, capsules and boxes against static blocks, a height grid and walls of cells, gravity, slide, bounce, rolling (a ball), `raycast`; enough for a pitch, a runner's lanes, a maze and a farm | horror `solids.ts` footprint idea |
| Cameras | `camera.ts` | 2D: follow with a dead zone, keep inside bounds, shake, zoom, a fixed board view. 3D: chase, first person (yaw and pitch from the pad), orbit, fixed, top-down | racing `camera3d.ts` maths |
| Paths and steering | `move.ts` | A* on any grid, follow a path, lanes and waypoints (tower defence), steering: seek, flee, arrive, wander, separate | `core/grid.ts` |
| Opponents | `brain.ts` | a utility pick (score each option and choose, with a difficulty dial), a small depth-limited game-tree search for turn games, with a step cap so a turn never stalls the 8 ms budget | |
| Turns and cards | `turns.ts` | turn order, an action queue, a deck, hand and discard with a seeded shuffle, draw, play, dice | |
| Spawning and waves | `waves.ts` | schedules from data (time or distance → what, where), weighted tables, a difficulty ramp; a tower defence's waves, a runner's obstacles, a farm's seasons | shooter wave ideas |
| Rhythm | `beat.ts` | a song clock from the tick (beats, bars), note charts from data, judging windows (perfect, good, miss), sends `music.t` so the page keeps the song in step with the game | |
| Score and progress | `score.ts` | score, combo and chain, stars per level from thresholds, best scores per level in the save | shooter `score.ts` |
| Menus | `menu.ts` | lists, grids and a hand of cards as data; D-pad moves with repeat, A chooses, B goes back; drawn by the scene builder with text keys | |
| Game feel | `feel.ts` | hit stop, screen shake, squash and stretch, flashes, a number that pops and fades, a camera kick, all as data timers | |
| Drawing, 2D | `draw2d.ts` | a scene builder: `sprite`, `text(key, args)`, `hud`, `panel`, `bar`, `effect`, `sound`, `music`, `light`, `bullets`, `tiles`, `edit`, `camera`. It counts against the frame caps, so a game over a cap gets a clear error in tests instead of silent drops | `scene/protocol.ts` |
| Drawing, 3D | `draw3d.ts` | `object`, `camera`, `effect`, `text`, `hud`, `panel`, `bar`, `sound`, plus the level's environment, blocks, ground grid, scenery and interior | `scene/protocol3d.ts` |
| Standard screens | `screens.ts` | the title, level select (with stars and best scores), how to play (from the declared controls), pause (resume, restart, quit), results and the finale. They are drawn with the game's style and fonts, and the game can change their words and looks by key | family screens' layout ideas |

What the scene protocol gains. Each addition goes in `check.ts` or `check3d.ts` with caps and tests, and is drawn by its adapter:

- **2D:** `view: "flat"` (tiles drawn as plain cells, with none of the side, top or aerial painters' habits; for boards and pitches); a frame's `panels` (filled rounded rectangles in screen or world space, for HUD backings, board cells and card faces) and `bars` (meters: a value from 0 to 1 with colours); `space: "screen"` on a sprite (a hand of cards, icons in a menu).
- **3D:** a level's `blocks` (axis-aligned boxes with a surface kind, a tint and an optional `glow`, merged into a few meshes by the page) and `ground` (a grid of surface codes over the environment's ground, for pitches, fields and plots). `check3d` already accepts a level with no roads outside an interior; a test will pin that down.
- **Audio:** `music` may name a song in `songs.json`. A frame's `music.t` asks the page to keep the song's playback within one frame of the game's song clock (for rhythm games).

New data schemas in `DATA_SCHEMAS`: `custom.data` and `custom.level` (any JSON within limits: depth at most 8, strings only text keys or short ids, numbers finite), `sfx` (up to 64 sounds, each a waveform from `square triangle saw sine noise`, an envelope, a pitch slide, a vibrato and a length up to 2 s) and `songs` (up to 8 songs, a tempo, up to 6 tracks from a fixed set of instruments (lead, bass, pad, pluck, kick, snare, hat, noise), patterns of notes on a 16-step grid, and an order of patterns, at most 3 minutes). Adding them takes the library to 1.5. Packages written for 1.0 to 1.4 play as before.

Not new: entities aren't a framework. Plain records in arrays, moved by `body2d`/`body3d`, are enough (Dead Hours has no entity framework either). The families stay as they are. The general route doesn't replace them.

## 2. Safety

Nothing about the boundary changes. The general route only gives game code more to do inside it.

- **Same worker and compartment.** `game.js` runs under SES with `forge` as its only global, as today. `defineGame` runs game functions from inside the compartment. Whatever they return is treated as untrusted: `draw` goes through the scene builder, and the page checks the result as it checks every scene. `status`, `pilot` and `facts` results go through `cleanPad`, number clamps and short-id checks. State goes through `checkPlain` when it is snapshotted or saved.
- **Same static check and type check,** in kid strictness in kid mode. Bigger code changes nothing: string literals are still only text keys or short ids, and there are still no template literals, no banned names and no imports beyond the library. The code limits stay (200 KB, 40 modules).
- **Same text screening.** `collectPackageText` covers `text.json`. Strings in `custom.*` data can only be keys or ids, so there is nothing more to screen. `sfx` and `songs` are numbers and fixed names.
- **Budgets.** A step over 8 ms 30 times in a row, or one over 250 ms, stops the game. An endless loop in game code is caught by the page's watchdog (2 s of silence ends the play) and, in the playtest child, by the wall clock. The playtest also measures step times and holds a general game to a stricter budget on the PC (below), because the AI's code is new every time.
- **Kid mode is never weakened** (rule 3), with a test for each point:
  1. A custom game that draws a raw string, an unlisted look, an unlisted sound or an unknown song has it dropped and counted, and the playtest blocks it.
  2. A `custom.level` with a sentence in it, or a string that is neither a key nor an id, is refused at `write_data` and at build.
  3. A kid-mode custom game is held to the same rules as a kid-mode family game: no `image` or `model` assets, `content` at most the gentle levels, the strict filter on every text, and a vision `unsuitable` verdict blocks it.
  4. `defineGame` can't reach anything family runtimes can't: a probe game tries `forge` mutation, prototype tricks and returning getters or functions from `status`, `pilot` and `facts`. Each is refused or neutralised, in the real SES compartment as well as the test compartment.
  5. State with a function, a cycle or a long string fails `checkPlain` and is a `crash` finding, never a partial save.
  6. A preview (early play) in kid mode goes through every kid check its levels need before the kid can open it (see "Speed").
  7. A missing or unknown mode is kid mode for the new tasks, the playtest and previews, as everywhere.

## 3. The general playtest

`game-lib/src/general/bot.ts` (engine-neutral), run by the AI service's existing playtest child under SES with its wall clock, and by `games:test` for the samples.

### What a game declares

```ts
export default defineGame({
  dimension: "2d",
  controls: { left: "ctl.move", right: "ctl.move", a: "ctl.rotate", b: "ctl.drop", start: "ctl.pause" },
  levels: "data/levels",              // the level files, in order (or a list of ids)
  goal: "score",                      // or per level in its data: win | score | survive | versus
  start(level, g) { ... return state },
  update(state, g) { ... },           // one 1/60 s step; g.pad, g.level, g.data, g.sound()...
  draw(state, d) { ... },             // into the scene builder
  status(state) { return { outcome, progress, score } },
  pilot: { search: { value: (s) => s.lines * 100 - s.height, macros: "tap" } },
  facts(state) { return { pieces: 7, lines: state.lines } },
});
```

- **Goals.** `win` means the level ends `won`, and `progress` (0 to 1) must rise on the way. `score` means play goes on until the player fails, and the score must rise; the library works out the progress from the score. `survive` means last a set time. `versus` means beat an opponent (a fighter, a football side, a card AI), and the library works out the progress from the game's own `lead` value.
- **Pilots, three ways:**
  - `pilot(state, g)` in code: the AI writes an autopilot that reads a copy of the state and returns a pad. It can't cheat beyond perfect play, because it only returns buttons.
  - `pilot: { search }`: the library's search. Every N frames it tries button macros (taps, holds, combinations; `"tap"`, `"hold"` or a list) on copies of the state for a short horizon, scores each with the game's `value(state)`, and plays the best. It is the platformer pilot's idea, but general, made possible by plain-data state.
  - `pilot: { plan: "data/pilot.json" }`: a scripted input plan per level (pads and frame counts), for a puzzle with a fixed answer or a demo route.
- **`controls`** name every button the game uses, with a text key for the how-to-play screen. The input check uses them too.
- **`facts`** report what the game has. The design lists the fact names the request implies (`expect`), and the code must report each one.

### What the bot checks, and what blocks

| Check | How | Blocks or warns |
| --- | --- | --- |
| Crash | Any throw in `start`, `update`, `draw`, `status`, `pilot` or `facts`, or state that fails `checkPlain` | Blocks |
| Scene faults | Every frame checked with `checkFrameScene` / `check3d`, as the page does | Any fault blocks (a general game draws everything itself, so a fault is a missing key or look) |
| Slow steps | Step times while playing every level | Blocks: any step over 50 ms on the PC, or a p95 over 2 ms (about 8 ms on the handheld at four times slower). Warns: a p95 over 1 ms |
| Determinism | Plays 20 s of each level twice with the same seed and the pilot's inputs, and compares state hashes every second | Blocks: any difference (saves, previews and the bot all depend on it) |
| Input reaches the game | At several moments of a pilot run (10%, 40%, 70% of the level), takes a snapshot. From each, plays 1 s with each declared control held and with each one tapped, and compares the state hash and the scene with 1 s of no input | Blocks: no declared control changes anything at any moment. Warns: one control never changes anything |
| Stuck | The state hash stops changing for 10 s while the pilot plays outside a menu, or the progress stops rising for 40 s (today's softlock) | Blocks (`softlock`, with where the game says it is, from `facts`) |
| Win or score | `win`: the pilot wins with the assist within the profile's level time. `score`: the pilot's score beats a no-input run's score by a clear margin (at least twice, and more than zero), and the run ends. `survive`: the pilot lasts the time. `versus`: the pilot beats the opponent with the assist | Blocks: `unwinnable` (`win`, `survive`, `versus`) or `no-score` (`score`) |
| Can be lost | With the assist off and no input, the game ends in `lost` within the level time (an endless game should end when nobody plays) | Warns (a sim or a puzzle may have no losing) |
| Unsafe start | Hurt or lost in the first 2 s with no input | Blocks, as today |
| Fuzz | 60 s per level of seeded random pads | Crash, faults or slow steps block, as above |
| Facts | Every declared fact is reported; the design's `expect` is checked against them | A missing fact blocks; an `expect` miss is a finding for the fix round, as in session 14 |
| A rising curve | The pilot's time to win (or score reached) per level across the arc | Warns when the arc is flat (no general depth bands this session) |
| Look | Session 14's vision check on pictures where the pilot has got to. For custom games the judge is also asked whether a player can tell what to do (a goal and controls on screen, readable text) | As in session 14: `no` or `unsuitable` blocks, `partly` warns. "Can't tell what to do" warns |

The playtest report is plain text for the model: each finding with its level, the moment and the facts at that moment, so a fix task knows where to look.

## 4. Routing

- **The design's `family`** becomes one of the five families or `custom`. The design gains a `fit` record: `{ coreLoop, family, why }`. `coreLoop` is one sentence: what the player does over and over.
- **The rubric in the design prompt**, one line each way, written into the guide so it stays in step:
  - platformer: run and jump through side-on levels to a goal. Not for endless runners, puzzle platformers built on a grid, or fighting.
  - racing: drive vehicles on tracks against rivals. Not for a vehicle game with no track, or sports with a ball.
  - adventure: explore top-down areas, talk, use tools, solve puzzles, fight gently. Not for twin-stick shooters, farming, or tactics.
  - shooter: fly up a vertically scrolling stage, shooting waves and bosses. Not for horizontal shoot-'em-ups, twin-stick arenas, or tower defence.
  - horror: survive nights in a first-person building with threats, cameras and power. Not for a maze explorer with no threats, or a scary game of another kind.
  - custom: anything whose core loop is none of these.
- **Code checks it can do for free:** a `custom` design must declare controls, a goal per level and a pilot approach. A family design must name a core loop. Kid mode still can't pick horror, and a kid's "spooky" request goes to a gentle family or to `custom` with `content.scary` at most 1.
- **Tests, two kinds:**
  - Unit tests with the scripted provider: the schema accepts `custom` and refuses a custom design with no controls, goals or pilot; `designProblems` keeps kid-mode rules for custom games; every family has a rubric line in the prompt and the guide.
  - **`pnpm make:route`**, a real-AI suite, design step only, about 30 requests, with the expected family committed in `ai-service/src/route-suite.ts`. Clear family requests: "a pixel platformer about a frog", "a kart race on a beach", "a Zelda-like adventure in a swamp", "a vertical shooter in space", "a night guard in a haunted toy shop". The ten measured off-family requests (below). Borderline ones, each with the answer we want and why: "an endless runner" → custom (no levels to reach, auto-run), "a horizontal shoot-'em-up" → custom, "a twin-stick zombie arena" → custom, "a puzzle platformer about switching gravity" → platformer if it is still running and jumping to a goal, "a racing game with no track, just open desert" → custom. **Gate:** every clear request routes right, every one of the ten goes to `custom`, and the borderline answers are recorded (they may differ, and the table says how).

## 5. The AI's tasks for the general route

`ai-service/src/make/families/custom.ts` is a family adapter for `custom`. The pipeline's steps are the same; their prompts and tools are custom's own.

- **Design.** The same design schema, plus for `custom`: `dimension`, `fit`, `controls` (button → what it does), `rules` (up to eight short lines), `goal` per level, `mechanics` (named mechanics, each with the first level that uses it), `pilot` (`code`, `search` or `plan`, and why), `facts` (names the code will report) and an **ids sheet**: look ids, theme ids, background, environment, model ids, sound and song names, and the text keys beyond the standard screens'. Levels are "levels or rounds": a falling-block game's modes or speeds, a football game's opponents, a card battler's duels, a rhythm game's songs, a farm's seasons, a maze's floors. 3 to 8, as the profile says.
- **Code first writes the skeleton:** the manifest, `style.json` (or the 3D look) from the design, the standard screens' text keys with words from the design, a theme and background (or environment) from the palette, empty files for every id in the sheet, and `src/main.ts` with the `defineGame` frame and every declared control, goal and fact as stubs.
- **The slice: two tasks side by side,** each writing only its own files:
  - **Core** (`src/*.ts` and `data/levels/<first>.json`): writes the mechanics, state, update, draw, status, pilot and facts, and level 1. It uses `write_code` (static check and type check at once), `write_data`, `read_guide`, `get_example(system)` from the samples, and **`try_game(level)`**: build, the general playtest on that level, and a short text summary of a few frames (what was drawn, step times). It finishes with `submit_core`, which accepts only when level 1 has no blocking finding.
  - **Look and sound** (`looks.json`, `images.json` `pixels` pictures, tiles, backgrounds or environments and models, `sfx.json`, `songs.json`, `text.json` words): fills every id in the sheet. `missing()` lists the ids still empty. It finishes with `submit_look`.
  - The pipeline joins the two drafts by file, builds, runs level 1's playtest (and in kid mode the strict screening and one picture for the vision check), then emits `first-level-playable` with a preview.
- **Levels 2 to N, side by side** (up to the profile's `parallel`). Each level task writes one `data/levels/<id>.json` with `write_data` and `try_game`, and may ask the core for nothing new: the design put every mechanic in the core. If a level can't work without a code change, the task says so with a `needs_code` finding. A **core fix** task (one at a time, never alongside level tasks that read the code) takes those after the batch, then the levels that needed it are tried again.
- **Fix rounds, look check, variety:** session 14's, aimed at files (code module, level, looks). For custom games the variety check also fingerprints the code (token shingles) and compares it with the samples, so a made game can't be a sample with new words.
- **Excerpts.** `pnpm ai:excerpts` extends to the samples: per system (`state and start`, `update`, `draw2d`, `draw3d`, `body2d`, `body3d`, `board`, `turns`, `beat`, `menu`, `pilot code`, `pilot search`, `screens`), each under about 2 KB, with names replaced by placeholders and the usual line: learn how, never reuse names, layouts or looks.
- **The guide** (`game-lib/GUIDE.md`, then `node scripts/write-ai-guide.ts`) gains a part "Games of your own (`defineGame`)":
  - the contract: state as plain data, the step, drawing, controls, goals, pilots, facts;
  - the building blocks, one short section each, with a three-line example;
  - **how to make a good game freehand**: one clear core loop; controls that answer within a frame; feedback for every action (sound, effect, a little shake); the goal and score always on screen; the first 30 seconds teach by playing; difficulty rises level by level with something new each time; rest after hard parts; pause, restart and results always there; readable HUD over busy backgrounds (a panel behind it); stay inside the step budget (no work per frame that grows with the level);
  - short notes per kind of game: falling blocks and match-three (board rules, chains, previews, a fair random bag), card and board games (show the choices, an opponent with a difficulty dial, never a stalled turn), sports (two sides, simple teammates, a ball the body system owns), tower defence (paths, waves, money, previews of the next wave), rhythm (the song clock, judging windows, charts that follow the beat), runners (lanes, rising speed, fair obstacle patterns), first person (`body3d` walls, a readable map), sims (a day clock, goals per season, nothing lost forever), fighting (an input buffer, move frames, hit stop, a fair AI);
  - the general playtest's rules, so the model knows what will block.

## 6. Speed: first play in about 5 minutes

### The new order, every profile

```
request ─filter─> design (with the ids sheet) ─> skeleton (code)
   └─> slice: [core + level 1] ‖ [look and sound]  ─> join, build, level 1 checks ─> FIRST PLAY (preview)
   └─> levels 2..N, up to `parallel` at once (in order where a family links them) ─> whole-game checks ─> look ─> fixes ─> ready
```

What makes Quick fast, against session 14's numbers:

| Step | Session 14 | Quick, 14b target |
| --- | --- | --- |
| Questions and design | 1 to 3 min | under 1 min: sonnet, no questions unless the request leaves the kind of game open, a design schema with no notes it doesn't need |
| Foundation | 3 to 8 min, one opus task writing everything | the skeleton by code (seconds); then core + level 1 and look and sound side by side, about 3 min, on sonnet |
| Level 1 | 0.3 to 8 min, after the foundation | inside the slice |
| Checks before first play | none (first play wasn't possible) | build, static and type checks, screening and the level 1 playtest, about 30 s; kid mode adds one picture and a judge call, about 30 s |
| **First play** | 6 to 11.5 min | **about 5 min** (the gate: median at most 5, none over 8) |
| The rest | one level after another | 2 or 3 level tasks at once; whole-game checks, look and fixes afterwards |

- **Family games get it too.** Each family adapter gains `skeleton(design)` (the files code can write: manifest, `style.json`, the order file's first form, required text keys, themes from the palette) and splits its foundation into a "look" task and a "rules" task (tuning, story, shop or garage) that run side by side, with level 1 in the rules task. Levels after the first run side by side where the family allows it (platformer, shooter, racing, horror). The adventure's levels link to each other, so they stay in order.
- **Profiles** (`make/profiles.ts`) gain `parallel` (Quick 3, Standard 3, Deep 2) and a `slice` budget (Quick: 4 minutes and a cap on turns, then the stronger model once). Quick keeps 3 to 4 levels and sonnet for every step except fixes after a failure. Standard and Deep keep their models, so their first play comes earlier than in session 14 but has no 5-minute target.
- **The design's ids sheet** is what makes the parallel tasks safe. Each task may write only its own files (the draft's `writable` rule, as in session 14). `missing()` and the join check that every id one task uses exists in the other's files. A gap gets a short "fill these ids" task.
- **Parallel tasks on one subscription.** The Agent SDK runs queries side by side, and session 14 ran three builds at once. The measure records whether three at once slows each one down, and `parallel` follows the numbers.

### Previews, checkpoints and events

- **The AI service** sends a `preview` message (the job id, the bundle and the level ids it holds) after the first playable level and after every later `level-ready`. Code writes the order file for the levels kept so far, so every preview is a complete, valid package. The checkpoint stays as in session 14 and gains the preview's level list.
- **Events:** `first-level-playable` and `level-ready` stay as they are. A new `preview {levels, of}` follows each preview, and the stage line says "Level 1 is ready to play; building level 2 of 5".
- **The shell** (`shell/src/builds.ts`, `shell.ts`, `protocol.ts`) keeps the newest preview in the mode's store (`build:<id>:preview`). It is checked with `checkPackage` when stored and when loaded, as every package is. **`make.playPartial(id)`** plays it as a package play of that mode, with no new door. A preview isn't in the library list. The build's row on the home screen has a "Play now" button once a preview exists.
- **While a preview is played:** the build carries on. The game page is never changed mid-play. When the player goes back to the game's own level select or quits, the shell offers the newer preview ("Level 3 is ready") and the next play uses it. Saves are kept per build id. When the build ends, the finished game is stored with `library.create` and the save moves to the new game's id if the level ids match. Otherwise it is a fresh start, never a partial one.
- **Kid mode:** a kid can play a preview only if its levels passed the kid checks: the strict text filter, the kid static check, no picture or model assets, gentle content, level 1's bot run and **one picture of level 1 judged by the vision check** (question 2). With no vision provider, the preview waits for an adult, as session 14's finished games do. The time limit counts preview play like any play.
- **The launcher, minimally** (the real screens are session 17): the making screen and the home row show the stage line, "Play now" once a preview exists, and "Level N is ready" when a newer one arrives. `FORGE_FAKE_AI=1` gives a canned build with previews for the launcher and the e2e test.
- **The CLI:** `pnpm make` prints "first play at 4:38" and writes each preview to `.forge/games/<id>/preview/`, so `pnpm play` can open it.

## 7. Measurement

`pnpm make:suite --set general --profile quick --provider claude-subscription` makes these end to end with real AI (cost is no concern), into `.forge/make-runs/<date>-general/`:

| id | Request | Mode | Dim | Style the request implies |
| --- | --- | --- | --- | --- |
| blocks | "A falling-block puzzle in crisp 8-bit pixel art" | adult | 2D | pixel |
| match3 | "A match-three game in a painted sweet shop" | kid | 2D | painterly |
| towers | "A gritty sci-fi tower defence on a ruined moon base" | adult | 2D | gritty |
| football | "A top-down five-a-side football game, bright and bouncy" | kid | 2D | cartoon |
| cards | "A turn-based card battler with ink-drawn monsters" | adult | 2D | painterly or minimal (ink) |
| rhythm | "A neon rhythm game where you tap to the beat" | kid | 2D | minimal (neon) |
| runner | "A 3D endless runner through a snowy forest" | kid | 3D | cartoon or realistic |
| maze | "A first-person maze explorer in old stone catacombs" | adult | 3D | dark |
| farm | "A cosy farming sim on a small island, low-poly" | kid | 3D | cartoon (low-poly) |
| fighter | "A one-on-one fighting game, realistic martial artists in a dojo" | adult | 2D | realistic |

Also in the same run, on Quick: two family requests ("A pixel-art platformer about a frog", kid; "A kart race along a sunny beach", adult) to show that family games still route to their families and get first play in about 5 minutes. Three of the ten off-family requests (towers, maze, fighter) are also made on Standard, for a quality comparison. And the routing suite, `pnpm make:route`.

Recorded per game in `report.md` and summarised in `docs/benchmark.md` ("Session 14b"): the route chosen and its `fit`, title and style, **time to first play** (request to `first-level-playable`, not counting time spent on questions), **time to finished**, levels kept, every bot finding (with the general playtest's columns: input check, determinism, step p95, fuzz), the facts check, the vision verdict, cost, the screenshots looked at by the session, and whether the game plays in the simulator (preview first, then the finished game).

**Done means:** all ten make a playable game on the general route with no blocking finding, each plays in the simulator, the median first play on Quick is at most 5 minutes with none over 8, the family requests route to their families, the routing gate passes, and the numbers are recorded, good or bad.

## 8. What runs on the console OS later

Not tested in the VMs this session (the owner tests on the console later), but built to fit:

- The new tasks, the general playtest, the search pilot and the input check all run in the `forge-ai` user, in the playtest child inside bubblewrap with no network, as session 14 planned. A general game's playtest is heavier (snapshots, fuzz), so the child keeps its memory cap and runs levels one at a time. Parallel AI tasks use the network, not the CPU.
- Previews live in each mode's store, never with `forge-ai`, and reach a game only through `make.playPartial` and the shell's checks.
- The synthesised sound and music run in the game renderer (WebAudio), which already plays sound in the image. A test pins the synthesis cost when a game loads (all of a game's sounds and songs rendered within 1 s on the PC at four times CPU throttle).
- The step budget for AI-written code (p95 at most 2 ms on the PC) is a guess at four times slower on the RK3588. The dev board measures it in Phase 1 and the number is changed then.
- A follow-up for the console phase: `os:test x86_64 make` makes a canned custom game with the scripted provider through the real sockets, plays its preview, then the finished game.

## Tests

In `game-lib/src/general/**.test.ts`, `ai-service/src/**.test.ts` and `shell/src/*.test.ts`, with the scripted provider (no network):

1. Each building block: boards (runs, gravity, line clears, rotation with kicks), bodies 2D and 3D (no tunnelling at speed, slopes off, a rolling ball stops), cameras, menus with repeat, turns and a seeded shuffle, waves, the beat clock against ticks, score and stars, data timers and fsm, all deterministic and plain data.
2. State: `copyState` and `hashState` are stable, and `checkPlain` refuses functions, cycles, long strings and size over the cap.
3. Scene additions: `view: "flat"`, panels, bars, screen-space sprites, 3D blocks and ground are checked with caps; bad ones are dropped and counted.
4. `sfx` and `songs` schemas: limits and refusals; the adapters render a fixture within its time.
5. The general runtime: the standard screens (title, level select, pause, results) run with keys only; saves round-trip; the bot interface works on each sample.
6. The general playtest, one fixture game each: a crash; a scene fault; a slow step; nondeterminism (a game that reads a step counter wrongly); input ignored (a game that never reads the pad); a frozen state; unwinnable; `no-score` (a score that rises with no input as fast as with the pilot); can't be lost (warning); a missing fact; a fuzz crash. The four samples pass with no findings.
7. The search pilot wins the samples' levels; the scripted plan plays its fixture; a code pilot that returns junk is cleaned to a pad.
8. Kid mode, points 1 to 7 of "Safety", each its own test.
9. Design: `custom` accepted with controls, goals, pilot, facts and the ids sheet; refused without them; family rubric lines exist in prompt and guide.
10. The custom adapter: the skeleton from a design builds; `missing()` lists the sheet's empty ids; the join of the two slice drafts refuses a file written by the wrong task.
11. Pipeline end to end with a scripted model writing a tiny custom game: events in order, a preview after level 1 that builds and plays, levels 2 and 3 built side by side with their checkpoints, `needs_code` leading to one core fix, resume from a checkpoint in the middle of parallel levels gives the same bundle, cancel stops every running task.
12. The same for a family (platformer) with the new skeleton and the split foundation.
13. Shell: previews stored and checked, `make.playPartial` only after a preview exists and only in the build's mode, a newer preview used on the next play never mid-play, the save carried to the finished game when level ids match and fresh otherwise, a kid preview held without the level 1 look check or an adult's approval.
14. Remote: `preview` messages cross the process boundary; a preview with a bad hash is refused.
15. Variety: a sample with every name changed is a near copy (code and data); two fixture custom games of the same genre pass.
16. Prompts and examples: excerpts from the samples are in step and under their caps; every guide heading the prompts name exists; the generated `forge:lib` declarations include the new blocks.

## Gates (before calling it done)

- `pnpm check` green; `pnpm games:test` passes the samples.
- The measured set run and summarised as in section 7, with the screenshots looked at.
- The simulator: a custom build started, "Play now" at first play, the preview played while the rest builds, then the finished game; kid mode the same with the kid request `match3`.
- The docs, in the same commits as the changes they describe: `game-lib/GUIDE.md` (and the generated AI guide), `.claude/CLAUDE.md` (decisions: the general route, quick first play; repo map: `game-lib/src/general/`, `game-lib/samples/`), `docs/decisions.md`, `docs/design.md` (the create loop: first play in about 5 minutes; the general route), `docs/architecture.md` (`RUNTIMES.custom`, previews in the shell, the create loop) and `docs/benchmark.md`.

## Build order (small commits, `pnpm check` green after each, pushed per milestone)

**Milestone A: a general 2D game on the library, without the AI**

1. `feat(game-lib):` plain-data state, clock, fsm, input as data (tests 1 and 2).
2. `feat(game-lib):` `defineGame`, `RUNTIMES.custom`, the 2D scene builder and the standard screens (test 5).
3. `feat(game-lib):` boards, tilemaps, `body2d`, cameras, menus, score, feel, turns, waves, brains (test 1).
4. `feat(game-lib):` the 2D scene additions (flat view, panels, bars, screen sprites) and their drawing in `adapters/pixi/` (test 3).
5. `feat(game-lib):` the general playtest and the three pilots (tests 6 and 7); kid-mode tests 1, 4 and 5.
6. `feat(game-lib):` samples one to three (a sliding-block puzzle on a grid, an arena dodger with waves and a score goal, a turn-based game against a small game-tree AI), playable at `pnpm play:2d`, bot-tested in `games:test`.

**Milestone B: 3D and sound**

7. `feat(game-lib):` `body3d`, 3D cameras, the 3D scene builder, level `blocks` and `ground`, drawn by `adapters/babylon/src/scene3d/` (tests 1 and 3).
8. `feat(game-lib):` sample four (a rolling marble through block courses, 3D).
9. `feat(game-lib):` `sfx` and `songs` schemas and the beat clock; synthesis in both adapters, with `music.t` sync (test 4). Library 1.5.

**Milestone C: the AI makes custom games**

10. `feat(ai-service):` design routing (`fit`, the rubric, `custom` in the schema) and `pnpm make:route` (test 9).
11. `feat(ai-service):` the custom adapter, the skeleton, the core and look tasks, `try_game`, `needs_code` and core fixes, the custom prompts (test 10).
12. `docs(game-lib):` the guide's "Games of your own" part; `feat(ai-service):` excerpts and fingerprints from the samples, code fingerprints in the variety check (tests 15 and 16).
13. **First real runs:** blocks, maze and cards on Standard (no speed work yet). Fix what they show (`fix(ai-service): …`, `fix(game-lib): …`).

**Milestone D: first play in about 5 minutes**

14. `feat(ai-service):` the new order: skeleton, the slice side by side, parallel levels, previews and the `preview` event, profile `parallel` and `slice` (test 11); the family skeletons and split foundations (test 12).
15. `feat(shell):` stored previews, `make.playPartial`, save carry-over, the kid preview rule, the launcher's "Play now" and "Level N is ready", the fake AI's previews (tests 13 and 14).
16. **Timing runs:** two families and two custom games on Quick; tune budgets, `parallel` and the design schema until first play is about 5 minutes.

**Milestone E: measure and write down**

17. `feat(ai-service):` `make:suite --set general`, the full run, the routing run; `docs(benchmark):` the summary.
18. `docs:` CLAUDE.md, decisions, design, architecture, the plan's checklist row.

## Not this session

- Generated pictures, models and sound files, and the art check (session 15). Custom games use vector looks, `pixels` pictures, models made of parts, and synthesised sound.
- Refining package games ("make it harder"), left over from session 14 too; it belongs with the return to refining game creation.
- New library families (puzzle, sports, tower defence, turn-based RPG). They follow later as their own sessions, chosen from what people actually ask for. The custom games made here show which kinds of game come up most.
- Quality bands for custom games' depth (session 16's quality tier), and touch input for games (the pad only, as today).
- Running the pipeline in the VMs (the console phase).

## Risks

| Risk | What we do |
| --- | --- |
| Writing a whole game's code is much harder for the model than filling family data, so builds fail or come out broken | The building blocks do the hard parts (collision, boards, turns, screens); `try_game` as often as it likes; samples as excerpts; a stronger model after a failure; the general playtest says exactly what broke and where |
| Plain-data state is awkward to write, or slow to copy | Snapshots only for the bot, search and saves, never every step; a size cap; guide examples show the shape; the state check gives clear errors |
| The search pilot can't play some games (rhythm timing, long puzzles, card strategy) | The game can write its own pilot or a scripted plan; the design says which and why; the samples cover all three |
| An AI pilot plays perfectly where a person can't (frame-perfect rhythm) | The input check and the vision check still judge the game; a "human-ish" pilot run (reaction delay, limited presses) is a later warning if the measure shows it matters |
| First play in about 5 minutes isn't reached | The timing runs in step 16 come before the full measure; levers: a smaller design, fewer turns, haiku for the look task, a smaller level 1; the gate and the numbers are reported honestly either way |
| Three tasks at once on one subscription hit limits or slow each other | `parallel` is a profile setting, measured; a task that is refused for rate waits and retries without losing its draft |
| The router squeezes requests into families, or sends family requests to custom | The rubric, the `fit` record and the routing suite with its gate; fixed in prompts and guide before the full measure |
| Previews make a kid see a game before its checks | The kid preview rule (all kid checks on its levels, one picture judged, or an adult's approval) with tests |
| AI code passes on the PC but is too slow on the handheld | The stricter step budget for custom games, and the dev board measurement in Phase 1 |

## Questions for the owner (each with a recommended default)

1. **What is the general route called in the manifest?** Recommended: `custom`, which the manifest already reserves. The launcher never shows it.
2. **Can a kid play a preview before the whole game's look check?** Recommended: yes, once its levels have passed every kid check and one picture of level 1 has been judged suitable by the vision check (about 30 s more). With no vision provider, the preview waits for an adult, as finished games do today.
3. **Which profile do new builds use by default?** Recommended: Quick (first play in about 5 minutes, 3 to 4 levels), with Standard and Deep for the adult to choose in Settings (session 17). The measure runs all ten on Quick, and three again on Standard to compare.
4. **How many AI tasks may run at once on one subscription?** Recommended: three, changed if the timing runs show that it slows each task down or hits limits.
5. **Do new levels reach a preview mid-play?** Recommended: no. Only between plays (back at the level select, or the next start), with a "Level 3 is ready" notice.
6. **Synthesised sound and music in kid mode?** Recommended: yes. They are notes and synth settings only, with no recorded sound, so they can't carry words.
7. **When the request is borderline (an endless runner, a twin-stick arena), ask the player or decide?** Recommended: decide. Pick `custom` unless a family's core loop truly matches, and record the borderline cases in the routing suite. Don't add a question, because questions cost the first-play time.
8. **Strings in a custom game's data: keys and ids only?** Recommended: yes, the same rule as code, so all text lives in `text.json` and the filter sees it.
9. **Does the step budget for AI-written code start at a PC p95 of 2 ms?** Recommended: yes, a guess at four times slower on the RK3588 within the 8 ms budget, changed once the dev board measures it.
10. **Should the four samples ship on the console as built-in games?** Recommended: no. They are small proofs and examples for the AI, kept in `game-lib/samples/` and bot-tested, never listed in the launcher.
