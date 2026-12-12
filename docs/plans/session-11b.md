# Session 11b plan: playtest fixes and real level depth for the platformer

Written 2026-12-12. A session between 11 and 12 of [game-quality-plan.md](../game-quality-plan.md), from the first playtest of *Lumi and the Lost Lanterns* ([playtests/lumi-1.md](../playtests/lumi-1.md)). Planned on Opus; the coordinating session reviews this plan and may switch the build to Sonnet.

## What the playtest found, and why

1. **Hidden-area tiles look broken.** Two causes, both in the data and the library, not just Lumi:
   - The "fake water wall" in the screenshot is **water**, not a secret. Lumi's `lagoon` chunk fills rows above the ground with `w` and nothing holds it in, so water stands in the air with a wave on top. The coins and lanterns placed in it parse as empty tiles, so the block also has holes. Nothing checks that water sits in a basin.
   - The land version is the **fake wall** (`f`): it draws exactly like solid ground, grass top included, but has no top you can stand on. Lumi's "secret" gadget is a free-standing 6 × 3 block of `f` on open ground, so it looks like a ledge you should be able to climb.
2. **Stuck at Mira's Stall.** The stall leaves only with B, the hint says "Press B to go back", and on a keyboard B is J, which nothing tells you. The worker never knows which input is in use, so no hint can be right for everyone. Other screens have the same problem: the story says "Press A", the title "Press A to start", and pause and results have no visible way back at all.
3. **Levels are alike.** Every Lumi level is one screen tall (18 rows), about 180 tiles wide, built from chunks that all start and end on the same ground row. That makes every level a flat corridor: one route, no vertical play, no set piece, and the library has nothing (switches, slopes, auto-scroll, rooms, hazards) a level could be built around.
4. **Background depth.** Three or four layers, no haze, nothing in front of the play area, and the layers do not move vertically (all levels were one screen tall, so it never showed).

## Research summary

The full write-up, with sources, is `docs/research/platformer-level-design.md` (written in this session from web research). What it means for the library:

| Finding | Sources (numbers in the research doc) | What Forge does with it |
| --- | --- | --- |
| **One idea per level, in four beats**: shown somewhere safe, used harder, twisted, then a last test of mastery; dropped after. The 1980s rule was "use one element three times" (basic, developed, combined) | GMTK and Hayashida on 3D World [1-4]; Iwata Asks on the first Super Mario Bros. [5] | A level names its `signature`; the depth check wants it used in at least four places, the first with no pit or hazard nearby. The guide teaches the four beats |
| **Routes stacked at different heights.** The high route is harder to stay on and holds the rewards; falling drops you to a slower route instead of killing you; one-way pieces split routes and join them again before the set pieces | Koncewicz on Sonic [16]; a path analysis of the first Sonic game [20]; Sonic 3 transitions [18] | Routes are counted by the depth report; a new check wants a fall from a high route to land on a lower route, not in a pit; the harder route carries a lantern or a shortcut |
| **Pacing**: short goals of about 30 s inside a level with a middle and a long goal; tension then relief; short "rhythm groups" (5 to 20 s) joined by rest areas. Placing platforms at random gives flat levels | Yasuhara interview [19]; Smith et al., rhythm-based generation [23] | The guide's level recipe: stretches of 10 to 30 s separated by rest spots; a breather after every set piece. The depth report shows the longest stretch with no checkpoint |
| **Length**: Mario stages allow about 2 to 6 minutes and are cleared in about 1 to 2; Sonic acts run about 1 to 4 minutes; usually one checkpoint, more in long levels | Mario timer data [24], checkpoints [25], Sonic time limits [27] | The challenge table below: 40 to 90 s at challenge 1 up to 150 to 260 s at 5, one checkpoint per 60 to 90 s |
| **Momentum** is a few devices (slopes, springs, boosters, water and fans that slow you), not full 360° physics, which needs angle sensors and collision layers | Koncewicz [16]; Sonic Physics Guide [21][22] | 45° slopes with downhill speed, plus the springs and water already there. No loops, conveyors or boosters this session (listed as later) |
| **Switches and timers**: a timed switch turns space into a race, its countdown heard and seen; on/off switches flip two sets of blocks; losing control of *when* a toggle happens makes it harder; a beat clock can drive a whole level | SMB3 lessons [14]; ON/OFF switch [28]; Wonder interviews [10] | Switch blocks in `toggle`, `timed` and `beat` modes, with sound and blinking, never text |
| **Auto-scroll and chases** raise intensity but take away the player's pace; never leave a collectible behind the scroll; at most one per world | SMB3 [14]; Sonic 3 and Sonic 2 forced scenes [27] | `scroll` and `chase`, one per world in Lumi; the depth check flags a lantern the scroll passes before the pilot can reach it |
| **Hazards and enemies**: each alone first, then developed, then combined (enemy plus gap, enemy plus slope); timed hazards that make you wait need a window the slowest player can use | SMB3 [14]; Iwata Asks [5]; Sonic [16]; Dahlskog and Togelius [29] | Spinners, swings, saws, crushers, geysers and enemy formations as data; helper mode slows them |
| **Secrets are hinted, never invisible**: coin trails trace the jump arc and lead off-screen, an open ceiling hints at a sky route, a wall that looks different may be fake; a fixed, known count per level | SMB3 [14]; Wonder tips [13]; Sonic [16][20] | Secret walls draw cracks and shimmer; dewdrop trails as the guide's way of pointing at a secret; three lanterns a level as now |
| **Identity**: each zone has its own palette, parallax, music and a few gimmicks of its own; a returning theme's second act adds something new; colour shifts after a tense part | Sonic 3 [18]; Sonic Mania [26]; SMB3 worlds [15] | A world's levels share a theme and background but each has its own signature; more parallax, haze and a foreground per world |
| **One level for every skill level**: safe low routes, generous checkpoints and helpers for beginners; high routes, secrets and self-set challenges for strong players; a "show me" guide after a few failures; characters that can't be hurt | Iwata Asks on Super Guide [6][7][31]; Wonder [10][11]; NSMB [8] | Helper mode stays (more hearts, pits return you to safe ground, slower enemies) and now also slows hazards, auto-scroll and timers. A "show me" playthrough by the pilot is a later idea, noted in the guide |

## Library additions (`game-lib/src/platformer/`)

Everything is data in the level file, so the AI can write it in session 14; the code stays one line (`definePlatformer`). Each new thing gets a schema, the simulation, the scene (looks the game names), the pilot's handling, a test, and a guide entry.

### Fixes

| What | Change |
| --- | --- |
| Water | `parseLevel` fills a pickup, enemy or sign that sits between water tiles with water (it inherits from its neighbours), so no holes. A new **level check** refuses water that isn't held: each water tile's left, right and lower neighbours must be water, a solid tile or the level edge. The adapter draws water only inside its tiles: the surface wave is drawn inside the top tile, never above it. |
| Secret walls (`f`) | A secret wall is now **solid on top** (you can stand on it, like a one-way platform whose top is always on) and passable from the side and below. It draws with a **hint**: fine cracks and a slow shimmer from the theme's `accent` (style code `8`, which themes may set; a default crack is drawn when they don't). The level check refuses a secret wall that touches no real solid tile (a secret must be part of a wall, never a free-standing block). |
| Button hints | Text can name a **button** as an argument: `{ "button": "b" }`. The worker never knows the input; the **page** formats it with the input in use: on a keyboard the key name ("J", "Space", "Enter", "Esc"), on a gamepad the button by position ("A", "B", "Start"), on the device its button name. The page tracks the last input source (keyboard event, gamepad change, device button). `ui.back` becomes "{0} Back", `ui.start` "Press {0} to start", and so on. |
| Back on every screen | Every menu screen (stall, map, pause, story, results, title) has a visible way back: a hint naming the back button and, in lists, a last item "Back" that A also chooses. On a keyboard **Esc and Backspace act as B** on the 2D page. The title screen's back leaves the game (the runtime already has `exit`). See "For the owner to decide" for Esc in the simulator. |
| Text that names a button literally | The package check refuses `text.json` strings with a bare button name after "Press" or "hold" ("Press B"), so a hint can only name a button through `{0}`. |

### New level parts

| Part | In the level file | Notes |
| --- | --- | --- |
| **Bigger levels** | `rows` up to 120 high and 600 wide (from 100 × 200); the camera already follows in both axes | Tile drawing is chunked, enemies sleep out of view, so size costs little; `pnpm games:fps` proves it |
| **Pieces layout** | `layout: { width, height, pieces: [{ x, y, rows }] }` as an alternative to `rows`: rectangular ASCII pieces placed on an empty grid, later pieces over earlier ones | A 400 × 60 level is 24,000 characters; pieces let the AI (and Lumi) write a level as a few dozen small, named parts. The schema expands it to rows before any check |
| **Slopes** | `/` and `\` (45°, codes 9 and 10) | Feet follow the slope; running downhill adds speed up to `slopeSpeed` (new tuning, default 13 tiles/s, above `runSpeed`), uphill slows; jumping off a slope keeps the speed. Enemies walk them. Only 45°: simple to collide, clear to read. Momentum is what lets a downhill dash clear a long gap or reach a high route |
| **Switch blocks** | `{` solid while its colour is on, `}` solid while it is off (codes 11, 12); `switches: [{ x, y, color, mode, seconds }]` with `mode` `toggle` (hit it again to flip back), `timed` (on for `seconds`, then back, with a ticking sound and blinking blocks) or `beat` (flips every `seconds` by itself, no switch needed) | Up to 3 colours (`red`, `blue`, `green`) per level. A switch is hit by stomping it or from below. Blocks that turn solid on the player push them out upward (never trap). Helper mode makes `timed` 1.5 × longer and `beat` 1.3 × slower |
| **Movers 2** | `movers[].path`: `line` (today), `loop` (around a circle: `r`, `speed`, `start` angle, so 2 to 4 platforms on one wheel make a turning wheel), `fall` (drops after 0.5 s standing, comes back in 3 s), `ride` (still until stood on, then travels its line once) | `fall` and `ride` make set pieces: a falling-bridge run, a lift ride up a shaft |
| **Hazards** | `hazards: [{ kind, x, y, ... }]`: `spinner` (a chain of `n` balls turning round a point: `len`, `speed`), `swing` (a pendulum ball), `saw` (moves on a line like a mover, hurts), `crusher` (drops when the player is under it, rises slowly), `geyser` (a timed jet: up for `on`, down for `off`) | Each has its own look id the game supplies (`hazard-spinner`, …). Helper mode slows them by `helperEnemySlow`. The pilot proves reachability with the invulnerability assist and reports hurt counts without it, as for enemies |
| **Enemy formations** | `formations: [{ kind, x, y, count, gap, pattern }]`: `kind` any enemy, `pattern` `row` (walkers in a line), `wave` (flyers on a sine), `circle` (flyers round a point), `stack` (hoppers in a column) | One line instead of placing each enemy; makes "a squadron of flyers" or "a march of walkers" a single idea |
| **Doors and rooms** | `doors: [{ x, y, to: [x, y], look }]` (Up to go through, a fade, two-way if both ends list each other); `rooms: [{ x, y, w, h, kind }]` with `kind` `challenge` or `secret`: the camera stays inside a room while the player is in it, so it reads as its own place | Optional challenge rooms are rooms behind a door (often behind a secret wall) with a lantern at the end and an exit door. The bot proves every room's lantern can be collected and the player can get back out |
| **Auto-scroll and chases** | `scroll: [{ from, to, axis, speed }]`: between `from` and `to` (tiles along `axis` `x` or `up`) the camera moves by itself; the player is kept inside the view, and being pushed against a wall by the edge sends them back to the checkpoint (no heart lost; it's a "too slow", not a hurt). `chase: { look }` draws something chasing at the trailing edge (a rolling snowball, rising water) | Vertical `up` scroll is the "rising" set piece. Helper mode scrolls at 0.75 × speed |
| **Wind** | Unchanged (already exists) | Counted as a mechanic in the report |
| **Level meta** | `challenge` (1 to 5), `signature` (the level's one mechanic id: `springs slopes crumble water switches beat-blocks movers lifts hazards wind ice clouds dark chase rise doors boss`), `checkpoints` stay `K` | `challenge` sets what the depth check expects (below); `signature` must be a mechanic the level really uses, and used at least 4 times, the first time somewhere safe (the check below) |

### Challenge: one dial the AI sets

A level's `challenge` 1 to 5 names a band; the depth check compares the level against it, and the guide tells the AI what each level means. Helper mode stays a player setting on top of it.

| Challenge | For | Bot finish time (assist) | Routes | Checkpoints | Vertical range | Mechanics |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Little kids, first level | 40 to 90 s | 1, with an optional high path | 1 | at least 6 tiles | 2 to 4 |
| 2 | Easy | 60 to 120 s | 2 for part of it | 1 to 2 | at least 10 | 3 to 5 |
| 3 | Middle | 90 to 160 s | 2 to 3 | 2 | at least 14 | 4 to 6 |
| 4 | Hard | 120 to 200 s | 3 for part of it | 2 to 3 | at least 18 | 5 to 7 |
| 5 | Hardest, finales and bonus | 150 to 260 s | 3 | 3 | at least 20 | 6 or more |

A game for young kids writes challenge 1 to 2 levels (short, one main path, a high path for those who find it); a game for older players climbs to 5. Alternate routes are available at every level from 2 up, so a strong player always has somewhere harder to go.

### The depth report (bot)

`levelDepth(game, level)` in `game-lib/src/bot/` (the platformer supplies the measures through an optional `depth()` on the test interface, so other families can add their own later). Static analysis of the parsed level plus the pilot's runs:

| Measure | How |
| --- | --- |
| **Routes** | From the pilot's reach graph (standing places and the jumps between them): the places reachable from the start that can still reach the goal. Along the level, count separate bands of such places at least 4 tiles apart vertically; a route is a band that lasts at least 24 tiles. Routes = the most bands seen together over a stretch of 24 tiles. A flat corridor scores 1 |
| **Mechanics** | The distinct mechanics present (tile kinds, enemy kinds, movers by path, hazards, switches, scroll, wind, doors, rooms, springs, boss) and which of them the pilot actually met on its run (events) |
| **Signature** | Whether `signature` is present, how many times, and whether its first use has no pit or hazard within 6 tiles (the "teach somewhere safe" rule) |
| **Length** | Width and height in tiles; the pilot's finish time with the assist; time between checkpoints (longest gap) |
| **Vertical range** | Highest to lowest standing place the pilot used, and in the reach graph |
| **Secrets** | Secret walls, rooms, lanterns off the shortest path, and challenge rooms |
| **Soft falls** | Share of high-route places from which a fall lands on a lower route rather than in a pit |
| **Set pieces** | Auto-scroll, chases, rises, boss, switch runs (a timed switch with blocks), lifts and falling bridges |
| **Difficulty** | Times hurt on a run without the assist (as today) |

`pnpm games:test` prints the table per level. Below the level's challenge band on routes, vertical range or mechanics, or a signature that fails its rule, is a **`flat`** finding. It blocks built-in games (a test) and is a warning for AI games until session 14 decides how the AI repairs it.

### Pilot changes

The pilot keeps searching the real simulation. It gains: an Up macro (doors); a distance field rebuilt when switch blocks change; switch-aware targets (if the goal can't be reached in the current block state, head for the switch that opens it); slopes as standing places; and route biases (`high`, `low`) the depth report uses to prove a second route can be played end to end, not just that it exists in the graph.

### Backgrounds (adapter and schema)

- Up to 12 layers (from 8).
- `yFactor` per layer: how far it moves with the camera vertically (tall levels need it).
- New kinds: `haze` (a soft band of colour at a height, for depth between layers), `far-hills` and `far-trees` (paler, smaller silhouettes), `foreground` with a `shape` (`grass`, `reeds`, `icicles`, `cloudfront`, `leaves`): drawn **in front of** the play area at `factor` 1.2 to 1.5, along the bottom of the screen only, partly see-through, so it gives depth without hiding anything the player needs.
- Atmospheric perspective is the AI guide's rule: further layers paler and closer to the sky colour.

## Lumi's levels, rebuilt

Written with the new `layout.pieces` format straight in `data/levels/*.json`, so Lumi shows the AI the format it will write; `games/lumi/tools/levels.ts` (chunks) goes. Same 13 levels, same map and story, each about two to three times longer and two to four screens tall. Challenge climbs from 1 to 5. Helper mode is unchanged and still makes every level finishable for a five-year-old. Every level keeps three star lanterns: one on the main path, one on the harder route, one in a secret or challenge room.

| Level | Challenge | Size | Routes | Signature | Set piece |
| --- | --- | --- | --- | --- | --- |
| 1-1 Meadow Morning | 1 | 240 × 30 | Ground path, plus an optional branch path along the treetops reached by a spring | Springs | A spring chain up a giant tree to a lookout over the level |
| 1-2 Rolling Hills | 2 | 300 × 34 | Hilltop path (fast, uses slopes to clear gaps) over a lower path through a burrow with walkers | Slopes and momentum | A long downhill dash that launches you over a wide valley |
| 1-3 Burrow Deep | 2 | 220 × 60 | Down into the burrow by two shafts (a fast drop and a slower ledge climb), then up and out | Crumbling floors | A crumbling-floor descent where each floor gives way under you |
| 2-1 Tidepool Bay | 2 | 320 × 36 | Pier boardwalk above (flyers), the beach (shell walkers), the reef under water (lanterns) | Swimming | Swimming through a sunken boat to a hidden reef cave |
| 2-2 Shell Cliffs | 3 | 320 × 40 | Cliff top over a cove; a red-switch path opens a shortcut through the rocks | Toggle switches | A timed red switch: race along blocks that blink away behind you |
| 2-3 Lighthouse Climb | 3 | 60 × 110 | Two stairways up the cliff (inside the lighthouse and outside on ledges in the wind) | Lifts (`ride` and `loop` movers) | A lift ride up the tower to the lamp room, flyers circling |
| 3-1 Icy Slopes | 3 | 340 × 40 | Ridge line over an ice cave; ice slopes carry you fast | Ice on slopes | A sled run: a long icy downhill full of jumps |
| 3-2 Snowball Chase | 3 | 360 × 30 | High path over the trees, low path through the drifts; the chase keeps them both short | Chase (auto-scroll) | A giant snowball chases you down the mountain; a calm lodge afterwards |
| 3-3 Crystal Caverns | 4 | 300 × 50 | Upper crystal galleries and lower flooded halls | Beat blocks (dark level) | Beat blocks flip in time with the music through a dark hall lit by Lumi's glow |
| 4-1 Cloud Hop | 4 | 70 × 120 | Left and right towers of clouds, joined by turning wheels | Turning wheels (`loop` movers) | The sky rises: the screen climbs on its own past clouds and wheels |
| 4-2 Storm Front | 4 | 360 × 44 | Three routes: storm clouds above (wind), the middle bridge (spinners), the low road (flyer squadrons) | Wind and hazards | Crossing the storm front: gusts, spinners and falling bridges together |
| 4-3 Grumblecloud | 5 | 120 × 60 approach, arena as today | A climb with two ways up, then the boss | Boss | An up-scroll climb into the boss arena; the boss fight as today |
| Night Garden (bonus) | 5 | 400 × 50 | Three routes all the way; two challenge rooms | Everything learned, remixed | One of each set piece, shorter and harder, under the night sky |

Each world's backgrounds get two or three more layers (haze, far hills, a foreground of grass, reeds, icicles or cloud), `yFactor` for the tall levels, and the map stays as it is. The secret gadget, the lagoon and every other playtest offender go.

## Tests

- **Water and secrets:** parse fills water under pickups; the level check refuses unheld water and free-standing secret walls; standing on a secret wall's top; walking through its side; the adapter draws no water above a surface (a pixel check in the adapter test, or a geometry test of the drawn shapes).
- **Hints:** a button argument formats to the right name for keyboard, gamepad and device; every button a hint names exists in each input map (`shell/src/host/input-map.ts`, the 2D page's key map and the device map); text with a literal "Press B" is refused.
- **Every screen can be left:** a library test drives the platformer runtime through every screen (title, story, map, stall, pause from the map and from a level, results) with the bot interface and checks that B leaves each one, that A on the visible "Back" item does too, that every frame on those screens shows a back hint naming a real binding, and that Esc and Backspace reach B on the 2D page's key map.
- **New parts:** a sim test per part (slope speed up and down, switch toggle, timed and beat, a block that turns solid pushes the player out, loop and fall and ride movers, each hazard hurts and helper mode slows it, a formation places its enemies, a door moves the player and the room holds the camera, auto-scroll pushes and returns the player without a heart lost, chase drawn), schema tests for each, and the pieces layout expanding to the same rows as a hand-written level.
- **Depth report:** fixtures: a flat corridor reports 1 route and is `flat` at challenge 3; a three-band fixture reports 3; a level whose signature is first used next to spikes fails the signature rule.
- **Kid mode:** nothing in kid mode changes; the scene check gains the button argument (only the 11 known button names), with a test that anything else is dropped as a fault. The kid-mode e2e run plays the rebuilt Lumi.
- **Lumi:** every level passes the bot (assist), every lantern and every challenge room is proved reachable, and every level meets its challenge band (a test over the depth report).
- `pnpm check`, `pnpm games:test`, `pnpm games:fps` (frame times must hold on the biggest levels: 4-2, the garden and the tall 4-1), `pnpm games:e2e`.

## Build order

Small commits, `pnpm check` green after each.

1. Commit this plan with `docs/playtests/` and the research doc (stop here for review). Baseline before any code: `pnpm test` 1,056 passed, 11 skipped, in 85 files.
2. Fixes: water fill and the water check, secret walls (solid top, hint drawing, check), Lumi's offending pieces patched so the current levels pass. Commit.
3. Button hints and back: the button argument (protocol, scene check, page formatting, input-source tracking), Esc and Backspace, back items and hints on every screen, the literal-button text check, the screens test. Commit.
4. (The research doc is already in with step 1.)
5. Library, one commit each: bigger limits and the pieces layout; slopes; switch blocks; movers 2; hazards; formations; doors and rooms; auto-scroll and chase; level meta (`challenge`, `signature`). Each with its sim and schema tests and pilot support.
6. Depth report and the `flat` finding, printed by `pnpm games:test`. Commit.
7. Backgrounds: more layers, `yFactor`, haze, far layers, foreground. Commit.
8. `game-lib/GUIDE.md`: a level-design section (the challenge table, routes, signature rule, teach-test-twist-breather, set pieces, secrets that read as secrets, a complete example level in the pieces format). Commit.
9. Lumi, one world per commit (world 1, 2, 3, 4 with the boss, the garden), each passing the bot and its challenge band. Backgrounds per world in the same commits.
10. Docs: `docs/decisions.md` (newest first), `docs/design.md`, `docs/architecture.md` if a module boundary moved, `docs/game-quality-plan.md` (the level-depth rules for reference games, the 11b row and checkbox, unticked), CLAUDE.md (or `docs/plans/session-11b-claude-md.md` if the edit is refused). Commit.
11. `pnpm check`, `pnpm games:test`, `pnpm games:fps`, `pnpm games:e2e`; push.

## Reference-game rules added to `docs/game-quality-plan.md`

For sessions 12, 13, 13b and 13c and every later reference game (the 11b row goes in above 12, and the 13b and 13c rows and checkboxes stay as they are):

- Levels (tracks, areas) are built from the library's level parts; any new part goes in the library with a guide entry, never only in the game.
- Each level has one signature idea, taught somewhere safe, tested, twisted, and followed by a breather.
- More than one way through from the second level on; the harder way pays (a lantern, a shortcut, a faster time).
- At least one set piece per world, and a finale that uses what was learned. For the shooter that means stages with their own look, enemy mix and mid-stage set piece; for the horror game, each night adds something new (a threat, a rule, a place) rather than only being faster.
- A visible challenge curve (the game family's `challenge` dial), easy for little kids at the start and a real test at the end, with the assist mode still finishing everything.
- Secrets read as secrets (a hint is always visible); nothing looks broken.
- Every screen has an obvious way back, and every hint names the input in use.
- The bot's depth report shows the variety per level (racing: track length, corners, shortcuts, rival spread; adventure: areas, routes, puzzles, secrets; shooter: stage length, wave and formation kinds, bullet patterns, set pieces and bosses per stage; horror: what each night adds, how its director timeline rises, puzzles and endings), and it is in the final report.

## Not this session

Loops, quarter-pipes, conveyors and speed boosters (the research shows they need scripted set-piece objects or collision layers; slopes and springs give most of the momentum feel), a "show me" playthrough by the pilot for a stuck child, and per-level tile or palette changes mid-level. Each is a later library addition with a guide entry.

## For the owner to decide

1. **Esc in the simulator.** Today Esc leaves any game in the simulator (and the device app's PC window). The playtest asks for Esc to mean "back" on a keyboard. Proposal: in a 2D package game Esc and Backspace act as B (back), and the game is left from its title screen (B there leaves, and the hint says so) or with Select (Right Shift) as on the device. Recipe games keep Esc as "leave". The simulator's key list in `CLAUDE.md` changes to match.
   **Decided (changed after it was built):** no. The keyboard is only for testing on a PC; on the console B is a real button and "Press B" was right there. Esc keeps leaving any game on a PC, and the `CLAUDE.md` key list stays as it is. What fixes the playtest is the input-aware hints (on a keyboard they name the mapped key, "J"), a way back on every screen, and Select leaving from any screen.
2. **Level length.** The rebuilt levels take about 1 to 4 minutes each for the bot, so 30 to 60 minutes for the whole game for a child. If the next playtest finds them too long for a sitting, more checkpoints are cheap; cutting length is a data change.
