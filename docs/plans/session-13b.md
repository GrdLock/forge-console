# Session 13b plan: reference game 4, a 2D vertical-scrolling shooter

Written 2026-12-13. Session 13b of [game-quality-plan.md](../game-quality-plan.md), after sessions 11b ([session-11b.md](session-11b.md)), 12 ([session-12.md](session-12.md)) and 13 ([session-13.md](session-13.md)). Planned on Opus; the coordinating session reviews this plan and may hand the build to Sonnet. The owner will playtest it with their daughter, so it must be complete, polished and playable from start to finish.

## Context

- **What exists.** The Forge game library (`game-lib/`) runs a package in a worker under SES at 60 Hz and sends scenes; the page checks every scene and an adapter draws it. There are three families: the platformer (Lumi, side view), racing (Whizzwood, 3D) and the adventure (Tansy, `view: "top"`). The 2D scene has one tile grid per level, parallax backgrounds, sprites drawn from vector looks (`looks.json`), up to 32 effects and 1000 sprites a frame, and text only by key.
- **What the last two sessions taught** (review notes in the shared notes folder). Session 13 needed two review rounds because the look started as placeholders, the map, the journal and the bonus area were left out, and the library tests were thin. This plan therefore: names every screen and builds them all; puts the look work (painter, backdrops, effects, shading) **before** the game's stages and checks it with screenshots at a checkpoint; lists the library tests by name; and says plainly what is not in this session.
- **The level-depth rules for the shooter:** each stage is its own place, enemy mix and hazard, not a recolour; each has a signature (a formation type, a terrain feature or a weapon to learn) used in four beats; set pieces come mid-stage (a big ship, a canyon run, a fight among moving terrain); each stage's boss tests its idea; the curve rises across the game.
- **Ideas studied, not copied.** From *1942* and the classic vertical shooters: a fixed upward scroll, waves in formations, a power-up ladder, a limited bomb, a dodge roll, ground and air targets, a big boss at each stage's end, score chains and a high-score table. The craft, characters, world, names, story, patterns and stage layouts are all our own.

## Decisions for this session

1. **The shooter is a fourth family in the library** (`game-lib/src/shooter/`), as data plus one line of code: `defineShooter({ craft: "sparkwing", intro: "intro", ending: "ending" })`. Stages, enemies, formations, bullet patterns, weapons, bosses, hazards, moving terrain, story, ranks and unlocks are data checked by schemas, with a guide entry. `FAMILIES` gains `shooter`; the library version goes to `1.3`. Lumi, Whizzwood and Tansy keep `1.2` and are unchanged.
2. **A stage is one tall level that scrolls up.** A stage is one `level` scene, at most 28 tiles wide and 400 tall (inside today's caps). The camera rises at a speed the stage sets per stretch (`speed` keys by row, default 1.25 tiles/s; a canyon run may go to 2.5). That gives 3 to 5 minutes a stage. The view is a **24 × 18 tile playfield** (960 × 720 at 40 px), centred between two **side panels** (160 px each) that hold the HUD, as an arcade cabinet turned sideways would. The camera eases up to 2 tiles left or right with the craft, so a 28-wide stage gives a little room to swing (the classic feel). The scroll stops for the boss. The cloud and mist layers keep drifting, and in sky arenas the backdrop below keeps scrolling, so a boss screen never looks frozen.
3. **A new view of the 2D scene, `"aerial"`, not a new dimension.** `LevelScene.view` gains `"aerial"`: land seen from high above, with its own tile codes (below) and its own painter (`adapters/pixi/src/aerial.ts`). The painter reuses the top-down painter's chunk cache, but its art is drawn for a camera in the sky: seas with wave bands and foam, shores, fields in rows, forest canopy, rivers, red-rock mesas and **canyon walls drawn tall** (a lit top, a long face and a cast shadow), ice and snow, marsh, rooftops, metal decks with seams and rivets, and open sky (void) where the backdrop shows through. Planes cast **shadows on the ground** offset by their height (`lift`, below), so you can see they fly above it.
4. **Depth in layers.** From the back: the *under* backdrop (seen only through open sky: the sea far below, a valley, a cloud bank, stars); the ground tiles; ground sprites (turrets, boats, tanks, moving terrain); air-unit shadows; *low* layers (mist banks and drifting cloud shadows that slide over the ground at their own speed); air sprites and bullets; *high* layers (wisps of cloud above everything, which pass faster than the ground); effects; the side panels and HUD. Each layer scrolls at its own factor, so the screen has real depth even over open sea.
5. **Gentle and kind, with a clear rulebook.** The enemies are clockwork wind-up toys and junk-machines. When beaten they pop into springs, gears and stars, never fire or blood. Every boss is piloted by one of Tinker Gristle's little clockwork helpers, who floats away under an umbrella when the machine falls apart. **Lives:** each life has a shield of 3 pips. A hit takes a pip and gives 2 s of blink; the last pip lost costs a life. **Continues are unlimited** ("Keep going?", with the cursor on Yes): you go back to the last checkpoint with full lives, the chain resets, the score is kept and the results count the continue. There is never a game over that takes progress away. **Helper mode** (pause menu, off by default, never called "easier"): 5 pips, enemy bullets 25% slower, the hitbox always shown, and a bomb that goes off by itself when you'd lose your last pip with a bomb in stock.
6. **Controls** (the device's buttons; keyboard and gamepad map to them as today, and every hint names the key or button in use through `{btn:…}`):
   - D-pad moves in 8 directions.
   - **A** fires; hold it for auto-fire.
   - **B** drops a **bomb**, which clears enemy bullets, hits everything on screen and gives a short shield. In menus B goes back, as in the other games, so on the keyboard J is bomb and back.
   - **X** does a **barrel roll**: 0.45 s of passing through bullets, then a 1.2 s cooldown shown as a ring on the craft.
   - **L** (hold) flies in **focus**: slower, with the hitbox shown.
   - **R** cycles the wingmates' formation (spread, close, behind).
   - **Start** pauses, and **Select** (Esc on the keyboard) leaves the game, as the shell does.
7. **Bullets get their own compact list in the scene.** Hundreds of bullets as full sprites would cost the check and the adapter too much. `FrameScene.bullets` is a list of `{ look, xy }` groups: one look per group, with positions as a flat number array. Shots, enemy bullets and pickups that need no animation go there. The page checks it (below), and the adapter bakes each bullet look once into a texture and draws the bullets from a pooled particle container. Enemies, bosses, the craft and the larger pickups stay ordinary sprites.
8. **Sounds and music are made by a script** (`scripts/make-sounds.ts`, deterministic, our own, CC0 in `LICENSES.md`), as in session 13. New sounds: `shot zap boom boom-big bomb powerup medal extend warn graze`. New music: six short synthesised loops (`sky-harbour sky-canyon sky-marsh sky-frost sky-gears sky-storm`) plus `sky-boss` and `sky-title`, at 16 kHz mono, about 3 MB in all (at most 4 MB). The asset-library test checks the size, and that each loop ends where it starts.
9. **The bot's levels are the stages.** `levels()` lists the stages and the bonus. `start(stage, { seed, assist, route })` starts at the stage's first row with the power level the stage declares (`start.power`, so a stage can be tested alone). A `game` run plays every stage in order from a fresh save and checks that each stage's declared start power is no more than what the pilot carried out of the stage before it, so the starts can't lie.

## The library gains a shooter family (`game-lib/src/shooter/`)

```
game-lib/src/
  scene/protocol.ts       + view "aerial", bullets, sprite flash and lift, effects, panels (below)
  scene/check.ts          + their checks
  shooter/
    data.ts               schemas: shooter.world, .stage, .enemies, .patterns, .weapons, .bosses, .story, .tuning, .hangar
    tiles.ts              aerial tile codes and characters; what is solid (a wall), what is open sky
    parse.ts              rows or layout pieces + legend → grid, ground parts, movers
    space.ts              the spatial hash for bullets, shots and bodies (collision in one pass)
    motion.ts             enemy motion scripts (below)
    formations.ts         formations: a list of members with offsets, delays and a shared path
    patterns.ts           bullet patterns (below), deterministic, with telegraphs
    bullets.ts            the bullet pool: move, curve, slow, re-aim, leave the screen
    player.ts             the craft: move, focus, shots by weapon and level, roll, bombs, shield, lives, wingmates
    terrain.ts            the scroll, solid walls, squeeze, moving terrain (movers) and what rides them
    hazards.ts            vents, beams, falls, lightning, whirls, fog (below)
    enemies.ts            spawning from the timeline, hit points, armour, drops, ground and air
    bosses.ts             boss kinds (below): parts, phases, the test each one makes
    score.ts              score, chain, formation bonus, medals, extends, ranks, the high-score table
    stage.ts              the running stage: timeline by row, checkpoints, forks, boss start, results
    runtime.ts            defineShooter, the screens, the HUD panels, the save, the bot interface
    save.ts               the save (below), damaged → fresh
    pilot.ts              the dodger, the aimer, bombs and rolls, routes, secrets, boss tactics
    stage-check.ts        the build-time check (below)
    depth.ts              the depth report, its bands, variety and the curve
    fixture.ts            a tiny two-stage shooter (one formation of each kind, one boss of each kind) for the tests
```

`api.ts` gains `defineShooter`; `host/runtimes.ts` gains `shooter`; `package/data-schemas.ts` the new schema names.

### Aerial tiles (`tiles.ts`; the theme names the look of each)

| char | tile | char | tile |
| --- | --- | --- | --- |
| ` ` | open sky (the *under* backdrop shows) | `#` | cliff or canyon wall (**solid**: blocks the craft) |
| `~` | deep sea | `M` | mesa top (high ground, not solid) |
| `-` | shallows | `^` | mountain or crag (solid) |
| `:` | sand or beach | `*` | snow |
| `.` | grass or meadow | `i` | ice |
| `"` | field (rows) | `%` | marsh, reeds |
| `T` | forest canopy | `o` | lily pond |
| `=` | road or rail | `_` | metal deck (plating) |
| `,` | dirt or canyon floor | `+` | rooftops |
| `r` | river | `H` | pipe or girder (solid) |
| `w` | wooden dock or bridge | `c` | cloud floor (finale; not solid) |

At most 48 codes (`AERIAL_TILE_MAX = 47`, checked).

### A stage (`shooter.stage`, `data/stages/<id>.json`)

| Field | What |
| --- | --- |
| `title`, `theme`, `background`, `music`, `bossMusic` | Names in the package or the built-in library |
| `challenge` (1 to 5), `signature` | The signature is one of the library's named ideas (list under the depth report) |
| `rows` or `layout` | ASCII as the other families: `rows` (top row is the end of the stage), or `layout: { width, height, pieces: [{ name, x, y, rows }] }` |
| `legend`, `parts` | Ground things by position: `turret`, `tank`, `boat`, `bell` (a secret target), `cache` (a crate of score stars), `gate` |
| `speed` | `[{ row, tps }]` scroll speeds |
| `movers` | Moving terrain: `{ id, look, rect: [w, h], solid, path: [[x, y], …], period, loop, carries: [enemy ids] }`. Axis-aligned, so collision stays simple; rotating decor is only a look |
| `hazards` | `[{ kind, row, … }]` (below) |
| `waves` | The timeline: `[{ row \| after, formation, enemy, count, from, path, spacing, mirror, beat, fork }]` |
| `checkpoints` | Rows; continues start from the last one passed |
| `forks` | `[{ row, until, sides: [{ x0, x1, reason }] }]`: where the terrain splits, and why each side is worth taking (a medal, a power-up, a cache) |
| `setpieces` | `[{ kind, row, until }]`: `big-ship`, `canyon`, `floes`, `convoy`, `climb`, `gauntlet` (each proved by the check and measured by the report) |
| `medal` | Where the stage's hidden golden feather is and what reveals it: `{ reveal: "bomb" \| "shoot" \| "fork", at, hint }`. It is always hinted: a cracked rock, a bell out of place, a glint |
| `boss` | `{ kind, look, name, parts, phases, tests }` |
| `start` | `{ power, weapon, bombs }` for testing the stage alone |
| `ranks` | Score lines for S, A, B and C |

### Motion scripts (`motion.ts`)

`line` (a straight line at an angle), `path` (a smooth curve through points relative to the playfield), `swoop` (in, a U-turn, out), `sine`, `hover` (in to a spot, a pause to fire, out), `dive` (a lock onto the craft's x, then down), `orbit` (round a point), `snake` (follow the leader's trail), `ground` (fixed to the terrain, scrolling with it), `ride` (on a mover) and `turn` (slow homing, with a turn rate). Every script is a pure function of time and its start, so runs replay exactly.

### Formations (`formations.ts`)

`v`, `line`, `column`, `wall` (a row across), `ring`, `pincer` (from both sides), `snake` (a chain on one path), `stack` (a column that splits), `box` and `spiral`. A formation shares one path, so the whole group moves as one. Shooting every member gives a **formation bonus** and a sparkle. Members can be mixed (a leader of another kind).

### Bullet patterns (`patterns.ts`, `shooter.patterns`)

Named data on top of library kinds:

- `aimed`: n bullets in a fan aimed at the craft.
- `ring`: n bullets all round.
- `spiral`: a rotating stream.
- `wall`: a row with a gap.
- `wave`: a sine stream.
- `rain`: bullets falling from the top edge.
- `bloom`: a ring that slows, then re-aims.
- `lance`: a thin warning line, then a beam.
- `burst`: a spray, seeded.

Each takes count, speed, spread, rate, delay, turn and the bullet look. Every pattern starts with a **telegraph**, a glint at the muzzle 0.3 s before it fires, so nothing comes out of nowhere. The library caps enemy bullets at 400, and the check refuses a stage whose worst moment the pilot measured over 300.

### Weapons and power (`player.ts`, `shooter.weapons`)

Three weapon kinds, each with four levels:

- `spread`: seeds in a widening fan.
- `lance`: a straight beam that goes through enemies.
- `bees`: slow homing sparks.

A coloured **capsule** switches the weapon, and taking the colour you already have raises the level. **P chips** fill the power bar, and each full bar is a level. Losing a life drops one level, never back to the start.

Other pickups:

- **Bomb**: +1, up to 5.
- **Shield pip**: one more pip, up to the most a life can hold.
- **Wingmates**: two small helper birds that fire with you, for 30 s or until you're hit.
- **Score stars**: worth more the longer the chain.
- **Golden feather**: the secret medal.

An extra life comes at 50,000 points and every 150,000 after.

### Score and chains (`score.ts`)

- **Score**: a base value per enemy, times the chain multiplier.
- **Chain**: each enemy beaten within 1.5 s of the last adds one (×1 up to ×16). The HUD shows the chain count, a draining bar and the multiplier. A hit or a continue resets it.
- **Bonuses**: formation bonus, no-hit stage bonus, boss time bonus, feather bonus.
- **Ranks** (S, A, B, C) come from each stage's `ranks`.
- **The high-score table** has 5 rows of score, callsign, stage reached and craft colour.

A **callsign** is picked from 12 named in `text.json` (Comet, Pebble, Breeze…), never typed. That way kid mode never shows a word that wasn't screened, and three letters can't spell anything rude.

### Hazards (`hazards.ts`)

`vent` (a steam column on a timetable, telegraphed by a hiss and a ring), `beam` (a searchlight that sweeps; a roll passes through), `fall` (icicles or rocks dropping in lanes, with shadows first), `lightning` (a strike line that glows for 1 s, then strikes), `whirl` (a spot that pulls the craft gently) and `fog` (mist banks on the low layer that hide ground turrets until you're close; nothing is ever invisible, as they show their glint). Walls (`#`, `^`, `H` and solid movers) block the craft. If the scroll pushes it against a wall, it is nudged aside, and only a true squeeze costs a pip.

### Bosses (`bosses.ts`)

A boss kind is library code with phases the data sets, made of **parts** (a core and armour, guns and arms, each with its own points, look and patterns per phase), with a pilot tactic the library owns:

| Kind | How it fights | What it tests (`tests`) |
| --- | --- | --- |
| `carrier` | Launches formations from its decks; wiping a whole formation knocks off an armour plate, and the core opens when all plates are gone | `formation` |
| `burrower` | Bores through the canyon walls, coming out at marked holes on either side while the walls narrow | `walls` |
| `shell` | Its core is shelled; only a bomb cracks the shell, then shots | `bomb` |
| `floe` | Rides a great iceberg that splits as it is hit; the fight moves among the drifting pieces (solid movers) | `floes` |
| `spinner` | A turning fortress that sweeps beams; you roll through them to reach its gaps | `roll` |
| `tower` | The finale: phases that each ask for an earlier idea (named in `phases[].tests`) | `remix` |
| `gunship` | A general multi-part ship with phases (for AI games and the bonus) | `pattern` |

The stage check refuses a boss whose `tests` isn't the stage's signature (the finale's `remix` must name at least four earlier signatures). Bosses are never "killed": parts pop off, the machine sputters and sinks, and its pilot floats away under an umbrella.

### Screens, HUD and save

**Screens:**

- **Title**: a live aerial scene behind it, with the Sparkwing flying over the harbour, the logo, and the menu on a panel. The menu has Continue (when a save exists), New game (with a yes/no over a save, the cursor on No), Stage select, High scores, Hangar and Leave.
- **Story**: panels, each over its own live scene (a stage's terrain scrolling, with the characters as sprites).
- **Stage intro**: the stage's name and a one-line goal.
- **Play.**
- **Pause**: Keep flying, Helper: on/off, Restart from checkpoint, Back to the title.
- **Keep going?**
- **Results**: numbers count up (score, enemies beaten in %, best chain, feather, no-hit, continues), then the rank and "New best!".
- **Stage select**: a map of the islands, with the Sparkwing flying between unlocked stages, each with its best score, rank and feather.
- **High scores.**
- **Hangar**: craft colours unlocked by ranks, plus the golden Sparkwing.
- **Ending**, then **credits** that scroll over a flight across all six places.

Every screen has a visible way back (B, and a Back item in lists) and a hint that names it.

**HUD in the side panels** (framed looks, brass and wood):

- Left panel: score, best, the chain count with its bar and multiplier, and the stage's progress bar with the checkpoints marked.
- Right panel: lives, shield pips, bombs, the weapon and its level, the power bar, wingmates, and the stage's feather (empty or found).

On the playfield: the boss's bar and name, and the roll's cooldown ring on the craft.

**The save** (package rule, 4 KB) holds:

- the story's progress (the stage reached, its checkpoint, score, lives, power and weapon, continues used);
- per stage: best score, best rank and whether the feather was found;
- stages unlocked, the bonus unlocked and finished;
- the high-score table, helper, the colour chosen and colours owned, and whether the ending has been seen.

A test fills a save as a finished game would and checks it stays under 2 KB. A damaged save, one over the limit or one with a wrong version is a fresh start.

### Unlocks and the finale

Clearing a stage unlocks it in Stage select. Rank A or better on a stage unlocks a craft colour (six colours). All six golden feathers open the bonus stage, the **Starlight Run**, and finishing it gives the golden Sparkwing. Stage 6 is the finale, and the ending plays after it.

## The scene protocol and its check (the line that must hold)

| Change | Rule in the check |
| --- | --- |
| `LevelScene.view: "aerial"` | Codes over `AERIAL_TILE_MAX` are a fault; `side` and `top` unchanged |
| `FrameScene.bullets: { look, xy }[]` | Up to 16 groups; each look in the vocabulary; `xy` a flat array of finite numbers inside the level ±4 tiles, even length, at most 1600 positions in all (over the cap dropped and counted) |
| `SceneSprite.flash` (0 to 1, a white hit flash) and `lift` (0 to 6 tiles, the height that offsets its ground shadow) | Out of range or not finite dropped and counted |
| `HudIcon` in the side panels | Unchanged (screen space is already allowed); panel looks are ordinary looks |
| Effects `boom boom-big spark shock gears smoke streak` | Added to the effect list |
| Background layer kinds `cloud-shadows mist high-clouds sea-far` and a layer `place: "under" \| "low" \| "high"` (aerial levels only) | Schema-checked as other layers |
| New sounds and music | Added to the built-in library list, with files |

The 3D check is unchanged. Text still comes only by key, looks only from `looks.json`, and themes only from `tiles.json`.

## The Pixi adapter (`adapters/pixi/src/`)

| File | Job |
| --- | --- |
| `aerial.ts` | The aerial painter. It draws chunks of 16 × 16 tiles once and caches them, with seeded detail per kind: wave bands and foam on shores, field rows, canopy puffs with dark gaps, river glints, mesa tops with strata, canyon walls with a lit top, a long face and a cast shadow, snow drifts and blue ice cracks, reeds and lily pads, roof tiles with chimneys, and deck plates with seams, rivets and hazard stripes. Water shimmers on a slow overlay, not by redrawing chunks |
| `aerial-backdrop.ts` | The *under*, *low* and *high* layers: `sea-far`, `valley`, `cloudbank` and `stars` under; `mist` and `cloud-shadows` low; `high-clouds` high, each with its own scroll factor and drift |
| `bullets.ts` | Each bullet look baked once to a texture (with a soft glow ring baked in for enemy bullets, so they read against any ground), drawn from a pooled `ParticleContainer` |
| `renderer.ts` | Picks the painter by `view`, adds the shadow layer (a dark silhouette of each sprite with `lift`, offset and soft) and the white flash (a silhouette template per look, at `flash` alpha), and puts the layers in decision 4's order |
| `effects.ts` | `boom` (a flash, puffs and sparks), `boom-big` (rings, puffs, gears and a shockwave), `spark` (a small hit), `shock` (the bomb's ring), `gears` (springs and gears tumbling), `smoke` (a trail from a damaged boss), `streak` (speed lines in a canyon run) |

Speed: chunks are cached, bullets are one particle container, effects stay in one graphics object, and sprites are pooled by id as today. `pnpm games:fps` proves it at the busiest moments (below).

## The stage check (refused at build time, with the reason)

A stage is refused, with the reason, if any of these fail:

- **Size:** at most 28 × 400 and 20000 tiles.
- **A way through:** the craft can pass every row. A flood fill over the open cells along the scroll, with the movers at their worst moment, finds a gap at least 3 tiles wide everywhere.
- **The start:** the first 6 seconds have no enemy bullets and no walls within 4 tiles of the start.
- **Forks:** both sides of every fork are passable.
- **Waves:** every wave names a known formation, enemy, path and pattern, and spawns inside the stage's rows.
- **Checkpoints:** at least two, in increasing order, and none inside a set piece.
- **Set pieces:** each one is really there: `big-ship` an enemy with at least 6 parts, `canyon` walls leaving at most 12 tiles for at least 40 rows, `floes` at least 3 solid movers carrying enemies on screen at once, `convoy` a ground column of at least 6, `climb` a vertical stretch of solid girders, `gauntlet` back-to-back waves with no rest.
- **The boss:** its `tests` matches the signature, and the finale names at least four earlier ones.
- **The feather:** its reveal is a real target or fork, and it has a hint.
- **Names:** every look, theme, background, music, sound and text key exists.
- **Signature:** the signature is something the stage's data actually contains.

## The bot and the depth report

**The pilot** (`pilot.ts`) plays through the real simulation's buttons, as the other pilots do:

- **Dodger**: every step it looks ahead 40 steps. It knows every bullet's future, because bullets are deterministic, and it knows the hazards' timetables and the walls. It tries 9 directions (with and without focus) over a short horizon and keeps the move with the most clearance. Near a beam, or when it is boxed in, it rolls; if no move is safe, it bombs.
- **Aimer**: it lines up under the target worth most: finishing a formation first, then armour a boss needs, then whatever is nearest.
- **Collector**: it takes power-ups and stars when that is safe.
- **Routes**: `route` picks a fork's side, so every side is proved by being flown.
- **Secrets**: the stage's `medal` data tells it what to do to reveal the feather (bomb here, shoot that), and a collect-everything run takes every feather.
- **Bosses**: each boss kind has its tactic (wipe the carrier's formations, wait at the burrower's next hole, bomb the shell when it is open, hop between floes, roll through the spinner's beams, follow the tower's phase).

`start(stage, { seed, assist, route })`. With `assist.invulnerable` nothing hurts the pilot, which proves the stage can be finished. **Without the assist, the pilot must also clear every stage with no continue (3 lives, helper off).** This is the fairness proof that every pattern can be dodged. Its hits and lives lost go in the report against the band. The softlock check uses `progress` (the scroll row, then the boss's health), which must rise within 30 s.

**Checks** for every game (crash, safe start, softlock, step budget, missing text and looks), plus:

- every stage is cleared with the assist and without it;
- every fork side is flown;
- every feather is collected;
- the whole game is played from a fresh save (`game`), and the save it writes stays valid and under the limit;
- the step time stays under budget in the busiest moment.

**The depth report** (`shooter/depth.ts`, through `depth()`), per stage:

| Measure | How |
| --- | --- |
| Time | The pilot's time with the assist (the scroll plus the boss) |
| Waves, formation kinds, enemy kinds, pattern kinds | Counted from what spawned and fired in the run |
| Signature beats | Waves and sections tagged `beat: teach, danger, mix, test`. Each must happen in order: `teach` with no enemy bullets on screen (safe first), `danger` with bullets, `mix` together with another of the stage's ideas, `test` in the boss. At least four uses |
| Set pieces | From the data, proved by the check, and each must fall mid-stage (between 20% and 85% of the rows) |
| Boss | Its `tests` matches the signature; how long the fight took; the pilot used the signature during it |
| Forks | Splits flown, and each side's reason found on the run (a medal, a power-up, a cache) |
| Rest | Calm stretches (4 s or more without enemy bullets) between busy ones; at least challenge + 1 of them |
| Peak | The most enemy bullets on screen at once, and the busiest second |
| Hazards and terrain | Hazard kinds, mover count, rows of wall |
| Fairness | Hits and lives lost on the pilot's run without the assist |
| Variety | Against the stage before: new enemy kinds as a share, and whether the theme, background, music, hazard kind and signature differ. A stage whose enemy looks are mostly the last stage's looks with new tints is `flat` (a recolour) |

**Challenge bands** (first numbers, set to the pilot's pace once built, as before; the final numbers go in the guide):

| Challenge | Seconds | Waves | Enemy kinds | Pattern kinds | Set pieces | Checkpoints | Rest | Peak bullets | Hits at most (no assist) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 150 to 260 | 14 | 4 | 3 | 1 | 2 | 2 | 25 to 60 | 6 |
| 2 | 170 to 280 | 18 | 5 | 4 | 1 | 2 | 3 | 40 to 90 | 7 |
| 3 | 190 to 300 | 22 | 6 | 5 | 2 | 2 | 4 | 60 to 140 | 8 |
| 4 | 200 to 320 | 26 | 7 | 6 | 2 | 3 | 5 | 80 to 200 | 9 |
| 5 | 210 to 340 | 30 | 8 | 7 | 2 | 3 | 6 | 100 to 300 | 10 |

**The curve** (game-wide, `curve()`, printed by `pnpm games:test`):

- Stages in order never drop in challenge.
- Each stage brings at least one new thing: an enemy motion, a pattern kind, a hazard or a terrain kind (the bonus is exempt).
- The peak bullets broadly rise (no stage below 70% of the one before).
- The finale asks for at least four earlier signatures.
- The whole game's pilot time is 18 to 32 minutes.

A shortfall against the band, the beats, variety or the curve is a `flat` finding. It blocks a built-in game and is a warning for an AI game.

**Signatures the library names:** `formation`, `walls`, `bomb`, `floes`, `roll`, `remix`, `ground`, `fog`, `homing`, `lance`, `wingmates`, `chain`, `pattern`.

## The game: *Sparkwing and the Six Sky Chimes* (working title)

Original characters, names, world and story. A web search on 2026-12-13 found no game called *Sparkwing*; the nearest name is an unrelated side-scroller, *Spacewing War*. Bright and gentle: everything you fight is a wind-up machine, and the villain is lonely, not evil. The game id is `sparkwing`, a built-in adult game (`builtin-sparkwing`) that kid mode sees only once approved. Content is `{ scary: 0, violence: 1 }`, as for Tansy.

**Story.** The islands of **Breezeholm** keep their weather with six Sky Chimes, one hung on each island, which ring the seasons in. **Zuzu**, a young fennec fox, is the island post's newest pilot and flies the *Sparkwing*, a little dragonfly-winged biplane she built with her grandmother **Nana Tock**. One morning the chimes are gone. **Tinker Gristle**, a magpie inventor who collects shiny things, has wound up a fleet of clockwork critters and carried the chimes off to his flying junk tower. Without them the harbour fogs, the canyon dries, the marsh glooms, summer snow falls on the peaks and the factory smoke never clears. Zuzu flies after each chime. Each one is held by one of Gristle's great machines, and each machine is piloted by one of his tin helpers, the **Bolts**. At the tower, Gristle admits he only wanted to hear the chimes up close, because nobody ever invited him to the festival. Zuzu invites him, the chimes go home, and the ending shows the festival, with Gristle playing the chimes in the band.

Story panels: three at the start, one after each stage (the chime coming home), and three at the end.

**The craft.** The Sparkwing: a rounded little biplane with dragonfly wings that shimmer and a propeller, with Zuzu's ears poking out of the cockpit. It has states for bank left and right, roll, hurt (a puff and a wobble) and happy (a loop). It casts a shadow on the ground, and its colour comes from the Hangar.

**Cast.**

- **Zuzu**, the hero.
- **Nana Tock**, who talks on the radio in the stage intros.
- **Tinker Gristle**, the magpie.
- **The Bolts**, Gristle's tin helpers, who pilot every boss and float away under umbrellas.
- **Postmaster Puffin**, who sends Zuzu off.

**Stages** (each its own place, enemy mix, hazard and moving terrain; the challenge rises; each has a signature in four beats; from stage 2 each has at least one fork; set pieces come mid-stage):

| # | Stage | Ch. | Place and look | Enemy mix (new kinds) | Hazard / moving terrain | Signature (four beats) | Fork | Set piece | Boss (tests) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Harbour Isles** | 1 | Turquoise sea, sandy islets, docks and a lighthouse, gulls' shadows | Paper gliders (`v`, `line`), bobbing buoys (ground), wind-up ducks (boats) | Drawbridges that lift, a barge that sails across | `formation`: a calm V of gliders with no fire; V's that shoot; V's together with boat turrets; the boss | (none: one way, two lanes round the lighthouse) | **The Cog Barge**: a long ship scrolling up under you with 8 turrets and a crane | **Tugtug**, a clockwork tug-crab (`carrier`): wipe the formations it launches to knock its plates off |
| 2 | **Redrock Canyon** | 2 | Red mesas, a dry river, orchards on the tops, long wall shadows | Drill moles (pop out of walls), tumble-tops (`spiral`), hopper kites (`swoop`) | Walls; sliding rock gates; a rope bridge | `walls`: a wide gorge with nothing in it; a gorge with turret nests on the ledges; gates sliding with snake formations; the boss | Left gorge (power-up cache) or right gorge (the feather's bell) | **The canyon run**: the scroll speeds up to 2.5 through a winding narrow gorge with streaks | **Rattlerock**, a drill machine (`burrower`): it bores out of marked holes while the walls close in |
| 3 | **Mistmere Marsh** | 3 | Green-grey marsh, lily lakes, reeds, glowing lanterns, low mist banks | Frog tanks (ground, shelled), lantern moths (`orbit`), lily-pad rafts with turrets | Fog banks hiding turrets (with glints); raft movers | `bomb`: shelled frog tanks in the open that only a bomb cracks (bombs are given here); tanks under fire; tanks on rafts with moths; the boss | The reed channel (bombs) or the open lake (stars) | **The lantern convoy**: a slow column of lantern barges and tanks crossing the lake | **Bogwallow**, a great frog engine (`shell`): bomb its shell open when it gulps, then shoot the core |
| 4 | **Frostpeak Floes** | 3 | Snowy peaks, a blue glacier, then dark sea crowded with ice floes | Snowball tanks, icicle bats (`dive`), penguin sleds (ground, `line`) | Falling icicles in lanes; drifting floes (solid movers) | `floes`: floes drifting apart in calm water; floes carrying turrets; floes and falling icicles; the boss | Over the glacier (icicle lanes, stars) or along the sea (floes, a capsule) | **The floe field**: a fight among a dozen drifting floes, each carrying turrets | **Hailbeard**, a plough-walrus machine on a berg (`floe`): the berg splits as you hit it, and the fight moves among the pieces |
| 5 | **Gearworks Town** | 4 | Gristle's factory roofs, conveyors, chimneys, metal decks, orange steam | Rivet drones (`turn`), crane arms, piston turrets, searchlight towers | Steam vents; sweeping beams; pistons and sliding walls (solid movers) | `roll`: a single slow beam in an empty yard; beams with turrets; beams and vents with drones; the boss | Over the roofs (vents, feather) or along the conveyor (turrets on belts, capsule) | **The Chimney Dreadnought**: a huge flying factory passing under you for 40 s (12 parts) | **The Whirligig** (`spinner`): roll through its sweeping beams to its turning gaps |
| 6 | **Gristle's Sky Tower** (finale) | 5 | Above the clouds at sunset into a storm; then the junk tower itself, girders and scrap | Everything before, remixed, plus magnet bells (`bloom`) | Lightning; girders (solid); falling junk | `remix`: one stretch for each earlier idea, then two together | Three ways up the tower: girder maze, the storm side, the scrap chute | **The climb**: up the tower's face among swinging junk | **The Magpie Engine** (`tower`): five phases, one per earlier idea (formations, walls closing, a shell, floes of junk, beams), then the ending |
| — | **Starlight Run** (bonus) | 5 | Night over the islands, stars below, the chimes glowing | The hardest waves of the game, remixed, and star-pattern bells | Every hazard, briefly | `chain`: a gauntlet that pays out only for long chains | Two | **The gauntlet** | **Gristle's spare engine** (`gunship`), a friendly rematch; reward: the golden Sparkwing |

**Secrets and things to collect.** One golden feather per stage, always hinted (a cracked rock with a glint, a bell where no bell should be, a side of a fork). Score stars, capsules, bombs, wingmates and pips come from enemies and caches.

**Look per stage.** Turquoise and sand with white foam and gull shadows; red rock with ochre strata and green orchards; grey-green marsh with warm lantern light in the mist; white and ice-blue with dark sea; rust, brass and steam-orange; sunset gold to storm purple over clouds; and navy night with starfields below. The look checkpoint in the build order compares them side by side before the stages are built.

**Data, not code:**

- `data/world.json`: stage order, unlocks, the bonus, ranks and callsigns.
- `data/stages/*.json`: 7 files.
- `data/enemies.json`, `data/patterns.json`, `data/weapons.json`, `data/bosses.json`.
- `data/story.json`, `data/tuning.json`, `data/hangar.json`.
- `data/looks.json`, `data/tiles.json`, `data/backgrounds.json`.
- `text.json`.

`src/main.ts` is one line. A builder in `games/sparkwing/tools/` (as for Lumi and Tansy) writes the stage files from named pieces, but the files stay the readable format the AI will write.

## Tests

**Kid mode and the scene boundary** (CLAUDE.md rule 3), each a Vitest test:

1. The 2D check drops and counts each of these: an unknown `view`, an aerial code over the maximum, `bullets` with an unknown look, odd length, non-finite numbers, out of bounds or over the caps, and `flash` or `lift` out of range. A side-view or top-view level is unchanged.
2. The package check: a shooter data file that fails its schema is refused; a stage, enemy, boss or story naming a missing text key or look is refused; data strings keep the no-sentences rule; `collectPackageText` covers the whole shooter bundle.
3. The static check passes the game; its code is one line.
4. Callsigns are text keys only: the high-score table can't hold or show a free string (a hostile save with one becomes a fresh start).
5. A damaged, over-limit or wrong-version shooter save is a fresh start; a finished game's save stays under 2 KB.
6. `builtin-sparkwing` is "not found" in kid mode until approved, playable once approved and hidden again when un-approved (a shell test). `games:e2e` plays it in kid mode in the simulator: not listed, approved, title, story, the first stage flown for a while, pause and back, Select leaves, and the time limit stops it, with the CSP checked as for the others.
7. The new sounds and music exist in the library manifest, pass the audio check and stay within the size budget; a package can't name a sound outside the library.

**Library** (`game-lib/src/shooter/*.test.ts`, mostly on the fixture):

- **Motion:** every motion script, pure and repeatable.
- **Formations:** every formation's member offsets and shared path, and the formation bonus only when every member is beaten.
- **Patterns:** every bullet pattern's count, angles, speed and telegraph; `bloom` re-aims; `lance` warns before it hits.
- **Bullets:** the pool's cap, and bullets leaving the screen.
- **The craft:** movement and focus, each weapon at each level (shot count and damage), the roll's invulnerability and cooldown, the bomb (clears bullets, hits everything, a short shield), shield pips and lives, the power level dropping one step on a lost life, wingmates, and extends.
- **Terrain:** walls block, the scroll nudges the craft aside, a true squeeze costs one pip, movers carry their riders.
- **Hazards:** each hazard kind and its telegraph.
- **Bosses:** each boss kind is beaten by its tactic and only through what it tests (the shell takes no shot damage until bombed; the carrier's plates fall only to whole formations; and so on).
- **Score:** the chain (window, cap, reset), ranks, the high-score insert and order.
- **Checkpoints and continues:** back to the right row, the score kept, the chain reset.
- **Screens:** every screen can be left with B and a Back item, and every hint names a real button, as in the other families' screen tests.
- **The save:** round trip, damaged saves and the size test.
- **Determinism:** the same seed gives the same run over 5000 steps.
- **Step time:** a fixture moment with 400 enemy bullets, 120 shots and 40 enemies holds a step under 1.5 ms on average (2 ms on CI).

**Stage check and depth:**

- One fixture per stage-check rule.
- Depth fixtures:
  - a stage of one formation kind is `flat` at challenge 3;
  - a stage whose `teach` beat has bullets on screen fails the beat rule;
  - a boss whose `tests` isn't the signature is refused;
  - a stage that recolours the last one's enemies fails variety;
  - a game whose stage 4 adds nothing new fails the curve;
  - a set piece in the first 10% of a stage fails;
  - a fork with a side that can't be passed is refused.

**Adapter:**

- The aerial painter builds chunks for every code.
- A tile edit redraws one chunk.
- Bullets bake once per look and draw from the pool.
- `flash` and `lift` are drawn.
- Each new effect spawns and dies. These run on a fake Pixi where the existing tests do, or in the headed fps run.

**The game:**

- Every stage is cleared with the assist and without it.
- Every fork side is flown, and every feather is collected.
- The whole game is played from a fresh save.
- Every stage meets its band, the beats and variety, and the curve holds.

**Not in `pnpm check`, run before calling the build done:**

- `pnpm games:build` and `pnpm games:test`.
- `pnpm games:walk sparkwing`, normal and `--throttle 6 --fps 5`. It goes through the title, the story (skipped and read), the stage intro, play, a bomb and a roll, pause and back, Keep going?, results, stage select, high scores and the hangar, each left with B. The throttled walk also covers every stage's start.
- `pnpm games:walk` for lumi, whizzwood and tansy.
- `pnpm games:fps sparkwing`: p95 at most 16.7 ms and at most 1% of frames over 20 ms at 1280 × 720. Reported at 1x and 4x: the busiest wave of each stage, every boss, the Dreadnought and the floe field.
- `pnpm games:e2e`.
- `pnpm games:shots sparkwing`: every stage at shares of the way, every boss, every set piece and every screen. Contact sheets go in `.forge/sheets/sparkwing-*.png` and are looked at before reporting.

## Scripts

`games:test`, `games:walk`, `games:shots` and `games:fps` learn the shooter family:

- stages as levels, and the `game` run for `games:test --full`;
- a walk script for the shooter's screens;
- shots by stage and row share, plus `--boss` (shots in each boss fight) and `--busy` (the busiest second of each stage);
- fps at those same moments.

`scripts/make-sounds.ts` writes the new sounds and music.

## Docs

- `game-lib/GUIDE.md`, the shooter family:
  - files, the aerial tile characters, stages, the timeline, motion, formations, patterns, weapons, hazards, moving terrain, bosses and what each tests, score and ranks, the screens, the save and the bot;
  - a **stage-design section**: the bands, the beats, forks with a reason each, set pieces mid-stage, rest between the busy parts, telegraphs, fair density, and a small made-up example that is not from Sparkwing;
  - a note that the aerial view is a view of the 2D scene.
- `CLAUDE.md`:
  - the decisions bullet for session 13b: the family, the aerial view, the bullets list, the gentle rules, the pilot's no-assist fairness proof, the bands and the new sounds;
  - the repo map (`games/sparkwing/`) and the commands that change.
- `docs/decisions.md` (newest first) and `docs/design.md` (the fourth reference game).
- `docs/architecture.md` (no module boundary moves; the shooter folder is named).
- The session's box in `docs/game-quality-plan.md` stays unticked.

## Build order (small commits, `pnpm check` green after each, pushed after each stage that passes the bot)

1. `docs: session 13b plan` (this file). **Stop for review.**
2. `feat(game-lib):` the scene protocol additions (aerial view, bullets, flash, lift, effects, background places), with check test 1. Then the new sounds and music (`scripts/make-sounds.ts`, the files, `LICENSES.md`), with test 7.
3. `feat(adapter-pixi):` the aerial painter, the aerial backdrop, the bullet layer, shadows and flash, and the new effects, with a dev fixture stage on the 2D page to look at.
4. **Look checkpoint.** A screenshot of each of the seven themes (a static strip of each, with sample sprites, bullets and effects) goes into a contact sheet, `.forge/sheets/sparkwing-looks.png`. It is looked at and fixed before any game logic. It should look as finished as Lumi and Tansy do now, not as placeholders.
5. `feat(game-lib):` the shooter data schemas, aerial tiles, parsing, the spatial hash, motion, formations, patterns and bullets.
6. `feat(game-lib):` the craft (weapons, roll, bomb, shield, lives, wingmates), terrain and movers, hazards, enemies, and score and chains.
7. `feat(game-lib):` bosses (every kind), the stage runner (timeline, checkpoints, forks, results), the screens, HUD panels and save, `defineShooter`, and the fixture shooter.
8. `feat(game-lib):` the pilot (dodger, aimer, bombs and rolls, routes, secrets, boss tactics), the stage check, the depth report, bands, variety and the curve; `games:test` and `games:walk` for the shooter.
9. **Checkpoint.** The fixture plays in the browser at the fps gate, and the pilot clears it with and without the assist. If the painter, the bullets or the pilot aren't good enough, they are fixed before the game is written.
10. `feat(games):` Sparkwing: the manifest, text, looks (the craft, every enemy, bosses, panels; shaded, with highlights and outlines), tiles, backgrounds, weapons, patterns, the title and story scenes, and stage 1.
11. `feat(games):` stage 2.
12. `feat(games):` stage 3.
13. `feat(games):` stage 4.
14. `feat(games):` stage 5.
15. `feat(games):` stage 6, the ending and credits.
16. `feat(games):` the Starlight Run, the hangar and unlocks.

    Steps 10 to 16: each stage passes the bot and its band before it is pushed. Anything a stage needs goes into the library in its own commit first.
17. `feat:` `games:shots` and `games:fps` for the shooter; `games:e2e` and the shell test for Sparkwing (test 6).
18. `docs:` the guide, CLAUDE.md, decisions, design and architecture.
19. Every run listed above, then: shots of every stage, boss and screen looked at, contact sheets written, pushed, GitHub Actions green, and the report.

## Not this session

These are cut, with the reason:

- **A two-player mode.** The device has one pad.
- **A second loop or harder mode.** The bands and the curve cover one difficulty, and helper mode already gives a gentler one.
- **Typed high-score initials.** Kid mode can't show unscreened words.
- **Replays saved to disk.** The save is 4 KB.
- **Touch controls.**
- **Generated art** (session 15) and **the AI making shooters** (session 14).

Gateways the library does have, for AI games, are proved by the fixture only, not used by Sparkwing: the `gunship` boss outside the bonus, the `lance` pattern outside stage 5, and the `homing` and `lance` signatures.

## Risks

| Risk | What we do |
| --- | --- |
| The pilot can't dodge dense patterns without the assist | Bullets are deterministic, so the dodger sees the future exactly. The roll and the bomb are its fallbacks, and the fairness proof is the point: a pattern the pilot can't survive is too dense for a child, so it is thinned in the data. The band's hit limit is reported per stage |
| Hundreds of bullets are too slow on the page or the handheld | The compact bullets list, baked textures and a particle container. `games:fps` is measured at the busiest moments at 4x CPU. The library cap is 400 enemy bullets |
| Vector art looks flat from above | Ground shadows by `lift`, canyon walls with faces and cast shadows, mist and clouds at three depths, shaded looks with highlights, and glow rings on bullets. The look checkpoint (step 4) comes before the game logic |
| A scrolling stage is too long or too short for a sitting | Stages run 3 to 5 minutes at the scroll speed, with checkpoints and a save after each stage. The whole game is 18 to 32 pilot minutes, about 30 to 50 for a child with retries |
| The session is very large | The build order keeps each step shippable. If time runs short, the Starlight Run is cut first (the feathers then unlock a colour), never a main stage, the ending, the curve, a screen's way back or the library tests, and the report says so plainly |
| Six music loops make the library large | 16 kHz mono loops, at most 4 MB in all, checked by the asset-library test |

## For the owner to decide

1. **The name, the hero and the cast**, if your daughter would like to choose. The working title is *Sparkwing and the Six Sky Chimes*, and Zuzu is a fennec fox. Renaming is a `text.json` change.
2. **Music.** The made-by-script loops are simple chiptune. If you'd like richer music, three or four CC0 loops downloaded by you and recorded in `LICENSES.md` swap in by name.
3. **How tough it is.** Proposed: the shield pips, unlimited continues from checkpoints, and helper mode offered once on the pause menu after the third continue in a stage, never turned on by itself.
4. **The callsign list** (12 friendly words) for the high-score table.
