# Session 11 plan: 2D runtime, library core and reference game 1 (2D platformer)

Written 2026-12-11. Session 11 of [game-quality-plan.md](../game-quality-plan.md), after the session 10 plan ([session-10.md](session-10.md)) and its dog-race spike. Planned on Opus; built on Sonnet after review.

## Context

Session 10 decided the shape: a game is a **game package** (`game/1`) of data plus small TypeScript modules on the **Forge game library**. The library and the game's code run in a **Web Worker** inside an **SES compartment** at a fixed 60 Hz and send a **scene** each step; an **adapter** draws it (PixiJS 8 for 2D). Kid-mode safety is layered and the line that must hold is the page's **scene check**. Every game exposes the **bot test interface**. Recipe v2 games keep working.

The spike (`spikes/dog-race/`) proved the split with shapes only, no package, no SES compartment, no shell. Session 11 makes it real: `game-lib/`, `adapters/pixi/`, the worker and page hosts, packages in the shell, the simulator and the device app, and a hand-built original 2D platformer that sets the quality bar.

What exists to hook into: the shell keeps games as recipe versions in each mode's key/value store (`shell/src/library.ts`) and saves at `saves/<gameId>` (32 named numbers, `game-kit/src/runtime/save.ts`); `game.play` hands a recipe to the play registry (`shell/src/host/plays.ts`); the game window loads `forge-game://<playId>/` with routes for the page, `recipe.json`, `saved.json`, the asset library and the app's own files (`shell/src/host/game-paths.ts`); the game page is `device/game/main.ts`, shared by the simulator and the device app; `pnpm play` is the Babylon adapter's dev page.

## Decisions for this session

1. **Art is procedural vector art, described in data.** A game declares its **looks** (characters, enemies, items, props) as a short list of shapes with colours and simple animation roles, its **tile styles** per theme, and its **backgrounds** as parallax layers. The Pixi adapter draws them. Reasons: no images to download or license today; nothing for kid mode to screen but colours and shapes; it is a format the AI can write before the asset pipeline (session 15); and it looks clean on a 720p screen if drawn with care (flat colours, outlines, squash and stretch). Sprite-sheet assets are in the protocol and the package format from the start (session 15 fills them), but this game doesn't need them. Alternative for the owner: a CC0 2D pack (for example Kenney's "New Platformer Pack"), downloaded by the owner, recorded in `assets/library/LICENSES.md`; see "For the owner to decide".
2. **No lives and no game over.** Hearts, checkpoints and endless retries from the last checkpoint. A child shouldn't lose a world for running out of lives. Losing a level means losing all hearts; you restart at the checkpoint with full hearts.
3. **The pilot finishes every level with the invulnerability assist.** That proves every level can be finished and nothing softlocks. The bot also plays each level without the assist and reports how often it got hurt and whether it finished; that is a difficulty measure, not a pass/fail. Dead Hours' bot works the same way (god mode for the route).
4. **One page for both kinds of game.** `device/game/main.ts` asks the shell's door for `/package.json`; if the play is a package it loads the Pixi adapter (a dynamic import, so recipe games don't download Pixi) and the game host, otherwise the recipe path as today.
5. **A package is stored as one JSON bundle.** The folder form (`forge-game.json`, `text.json`, `data/`, `src/`, `assets/`) is how a game is written; the **bundle** (`*.forge.json`: manifest, text, data, sources, `game.js`, and assets as base64) is how it is stored, sent and loaded. The shell's key/value store keeps a bundle as one value, like a recipe today.
6. **Built-in games ship with the app.** The reference games live in `games/<id>/` (folder form), are built into bundles by `pnpm games:build` (and by `pnpm device:build`), and the shell lists them as adult games. Kid mode sees one only after an adult approves it (the `games` approval list), as for any adult game. Kid mode stays the stricter default.
7. **Lint each adapter to its own engine.** Today the lint lets any adapter import any engine; `adapters/pixi` may import only `pixi.js`, `adapters/babylon` only Babylon and Havok. Adapters may also import `@forge/game-lib`.

## Module layout

### `game-lib/` (`@forge/game-lib`)

Engine-neutral, no Node built-ins, no DOM types (`lib: ES2023`), linted like `game-kit`. Three entry points:

| Entry | Runs in | What |
| --- | --- | --- |
| `@forge/game-lib` (`src/index.ts`) | Worker, bot, shell, ai-service | The library games use, the package schema and checks, the scene protocol types and check, the bot |
| `@forge/game-lib/host` (`src/host/`) | Worker and page | `startWorker` (worker side) and `createGameHost` (page side). Typed against small structural interfaces (a `WorkerPort`, a clock), never DOM types, so tests run in Node |
| `@forge/game-lib/build` (`src/build/`) | Node (scripts, shell, ai-service) | Type-check, static check, strip types and join modules into `game.js`, make the bundle. Uses `typescript` in memory (a custom compiler host); never imported by the worker or the page |

```
game-lib/
  GUIDE.md                  the library guide the AI reads (session 14 puts it in the prompt)
  src/
    index.ts
    core/        loop.ts random.ts timers.ts tweens.ts events.ts state.ts math.ts
    input/       pad.ts (device pad by position, buffering, pressed/held/released)
    text/        table.ts (keys, {0} numbers, {0:time}, key arguments, plurals)
    scene/       protocol.ts check.ts (safety layer 4) builder.ts (what systems write to)
    package/     schema.ts (manifest, Zod) limits.ts bundle.ts hashes.ts load.ts text.ts (collectPackageText)
    entities/    world.ts entity.ts components.ts pools.ts tags.ts
    physics/     aabb.ts tiles.ts (tile collision, one-way, slopes) triggers.ts
    tilemap/     tilemap.ts parse.ts (ASCII rows + legend) styles.ts
    platformer/  movement.ts (feel: coyote time, jump buffer, jump cut, flutter) player.ts
    camera/      camera2d.ts (follow, dead zone, look-ahead, bounds, shake)
    looks/       schema.ts (vector looks, animation roles) states.ts (idle, run, jump, fall, hurt…)
    feel/        effects.ts (hit stop, flash, squash, dust, sparkle, confetti as named effects)
    actors/      walker.ts hopper.ts flyer.ts shell-walker.ts roller.ts boss.ts
    items/       pickups.ts hazards.ts checkpoints.ts springs.ts platforms.ts (moving, crumbling, bouncy)
    levels/      level.ts world-map.ts
    ui/          menus.ts hud.ts story.ts (panels of looks and text keys)
    audio/       sounds.ts (named sound events, music per level; built-in library names)
    save/        save.ts (4 KB, numbers, booleans, short ids; damaged = fresh start)
    progress/    currencies.ts unlocks.ts difficulty.ts (assists) endings.ts
    game/        define-game.ts (defineGame, the game loop that ties systems together)
    bot/         interface.ts play.ts checks.ts pilot-platformer.ts reach.ts
    host/        worker.ts (lockdown, compartment, endowments, step loop, budget)
                 page.ts (create the worker, input, watchdog, scene check, test hook bridge)
                 messages.ts (the worker ↔ page protocol, checked on arrival)
    build/       compile.ts (type-check, strip, join) static-check.ts bundle-folder.ts
  types/forge-lib.d.ts      what `import … from "forge:lib"` means to TypeScript (generated)
```

### `adapters/pixi/` (`@forge/adapter-pixi`)

```
adapters/pixi/
  src/
    index.ts        createPixiRenderer(host, options) → { init(levelScene), draw(frame), destroy() }
    looks.ts        vector looks → Pixi Graphics, cached per look; animation roles per state
    tiles.ts        tile layers → one cached texture per 16×16-tile chunk; autotiled edges
    backgrounds.ts  parallax layers (sky gradient, hills, clouds, mountains, trees, stars)
    text.ts         HUD and world text by key (already formatted by the host from text.json)
    effects.ts      particles and screen effects for the named effects
    camera.ts
    sound.ts        Web Audio for named sounds and music (the built-in library files)
  dev/              the browser dev page (port 5176): lists packages, plays one, fps and debug overlay
```

It may import only `pixi.js` and `@forge/game-lib`. It never sees a game's code or data, only scenes.

### `games/` (new workspace folder, not a package)

```
games/
  tsconfig.json             maps "forge:lib" to game-lib/types/forge-lib.d.ts
  lumi/                     the reference platformer (folder form of game/1)
    forge-game.json  text.json  data/*.json  src/*.ts
```

Lint area `games`: imports only `forge:lib`, `forge:lib/*` and relative paths; the same banned forms as the static check, so mistakes show in the editor. `pnpm games:build` builds every game into `.forge/games-built/<id>.forge.json` (gitignored) and fails on any check.

## The scene protocol

Two kinds of message from the worker, both plain data, both checked by the page before the adapter sees them.

**`level` (once per level):**

| Field | What |
| --- | --- |
| `size` | Width and height in tiles; 1 world unit = 1 tile; the view is 32 × 18 tiles at 40 px |
| `tiles` | Layers of tile codes (`Uint8Array` per layer, row-major), with a style per code from the game's `tiles.json` (solid, one-way, spike, ice, cloud…) |
| `tileStyles` | Per code: fill and edge colours, top strip (grass, snow, sand), pattern (bricks, dots, crystals). Checked against the looks schema |
| `looks` | The vector looks this level uses (from `looks.json`), or sprite sheets (session 15) by manifest name |
| `background` | Sky colours and parallax layers (kind, colours, factor, seed) |
| `music` | A built-in library music name, or none |

**`frame` (every step):**

| Field | What |
| --- | --- |
| `camera` | `x`, `y`, `zoom`, `shake` |
| `sprites` | `{ id, look, x, y, flip, rotation, scale, state, alpha, z, tint? }`; `state` drives the look's animation roles (idle, run, jump, fall, hurt, hit, attack, special) |
| `tileEdits` | Tiles that changed (a crumbled block, an opened gate) |
| `texts` | `{ slot or world position, key, args }`, args numbers or keys; slots: `hud-left`, `hud-right`, `centre`, `banner`, `dialog`, `menu`, `bottom` |
| `hud` | Icons with counts: `{ look, count }` (hearts, sparks, stars) |
| `effects` | One-shot named effects at a position: `dust`, `sparkle`, `pop`, `confetti`, `splash`, `flash`, `squash` |
| `sounds` | Named sounds this step (built-in library names, or the manifest's) |
| `overlay` | Fades and the dim behind a menu |

The scene check (`game-lib/src/scene/check.ts`, extending the spike's):

- text only as a key in `text.json`, args only finite numbers or keys;
- looks, tile styles, effects, sounds and music only from the package's manifest and `looks.json`, or the built-in library;
- numbers finite and within sane bounds (positions within the level, at most 1,000 sprites, 64 texts, 32 effects and 16 sounds a frame);
- anything else is dropped and counted; more than 600 faults in a play ends it as "this game stopped" (a game that keeps trying is broken or hostile).

## The worker host, SES and the budget watchdog

**Worker side** (`game-lib/src/host/worker.ts`, the worker's only entry):

1. `import "ses"` then `lockdown({ errorTaming: "safe", overrideTaming: "severe", consoleTaming: "safe" })`. `ses` is pinned to 2.4.1.
2. Remove what a game has no use for from the worker's global and its prototypes: `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`, `indexedDB`, `caches`, `Worker`, `SharedWorker`, `OffscreenCanvas`, `BroadcastChannel`, `navigator`, `Date`, `performance.mark`. The host keeps private references to `postMessage` and `performance.now` before removing them.
3. Wait for `start` from the page: the bundle's `game.js`, data, text keys (not the strings: the worker never needs them), save, seed, assist settings and whether the test interface is on.
4. Evaluate `game.js` in a `new Compartment({ globals })`: the only globals are `forge` (the library's public API, hardened), `console` (dev builds only; a no-op otherwise) and nothing else. `Math.random` and `Date` don't exist in it; the library has a seeded random and the game clock.
5. `game.js` is a module table: `{ "src/main.ts": function (require, exports) { … }, … }`. The host's `require` resolves only `forge:lib`, `forge:lib/<system>` and the table's own modules; anything else throws.
6. Step loop as in the spike: the page sends the pad each frame, the worker runs fixed 1/60 s steps (at most 4 per message) and posts one `frame` scene.
7. **Budget:** each step is timed. A step over 8 ms is an overrun; 30 overruns in a row, or any single step over 250 ms, and the worker posts `stopped` and stops stepping. Library counts are capped (entities 2,000, sprites 1,000, timers 500).

**Page side** (`game-lib/src/host/page.ts`):

- Creates the worker, sends `start`, posts input each animation frame, checks every message (`messages.ts`: known type, right shape), runs the scene check, formats text from `text.json`, and hands the result to the adapter.
- **Watchdog:** if no `frame` arrives for 500 ms while the page is visible (30 frames), the worker is terminated and the game ends with "this game stopped" (`exit("error")`), the same as a renderer crash today. `stopped` from the worker does the same.
- Passes `save` messages (checked: at most 4 KB) to the game API, and `exit`.
- Pauses stepping while the shell's pause is on and while the page is hidden.

**CSP.** The game page forbids eval (`script-src 'self'`; Pixi through `pixi.js/unsafe-eval`). The worker's script needs eval for the compartment, so the shell's `forge-game://` handler sends the worker script with `script-src 'self' 'unsafe-eval'; connect-src 'none'; default-src 'none'`, and every other response with the page policy. A test checks which response gets which header.

## The package loader and its checks

`checkPackage(bundle, { mode })` in `game-lib/src/package/load.ts`, run by the shell when a package is stored and again when it is played, and by `pnpm games:build`:

1. **Shape:** the bundle parses; the manifest passes its Zod schema (unknown fields rejected); `format` is `game/1`; the library major is not newer than ours.
2. **Limits:** code 200 KB, one data file 256 KB, text 64 KB and 2,000 keys, assets 20 MB, the bundle 32 MB. Over a limit is rejected, not clamped.
3. **Hashes:** every module, data file, asset and `game.js` matches its sha256 in the manifest.
4. **Data:** each data file passes the library schema the manifest names for it (`platformer.level`, `looks`, `tiles`, `world-map`, `story`…).
5. **Text:** `title` and `description` in the manifest equal `text.json`'s `game.title` and `game.description`; `collectPackageText` returns every string (for the filter: the shell runs the strict filter on it in kid mode, the AI service runs it on every package it makes in session 14).
6. **Code:** the static check (below) on `game.js` and every module in `src/`.
7. **Owner:** `madeIn` comes from the shell, never from the bundle; the shell overwrites it.

**The static check** (`game-lib/src/build/static-check.ts`, parses JavaScript and TypeScript with `typescript`'s parser):

- imports only `forge:lib`, `forge:lib/<system>` and the package's own modules; no `require` other than the host's; no dynamic `import()`;
- none of these anywhere, as an identifier, a property name or a string: `eval`, `Function`, `globalThis`, `self`, `window`, `document`, `constructor`, `prototype`, `__proto__`, `__defineGetter__`, `__lookupGetter__`, `postMessage`, `importScripts`, `fetch`, `XMLHttpRequest`, `WebSocket`, `Reflect`, `Proxy`, `with`, `debugger`;
- no template literals at all, tagged or not (no strings are built);
- every string literal is a text key in `text.json` or a short id (`/^[a-z0-9._-]{1,40}$/`) that is not one of the banned names above;
- no regular-expression literals (they can hold text).

## The game renderer page chooses recipe or package

- The shell's `game.play` answer gains `kind: "recipe" | "package"` and either `recipe` or `package` (the bundle). The play registry keeps whichever it is.
- `forge-game://<playId>/` gains `/package.json` (the bundle for a package play; 404 for a recipe play) and the worker script route (`/worker.js` in dev, a flat `/assets/worker-<hash>.js` packaged). `recipe.json` stays as is.
- `device/game/main.ts` fetches `/package.json`; if present it imports `@forge/adapter-pixi` and `@forge/game-lib/host` and starts the package; otherwise it runs the recipe path unchanged. Lint lets the device's game page import the Pixi adapter (as it does Babylon's).
- `isRuntimePath` in `game-paths.ts` adds `game-lib` and `adapters/pixi` sources for the dev server; the packaged door is unchanged (flat `/assets/`).

## The shell stores packages per mode

- `library.ts`: a version is either a recipe or `{ kind: "package", bundle }`. Both are checked when saved and when loaded; a version that fails is left out of every list, as today. Packages use the same id, title, `madeIn`, head and undo.
- **Built-in games:** the host passes the shell a read-only list of built-in bundles (from `.forge/games-built/` in development, from the app's resources when packaged). They appear as adult games with ids `builtin-<id>`, can't be refined, undone or deleted, and reach kid mode only through the `games` approval list. In kid mode an unapproved built-in is "not found", like any adult game.
- **Saves:** package saves are kept at `saves/<gameId>` in the store of the mode the game is played in, as today, but checked by the package rule: at most 4 KB of JSON, values only finite numbers, booleans and short ids, keys short ids, nesting at most 3 levels. Damaged or over-limit data is a fresh start. Recipe saves keep their 32-number rule.
- Kids can refine only kid-made packages (refining packages is session 14's work; the rule is enforced now). The time limit counts package play the same way.

## `pnpm play` lists packages

`pnpm play` runs a small script (`scripts/play.ts`) that starts both dev pages: the Babylon page at 5173 (recipes, as today) and the Pixi page at 5176. The 5173 picker gains a "2D games" list that links to 5176. The Pixi page lists the built-in games (`games/`, built on the fly by a Vite plugin using `@forge/game-lib/build`) and AI-made packages in `.forge/games/`, plays one with keyboard or gamepad, and shows an fps and frame-time overlay. It is a dev tool and never ships, so it exposes `window.__forge` (the test interface, frame times) for Playwright and the browser pane without a test preload. Launch entries: `play` (both pages) and `play-2d` (5176 alone).

## The test-hook preload

- A separate preload, `device/electron/game-test-preload.ts`, exposes `forgeGameTest` (start a level, step, status, pilot, facts, scene, frame times) by relaying to the page host, which relays to the worker's test interface.
- Shell main decides with one pure function, `testHookAllowed({ packaged, release, mode })` in `shell/src/host/`: true only when the app is not packaged, the build is not a release build (`FORGE_RELEASE` unset at build time; the device build always sets it for release images), and the mode is adult. The mode comes from the shell's state, never from a request or a URL.
- Main picks the preload when it opens the game window: the test preload only when allowed, the normal one otherwise. The page enables test mode only if `window.forgeGameTest` exists; the worker accepts test messages only if `start` said so. Game code is in the worker and can't reach either.

## The bot

- `game-lib/src/bot/` takes over from the spike: the `GameUnderTest` interface (`levels`, `start`, `step`, `status`, `pilot`, `facts`, `scene`), `playLevel`, and checks: no exception; a safe start (standing still for 2 s takes no damage); each level won by the pilot with the invulnerability assist; no softlock (progress, the farthest point reached along the level's route, must rise within 10 s); the step budget; every text key, look, sound, tile style and data file a game uses exists.
- **Platformer pilot:** a reach graph built by simulating the real movement code from each standable tile with a few input patterns (walk, run, jump and hold, jump and release early, drop through, flutter), recording where each lands. A* over the graph to the level's goal through its checkpoints. The pilot replays the pattern for each edge and re-plans when it lands somewhere else (pushed by an enemy, a moving platform). Moving and crumbling platforms are handled by waiting at the edge until the simulated jump lands.
- **Game hints:** a game can export `bot` hooks for what the pilot can't plan: the boss fight (stand here, jump when this is true), a switch to press first. Lumi uses them only for the boss.
- **Difficulty report:** each level also played without the assist: finished or not, hurt count, time. Printed by `pnpm games:test` and kept out of pass/fail.
- Headless: the bot loads a bundle in Node through the same worker host code (with SES lockdown and the compartment), driven directly instead of through `postMessage`.

## The game: *Lumi and the Lost Lanterns*

Original characters, names, world and story. Gentle, bright and readable; no scary content, no defeat by falling short (endless retries).

**Story.** Lumi is a small glow-bug who lives on Glimmer Hill, where the Great Lantern lights up the four lands every night. One evening Grumblecloud, a grumpy storm cloud, puffs out the Lantern and carries its sparks up to his keep in the sky. Lumi sets out through Mossy Meadows, Coral Coast, Frosty Peaks and the Cloud Kingdom to bring them back. At the top it turns out Grumblecloud was only lonely up in the dark; Lumi relights the Lantern, and Grumblecloud gets to watch the lights from Glimmer Hill with everyone. Told in three picture panels at the start and three at the end, a line of text each, plus one panel when each world begins.

**Hero.** Lumi: round body, big eyes, two small wings, antennae with a glow tip, a glowing tail. Runs, jumps (hold for higher), **flutters** (hold A while falling to drift down slowly), stomps enemies. Three hearts (five in Helper mode).

**Controls.** D-pad moves, A jumps and flutters, B runs faster when held (optional; levels are designed to be finished without it), Start pauses, Select leaves the game (the shell's rule).

**Levels (12, about 3 to 4 minutes each on a first play, 40 to 55 minutes in all):**

| World | Level | What's new (the twist) |
| --- | --- | --- |
| 1. Mossy Meadows | 1-1 First Steps | Run, jump, sparks; a slow, wide-open start with signs that show the buttons |
| | 1-2 Bumble Hollow | First enemies: Bumblers (slow beetles you stomp); the first checkpoint lantern |
| | 1-3 Treetop Way | Springy mushrooms and one-way branches; the first hidden path |
| 2. Coral Coast | 2-1 Sandy Steps | Snapcrabs: walk sideways and hide in their shell (can't be stomped while hidden) |
| | 2-2 Tide Pools | Bobbing driftwood (moving platforms) over gaps; gentle water that bounces you out with a heart lost |
| | 2-3 Lighthouse Climb | A tall vertical level; gusts of sea wind push you sideways (flutter matters) |
| 3. Frosty Peaks | 3-1 Slippy Slopes | Ice: low grip; snow bunnies that hop |
| | 3-2 Snowball Valley | Rolling snowballs from snow piles, timed jumps; crumbling ice blocks |
| | 3-3 Crystal Caves | A dark cave: Lumi's glow lights a circle around her; glowing crystals show the way |
| 4. Cloud Kingdom | 4-1 Puffy Path | Bouncy clouds, flying Puffkins that drift in waves |
| | 4-2 Thunder Tower | Lightning hazards that warn before they strike, moving platforms, all twists together |
| | 4-3 Grumblecloud's Keep | The boss: three phases (rain drops you dodge, puff platforms you bounce on to reach his head, a final wind phase); he never "dies", he gets tired and sulks, then the ending |

**Difficulty curve.** Each world opens easy and ends on its hardest level; every level introduces one thing in a safe place first, then tests it, then combines it with what came before. Checkpoints about every 60 seconds of play. Level 4-2 is the hardest non-boss level.

**Collectibles and secrets.** Sparks (the coins) everywhere; three **star lanterns** hidden in each level (behind a fake wall, up a hidden spring, at the end of a flutter path), shown on the world map as 0 to 3 stars.

**Unlocks and currency.**
- Each level unlocks the next on the world map; each world unlocks the next.
- Sparks buy things at **Mira's Stall** on the world map: four colours for Lumi and four hats (leaf, shell, bobble hat, crown). Cosmetic only.
- **Starlight Garden**, a bonus level, opens at 24 star lanterns; finishing it gives the golden glow colour.
- The ending opens a "Thank you for playing" panel and the stall's last hat.

**Helper mode** (an option on the pause menu, the library's difficulty system): five hearts, enemies 25% slower, and after three tries at a level a "skip ahead" choice. Off by default; nobody is told they're doing badly.

**Data, not code.** About 90% of the game is data:

| File | What |
| --- | --- |
| `data/levels/*.json` (13) | Each level: an ASCII map (rows of characters) with a legend, the theme, music, background, checkpoints, star-lantern places, enemy and platform settings, signs (text keys) |
| `data/world-map.json` | Nodes, paths, unlock rules, the stall |
| `data/looks.json` | Lumi, enemies, items, props, the boss, the stall keeper, as vector looks |
| `data/tiles.json` | Tile styles per theme (meadow, coast, peaks, cave, clouds, tower, keep, garden) |
| `data/story.json` | The panels: looks, positions and text keys |
| `data/shop.json` | Items, prices, unlock conditions |
| `data/tuning.json` | Movement feel, enemy speeds, Helper mode values |
| `text.json` | Every string: menus, signs, story, names, HUD |

Code (`src/`, target under 600 lines): `main.ts` (`defineGame` with the levels, map, shop and story), `boss.ts` (Grumblecloud's phases), `wind.ts` and `dark.ts` (the two level effects the library doesn't have yet, written as small systems; anything reusable moves into the library in later sessions), `bot.ts` (boss hints).

**Sound and music.** The built-in library: `jump`, `boing` (springs), `pickup` and `sparkle` (sparks, stars), `pop` (stomp), `hurt`, `win`, `lose`, `swoosh` (flutter), `gate-open`, `ding`; music `happy-tune` (meadows, coast), `forest-walk` (peaks, caves), `calm-track` (clouds), `surf-rock` (boss).

**Readable for a child:** big friendly shapes, high contrast between the world and the things you touch (hazards are always red-and-white or spiky), short words on signs (and a picture of the button), a hint arrow after 20 s without progress, never more than one new idea at once.

## Kid-mode tests (CLAUDE.md rule 3)

Each is a Vitest test unless marked otherwise.

**Scene boundary (layer 4)** — `game-lib/src/scene/check.test.ts`
1. A raw string as a text key is dropped and counted.
2. An unknown key is dropped and counted.
3. A string argument (not a number or a key) is dropped and counted.
4. A key argument that isn't a key is dropped and counted.
5. A sprite with a look not in the package's `looks.json` (or the built-in library) is dropped and counted.
6. A sound, music or effect name not in the manifest or the built-in library is dropped and counted.
7. Non-finite or out-of-bounds numbers, and over-cap counts (sprites, texts, effects, sounds), are dropped and counted.
8. Garbage messages (null, strings, wrong types) give an empty scene and a fault.
9. More than 600 faults in a play stops the game with "this game stopped".

**Package loader** — `game-lib/src/package/load.test.ts`
10. Unknown manifest fields are refused.
11. Each limit (code, data file, text size, key count, assets, bundle) refuses at one over.
12. A changed module, data file, asset or `game.js` (hash mismatch) is refused.
13. A data file that fails its schema is refused.
14. A newer library major is refused.
15. A manifest title or description that differs from `text.json` is refused.
16. `collectPackageText` returns every string in `text.json`, the title and the description, and nothing in the bundle can show text that it misses (a test walks the bundle).
17. `madeIn` in a bundle is ignored: the shell sets it.

**Static code check (layer 5)** — `game-lib/src/build/static-check.test.ts`
18. Each banned name is refused as an identifier, as a property (`a.constructor`), and as a computed property string (`a["constructor"]`): one case per name in the list.
19. A dynamic `import()` is refused.
20. An import from anywhere but `forge:lib…` and the package's own modules is refused (`"pixi.js"`, `"node:fs"`, `"../../shell"`, a URL).
21. A template literal is refused, tagged or not.
22. A string literal that is not a text key or a short id is refused (`"Hello"`, `"a b"`, a 41-character id).
23. A regular-expression literal is refused.
24. The reference game passes.

**Worker and compartment (layers 2 and 3)** — `game-lib/src/host/worker.test.ts` (Node, with SES)
25. Game code sees none of `fetch`, `self`, `globalThis` escapes, `postMessage`, `Date`, `Math.random`, `navigator`, `importScripts` (each reached for, each undefined or throwing).
26. `(function(){}).constructor("return this")()` and the other `Function` routes give the compartment's tamed `Function`, never the worker's global.
27. `require` of anything but the library and the package's modules throws.
28. Changing a built-in prototype throws (lockdown).
29. A step over 8 ms 30 times in a row stops the worker (`stopped` sent; a fake clock).
30. A single step over 250 ms stops the worker.
31. Library caps (entities, sprites, timers) hold: over the cap is refused, not a crash.

**Page host** — `game-lib/src/host/page.test.ts` (a fake worker)
32. No frame for 500 ms (visible page) terminates the worker and exits with "this game stopped".
33. `stopped` from the worker does the same.
34. A message of unknown type or shape is dropped and counted.
35. Test messages are never sent to the worker unless the page was started with the test bridge.
36. A save over 4 KB from the worker is dropped, not passed on.

**Saves** — `shell/src/package-saves.test.ts`
37. Damaged JSON is a fresh start.
38. Over 4 KB is a fresh start (on load) and refused (on save).
39. Wrong value types (strings that aren't short ids, objects too deep, non-finite numbers) are a fresh start.
40. Kid and adult saves of the same game never mix.
41. Recipe saves still follow the 32-number rule (existing tests keep passing).

**Shell and library** — `shell/src/shell.test.ts`, `library.test.ts`
42. Kid mode lists a package only if kid-made or adult-approved.
43. An unapproved built-in game is "not found" in kid mode, in the list and in `game.play`.
44. Approving a built-in makes it playable in kid mode; un-approving hides it again.
45. A package that fails `checkPackage` is left out of every list and can't be played, in both modes.
46. Kid mode has no way to store a package in this session (no request stores one); from session 14 the only way in is the AI service's checked build, which runs the strict filter on `collectPackageText`. A test proves no kid-mode request stores a package.
47. Kids can't refine, undo or delete a built-in or an adult package; nobody can refine, undo or delete a built-in.
48. The kid time limit counts package play, and `play.check` stops it when time is up.
49. `game.play` re-checks the approval and the package at launch.

**Game door and windows** — `shell/src/host/game-paths.test.ts`, `plays.test.ts`
50. `/package.json` is served only for a package play the shell issued; a recipe play gets 404; an unknown play id gets nothing.
51. Traversal and odd paths around the new routes are denied (existing cases extended).
52. The worker script response carries the worker CSP (eval allowed, no connections); every other response carries the page CSP (no eval).

**Test hook** — `shell/src/host/test-hook.test.ts`, plus window-option tests in `device/` and `simulator/`
53. `testHookAllowed` is false in kid mode, false when packaged, false for a release build; true only for adult, unpackaged, non-release (all eight combinations).
54. The device app and the simulator pick the test preload only when it is allowed, and the mode they pass is the shell's state, not anything from a request.
55. A release image's build (`pnpm device:build --release`) contains no test preload file (`tests/os.test.ts` style check on the build output).

**End to end** (Playwright, `pnpm games:e2e`, not in `pnpm check`; the existing simulator test hooks)
56. In the simulator, kid mode: Lumi is not listed until approved; once approved it plays, and Select leaves it; the time limit stops it.

## Build order (small commits)

Each step ends with `pnpm check` green.

1. `chore:` `game-lib/` and `adapters/pixi/` skeletons, workspace, Vitest projects; lint areas (`game-lib` like `game-kit`, `games`, each adapter to its own engine, adapters may import `game-lib`); architecture test cases.
2. `feat(game-lib):` core: fixed-step loop, seeded random, timers, tweens, events, state and flags, math.
3. `feat(game-lib):` text table and formatting; scene protocol types; scene check with tests 1–9.
4. `feat(game-lib):` package schema, limits, hashes, bundle, `checkPackage`, `collectPackageText`, tests 10–17.
5. `feat(game-lib):` static code check and the build step (type-check, strip, join into a module table), tests 18–23.
6. `feat(game-lib):` worker host with SES lockdown, compartment, endowments, step loop and budget; tests 25–31; `ses` pinned.
7. `feat(game-lib):` page host: messages, watchdog, scene check, save size, test bridge; tests 32–36.
8. `feat(adapter-pixi):` renderer: camera, vector looks, tile layers, backgrounds, text, HUD icons, effects, sounds; the dev page at 5176 playing a tiny test package; launch entry `play-2d`.
9. `feat(game-lib):` entities, components, pools, tags; 2D collision with tiles, one-way platforms and triggers.
10. `feat(game-lib):` tilemap from ASCII rows and a legend; tile styles.
11. `feat(game-lib):` platformer movement (the kit's tuned feel moved over, plus flutter), player, 2D camera, animation states, game-feel effects.
12. `feat(game-lib):` actors (walker, hopper, flyer, shell-walker, roller, boss phases), pickups, hazards, checkpoints, springs, moving, crumbling and bouncy platforms.
13. `feat(game-lib):` levels and the world map; menus, HUD and story panels; sounds and music.
14. `feat(game-lib):` saves (4 KB), currencies, unlocks, difficulty assists, endings; `defineGame`.
15. `feat(game-lib):` bot: interface, `playLevel`, checks, reach graph and platformer pilot.
16. `feat(games):` Lumi skeleton: manifest, text, looks, tiles, World 1 (three levels), world map; `pnpm games:build` and `pnpm games:test`; test 24.
17. `feat(games):` World 2.
18. `feat(games):` World 3 (with the dark-cave effect).
19. `feat(games):` World 4, the boss, the ending, Starlight Garden, the stall.
20. `feat(shell):` packages in the library, built-in games, approvals, `game.play` for packages, package saves; tests 37–49.
21. `feat(shell):` the game door: `/package.json`, the worker route, CSP headers, the play registry; tests 50–52; the device game page chooses recipe or package.
22. `feat(device):` the test-hook preload and `testHookAllowed`; tests 53–55.
23. `feat:` `pnpm play` starts both pages and lists packages; launch entry update.
24. `test:` the simulator end-to-end run (56) and the fps measurement.
25. `docs:` `game-lib/GUIDE.md` (the AI's guide: every system, its data, a short example each), `architecture.md`, `decisions.md`, `design.md`, `recipe-format.md` pointer, CLAUDE.md edits (written to `docs/plans/session-11-claude-md.md` if refused).

Steps 16 to 19 come after the library so the game exposes what the library lacks; anything a level needs that the library doesn't have goes into the library in its own commit first.

## Measuring 60 fps

- The Pixi dev page records every frame's time and the worker's step times; `window.__forge.perf()` returns the mean, the 95th and 99th percentile frame times and the share of frames over 16.7 ms for the last N seconds.
- **Run:** play each world's busiest level with the pilot driving for 60 s at 1280×720 in the app's browser pane, then again with Chromium's 4× CPU throttle (a rough stand-in for the handheld). If Playwright is not installed, the browser pane and the simulator do it; Playwright is the owner's call (it downloads a browser).
- **In the simulator:** `FORGE_PERF=1 pnpm simulator` logs the same numbers when a game ends.
- **Pass:** a 95th-percentile frame time at or under 16.7 ms and at most 1% of frames over 20 ms, at 1280×720 on the PC. The throttled numbers are reported, not gated. The real gate is the dev board.

## Risks

| Risk | What we do |
| --- | --- |
| Vector looks look cheap | Spend the time on a few looks done well (outlines, highlights, squash and stretch, eyes that blink); a CC0 pack is the fallback (owner's call) |
| The reach-graph pilot can't handle moving platforms or the boss | It waits at edges and re-plans; game hints for the boss; a level the pilot can't finish isn't done |
| SES lockdown breaks a library or Vite's worker code | The worker imports only the library; Vite's dev worker preamble runs before `lockdown()`; the spike already ran under `lockdown()` |
| One frame of lag feels slow in a platformer | Measure input-to-scene delay; if over 25 ms, step on input arrival (already the spike's design) and render the newest frame immediately; last resort, run the step on the page thread for the dev board |
| `typescript` in the shell's main process is heavy | Only `@forge/game-lib/build`'s static check needs it there, loaded lazily on the first package store or play; the worker and the page never load it |
| The session is very large | The build order makes each step shippable; if time runs short, World 4 and Starlight Garden come last and can move to a short follow-up session, with the done criteria for Worlds 1–3 met first |

## For the owner to decide

1. **Art:** procedural vector art (planned) or a CC0 2D sprite pack you download (for example Kenney's "New Platformer Pack"); the code supports both.
2. **Playwright** as a dev dependency for the fps runs and the end-to-end test (it downloads a Chromium build of about 150 MB). Without it, the measurement uses the app's browser pane and the simulator.
3. The game's name and hero (*Lumi and the Lost Lanterns*), if your daughter would like to choose.
