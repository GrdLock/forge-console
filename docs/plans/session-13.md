# Session 13 plan: reference game 3, a top-down adventure in 2D

Written 2026-12-13. Session 13 of [game-quality-plan.md](../game-quality-plan.md), after sessions 11 ([session-11.md](session-11.md)), 11b ([session-11b.md](session-11b.md)) and 12 ([session-12.md](session-12.md)). Planned on Opus; the coordinating session reviews this plan and may switch the build to Sonnet. The owner will playtest it with their daughter, so it must be complete, polished and playable start to finish.

## Context

- **What exists.** The Forge game library (`game-lib/`) runs a package in a worker under SES at 60 Hz and sends scenes; the page checks every scene and an adapter draws it. Two families: the 2D platformer (Lumi) and 3D racing (Whizzwood). `adventure` is already a family name in the manifest schema, with nothing behind it. The 2D scene protocol is side-view only: one tile grid, side-view tile codes, parallax backgrounds, one light for dark levels, text wrapped at a fixed width.
- **What the playtests taught.** Things must never look broken (a secret must look like a secret); every screen has a visible way back; hints name the button on the input in use (`{btn:…}`); depth matters more than polish: one signature idea per level in four beats, more than one way through from the second level, set pieces, checkpoints after the hard parts, a rising curve; the bot's depth report holds a built-in game to its bands. The page must survive a slow first frame of a new world (the watchdog rules from session 12).
- **Session 10's list for this session:** grid A* and sight lines, top-down movement and combat, dialogue trees by text key, inventory and items, quests, puzzles with solution tables for the bot, rooms, doors and a map, and the adventure pilot.

## Decisions for this session

1. **The adventure is a third family in the library** (`game-lib/src/adventure/`), as data plus one line of code: `defineAdventure({ player: "tansy", intro: "intro", ending: "ending" })`. Everything a game needs (areas, rooms, tools, enemies, puzzles, bosses, NPCs, dialogue, quests, shop, story) is data checked by a schema, with a guide entry. Library version goes to `1.3`.
2. **A world is areas made of rooms.** An *area* (an overworld region, a dungeon, an interior) is one tile map and one `level` scene (inside today's cap: at most 400 wide, 120 tall, 20000 tiles). An area is cut into *rooms* (one screen, 20 × 11 tiles by default, or any rectangle). The camera stays inside the room the player is in (following within a room bigger than the screen) and **slides** to the next room when the player walks across (0.4 s, the world holds still, as in the classic top-down games). Moving between areas (a cave mouth, a house door, a region's edge) is a short fade with the area's name as a banner. This keeps each scene small, gives every area its own theme, background and music, and lets the depth report measure areas the way it measures levels.
3. **Top-down tiles are a view of the 2D scene, not a new dimension.** `LevelScene` gains `view: "side" | "top"` (default `side`, so Lumi is unchanged). In a top view the tile codes are the adventure's (below) and the Pixi adapter draws them with a new top-down tile painter (`adapters/pixi/src/topdown.ts`): floors with variation, soft autotiled edges between floors, water with shores and shimmer, and walls in **three-quarter view** (a top face and a taller front face, with a contact shadow on the floor), trees whose canopy is drawn over the player, ledges with a lip, pits with depth. Sprites are sorted by their feet. The background (`backgrounds.json`) shows where an area has no tiles (the sea round an island, the sky under the cloud finale), with parallax. A top-down game never writes a tile picture, only names a theme.
4. **No game over, ever.** Hearts in halves; at zero the hero gets dizzy, sits down, and is back at the last waystone (a checkpoint statue) with full hearts. Nothing is lost: keys, items, opened doors and berries stay. Rooms with a block puzzle put their blocks back when you leave the room unsolved, so a puzzle can never be ruined. The area check proves a dungeon's small keys can't be spent in an order that locks you out.
5. **The pilot plans like a person: what to do next, then how to get there.** A *solver* works out the next objective from the world's logic (what is reachable with the items, keys and flags held now: open this chest, take that key to this lock, use the can on this sprout spot, talk to this NPC, beat this boss), using the same code the area check uses to prove the game can be finished. A *walker* gets there with A* over the tiles (current tool gates, open doors, switch states), swings at enemies in the way, pushes blocks and plays puzzles from the data's **solution tables** (the build replays each table in the real simulation, so a table can't lie), solves ice-slide rooms by its own search, and fights each boss kind with that kind's tactic, which the library owns. Its buttons go into the real simulation. The same solver drives **helper mode's hint** (decision 8).
6. **Controls** (the device's buttons; a gamepad and keyboard map to them as today): D-pad moves in 8 directions; **A** talks, reads, opens, picks up, or swings the stick when there is nothing to use; **B** rolls (a quick dash in a ball; it is also "back" in every menu, as B is in the other games); **X** uses the chosen tool; **L / R** change the tool (the HUD shows it with its neighbours, so no menu is needed in play); **Y** opens the map; **Start** pauses; **Select** leaves the game (the shell's rule). Every hint names buttons through `{btn:…}`.
7. **Sounds the adventure needs are made, not downloaded.** A script (`scripts/make-sounds.ts`) synthesises small WAV files into the built-in library, deterministic and our own (recorded in `assets/library/LICENSES.md` as made for Forge, CC0): sounds `swing hit blip chime door thud splash roll creak`, and three ambience loops for dungeons and caves as music names `amb-cave amb-wind amb-sea`. Both adapters play them like any library file. Overworld music uses the three built-in tracks until the owner adds more (see "For the owner to decide").
8. **Helper mode** (pause menu, off by default, never mentioned as "easier"): six more half-hearts, enemies 25% slower, boss attacks slower, and a **hint sparkle**: after 60 s without progress, a small light drifts from the hero towards the next objective the solver picks (in another room: towards the doorway). The quest log always says the current goal in words, in both modes.
9. **The bot's "levels" are chapters.** An adventure is one connected world, so the test interface's levels are its *chapters*: one per area on the main path (an overworld region from its entrance to the next dungeon's door; a dungeon from its entrance to its boss beaten) plus the bonus area. Each chapter declares the state it starts from (items, flags, where); the bot also plays **the whole game from a fresh save** (`game`), chapter after chapter, and checks that each chapter's declared start is what the one before it ended with, so the starts can't lie.

## The library gains an adventure family (`game-lib/src/adventure/`)

```
game-lib/src/
  scene/protocol.ts       + view, lights, text chars and wrap (below)
  scene/check.ts          + their checks
  core/grid.ts            grid A*, flood fill and sight lines (shared; the platformer may use them later)
  adventure/
    data.ts               schemas: adventure.world, .area, .items, .enemies, .npcs, .dialogue, .quests, .shop, .story, .tuning
    tiles.ts              top-down tile codes and characters; what blocks, swims, slides, drops, hurts
    parse.ts              rows or layout pieces + legend → grid, rooms, parts
    logic.ts              the condition and effect language (shared by dialogue, quests, gates and the solver)
    solver.ts             what is reachable with a state; the order of objectives to a goal; key-order proof
    area-check.ts         the build-time check (below)
    body.ts               top-down movement: 8 directions, acceleration, collision, knockback, roll, ice, wading, ledges, pits, conveyors, wind
    combat.ts             the stick, hits, half hearts, invulnerable blink, drops, dizzy and back to the waystone
    tools.ts              the tool kinds (below)
    enemies.ts            enemy brains (below)
    puzzles.ts            plates, crystal switches and pegs, blocks, keys and locks, shutters, timed switches, sequences, pinwheels, sprout spots, cracks, posts, tides, ice
    bosses.ts             boss kinds (below)
    dialogue.ts           the dialogue runner: lines, portraits, choices, conditions, effects
    quests.ts             quests and steps, the journal, rewards
    world.ts              the running world: areas, rooms, camera, slides and fades, waystones, saves
    map.ts                the map screen: rooms seen, where you are, the goal, a dungeon's map page
    runtime.ts            defineAdventure, the screens, the HUD, the save, the bot interface
    pilot.ts              the solver's objectives + the walker + puzzle tables + boss tactics
    depth.ts              the depth report, its challenge bands and the game-wide curve
    fixture.ts            a tiny test adventure (two areas, one tool, one boss) for the library's tests
```

`api.ts` gains `defineAdventure`; `host/runtimes.ts` gains `adventure`; `package/data-schemas.ts` the new schema names.

### Areas (`adventure.area`, `data/areas/<id>.json`; the file name is the area id)

| Field | What |
| --- | --- |
| `title`, `kind` (`overworld dungeon interior`), `theme`, `background`, `music`, `dark` | As a platformer level; `dark` rooms are lit only by the hero's small light, torches and glowing things |
| `room` | Default room size, `[20, 11]`; rooms tile the area in that grid unless `rooms` lists rectangles (`{ x, y, w, h, name }`, for wide rooms) |
| `rows` or `layout` | ASCII as the platformer: `rows`, or `layout: { width, height, pieces: [{ name, x, y, rows }] }`. Pieces are named after rooms ("entry", "sprout-hall") |
| `legend` | Extra characters for this area: `{ "a": { "npc": "burdock" } }`, `{ "k": { "part": "key" } }` |
| `parts` | Things with settings, by position (list below) |
| `entries` | Named places to arrive: `{ "south": [x, y, "n"] }` (the direction faced) |
| `exits` | Edges and doorways that lead to other areas: `{ x, y, w, h, to: [area, entry] }` |
| `waystones` | Checkpoints (also a legend character) |
| `chapter` | For main-path areas: `{ id, order, challenge, signature, start: { area, entry, items, flags }, goal: condition }` |
| `boss` | `{ kind, look, room, hearts, name, weakness, reward, phases }` |
| `tide`, `wind`, `ice`, `conveyors` | Area-wide timetables and zones |

**Tile characters** (top view; the theme names the look of each):

| char | tile | char | tile |
| --- | --- | --- | --- |
| `.` | grass (floor) | `#` | wall (cliff, rock or brick by theme) |
| `,` | path | `T` | tree (trunk blocks, canopy over you) |
| `:` | sand | `h` | hedge |
| `_` | stone floor | `%` | cracked wall or rock (a `pop` breaks it; a roll breaks a cracked clod `&`) |
| `'` | wood floor | `B` | bush (the stick cuts it; berries or a heart may be inside) |
| `;` | snow | `R` | boulder (blocks; a `gust` or a roll does not move it) |
| `i` | ice (you slide until something stops you) | `o` | pit (fall in: half a heart, back at the room's door) |
| `~` | deep water (blocks; a `line` crosses it) | `v` `^` `<` `>` | ledges: jump down one way only |
| `-` | shallow water (wade, slower) | `=` | bridge (walk over water or a pit) |
| `s` | stairs (a doorway to another area, with `exits`) | `x` | spikes or thorns (hurt) |
| ` ` | nothing (the background shows) | `@` | the area's waystone |

**Parts** (each `{ kind, x, y, … }`, many also as legend characters): `chest` (an item, key, petal, corner or berries; `big` for a tool chest), `key` and `lock` (small keys per dungeon, a `big` lock for the boss door), `door` (to an area entry; or a room door that `opens` on a condition), `shutter` (closes behind you until the room's enemies are gone or a condition holds: the challenge room), `plate` (pressed while something stands on it), `crystal` and `peg` (hit a crystal to swap the raised colour of pegs, three colours), `block` (pushed one tile by walking into it; `heavy` needs a `gust`; `ice` slides), `switch` (`toggle` or `timed` with `seconds`), `sequence` (bells or stones to hit in an order a mural shows), `pinwheel` (turned by `gust`, opens something while turning), `sprout` (a spot the can makes grow: a `bridge` or `ladder` of `len` tiles in a direction, or a `bloom` that lifts a block), `post` (a `line` pulls you to it, over water, pits or spikes), `torch` (light; `dark` areas), `pot` (lift with A, throw), `mover` (a raft or platform on a line over water or a pit), `roller` (a boulder, log or snowball rolling along a lane on a timetable), `vent` (a gust from the floor), `sign`, `npc`, `item` (lying on the ground), `petal` (a heart petal), `corner` (a lost map corner, the secret collectible), `waystone`, `scrap` (a fleeing pickup that runs ahead and waits for you: the chase set piece).

Every part may carry `id` (for links: a plate `opens` a door id), `when` (a condition for it to exist), and `room` is worked out from its position.

### The condition and effect language (`logic.ts`)

One small language, the same everywhere (dialogue, quests, gates, chapter goals, the solver):

- **Conditions:** `{ "has": "can" }`, `{ "flag": "met-elder" }`, `{ "count": ["ducklings", 3] }`, `{ "berries": 50 }`, `{ "quest": ["ducks", "done"] }`, `{ "boss": "grumblebud" }`, and `all`, `any`, `not` over a list.
- **Effects:** `give` (an item, berries, a petal), `take`, `set` and `clear` (a flag), `add` (a counter), `quest` (start or advance), `open` (a part id), `heal`, `shop` (open a shop), `story` (play a sequence), `goto` (an area entry).
- Ids only; the solver reads conditions as needs and effects as gains, so anything a game writes in this language the bot can plan with.

### Tools (`tools.ts`)

A game's tools are data (`adventure.items`: id, name and description keys, look, icon, `kind`, numbers). The kinds are the library's behaviours; the game names them and draws them:

| Kind | What it does | Gates it opens |
| --- | --- | --- |
| `dash` | A quick roll in the facing direction; knocks small enemies, breaks `&` clods, rings bells | Clods, bell switches, things in a hurry |
| `grow` | Water a `sprout` spot: it grows a bridge, a ladder up a ledge, or a bloom that lifts what stands on it | Gaps, pits, ledges you can't climb |
| `pop` | Set down a pod that pops after 1.5 s | Cracked walls and rocks, far crystals, enemies with shells |
| `line` | A burr on a line: to a `post` in a straight line within `range` it pulls you across; small things it pulls to you | Water, pits, spikes; far switches |
| `gust` | A fan: pushes blocks (`heavy` too), turns pinwheels, blows away spore clouds, and on ice pushes *you* backwards | Pinwheel gates, block puzzles from a distance, ice |
| `sling` | Fires a seed in a line | Far crystals and switches, eyes over gaps |
| `light` | A lamp: lights torches and a wider circle in dark rooms | Dark rooms, torch doors |

The reference game uses `dash`, `grow`, `pop`, `line` and `gust`; `sling` and `light` are proved by the fixture so AI games have them.

### Enemies (`enemies.ts`, `adventure.enemies`)

Each kind is data: look (with facings), hearts, speed, touch damage, `brain`, `weak` (which tools or the stick hurt or stun it), `drops`. Brains: `wander` (random walk, turns at walls), `chase` (follows by A* when it sees you within `sight`, gives up out of sight), `charge` (waits, sees you in a line, dashes, stunned on a wall), `shooter` (keeps its distance, throws a seed in your direction on a timer), `guard` (walks a path with a shell in front: hit from the side, or with a `pop`), `hopper` (hops tile to tile), `flyer` (flutters over pits and water, drifts towards you), `burrow` (pops up near you, ducks back). Enemies never leave their room. Beaten, an enemy puffs into a little cloud of fluff (no harm shown, ever).

### Bosses (`bosses.ts`)

A boss kind is library code with tactics the pilot knows; the game picks a kind, a look, hearts, phases, a `weakness` (a tool id) and a name. Kinds: `bud` (hides closed; things the `weakness` changes in the arena make it open, then the stick), `shell` (closed shell; it opens to yawn or charge, and the `weakness` thrown in cracks it), `deep` (rises from water in different places; the `weakness` pulls it onto land), `vane` (spins and throws gusts; turned backwards by the `weakness` it gets dizzy), `storm` (the finale: phases, each beaten with a different tool named in `phases`). Bosses are never "killed": they tire, calm down and change their mind. The area check refuses a dungeon boss whose `weakness` is not the dungeon's signature tool, so a boss always tests its dungeon's idea.

### Dialogue, quests, shop, story

- **`adventure.dialogue`**: named conversations of nodes: `{ speaker, say: key, next }` or `choices: [{ text: key, go, if }]`, with `if` (condition) and `do` (effects). An NPC (`adventure.npcs`: look, portrait look, name key, `talk: [{ if, start }]`, the first that holds) and a sign or mural start them. The box shows the speaker's portrait and name, the line typing in (A shows the whole line, then the next), choices with up and down; B in a choice picks its last ("Never mind").
- **`adventure.quests`**: `{ id, title, steps: [{ id, text, done, marker }], reward }`. The journal (pause menu) lists open and finished quests and the current step in words; the map marks a step's `marker`. One main quest and side quests that are the reasons to take the other routes.
- **`adventure.shop`**: like the platformer's stall, run from a dialogue effect: cosmetics (scarves, hats), a heart petal, and `ink` (an item that marks the lost corners not yet found on the map). Prices in the game's currency.
- **`adventure.story`**: panel sequences as the other families.

### Screens, HUD and save

Title (Continue, New game with a yes/no, Back leaves), story, play, dialogue, item get (the hero holds the new thing up with a chime, and a box says what it does and which button uses it), pause (Resume, Items, Journal, Map, Helper, Title), items (the tools and keepsakes, with names and what they do), journal, map (rooms seen as tiles of the area, the hero, the goal's marker, a dungeon's whole layout once its map page is found; L and R change area), shop, ending, credits. Every screen has a visible way back (B and a Back item in lists) and a hint naming it. HUD: hearts, berries, the tool with its neighbours and the L and R hints, small keys in a dungeon, a short quest line when the goal changes.

**The save** (package rule, 4 KB): area and entry, hearts and petals, berries, items, the chosen tool, keys per dungeon, flags, opened parts as bitsets per area, rooms seen as bitsets per area, quest steps, corners found, helper, cosmetics, finished. A test fills a save as a finished game would and checks it stays under 3 KB.

### The camera

Inside the room (centred on a room bigger than the view, following inside it), slides between rooms, a short shake on a hit or a boss stomp; `tuning.zoom` default 1.6 (a 20 × 11.25 tile view: 64 px tiles, large on a 5 inch screen).

## The scene protocol and its check (the line that must hold)

| Change | Rule in the check |
| --- | --- |
| `LevelScene.view` `"side"` or `"top"` | Anything else is a fault; a missing view is `side`. In `top`, codes over the top-down maximum are a fault |
| `FrameScene.overlay.lights` (up to 16 `{ x, y, r, flicker }`) | Finite, inside the level, radius at most 20; over 16 dropped and counted. The old single `light` stays |
| `SceneText.chars` (how many characters of the line to show, for typing) and `wrap` (wrap width in px, 120 to 1200) | Integers in range, otherwise dropped and counted. They only cut or wrap a text already taken from `text.json`, so they can't make new words |
| Effects `leaves ripple gust` | Added to the effect list |
| Sounds `swing hit blip chime door thud splash roll creak`, music `amb-cave amb-wind amb-sea` | Added to the built-in library list, with files |

The 3D check is unchanged. Text still comes only by key; looks only from `looks.json`; themes only from `tiles.json`.

## The Pixi adapter (`adapters/pixi/src/`)

| File | Job |
| --- | --- |
| `topdown.ts` | The top-down tile painter: chunks of 16 × 16 tiles drawn once and cached (as `tiles.ts`); floors with seeded variation (tufts, flowers, pebbles, grout, planks, ripples, sparkle), soft edges where floors meet, shores with foam and a slow shimmer, walls in three-quarter view with a front face and a contact shadow, tree canopies and wall tops in an *over* layer above the sprites, ledges with a lip, pits with depth, bridges with rails. Tile edits (a broken wall, a grown bridge, pegs going up and down) redraw one chunk |
| `tiles.ts`, `renderer.ts` | Pick the painter by `view`; in `top` sprites sort by feet, each with a soft shadow; the over layer; `lights` cut holes in the darkness with a gentle flicker; wrapped and typed text |
| `background.ts` | New layer kinds for top view: `cloud-shadows` (soft shadows drifting over the land, above the world), `motes` (dust in caves), `sea` (waves round an island), and `far-land` (the valley seen far below the cloud finale, with parallax) |
| `effects.ts` | `leaves`, `ripple`, `gust` |

Tile styles in `tiles.json` gain top-down patterns (`grass path sand stone planks snow ice cliff brick hedge`) and a `front` colour (the face of a wall). Speed: static tiles are cached chunks, so a frame moves containers and a few hundred sprites; `pnpm games:fps` proves it.

## The area check (refused at build time, with the reason)

Rooms tile the area exactly and fit the room grid or their rectangles; every exit and door leads to a real entry, both ways where a way back is meant; every part stands on a tile that allows it (a chest on a floor, a post across something); the player can walk from every entry to every room of the area with all the game's tools (nothing is sealed off by mistake); no room can trap you (from every floor tile you can reach a door, a waystone or an exit with the tools you can have there); a dungeon's small keys can't be spent in an order that leaves a lock you need without a key (the solver tries every order); every block puzzle's and sequence's `solution` works when replayed in the real simulation; every text key named exists; every look, theme, background, music and sound exists; the chapter's `signature` is a mechanic the area really uses; a boss's `weakness` is the dungeon's signature tool; at most 400 × 120 and 20000 tiles.

## The bot and the depth report

**Pilot** as decision 5. `start(chapter, { seed, assist, route })`: `route` names a route by number, and the walker treats the other routes' rooms as closed, so every route is proved by playing it, as racing proves branches. With `assist.invulnerable` nothing hurts the pilot (the route proof); without it the report gives hurts and dizzy spells (difficulty, not pass or fail). The softlock check uses `progress` (objectives done, and the walker's distance to the next): it must rise within 40 s. `playLevel`'s time limit becomes per family (an adventure chapter may take up to 10 minutes).

**Checks** as for every game (crash, safe start, softlock, step budget, missing text and looks), plus: every chapter is finished by the pilot with the assist; every chest, petal and corner can be collected (a "collect everything" run per area); the whole game is finished from a fresh save (`game`), and the save it makes along the way stays valid and under the limit; each chapter's declared start matches where the game before it ended.

**Depth report** (`adventure/depth.ts`, through `depth()`), per chapter:

| Measure | How |
| --- | --- |
| Rooms | Rooms in the chapter, rooms the pilot visited |
| Routes | Separate ways from the chapter's entrance to its goal in the room graph (rooms that share no room between them, with the tools held at the end of the chapter), each **played** by the pilot with `route`; and what each way holds (a chest, a corner, a petal, a shortcut back) as its reason |
| Signature | Rooms that need the signature (a gate only it opens, or a place the pilot used it); at least four, the first in a room with no enemy, pit or spikes (taught safe), one with danger, one together with another mechanic, and the last in the chapter's final test (the boss room or the last puzzle) |
| Mechanics | Tile kinds, tools used, part kinds, enemy brains, met by the pilot |
| Puzzles | Rooms whose way on is a puzzle (blocks, plates, pegs, sequences, pinwheels, sprouts, ice, tides, shutters) |
| Secrets | Corners, petals and chests off the shortest way; secrets with a visible hint (cracks, a bush out of line, a gap in a hedge) |
| Set pieces | From parts only: a boss, a chase (`scrap`), a timed switch race, a tide race, a ride (`mover`), a roller lane, a challenge room (shutters), a dark room, an ice hall |
| Checkpoints | Waystones and the longest time between them on the pilot's run |
| Time | The pilot's time with the assist |

Challenge bands (first numbers; set to the pilot's pace once built, as before, and the final numbers go in the guide; a child takes about two to three times the pilot's time):

| Challenge | Pilot time (s) | Rooms | Routes | Waystones | Puzzles | Mechanics | Set pieces |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 40 to 150 | 6 | 1 | 1 | 1 | 3 | 1 |
| 2 | 60 to 200 | 9 | 2 | 1 | 3 | 4 | 1 |
| 3 | 80 to 240 | 11 | 2 | 2 | 4 | 5 | 1 |
| 4 | 90 to 270 | 12 | 2 | 2 | 5 | 6 | 2 |
| 5 | 100 to 300 | 14 | 3 | 3 | 6 | 7 | 2 |

**As built:** the bands were set to the pilot’s pace and live in `adventure/depth.ts` and the guide (rooms 4, 6, 7, 8, 9; puzzle kinds 2, 3, 4, 5, 5; signature uses 1, 2, 2, 3, 3; seconds 30, 60, 90, 120, 150). The areas came out smaller than the table below planned (Thimblewick 5 rooms and the hall, Willow Burrow 8, Mossmere 7 and the mill, Pebblestep 8, Saltreed 7, Kelpglass 8, Highwhistle 9, the Torn Edge 9, the Margin 12), and every chapter meets its band. The Weathervane Spire folded into the finale as the risk table allows: the Leaf Fan is found at the top of Highwhistle, by the Torn Edge’s door. Why the rooms are fewer than the table: a room is one 20 by 11 screen that holds a whole idea, the pilot takes 10 to 25 s a room, and a child two to three times the pilot; at 6 to 14 rooms a chapter the game would run well past an hour for a child. The whole game takes the pilot 1059 s (about 18 minutes), so 35 to 53 minutes for a child, inside the 30 to 60 this plan set. The map and the journal are built as planned (Y and the pause menu; a dungeon's map page is a chest that sets `map-<area>`), with a quest line in the HUD when the next step changes, and New game asks before it replaces a save. The library tests (`game-lib/src/adventure/*.test.ts`) found and fixed five faults: a block puzzle now resets when the hero leaves its room, the camera never shows past an area whose size is not a whole number of rooms (the last room is clipped), a saved place outside the area or in a wall starts at an entry, nothing hurts a burrower while it is under, and a dizzy hero wakes without the last blow’s push; enemies no longer see through closed doors. The step-time test holds the busiest fixture room to 2 ms on average (the plan’s 1 ms is met on a desktop; the margin is for slow CI machines). The library’s `light` tool kind opens nothing yet (it only shows a sparkle) and Tansy has no lamp, so it has no gate test.

**The curve** (new, game-wide, an optional `curve()` on the test interface; `pnpm games:test` prints it): chapters in order never drop in challenge; each chapter brings at least one mechanic the game has not used before (the bonus excepted); the finale uses at least four tools learned earlier; the whole game's pilot time is 10 to 25 minutes. A shortfall in a chapter's band, its signature rule or the curve is a `flat` finding: it blocks a built-in game and is a warning for an AI game.

## The game: *Tansy and the Windborne Map* (working title)

Original characters, names, world and story (a web search on 2026-12-13 found no game of that name; "Fern", my first idea for the hero, is already the hero of an indie adventure, so the hero is Tansy). Gentle and bright: nobody is hurt, enemies puff into fluff, bosses calm down. Game id `tansy`, a built-in adult game (`builtin-tansy`) that kid mode sees only once approved.

**Story.** Tansy is a young pangolin in Thimblewick, a village in a valley that keeps its paths in the right places because of the Great Map in the village hall. Tansy is the mapmaker's apprentice. On her first day a sulky wind, Whirl, bursts through the hall, tears the map into four pieces and blows them away; at once the valley's paths start to wander and bridges vanish. Tansy follows the pieces: under the old willow, into the quarry, down the shore caves and up the weathervane on the mountain, each piece guarded by a creature who has grabbed it and doesn't want to let go. With all four, the last torn edge leads up to the clouds, where Whirl lives. Whirl wasn't being mean: the wind had no place on the map, nowhere to belong. Tansy draws the wind onto the map (a home in the sky over the valley), the paths settle, and Whirl becomes the breeze that turns the village windmill. Three panels at the start, one after each piece, three at the end.

**Hero.** Tansy: round, scaly, a long tail, big eyes, a teal scarf, a satchel and a walking stick; three facings (down, up, side) with walk, swing, roll, hurt, happy (holding a new thing up) and dizzy. Starts with three hearts, up to eight with petals (four petals make a heart; as built, 20 petals in all: 18 in the world, one from Mother Quack and one in the shop).

**Cast.** **Elder Hollis**, a barn owl, the village's mapkeeper; **Burdock**, a porcupine peddler with a cart (the shop); **Pim and Posy**, otter twins (side quests); **Mother Quack** and her ducklings; **Ottoline**, a heron ferrywoman; the four guardians (the bosses below); **Whirl**, the wind (a swirl with a face and paper scraps in it).

**Tools** (each the idea of one dungeon, then used again everywhere after):

| Tool | Kind | Found in |
| --- | --- | --- |
| Roll (Tansy curls up) | `dash` | From the start, taught in the village |
| Watering Can | `grow` | Willow Burrow |
| Pop-pods | `pop` | Pebblestep Quarry |
| Burr Line | `line` | Kelpglass Grotto |
| Leaf Fan | `gust` | Weathervane Spire |

**Chapters** (each its own area with its own theme, background and music; challenge rises 1 to 5; a signature in four beats; from chapter 2 at least two ways through; a set piece each):

| # | Chapter (area) | Kind | Ch. | Signature (four beats) | Routes | Set piece | Size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Thimblewick Green | overworld, village and meadow | 1 | Roll: a hay pile by Tansy's house; past thistle bugs to a clod; down a ledge lane ringing a bell; the chase | One, with an optional orchard path | Whirl tears the map in the hall; then a scrap of it flutters off across the meadow and Tansy chases it to the willow | 8 rooms + 3 interiors |
| 2 | Willow Burrow | dungeon | 2 | Grow: a sprout bridge over a puddle; sprouts with beetles about; a sprout ladder that needs a block pushed first; the boss | West roots and east roots both reach the boss key; a one-way ledge loops back to the hall | Boss: **Grumblebud**, a giant sulky flower bulb (`bud`): water the four sprouts round the arena while it spits seed puffs, each vine tickles it open, then tap its nose | 11 rooms |
| 3 | Mossmere Meadows | overworld, creeks and a mill | 2 | Water: wading the shallows; stepping stones with snapping fish; the can's bridges across creeks; the mill race | Over the creeks with sprout bridges, or through the old mill tunnel by rolling; the ducklings are spread over both | The mill sluice: open the timed gate and race across the stream bed before it shuts | 12 rooms + mill, Burdock's cart |
| 4 | Pebblestep Quarry | dungeon | 3 | Pop: a cracked wall in a quiet room; shelled beetles; pods and blocks to reach a plate; the boss | Upper galleries or lower tunnels, joined at a crossroads room | Roller lanes: boulders rumble down three lanes on a timetable (a pod blasts a shortcut wall); boss: **Chalkjaw**, a grumpy rock crab (`shell`): pop a pod into its mouth when it yawns | 13 rooms |
| 5 | Saltreed Shore | overworld, dunes and rock pools | 3 | Tides: sandbars at low tide; pools with crablings; tide and pods (barnacle rocks); the tide race | The dune path, the sandbar at low tide, or the sea caves | The tide race: cross the long sandbar to the grotto before the tide comes in (with a waystone if you don't make it) | 13 rooms + Ottoline's ferry |
| 6 | Kelpglass Grotto | dungeon | 4 | Line: posts over a puddle; posts over a pit with flutter moths; posts in a tide room with pegs; the boss | Three wings round a flooded hub; two reach the big key | The drift hall: a wide flooded cavern crossed post to post while the current pushes; boss: **Brinewhisker**, a huge sleepy catfish (`deep`): pull her whisker bell when she surfaces to bring her onto the sand | 14 rooms, dark in places |
| 7 | Highwhistle Pines | overworld, snowy mountain | 4 | Ice: a slide to a ledge; slides with frost puffs; an ice hall with the line's posts; the frozen lake | The ridge (posts across chasms), the frozen lake (an ice-slide puzzle), or the pine cave (dark) | Snowball lanes down the pass; the frozen lake slide | 14 rooms |
| 8 | Weathervane Spire | dungeon, a windy tower | 5 | Gust: a pinwheel in a quiet room; heavy blocks blown onto plates with gustlings about; the fan on ice to sail backwards; the boss | East and west stairs, crossing on the windy bridge | The windy bridge (gusts push you towards the edge; turn your fan against them); boss: **Vanecrow**, a tin weathercock (`vane`): blow it round backwards until dizzy | 15 rooms |
| 9 | The Torn Edge | finale, paths over clouds | 5 | Everything learned, remixed: a room for each tool, then two that need two together | Three ways up the cloud islands to Whirl's door | The valley far below (parallax); **Whirl** (`storm`): four phases, one tool each (fan the gust walls, line across the gaps, grow a sprout shield, pop the storm bubbles); then the ending | 14 rooms |
| — | The Margin (bonus) | dungeon, the map's own edge | 5 | Every puzzle kind, harder | Three ways | A gauntlet of the hardest rooms remixed and a challenge room; reward: the golden scarf | 12 rooms; opens with all 16 lost corners (as built: three ways, each ending in a seal; the prize chest appears with all three, through the hall’s map-shaped door) |

**Secrets and things to collect.** Berries (the money) in bushes, pots and chests; **heart petals** (as built: 20, four make a heart, so five extra hearts); **lost map corners** (as built: 16, the secret collectible: behind cracked walls that look cracked, in bushes out of line, under a shady tree with a gap in the hedge, across a post that seems to lead nowhere; each one hinted, never invisible). Corners open the Margin; Burdock's `ink` marks the ones not yet found. Side quests: the ducklings (a petal), the twins' lost kite (the kite flutters on the ridge: a corner), Ottoline's ferry (a shortcut back from the shore), a shell choir on the shore (a petal).

**Look per area.** Spring greens and thatch (Thimblewick), blue creeks and yellow fields with cloud shadows (Mossmere), sand, foam and teal pools (Saltreed), white snow and blue ice with pines (Highwhistle), and inside: root browns and moss (Willow Burrow), grey and ochre stone with lamps (Pebblestep), teal glass and dark water with glowing kelp (Kelpglass), slate and copper with gusts and torn paper blowing (Weathervane), pale clouds over the far-off valley (the Torn Edge), and parchment and ink lines (the Margin, a world drawn on the map itself).

**Sound and music.** Library sounds plus the new ones; overworld music from the three built-in tracks (village and meadows `happy-tune` / `forest-walk`, shore `surf-rock`), dungeons and caves on the new ambience loops.

**Data, not code.** `data/world.json` (areas, chapters, start, regions on the map), `data/areas/*.json` (about 16 files), `data/items.json`, `data/enemies.json`, `data/npcs.json`, `data/dialogue.json`, `data/quests.json`, `data/shop.json`, `data/story.json`, `data/tuning.json`, `data/looks.json`, `data/tiles.json`, `data/backgrounds.json`, `text.json`; `src/main.ts` is one line. A builder in `games/tansy/tools/` (as Lumi's and Whizzwood's) may write the area files from named room pieces, but the files themselves stay the readable format the AI will write.

## Tests

**Kid mode and the scene boundary** (CLAUDE.md rule 3), each a Vitest test:

1. The 2D check: an unknown `view`, a top-down code over the maximum, `lights` out of bounds or over 16, `chars` or `wrap` out of range or not integers are each dropped and counted; a side-view level is unchanged without `view`.
2. A text with `chars` and `wrap` shows only words from `text.json` (the page cuts and wraps the formatted text; a test feeds hostile values).
3. The package check: an adventure data file that fails its schema is refused; a dialogue, quest, NPC, item or sign naming a missing text key is refused; data strings keep the no-sentences rule; `collectPackageText` covers the whole adventure bundle (a test walks it).
4. The static check passes the game; its code is one line.
5. A damaged or over-limit adventure save is a fresh start; a finished game's save stays under 3 KB.
6. `builtin-tansy` is "not found" in kid mode until approved, playable once approved, hidden again when un-approved (shell test), and `games:e2e` plays it in kid mode in the simulator (not listed, approved, title, story, walk and talk to an NPC, pause and back, Select leaves, the time limit stops it), with the CSP checked as for the others.
7. The new built-in sounds and music exist in the library manifest and pass the audio check; a package can't name a sound outside it.

**Library** (mostly on the fixture adventure): grid A* and sight lines; parsing (rows, layout, legend, rooms); movement (8 directions, collision, roll, ice slides, wading, ledges one way, pits back to the door, knockback); combat (half hearts, blink, dizzy back to the waystone with nothing lost); each tool kind on its gates; each enemy brain; each puzzle part (plates, pegs, blocks and their reset, keys and locks, shutters, timed switches, sequences, pinwheels, sprouts, posts, tides); each boss kind beaten by its pilot tactic and only by its weakness; dialogue (conditions, choices, effects); quests and the journal; the shop; the camera (inside the room, slides, never shows outside the area); screens (every screen can be left with B and a Back item, every hint names a real button, as the other families' screens tests); the save; determinism (same seed, same run); a step under 1 ms in the busiest room; the area check (one fixture per rule, the key-order proof included); the solver (finds the order, finds a softlock in a bad fixture).

**Depth report:** fixtures: a corridor of rooms is `flat` at challenge 3 (one route); a signature first used beside spikes fails its rule; a dungeon boss with the wrong weakness is refused; a game whose chapter 4 adds nothing new fails the curve.

**Adapter:** the top-down painter builds chunks for every tile kind and a tile edit redraws one chunk (on a fake Pixi or in the headed fps run); `lights`, `chars` and `wrap` drawn.

**The game:** every chapter is finished by the pilot with the assist, every route is played, every chest, petal and corner is collected, the whole game is finished from a fresh save, every chapter meets its band, the curve holds.

**Not in `pnpm check`, run before calling the build done:** `pnpm games:build`, `pnpm games:test`, `pnpm games:walk tansy` (normal and `--throttle 6 --fps 5`: title, story, a walk, a room slide, an area fade, a conversation with a choice, the shop, pause, items, journal and map each left with B, a dungeon entrance), `pnpm games:fps tansy` (the gate: p95 at most 16.7 ms at 1280 × 720, at most 1% of frames over 20 ms; the 4x numbers reported: the busiest overworld room, a dark room, the drift hall, the cloud finale), `pnpm games:e2e`, and `pnpm games:shots tansy` (shots of every chapter at shares of the way, looked at, and contact sheets in `.forge/sheets/`).

## Scripts

`games:test`, `games:walk`, `games:shots` and `games:fps` learn the adventure family: chapters as levels, the `game` run for `games:test --full`, a walk script for the adventure's screens, and shots by chapter (plus `--rooms` to shoot every room of an area). `scripts/make-sounds.ts` writes the new sounds.

## Docs

- `game-lib/GUIDE.md`: the adventure family: files, areas and rooms, tile characters, parts, tools, enemies, bosses, the condition language, dialogue, quests, shop, story, controls, the text keys and looks the runtime needs, the save, the bot, and an **area-design section** with the bands, the signature and routes rules, "teach it safe, test it, twist it, then the boss", secrets that read as secrets, a dungeon's key loop, and a small made-up example (not from Tansy). A note that the top view is a view of the 2D scene.
- `CLAUDE.md`: the decisions bullet for session 13 (the family, the top view, no game over, the solver-driven pilot and hint, the chapters, the bands, the new sounds), the repo map (`games/tansy/`), the commands that change. `docs/decisions.md` (newest first), `docs/design.md` (the third reference game), `docs/architecture.md` (`core/grid.ts`; no module boundary moves). The session's box in `docs/game-quality-plan.md` stays unticked.

## Build order (small commits, `pnpm check` green after each)

1. `docs: session 13 plan` (this file). **Stop for review.**
2. `feat(game-lib):` scene protocol additions (view, lights, chars, wrap, effects) with check tests 1 and 2; the new sounds (`scripts/make-sounds.ts`, the files, `LICENSES.md`) with test 7.
3. `feat(adapter-pixi):` the top-down painter, the over layer, lights, typed and wrapped text, the new background layers and effects; a dev fixture area on the 2D page to look at.
4. `feat(game-lib):` adventure data schemas, tiles, parsing, the logic language, grid A*; the area check (without the solver).
5. `feat(game-lib):` movement, combat, the camera and rooms, areas and transitions, waystones.
6. `feat(game-lib):` tools, enemies, puzzles.
7. `feat(game-lib):` dialogue, quests, shop, story; screens, HUD and save; `defineAdventure`; the fixture adventure.
8. `feat(game-lib):` the solver (and the key-order proof in the area check), the pilot, bosses and their tactics, helper mode and its hint.
9. `feat(game-lib):` the depth report, the bands and the curve; `games:test` and `games:walk` for the adventure.
10. **Checkpoint:** the fixture adventure plays in the browser at the fps gate, and the bot finishes it. If the painter or the pilot is not there, it is fixed before the game is written.
11. `feat(games):` Tansy: manifest, text, looks, tiles, backgrounds, items, enemies, NPCs, chapters 1 and 2 (the village and Willow Burrow).
12. `feat(games):` chapters 3 and 4. 13. `feat(games):` chapters 5 and 6. 14. `feat(games):` chapters 7 and 8. 15. `feat(games):` the Torn Edge, the ending and the Margin. Each passing the bot and its band; anything a chapter needs goes into the library in its own commit first.
16. `feat:` `games:shots` and `games:fps` for the adventure; `games:e2e` for Tansy (test 6).
17. `docs:` the guide, CLAUDE.md, decisions, design, architecture.
18. Every run listed above, shots of every chapter looked at, contact sheets; push; GitHub Actions green; report.

## Not this session

Swimming under water, a horse or boat to ride freely, day and night, a trading chain longer than two steps, more than one save slot, a world map you fly over, procedural dungeons, touch controls, the AI making adventures (session 14), generated art (session 15).

## Risks

| Risk | What we do |
| --- | --- |
| The session is very large (a family, an adapter view and a long game) | The build order makes each step shippable; the fixture proves the library before the game; if time runs short, the Weathervane Spire folds into the finale (the fan found at the Torn Edge's door), keeping four tools, three dungeons, a finale and the bonus, all meeting the rules. Not cut: the ending, the curve, every screen's way back |
| A pilot that walks and solves gets stuck in ways the platformer's search didn't | Puzzles carry solution tables, the solver is the same code as the area check, ice rooms are solved by search, bosses by their library tactic, and the softlock report says which objective it was on |
| Top-down vector art looks flat | Three-quarter walls with faces and shadows, canopies over the hero, shadows under every sprite, soft floor edges, cloud shadows and parallax round islands and below the clouds; looked at in shots before the playtest |
| Children get lost | The journal always says the goal, the map marks it, the area banner names where you are, and helper mode's hint sparkle points the way |
| Too long or too short for a sitting | The bands and the curve keep it in 30 to 60 minutes; the save lets her stop at any waystone |

## For the owner to decide

1. **The name, the hero and the cast**, if your daughter would like to choose (working title *Tansy and the Windborne Map*; Tansy is a pangolin; renaming is a `text.json` change).
2. **Music.** The three built-in tracks are calm and few for ten areas. Three or four CC0 loops (a village tune, a cave theme, a sea theme, a boss tune), downloaded by you and recorded in `assets/library/LICENSES.md`, would suit it better; until then the built-in tracks and the new ambience are used.
3. **Helper defaults.** Proposed: helper mode off for a new save, offered once on the pause menu after the third dizzy spell in one area ("Want a helping hand?" yes or no), never turned on by itself.
4. **Combat.** Proposed: gentle (enemies puff into fluff, bosses calm down, no game over). If she wants it tougher, the enemies' hearts and speed are data.
