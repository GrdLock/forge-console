# Session 12 plan: reference game 2, racing in 3D, and the Babylon scene renderer

Written 2026-12-12. Session 12 of [game-quality-plan.md](../game-quality-plan.md), after sessions 10 ([session-10.md](session-10.md)), 11 ([session-11.md](session-11.md)) and 11b ([session-11b.md](session-11b.md)). Planned on Opus; the coordinating session reviews this plan and may switch the build to Sonnet. Research: [research/kart-racer-design.md](../research/kart-racer-design.md).

## Context

- **What exists.** The Forge game library (`game-lib/`) runs a game package in a worker under SES at 60 Hz and sends scenes; the page checks every scene (the line that must hold in kid mode) and the PixiJS adapter draws it. One family exists: the platformer, with its runtime (title, story, map, shop, pause, results, save, helper mode), its pilot (a search over the real simulation), its depth report and the reference game *Lumi and the Lost Lanterns*. Built-in games are adult games kid mode sees once approved. `pnpm games:build | games:test | games:fps | games:e2e | games:shots` exist, all for 2D.
- **What the spike proved** (`spikes/dog-race/`): a closed Catmull-Rom track sampled every metre, racers located by distance along it (`s`) and side offset, a racing-line driver with skill, lanes and gentle rubber banding, bones as boosts, countdown, laps, places and results; a step costs about 0.015 ms; the pilot is the rival driver. All flat, 2D, shapes only.
- **What the first playtest taught** ([playtests/lumi-1.md](../playtests/lumi-1.md)): things must never look broken (a hidden way in must look like a way in); every screen needs a visible way back; hints name the button for the input in use; and depth and variety matter more than polish: one signature idea per level, more than one way through, set pieces, a rising curve.
- **Racing is 3D** (decided in session 10), with the top-down PixiJS view as the fallback if the 3D renderer slips. The racing logic is on the track, so it is the same either way.

## Decisions for this session

1. **The racing simulation is the library's own, not Havok.** Racers move in the track's own frame (along the road, across it, and height above it), so hills, banked turns, jumps, tunnels, bridges and even loops are just a road whose frame turns. It is deterministic, cheap (the spike's numbers), runs headless for the bot, and needs no engine in the worker. Havok stays where it is, for recipe games. `docs/design.md` says "Babylon.js (Havok physics) for 3D": that becomes "Babylon.js for 3D (Havok only for recipe games)".
2. **3D art is procedural low-poly models described in data** (`models.json`), like Lumi's vector looks: parts made of a few primitives (box, rounded box, sphere, cylinder and cone, capsule, torus, wedge and a **lathe**, a profile turned round an axis, which makes acorns, teacups, pumpkins, tree trunks) with flat colours and named animation roles (wheels spin and steer, the body leans and bounces, ears and tails wiggle, eyes blink). The built-in glTF library models (`lib:kart`, `lib:pine-tree`, `lib:flag`, `lib:start-arch`…) may be named too. Reasons as for Lumi: nothing to download or license, nothing for kid mode to screen but shapes and colours, a format the AI can write before the asset pipeline (session 15), and a chunky, toy-like look that reads well at 720p.
3. **Menus, HUD and text for 3D games are drawn on a Canvas 2D overlay by the Babylon adapter, using a looks painter shared through the library.** `game-lib/src/looks/paint.ts` draws a 2D look through a small structural drawing interface (`moveTo`, `arc`, `fill`…, no DOM types), so it stays engine-neutral; the Babylon adapter calls it on a plain `<canvas>` laid over the 3D one. One WebGL context, no Pixi inside the Babylon adapter (each adapter keeps to its own engine), and HUD icons, menu panels, story panels and racer portraits are the same `looks.json` format as Lumi's. A test checks the painter handles every shape kind in the looks schema.
4. **Two scene kinds, one boundary.** A 3D game sends `level3d` (once per track or screen) and `frame3d` (every step). `frame3d` carries the 3D part (camera, objects, 3D effects, the minimap's racers) and the same 2D overlay parts a 2D frame has (texts by key, HUD icons, sounds, fades). The page checks both with the same rules as today; a 2D game may not send 3D scenes and a 3D game may not send 2D ones (the manifest's `dimension` decides, and a scene of the other kind is a fault).
5. **The camera lives in the simulation.** The chase camera (a damped spring behind and above the kart, looking at a point ahead on the road, field of view widening with speed) is computed in the worker and sent in each frame. The bot, the screenshots and the player then see the same thing, and the adapter stays a drawer.
6. **One 3D package page.** `adapters/babylon/src/page.ts` runs a 3D package as `adapters/pixi/src/page.ts` runs a 2D one (worker, page host, renderer, pad). The device's game page picks Pixi or Babylon by the manifest's `dimension`, both by dynamic import. The Babylon dev page at 5173 lists 3D packages beside the recipes (`/?game=<id>`, `&assist=1`, `&test=1`, `&debug=1`, as the 2D page).
7. **The D-pad is the controller.** The device has no analogue stick, so steering is digital and the library ramps it: steering builds up over about 0.15 s and turns harder at low speed, so taps make small corrections and holding makes a full turn. A gamepad's stick still arrives as the D-pad.

## The library gains a racing family (`game-lib/src/racing/`)

Everything a track or a game needs is data, checked by a schema, with a guide entry; the game's code is one line (`defineRacing({...})`). Library version goes to `1.2`.

```
game-lib/src/
  looks/paint.ts            the engine-neutral 2D look painter (decision 3)
  models/schema.ts          3D models as data: parts, primitives, colours, animation roles
  world3d/schema.ts         environments: sky, sun, fog, ground, water, road and kerb styles, weather, scatter sets
  scene/protocol3d.ts       level3d and frame3d (below)
  scene/check3d.ts          the page's check on them (safety layer 4)
  racing/
    data.ts                 schemas: racing.track, racing.racers, racing.karts, racing.cups, racing.items, racing.tuning
    track.ts                the track: a 3D spline with width, bank, surfaces, edges; frames; branches; gates
    track-check.ts          the track check (below)
    line.ts                 racing line by iterative smoothing within the road, speed profile per class
    vehicle.ts              kart, car and runner movement in the track frame: steering, drift, hop, air, surfaces, walls, bumps, slipstream, boost
    driver.ts               rival driving: lanes, overtaking, braking, personalities, branches, items, mistakes, catch-up
    race.ts                 grid, tour and countdown, laps through gates, places, wrong way, rescue, finish, results, time limit
    items.ts                item boxes, odds by place, the items
    parts.ts                track parts: boost pads, ramps, gaps, acorn lines, hazards, wind, lap changes, sticky road
    camera3d.ts             chase camera, rear view, track tour, finish orbit, garage turntable
    cup.ts                  cups, points, standings, trophies, classes, unlocks
    garage.ts               racers, kart parts, stats, the shop
    runtime.ts              screens, the save, helper settings, the bot interface (defineRacing)
    pilot.ts                the bot's driver (the rival driver at full skill, with a route choice)
    depth.ts                the track depth report and its challenge bands
```

### The track (`racing.track`)

A track is one file in `data/tracks/<id>.json`; the file name is the track id.

| Field | What |
| --- | --- |
| `title`, `challenge` (1 to 5), `signature`, `laps` (default 3), `environment`, `music` | As a platformer level: text key, the dial, the one idea, look and sound |
| `points` | Control points `[x, z, y]` in metres (Y up, as in the rest of Forge), at least 8, the first on the start line. A closed centripetal Catmull-Rom spline through them, sampled every metre (the spike's code, now in 3D) |
| `width` | Road width in metres, default 14, per-point overrides; at least 8 everywhere (kids steer with a D-pad) |
| `bank` | Degrees per point (a banked bend leans in), default 0, at most 30 except on sticky road |
| `sections` | Ranges along the road (`from`, `to` in metres) with any of: `surface` (`road dirt sand mud ice snow boardwalk shallow-water glow`), `edge` per side (`kerb wall fence rail hedge cliff none`; `cliff` means a drop you can fall off, drawn with a visible edge), `verge` (how far off-road you can drive before the edge, metres, and its surface), `tunnel`, `bridge`, `sticky` (the road holds the kart even upside down: loops and wall rides, drawn with glow strips) |
| `branches` | Other roads that leave the main road at `from` and rejoin it at `to` (both before the next gate): `kind` `shortcut`, `split` or `secret`, their own `points` and `sections`, `entry` side (`left`, `right`) and a `risk` (`narrow`, `no-wall`, `offroad`, `hazard`, `needs-boost`, `jump`) for shortcuts |
| `parts` | Things on the road at a distance and side offset: `boost` pads, `ramp` (lip height; the road after can be a `gap` section), `items` (a row of item boxes across the road), `acorns` (a line of the currency along a lane or a branch), `sign` (an arrow or a hint board drawn as a model, never text in the world) |
| `hazards` | Moving things with a fixed timetable, deterministic and readable: `roller` (a boulder, barrel or snowball rolling along a lane or across the road), `gate` (a swinging gate or a sweeping arm), `drawbridge` (rises and falls on a timer), `geyser` (a jet on a timer), `crab` (a creature crossing the road on a path). Each leaves a free lane at least 4 m wide, or a window of at least 1.5 s in the easiest class |
| `wind` | Zones that push sideways (`force`, a lane) |
| `changes` | By lap: `{ lap, open | close: branch, surface: { from, to, surface } }`: a tide floods the low road on lap 2, a gate opens a branch on the last lap |
| `scenery` | Placed models (`{ model, at: [x, z], yaw, scale }`) and `scatter` rules (`{ set, density, from, to, near: [min, max] metres from the road, seed }`), expanded by the library into instances, kept at least 4 m off the road |
| `tour` | Camera points for the fly-over before the countdown (optional; a default tour follows the road) |
| `gates` | Optional; by default every 200 m of the main road. A lap counts only through every gate in order, so a branch can't skip a lap |

The **track check** (`track-check.ts`, refused at build time with the reason, like the level check): the road never crosses itself except at a `bridge` or `tunnel` with at least 6 m between the decks; width at least 8 m; grade at most 25%; bank at most 30° except on sticky road; every `gap` has a ramp before it and road after it within a jump at the slowest class's top speed; every branch starts and ends on the main road between the same two gates; parts sit on the road; hazards leave their free lane or window; every `cliff` edge has a visible edge marker and rescue points; the track is 500 to 2000 m long; scenery stays off the road; a lap change never removes the only road.

### Vehicles (`vehicle.ts`)

A racer has a track position (which road it is on, `s`, side offset, height above the road), speeds along, across and up, a heading relative to the road, and state (drifting, in the air, boosting, spun, being rescued). The kart's place in the world comes from the road's frame at `s`, so banking, hills and loops come free.

- **Kinds:** `kart` (the reference game), `car` (faster, heavier, wide turns) and `runner` (a creature on foot: quick to turn, lower top speed, a hop instead of a drift). The spike's dog race becomes a test fixture package (a dog, a car, other dogs, bones) to prove `runner` and `car` and to show session 14 the family is general.
- **Steering** ramps as decision 7. Turn rate falls at high speed.
- **Drift:** hold R (or L) while turning: a small hop, then a locked drift whose tightness the D-pad changes; sparks charge in three levels; release for a boost by level. A kart's `drift` stat sets charge rate and boost length.
- **Air:** ramps and crests launch; gravity; a press of R at a ramp's lip does a trick and gives a small boost on landing. Landing off the road on a `cliff` edge or in a `gap` calls the rescue.
- **Surfaces:** grip and top speed per surface (ice slides, sand and mud slow, shallow water slows and splashes, boardwalk rattles, `glow` is fast).
- **Walls:** a glancing hit slides along and loses a little speed; a head-on hit bounces back gently. No damage, ever.
- **Bumps** between racers by weight (heavy pushes light). **Slipstream:** close behind another racer for about a second gives a boost, shown with wind lines.
- **Boost** from pads, drifts, tricks, items and slipstream, capped.
- **Rescue:** off a cliff or into deep water, a friendly heron carries the kart back to the road at the last safe place, about 1.5 s. Never a "you lose".
- **Stats** come from the racer (weight) and the kart's parts (body, wheels): `speed`, `accel`, `handling`, `drift`, `weight`, `offroad`, each 1 to 5, mapped to tuning by `racing.tuning`.

### Rivals (`driver.ts`, `line.ts`)

- **The line:** the library smooths the centre line within the road (keeping 1.5 m from each edge) by repeated relaxation toward less curvature, then a forward and backward pass gives a target speed per metre for each kart's grip and braking. One line per road (main and each branch), computed when the track loads and cached (a test keeps it under 50 ms a track).
- **Driving:** follow the line at a lane offset, aim a little ahead (as the spike), brake for the speed profile, drift through bends that are long enough (more often with skill), take a branch by personality and skill, use items when they make sense, change lane to pass a slower racer ahead, and make small seeded mistakes in the easiest class (a wide line, a late brake).
- **Skill and personality** per rival in `racing.racers`: `careful` (keeps to the line, rarely takes risky shortcuts), `bold` (drifts, takes shortcuts, overtakes on the inside), `tricky` (loves items), `steady` (never makes mistakes but never takes risks).
- **Classes:** `breeze`, `zoom`, `blaze` set a speed scale for everyone and a skill band for rivals.
- **Catch-up is gentle and capped** (research section 2): a rival's pace moves by at most 3% (breeze 5%), and a rival never goes faster than its kart's own top speed plus that. Items are weighted by place. The depth report shows how close races are, so a rigged-feeling track shows up.

### Race, items, cups, garage

- **Race:** a tour of the track (skippable with A), a 3-2-1-go countdown (a boost for pressing A just as "go" shows), laps through gates, live places, a wrong-way arrow, a final-lap banner and music lift, finish and results (place, time, best lap, acorns). Eight racers. A time limit three times the pilot's race time only stops a stuck race.
- **Items** from rows of item boxes, gentle and cartoonish (nobody is hurt; a hit is a short spin): **Zoom Berry** (a boost), **Berry Bunch** (three), **Bubble** (a shield that pops on the next hit), **Puddle** (dropped behind; a racer who hits it hops and slows), **Puff Ball** (rolls straight ahead; a racer it hits spins once), **Tailwind** (only for the back of the field: a gust that carries you up toward the racer ahead). Odds by place. Items on or off per race and per cup (an option).
- **Acorns** (the currency) in lines along the road, more on the harder branches; a few for each finish by place.
- **Cups:** three races each, points 10, 8, 6, 5, 4, 3, 2, 1 by place, standings after each race, a trophy (gold, silver, bronze) for the top three after the last race, and a podium screen. A cup's last race brings the rival, Comet (below).
- **Classes unlock:** Zoom when all three cups have a trophy in Breeze; Blaze likewise from Zoom.
- **Modes:** Cup, Single Race (any unlocked track and class), Time Trial (alone, best lap and race times saved; bronze, silver and gold medal times from the pilot's time). No ghosts (a 4 KB save can't hold one).
- **Garage and shop:** pick a racer and a kart (body, wheels, paint, a flag on the back), each part showing its stats as bars; buy parts and paints with acorns. Parts trade one stat for another, so nothing is simply better and every racer can win.
- **Helper settings** (research section 6), on the pause menu and the garage: **auto-gas** (no need to hold A) and **steering help** (nudges back toward the road and stops the kart going over a cliff edge). Shown on the kart as a small flag. Separate from the class. Proposed default: auto-gas on, steering help off (see "For the owner to decide").

### Screens, save, the way back

Title, story, cup select (a map of the island with the cups as places), class select, garage (the kart on a turntable in 3D behind the menu), race, results, cup standings and podium, time trial, shop, pause (resume, helper settings, items on or off, restart, quit to the menu). As the 11b rules require: every screen has a visible way back (B, and a Back item in lists), every hint names the button with `{btn:…}`, and Select leaves the game from any screen. The save (4 KB, the package rules): trophies per cup and class, best times and medals per track, acorns and what was bought, the chosen racer and kart, helper settings, story flags.

### The camera (`camera3d.ts`)

A damped spring behind and above the kart; it looks at a point on the road ahead so bends are seen coming; field of view widens with speed and boost; a small swing outward in a drift; a dip on landing and a short shake on a bump; it never goes inside a wall (it pulls in along the road instead) and on sticky road it rolls with the road. Y held looks back. The tour, a finish orbit and the garage turntable are camera paths. All numbers in `racing.tuning`.

### The bot and the depth report

- **Pilot:** the rival driver at full skill, using items, with an optional route choice: `start(track, { seed, assist, route })` gains `route` (a branch id, or `main`), so the report can prove every branch can be driven end to end. `assist.invulnerable` means items and bumps don't affect the pilot.
- **Checks** as for every game (crash, safe start, softlock: race progress must rise within 10 s outside the tour and countdown, step budget, missing text, looks and models), plus: the pilot finishes every track, in every class, with the assist; it reaches the podium in Blaze without it; with no input a race is lost (the time limit), so it is a game.
- **Depth report** (`racing/depth.ts`, through the test interface's `depth()`), printed by `pnpm games:test`:

| Measure | How |
| --- | --- |
| Length, lap and race time | Metres of main road; the pilot's best lap and race time in Zoom |
| Bends | Counted from the curvature: gentle (radius 40 to 80 m), medium (20 to 40), tight (under 20, a hairpin); and drift bends (long enough for a full charge at Zoom speed) |
| Height | Lowest to highest road; jumps (over 0.5 s in the air); banked bends |
| Routes | Branches, each driven by the pilot end to end: its time against the main road and its risk; a shortcut that is faster with no risk is a finding |
| Mechanics | Surfaces, parts, hazards, wind, lap changes and sticky road present, and which the pilot met |
| Signature | Used at least four times, at least 80 m apart, the first on a stretch with no hazard, gap or cliff within 40 m |
| Set pieces | From parts only: a big jump (over 1 s of air), a lap change, a drawbridge or other timed hazard on the racing line, a loop or wall ride, a tunnel or bridge sequence, a rival race (Comet) |
| Rest | The longest stretch of bends without a straight, and the longest straight |
| Race | In Zoom with eight racers and no assist: the gap from first to last finisher, lead changes, the pilot's place, acorns on each route |

Challenge bands (first numbers; like 11b, they are set to the pilot's pace once built, and the final numbers go in the guide):

| Challenge | Lap (pilot, Zoom) | Routes | Bends (medium or tight) | Height (m) | Mechanics | Set pieces |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 30 to 50 s | 1, an optional split | 4 | 4 | 2 | 1 |
| 2 | 35 to 55 s | 2 | 6 | 8 | 3 | 1 |
| 3 | 40 to 60 s | 2 | 8 | 12 | 4 | 1 |
| 4 | 45 to 65 s | 3 | 10 | 16 | 5 | 2 |
| 5 | 50 to 75 s | 3 | 12 | 20 | 6 | 2 |

A track below its band is a `flat` finding: it blocks a built-in game and is a warning for an AI game, as for platformer levels.

## The scene protocol in 3D

**`level3d`** (once per track, garage or menu backdrop):

| Field | What |
| --- | --- |
| `environment` | An id in the package's `environments.json`: sky gradient, sun direction and colour, ambient, fog, ground colours and hills (seeded), water, road, kerb and wall styles, weather (`none rain snow leaves petals stars`), and named scatter sets |
| `roads` | Main road and branches, sampled every 2 m: position, frame (up and side), width, surface and edge codes per sample; plus tunnel, bridge and sticky ranges |
| `parts` | Static track things drawn once: boost pads, ramps, signs, the start line, item box stands, gates' arches |
| `scenery` | Instances `{ model, x, y, z, yaw, scale }`, at most 30,000 |
| `models` | The model ids this scene uses (checked against `models.json` and the library) |
| `music` | A built-in or package music name, or none |

**`frame3d`** (every step):

| Field | What |
| --- | --- |
| `camera` | Position, target, field of view, roll, shake |
| `objects` | `{ id, model, x, y, z, yaw, pitch, roll, scale, state, tint, t }`: racers, item boxes, hazards, items in flight, acorns. `state` drives the model's animation roles (`idle drive drift boost air spin happy sad`) and the wheel spin comes from `speed` |
| `effects3d` | Named effects at a position: `dust sparks boost splash confetti puff skid snow-spray leaves stars` (one-shot or for this frame) |
| `markers` | The minimap's racers: `{ s, road, colour, player }` |
| `engine` | The player's engine pitch and loudness, for the synthesised engine sound |
| `texts`, `hud`, `sounds`, `overlay` | As in a 2D frame: text by key with number, key or button arguments; looks from `looks.json`; sounds from the library or the manifest; fades and dim |

**The check** (`check3d.ts`, tests below): ids only from `models.json`, `lib:` names from the built-in library's manifest, environments from `environments.json`, looks, sounds, music and text as today; every number finite and in bounds (positions within 5 km, field of view 20° to 120°); caps per frame (300 objects, 64 effects, 16 markers, the 2D caps for the overlay) and per scene (30,000 scenery instances, 6,000 road samples, 9 roads); a scene of the other dimension is dropped as a fault; over 600 faults stops the game, as today.

## The Babylon scene renderer (`adapters/babylon/src/scene3d/`)

| File | Job |
| --- | --- |
| `renderer.ts` | `createSceneRenderer3d({ canvas, overlay, bundle, audio })`: `showLevel` builds the world, `showFrame` moves things; one Babylon scene, rendered once per page frame |
| `roads.ts` | Road ribbons from the samples (one merged mesh per material), kerbs on bends, walls, fences, rails and hedges as extrusions, cliff edge markers, tunnels and bridges, sticky glow strips, start line and arrow markings. Frozen after building |
| `terrain.ts` | Ground with seeded hills, flattened near the road (so the road always sits on or above it), water planes, cliffs below `cliff` edges |
| `models.ts` | `models.json` to meshes: primitives merged per part with vertex colours and flat shading; animated parts as child nodes for objects; library glTF models through the existing library loader; a cache per model |
| `scenery.ts` | Thin instances per model, so 30,000 trees and rocks are a few draw calls |
| `sky.ts` | Gradient sky dome, sun, cloud cards, fog, lighting presets, stars for night |
| `effects.ts` | Particle bursts and trails for the named effects; skid marks as a short strip |
| `overlay.ts` | The Canvas 2D overlay: texts, HUD icons and menu looks through the library's painter, the minimap from the roads and markers, fades |
| `audio.ts` | The existing library player, plus a synthesised engine hum (pitch from `engine`) and a skid noise, no files needed |
| `page.ts` | `runPackagePage3d`: worker, page host, renderer, pad (the 2D page's pad reader moves to a shared spot or is copied: it has no engine in it) |

**Look:** soft low-poly and toy-like, flat-shaded with vertex colours, one sun with soft blob shadows under the racers (a real shadow map only at `quality: "high"`), fog for depth, saturated colours per cup. Racers have big heads and bright backs (tails, ears, scarves, flags), because the camera sees them from behind.

**Speed:** static meshes merged and frozen, scenery as thin instances, models cached, no physics engine, the overlay redrawn only where it changed. Rendered at 1280×720.

## The game: *Whizzwood Rally* (working title)

Original characters, names, world and story. Gentle and bright; nobody is hurt, nothing is lost but a place.

**Story.** Every summer the animals of Whizzwood Island build karts from things they find (an acorn cap, a teacup, a bathtub, a pumpkin) and race for the Sunburst Cup. This year a stranger arrives: Comet, a cheetah in a sleek kart who has never lost a race. Comet turns up for the last race of each cup, a little faster each time. At the top of Starlight Summit you beat Comet at last; Comet laughs, says it was the best race ever, and stays on the island to build a new kart with everyone. Three picture panels at the start, two after each cup, three at the end, a line of text each.

**Racers** (eight, plus Comet unlocked after the ending):

| Racer | Animal | Weight | Personality as a rival |
| --- | --- | --- | --- |
| Rufus | dog (the hero on the title screen; the original "dog race" request) | middle | bold |
| Tilly | rabbit | light | careful |
| Moss | tortoise | heavy | steady |
| Kiki | frog | light | tricky |
| Juniper | fox | middle | bold |
| Nutmeg | squirrel | light | tricky |
| Bramble | badger | heavy | steady |
| Clover | lamb | middle | careful |

**Karts:** six bodies (acorn cap, teacup, wagon, bathtub, pumpkin, log), four wheel sets (buttons, cotton reels, pebbles, flowers), eight paints and eight back flags. Each racer starts with a matching kart.

**Tracks** (three cups of three, rising from challenge 1 to 5; each with a signature used four times and at least one set piece):

| Cup | Track | Ch. | Signature (four beats) | Routes | Set piece |
| --- | --- | --- | --- | --- | --- |
| **Acorn Cup** (meadows, spring) | 1. Meadow Loop | 1 | Boost pads: on a straight, before a gentle bend, in a bend, a line of them onto the jump | Main road; an optional flower-field split with acorns | The stream jump at the end of the lap |
| | 2. Mudpuddle Farm | 2 | Drifting: a hairpin round the pond, an S through the orchard, two hairpins round the barn, a long drift round the windmill | Through the barn (narrow, faster) or round it | The barn run, a tunnel through the hay with the doors flapping |
| | 3. Pinecone Hills | 2 | Hills and jumps: a crest, a crest into a bend, a jump with a trick, the big log ramp | Ridge road or valley road | The big log-ramp jump over the gully |
| **Splash Cup** (seaside, summer) | 4. Shell Beach | 3 | Surfaces: sand, wet sand, shallow water, boardwalk | Pier boardwalk, beach, or through the shallows | The tide: on lap 2 the low beach road floods (a lap change) |
| | 5. Coral Caves | 3 | Splits: four forks in a sea cave, each with its own risk | The glowing-coral way or the dark fast way, four times | Driving through the waterfall curtain into the glass tunnel under the sea |
| | 6. Lighthouse Cliffs | 4 | Banked cliff bends with sea wind | Cliff top (no wall, wind) or the inside road (longer, safe) | The spiral up round the lighthouse and the jump down to the harbour |
| **Frost Cup** (mountains, winter and night) | 7. Snowdrift Pass | 4 | Ice: a patch on a straight, ice in a bend, an icy hairpin, the frozen lake | The frozen lake (wide, slippery, the fastest line) or the road round it; an ice-cave shortcut that needs a boost | Snowballs rolling down the pass on a timetable |
| | 8. Clocktower Town | 4 | Timed hazards: a swinging gate, sweeping arms, crossing crabs, the drawbridge | Market street or the rooftop ramps | The drawbridge over the river: jump it with a boost or take the bridge road |
| | 9. Starlight Summit | 5 | Everything from before, remixed | Three ways for much of the lap | The loop under the stars (sticky road), and the last race against Comet |

**Look per cup:** spring greens and yellows with blossom (Acorn); sand, turquoise water, coral pinks (Splash); white, ice blue and, for the summit, a deep blue night with stars and lanterns (Frost). Each track its own environment and scatter sets (trees, flowers, fences, haystacks, palms, shells, rocks, pines, houses, lanterns).

**Sound and music:** library sounds (`go`, `ding` for the countdown, `lap-bell`, `pickup` for acorns, `pop` for item boxes, `boing` for bumps, `swoosh` for boosts, `win`, `lose`), the synthesised engine and skid, and music per cup from the built-in tracks (`happy-tune`, `surf-rock`, `forest-walk`) until the owner adds racing music (see below).

**Data, not code.** `data/tracks/*.json` (9), `data/racers.json`, `data/karts.json`, `data/cups.json`, `data/items.json`, `data/tuning.json`, `data/models.json`, `data/environments.json`, `data/looks.json` (HUD, menus, portraits, story), `data/story.json`, `text.json`. Code: `src/main.ts`, one line. A track builder in `games/<id>/tools/` (as Lumi's) may write the track files, but the files themselves are the readable format the AI will write.

## Tests

**Kid mode and the scene boundary** (CLAUDE.md rule 3), each a Vitest test:

1. `check3d`: an unknown model id, an unknown `lib:` name, an unknown environment, a raw string as a text key, a string argument, a non-finite or out-of-bounds number, and over-cap counts are each dropped and counted.
2. A 2D scene from a 3D game, and a 3D scene from a 2D game, are faults.
3. More than 600 faults stops a 3D game with "this game stopped" (as for 2D).
4. The package check: a `models.json` or `environments.json` that fails its schema, or a model or environment named in data but missing, is refused; `collectPackageText` covers every string of a racing package (a test walks the bundle).
5. The static code check passes the racing game, and the reference game's code is one line.
6. The test hook is still absent in kid mode, packaged and release builds for a 3D play (the existing cases run for a 3D play).
7. A built-in 3D game is "not found" in kid mode until approved, playable once approved, and hidden again when un-approved.
8. The 3D game page carries the same CSP as the 2D one (no `eval` on the page; the worker alone may), checked in the kid-mode end-to-end run.
9. `games:e2e` (simulator, kid mode): the racing game is not listed until approved; approved, it plays a race; Select leaves it; the time limit stops it.

**Library:** the track (sampling, frames on banked and sticky road, locate, branches and gates, a lap only through every gate); the track check (one fixture per rule); the line and speed profile (faster than the centre line on a test track, within the road); each vehicle behaviour (steering ramp, drift levels and boosts, air and landing, each surface, walls, bumps by weight, slipstream, rescue); rivals (lane change to pass, class bands, catch-up capped, items by place, mistakes only in Breeze); race (countdown, laps, places, wrong way, finish, results, time limit); items; cups (points, standings, trophies, unlocks); garage (stats, buying, the save); helper settings (auto-gas, steering help keeps a pilot that steers badly on the road); the camera (never inside a wall on a test track); determinism (same seed, same race); a step under 1 ms with eight racers; the looks painter (every shape kind); every screen can be left (as the platformer's screens test).

**Depth report:** fixtures: a plain oval is `flat` at challenge 3; a track whose signature is first used next to a cliff fails the signature rule; a riskless faster shortcut is a finding.

**Adapter:** the renderer builds a level and draws frames on Babylon's `NullEngine` (as the recipe tests do); the overlay paints on a fake 2D context; the page picks Pixi or Babylon by `dimension`.

**The game:** every track passes the bot in every class with the assist; the pilot reaches the podium in Blaze without it; every branch is driven end to end; every track meets its challenge band; the dog-race fixture package plays with a runner and a car.

**Not in `pnpm check`, run before calling the build done:** `pnpm games:test`, `pnpm games:fps`, `pnpm games:e2e`, and `pnpm games:shots` for every track, looked at.

## Speed: the fps target

- `pnpm games:fps` learns to open the 3D page (a headed Chromium, as for 2D) and measures each cup's busiest track with eight racers for 30 s at 1280×720, normal and with the CPU slowed 4x.
- **Gate (the quality plan's 3D rule):** p95 frame time at most 33.3 ms and at most 1% of frames over 50 ms on the PC, normal. **Goal:** 60 fps on the PC (p95 at most 16.7 ms), reported. The throttled numbers are reported, not gated; the real gate is the dev board.
- `pnpm games:shots` learns 3D: shots at shares of the race where the pilot has got to, plus `--overview` (a high camera over the whole track), into `.forge/shots/`.

## Build order (small commits, `pnpm check` green after each)

1. `docs:` this plan and the research note. **Stop for review.**
2. `feat(game-lib):` the looks painter; models and environments schemas; `protocol3d` and `check3d` with tests 1 to 3; the manifest's `dimension` enforced by the page host.
3. `feat(game-lib):` the track (3D spline, frames, sections, branches, gates), the track check.
4. `feat(game-lib):` line and speed profile; vehicles (kart, car, runner).
5. `feat(game-lib):` rivals; race (tour, countdown, laps, places, rescue, finish); camera.
6. `feat(game-lib):` parts, hazards, wind, lap changes, sticky road; items.
7. `feat(game-lib):` cups, classes, garage and shop, helper settings, screens and save; `defineRacing`; pilot; depth report.
8. `test(game-lib):` the dog-race fixture package (runner and car).
9. `feat(adapter-babylon):` the 3D scene renderer (roads, terrain, models, scenery, sky, effects, overlay, audio) and `runPackagePage3d`; the dev page lists 3D packages; launch entry.
10. **Checkpoint:** one test track plays in the browser at the fps gate. If the renderer is not there by now, build the fallback (below) before the game.
11. `feat(device):` the game page picks the adapter by `dimension`; the simulator and device app play 3D packages; tests 6 to 8.
12. `feat(games):` Whizzwood skeleton: manifest, text, looks, models, environments, racers, karts, Acorn Cup.
13. `feat(games):` Splash Cup. 14. `feat(games):` Frost Cup, Comet, the ending.
15. `feat:` `games:fps` and `games:shots` for 3D; `games:e2e` for the racer (test 9).
16. `docs:` `game-lib/GUIDE.md` (the racing family: every part with an example, the track-design section with the bands, the models and environments formats), `docs/architecture.md`, `docs/decisions.md`, `docs/design.md`, the CLAUDE.md edits (or `docs/plans/session-12-claude-md.md` if refused).
17. `pnpm check`, `pnpm games:test`, `pnpm games:fps`, `pnpm games:e2e`, shots of every track looked at; push; report.

Each cup comes after the library, so the game shows what the library lacks; anything a track needs goes into the library in its own commit first.

## The fallback: top-down on PixiJS

If the checkpoint at step 10 fails, the same game ships top-down first: `adapters/pixi/src/topdown.ts` draws a `level3d` from above (road ribbons as polygons, scenery as each model's `top` look, a top-down camera from the same frame), and every model gains an optional `top` look in `looks.json`. The simulation, the bot, the tracks and the menus don't change; the 3D renderer follows in a later session.

## Not this session

Split screen and online play, ghosts and replays (the save is too small), mirror and reverse tracks, a battle mode, a track editor for kids, the AI making racing games (session 14), generated models (session 15), touchscreen steering, an analogue stick, real shadows by default, a hub world to drive around.

## Risks

| Risk | What we do |
| --- | --- |
| The renderer slips or is slow on the Mali GPU | The fallback above; `quality: "low"` (no particles, shorter draw distance, fewer scenery instances); `engine.setHardwareScalingLevel` on the device |
| Procedural models look cheap | Fewer, better parts (rounded shapes, a highlight colour, outlines on racers only), a strong silhouette per animal from behind; library glTF models where they look better |
| Spline physics feels on rails | Real lateral speed and heading, drifting, walls you slide along, wide verges and wide sections; tune with the owner's daughter |
| Loops and sticky road confuse the camera | The camera rolls with the road there; one loop in the game (the finale), behind a boost pad |
| Rivals feel unfair | Catch-up capped and measured (rival spread, lead changes) in the depth report; Breeze rivals make mistakes |
| A D-pad is too coarse to steer | The steering ramp, steering help, wide roads (at least 8 m, 14 by default) |
| The session is very large | The build order makes each step shippable; the Frost Cup can move to a short follow-up session once the Acorn and Splash Cups meet every done rule |

## For the owner to decide

1. **The game's name, the racers and Comet**, if your daughter would like to choose (working title *Whizzwood Rally*; a web search on 2026-12-12 found no game of that name, only a board game called *Wispwood*).
2. **Racing music.** The built-in library has three calm tracks. Three or four upbeat CC0 loops (for example from OpenGameArt), downloaded by you and recorded in `assets/library/LICENSES.md`, would suit the cups better; until then the existing tracks are used.
3. **Helper defaults.** Proposed: auto-gas on for a new save (little kids can't hold A and steer on a D-pad for three minutes), steering help off; both on the pause menu and shown on the kart.
4. **Items.** Proposed: on by default, gentle (a hit is a spin), and an option to turn them off per cup.
