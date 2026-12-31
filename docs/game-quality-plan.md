# Game quality plan: deeper games, 2D and 3D

Written 2026-12-11 after Phase 0. Phase 0 works end to end, but the games it makes are too thin for anyone to want to play: a request for "a dog racing a car against other dogs, collecting bones" gave a car on a bare square track, no rivals and no challenge. This plan replaces the kit-parts-only approach with one that can make games with real depth, in 2D and 3D, while keeping AI costs low. Hardware waits until the games are good.

## What went wrong

- **The game can only be as good as its parts.** The AI fills in a recipe from a fixed set of kit parts, three 3D templates and a small model library. What isn't in the kit can't be in the game.
- **2D was never a first-class option.** Everything was built around 3D. 3D was meant to be one option, not the only one.
- **The bot measures the wrong thing.** It checks that a game isn't broken (crash, unwinnable, softlock), never that it matches the request or is fun. The benchmark scored 20/20 on games nobody would play.
- **No planning step.** The AI builds straight from the request, with no design, no questions and no check against what was asked.

## The reference: Dead Hours

`D:\Games\NewHorrorGame` (outside this repo) is a first-person horror game built earlier with Claude in Babylon.js. Its owner's daughter played it for hours. About 5,400 lines of JavaScript, and most of it is general systems: world builder, grid with sight and A*, procedural textures and synthesised sound, input, saves with checkpoints, menus, animatronic AI, a night "director", puzzles, power. The game itself is mostly data: `game/content.js` (six nights of tasks, AI wake rules, zones, aggression and lockdown timelines), `game/story.js` (notes, tapes, endings) and `world/mapdata.js`. Adding a night is data, not code. It also has its own playtest bot and screenshot tools.

That is the model for Forge: **systems built once in a library, games written mostly as data plus a little code.**

## Direction

1. **Games are code plus data on a rich Forge game library**, not only kit-part recipes. The AI writes content data (levels, waves, schedules, quests, story) and small code modules against a high-level library. The library holds the systems: entities and AI opponents, pathing and racing lines, tilemaps, dialogue, inventory, quests, puzzles, cameras, particles and game feel, saves, unlocks, currencies, endings, difficulty. Games still run in the existing sandboxed renderer (no network, no files). Recipe v2 games keep working.
2. **2D and 3D are equal.** A 2D runtime beside Babylon. 2D covers most genres, suits generated art and runs easily on the RK3588.
3. **Generated visuals.** 2D: image models make a style sheet first, then sprite sheets, tiles and backgrounds in that style; background removal; a shared cache of common items. 3D: procedural textures and geometry (as Dead Hours does), text-to-3D for props, the CC0 library as the offline fallback. Kids can redo any piece ("make my dog purple") and draw their own character on the touchscreen.
4. **Make a game in stages:** guided choices (2D or 3D, game type, art style, or fully custom), two or three tappable questions, a one-paragraph plan the kid approves, then build, then playtest and fix. The playtest runs the free bot first, then a vision model looks at a few low-resolution screenshots and checks them against the request ("where are the rival dogs?"). Hard cap on fix loops.
5. **Depth by design:** the plan lays out the whole arc first (levels or nights, difficulty curve, a new twist every so often, a finale, secrets). Core systems are built once and levels are generated as data, so 30 levels cost little more than 3. Night 1 is playable while the rest build. "Add a night 6" is a normal request.
6. **Existing characters and shows:** Forge never copies characters, names or logos from existing shows or games, in any mode. It offers original characters in the same mood, or the kid draws their own. The art check flags anything that looks like a known character.
7. **Kid mode content settings:** per-child profiles with an age preset, then separate levels for scariness, jump scares, cartoon and realistic violence, blood, dark themes and language, plus per-game approval. Only an adult changes them (through the guard). Strict stays the default. Hard limits no setting unlocks.

## Keeping AI costs down

- The library does the heavy lifting, so the AI writes little code.
- Guided choices start the AI from a working skeleton for that game type.
- Cheapest model that works for each step (Haiku for questions, the plan and most building); a bigger model only after a failed check or for fully custom games.
- Prompt caching for the library docs and examples, which are the same on every request.
- Changes are edits, not rebuilds.
- Free checks before paid ones; few low-resolution screenshots; capped loops.
- Art is likely the biggest cost: one sprite sheet per character, small sprites, a shared cache of generated common items.
- A cost budget per game, and cost per game recorded in the benchmark.

## Reference games

One reference game per game family, built by hand with Claude Code inside this repo **on the new library**, so each one sets the quality bar, pushes its systems into the library, and serves as an example the AI is shown. Rules for every reference game:

- Built on the Forge library and runtime; systems go in the library, the game is mostly data.
- About 30 to 60 minutes of play: several levels, a difficulty curve, something to unlock, a finale.
- Entirely original: own characters, names, story and art. Nothing from existing shows or games.
- Art: CC0 packs (as `assets/library/`) or procedural, until the image pipeline exists; it swaps in later.
- Done when: playable start to finish in the simulator, the bot can finish every level, it holds 60 fps in 2D (30 in 3D) on the PC at 1280×720, and the owner's daughter has playtested it.
- **Level depth** (learned in session 11b, from the first playtest: Lumi's levels were short, flat runs with one way through). Every level, stage or night has a challenge rating and a **signature idea**, used in at least four beats (safe first, then with danger, then mixed with another idea, then a final test); from the second level on, **more than one way through** most stretches, with a reason to take each; at least one **set piece** (a chase, a climb, a timed race, a ride, a challenge room, a boss); tension and rest in turn, with checkpoints after the hard parts; and a **rising curve** across the game, each world adding something new rather than repeating the last. The library measures what it can (time, routes, height used, mechanics, checkpoints, signature uses, set pieces) against bands per challenge rating, and a built-in game may have no shortfall. Look at screenshots of every level before a playtest. See [research/platformer-level-design.md](research/platformer-level-design.md).
  - For the **shooter (13b)**: stage variety (each stage its own place, enemy mix and hazard, not a recolour), a signature per stage (a formation type, a terrain feature, a weapon to learn), set pieces mid-stage (a big ship, a canyon run, a fight among moving terrain), and a boss per stage that tests that stage's idea.
  - For the **horror game (13c)**: each night adds something new (a new threat, rule, room or tool) and keeps what came before, so night 4 asks for everything learned; a signature per night, a set piece per night (a blackout, a chase, a lockdown), and rest between the scares.

- **A 3D look baseline** (the owner's rule, 2026-12-12, after watching Whizzwood: flat colour with no texture or lighting looks unfinished). Every 3D game, reference or AI-made, gets textured surfaces and real lighting by default, from the 3D renderer (`adapters/babylon/src/scene3d/`) and the library's scene protocol, so a game asks for a look by name and never writes textures or shaders itself. Modelled on Dead Hours (`D:\Games\NewHorrorGame`, read-only), which looks good on cheap techniques:
  - **Procedural textures:** painted on a canvas at load time (grain, stains, cracks, stripes, planks, brick, grass blades, sand ripples, snow sparkle, asphalt), small (256 to 512 px), repeating, with world-space UVs so seams line up. Each is generated once per kind and shared, with a bump (normal) map baked from the painted brightness. Colour comes from tints (per zone, per object, vertex colours), so a few shared textures cover a whole world. Ground, road, walls, props, characters and vehicles all get one. No image downloads are needed, so the AI's build time is unchanged.
  - **Lighting:** a sky and ground hemispheric light plus one sun (directional) light with soft shadows from nearby casters (the player and rivals at least), and a small pool of point lights moved to the nearest fixtures where a scene has lamps. Glowing parts (lamps, neon, eyes, boosts) are unlit emissive with light bloom.
  - **Atmosphere:** a sky with a gradient and clouds, distance fog matched to the sky colour, ACES tone mapping with contrast and exposure, and an optional vignette.
  - **Quality tiers** for the handheld (RK3588), picked by measured frame time: Low turns off shadows, bump maps and bloom and caps the light pool. Geometry is merged or instanced and static meshes frozen. The 3D frame-time gate (p95 ≤ 33.3 ms at 4× CPU throttle) still holds, and the extra load time stays within a budget measured by `games:fps`.
  - The library documents the look choices in `game-lib/GUIDE.md`, so AI-made games pick a style per world. The benchmark's quality tier (session 16) scores visuals with this baseline in place. 2D games get the matching idea from session 11's parallax, tile edges and effects, and from session 15's art pipeline.
- **A range of art styles, not one cartoon look** (the owner's rule, 2026-12-14, after the first four reference games all came out cute and cartoony, and a shooter asked for in the style of *1942* came out as a fox in a cartoon plane). The console makes games for adults as well as children, so no look is built in: a game's art style comes from its request (realistic, gritty, retro pixel art, painterly, cartoon, dark and moody and more), and cartoon is one choice among them, not the default. The platform must not force a style: in 2D a game can use its own pictures (sprites, tiles, backgrounds) as well as shapes, and outlines, rounding, the lettering and its outline are the game's choice; in 3D a game can bring its own models, and the model library has more than toy-like low-poly packs. The AI's prompts and the library guide name the styles and never lean cute in adult mode; kid mode keeps its content rules (gentle, no gore), which are about content, not about looking cartoony. A reference game asked for in the style of something (a WWII air war, a horror night) looks like it, in its own original way. Session 13d builds this; sessions 14 to 16 keep it.
- **Examples, not templates** (the owner's rule, 2026-12-12). The reference games ship on the console as built-in games, but AI-made games must never be copies of them with new names and colours. A request in the same family (a side-scroller, a racer, a shooter) gets a game of its own: its own world, characters, story, signature ideas, level layouts, look, music and the way the systems are combined. The AI is shown the reference games to learn *how* to use the library's parts and what good level depth looks like, never as a skeleton to fill in. Session 14 builds this in: the AI designs each game from the request first (premise, world, characters, signature ideas per level) before it looks at any example, examples are shown as short excerpts by system rather than whole games, and nothing in a reference game's data (names, text keys, level layouts, models, looks) may be reused. Checked in sessions 14 and 16: a **variety check** compares every made game with the reference games and with the other games made from similar requests (shared names and text, matching level layouts and tile patterns, the same signature ideas in the same order, the same models and looks), and a game that is a near copy is a finding; the benchmark includes pairs of similar requests that must give clearly different games.

First families, in order: **2D platformer** (the most common request; proves 2D and the library), **racing** (fixes the dog race properly: rivals, a championship, themed tracks, upgrades), **top-down adventure** (quests, dialogue, inventory), then two more before the AI learns to make games (session 14): a **2D top-down shooter** (13b) and a **mystery-horror game** (13c), studying Dead Hours. Puzzle and others later.

## How to test

Not in the OS image. The VMs draw in software and add nothing here.

1. **Browser first, for fast iteration:** the game opens in the browser dev page (as `pnpm play` does today) with hot reload and a debug overlay.
2. **Then the simulator** (`pnpm simulator`): the real sandboxed renderer, controller, 1280×720 frame, kid mode and the launcher. A game is done only when it works here.
3. **Speed:** watch frame time on the PC. Chrome's CPU throttling (4×) is a rough stand-in for the handheld; real numbers come from the dev board.
4. **Bot and benchmark:** the bot must be able to play the new games (each game exposes a small test interface), and the benchmark gets a quality tier: for each family, a one-sentence request whose result is scored against the reference game (request match, visuals, depth, play length, cost).

## Session order

One session per row, in order. When a session is done and checked, its ⬜ becomes ✅ and its box in the checklist below is ticked. Reference games (11 to 13d) also wait for a playtest by the owner's daughter before the next session starts. Plans for plan-mode sessions are kept in `docs/plans/session-NN.md`.

| Done | Session | Work | Model |
| --- | --- | --- | --- |
| ✅ | 10 | Plan: game runtime 2 and the Forge game library. 2D engine choice (compare e.g. Phaser and PixiJS against Babylon's 2D), game package format (manifest, data, code modules, assets), how code games stay safe in kid mode, bot test interface, what happens to recipes and rule 2 in `CLAUDE.md`. Study Dead Hours. A small spike: the dog race in 2D on the chosen engine. Output: `docs/` updates and `docs/decisions.md`, no big code | Opus, plan mode |
| ✅ | 11 | 2D runtime (PixiJS, the game worker with SES), library core (`game-lib/`) and reference game 1: 2D platformer. The safety layers come with their kid-mode tests (see [plans/session-10.md](plans/session-10.md)) | Opus to plan, then Sonnet to build |
| ✅ | 11b | After the first playtest: fix what it found (hidden tiles, a way back on every screen, hints that name the button or key in use), research what makes platformer levels good ([research/platformer-level-design.md](research/platformer-level-design.md)), give the library level depth (slopes, switch and beat blocks, movers, lifts and wheels, hazards, formations, wind, doors and rooms, auto-scroll chases and climbs; a challenge dial and a depth report the bot checks), a closer camera, background depth, and rebuild Lumi's 13 levels longer, with routes, a signature idea and set pieces each. Level-depth rules for every reference game (above) | Opus |
| ✅ | 12 | Reference game 2: racing in 3D (decided in 10), with the Babylon scene renderer; starts from the dog-race spike's tracks, rivals and laps. Fallback: top-down on PixiJS first | Opus to plan, then Sonnet to build |
| ✅ | 13 | Reference game 3: top-down adventure in 2D | Opus to plan, then Sonnet to build |
| ✅ | 13b | Reference game 4: 2D vertical-scrolling shooter in the style of the classic arcade shooters (study *1942* and its kind for ideas only: waves and formations, power-ups, bombs or a roll to dodge, bosses, scoring and chains, stages with their own look). Library systems: scrolling stages, wave and formation scripts, bullet patterns, power-up levels, score and high scores. Original planes or craft, names and story. Meets the level-depth rules: stage variety, a signature and set pieces per stage | Opus to plan, then Sonnet to build |
| ✅ | 13d | Art style range (see the rule under Reference games), built before 13c. The platform: 2D games can draw their own images (sprites, tiles, backgrounds, as manifest assets, through the scene boundary with kid-mode screening intact); the 2D adapter's built-in tile outlines, rounding, cartoon eye and bold outlined lettering become options a game picks (fonts and text styles from a built-in set); 3D games can bring their own models (glTF in the package, checked and size-limited) and the library gains realistic and gritty surfaces and moods alongside the bright ones; a model library with non-toy styles (CC0 only, no downloads unless the owner does them). The AI side: `game-lib/GUIDE.md` and the AI prompts name the styles and pick one from the request, and adult mode no longer says "cartoon action"; kid mode keeps its content rules. The proof: **Sparkwing is remade** as a WWII-era air-combat shooter in the spirit of *1942* (the owner's request): real-looking propeller fighters, bombers and warships over sea, coast and countryside, an original setting, squadron, pilot and story, all names original and no real insignia; the library's shooter family is unchanged except where the new look needs it, the level-depth rules and every screen still hold, and kid mode still sees it only once approved. The game's id stays `builtin-sparkwing` unless the plan gives a reason | Opus, high, to plan, then build |
| ✅ | 13c | Reference game 5: a mystery-horror game in the style of night-survival horror (study Five Nights at Freddy's for ideas only, and Dead Hours in `D:\Games\NewHorrorGame`, which may be ported in spirit). Library systems from Dead Hours: a night director with schedules and timelines, stealth and hearing, lights and power, doors and cameras, AI brains with wake rules, puzzles with solution tables. Original characters and story. Built after 13d and looks real and grim, not cartoony (see the art style rule): its own models and surfaces, dark lighting. Scary content is declared in the manifest's `content` levels; until session 18's per-child settings it is an adult game that kid mode sees only once approved, and there is a gentler setting (fewer or no jump scares). Meets the level-depth rules: each night adds something new | Opus, high, to plan, then Sonnet to build |
| ✅ | 14 | AI service 2: design, questions, plan, build as code plus data (game packages, `game/1`), static code check and text screening, playtest loop with the bot test interface and a vision check, progress events; examples, not templates: each game designed from its request, including its **art style** (see the art style rule: realistic, gritty, pixel art, painterly, cartoon and so on, never cartoon by default), reference games shown only as excerpts by system, and a variety check so no game is a copy of a reference game or of another made game (see Reference games). A build is a background job, so it carries on while the player plays something else (see Building in the background) | Opus, plan mode |
| ✅ | 14b | Any game, quickly (added 2026-12-15 after session 14's measured set: every made game was one of the five families). A general route for requests no family fits (puzzle, card or board, sports, tower defence, fighting, turn-based RPG, rhythm, endless runner, sim, first-person and so on): the AI writes the game's own code and data on general library building blocks (2D and 3D entities, physics and collisions, tilemaps, cameras, input, menus and text, sound, saves, timers and state machines), in the same SES worker and behind the same scene boundary, so kid-mode screening is unchanged (rule 3, with tests). A general playtest: crash, scene faults, stuck states, can it be won or scored, input reaches the game, plus the vision check; the game declares its own pilot or goals so the bot can drive it. The design step picks a family when one fits and the general route when none does, never squeezing a request into the wrong family. Speed: a quick build profile where the first level or round is playable within about 5 minutes and the rest builds in the background while the player plays it (the first-levels-early part session 14 left open). Done when ten off-family requests across 2D and 3D, in a range of art styles, make playable games, each timed to first play and to finished, with results in `docs/benchmark.md`. More families (puzzle, top-down action, sports, tower defence, turn-based RPG) follow later as their own sessions, from what people request | Opus, high, to plan, then build |
| ✅ | 15 | Asset pipeline: style sheet, sprites, tiles, backgrounds, cache, draw your own character. The style sheet follows the art style chosen from the request (session 14), and image and 3D model generation covers every style in the art style rule, not only cartoon | Opus to plan, then Sonnet to build |
| ✅ | 16 | Quality benchmark tier and cost per game; pairs of similar requests that must give clearly different games, scored by the variety check; requests that name a style (a realistic WWII shooter, a gritty racer, a pixel-art platformer) must get that style, scored by the vision check | Sonnet |
| ✅ | 17 | Launcher: new home screen, guided creation, questions and plan, progress screen, playing another game while one builds (see Building in the background), and the new logo (see Brand below) | Sonnet |
| ✅ | 18 | Kid mode content settings per child | Sonnet, plan mode |
| ✅ | 19 | Offline AI on a home PC (**done: Forge Home, pairing and the route; open: making games on the home PC**, paused by the owner on 2026-12-22, an adult-only experimental switch, off by default and never for a kid; see `docs/plans/session-19.md` section 14 and `docs/benchmark.md` "Session 19"): a small Forge PC helper (installs Ollama and a model, shows up on the home network), a pairing screen on the device, and the fallback order cloud, then home PC, then on-device. The helper is a proper app, branded and themed to match the handheld (the new logo, the launcher's colours, type and style). It reads the PC's specs (GPU and its memory, RAM, CPU, disk space) and recommends the best local model and size to download for that machine, explaining why, with the choice left to the user. Done when games are made end to end from the simulator through the helper's local model, with no cloud AI: several benchmark requests from the game families, played and checked, with quality, time and failures recorded in `docs/benchmark.md` | Opus, plan mode |
| ✅ | 20 | Getting games and ROMs onto the device: import from microSD, and from the PC helper over Wi-Fi (its screens in the same branded design as session 19's). The device fetches from the helper; nothing on the device accepts connections (see os-image.md). Imports land unapproved for kid mode | Sonnet, plan mode |
| ✅ | 21 | Updates screen: check, download, verify the signature, install to the other slot, restart. Never during play; the adult chooses when | Sonnet |
| ✅ | 22 | Recovery mode and factory reset in the OS image, tested in the VMs (see [install-and-recovery.md](install-and-recovery.md)) | Opus, high, plan mode |
| ✅ | 23 | Claude sign-in in the device app (done: proved in the x86-64 VM with a stand-in for the account; the owner's real sign-in is still to be done). The talk button waits for the dev board, which has a mic | Sonnet |
| ⬜ | 24 | Forge Studio in the PC helper: make a much larger custom game on the PC with the strongest models available, refine it by hand and with the AI, check it fits the handheld, then send it to the console (see Forge Studio) | Opus, plan mode |

### Checklist

- [x] 10. Plan: game runtime 2, the Forge game library, 2D engine choice, dog-race spike
- [x] 11. 2D runtime, library core and reference game 1: 2D platformer
  - [x] Playtested by the owner's daughter
- [x] 11b. Playtest fixes and level depth: library depth, Lumi's levels rebuilt
  - [x] Playtested by the owner's daughter
- [x] 12. Reference game 2: racing
  - [ ] Playtested by the owner's daughter
- [x] 13. Reference game 3: top-down adventure
  - [x] Playtested by the owner's daughter
- [x] 13b. Reference game 4: 2D top-down shooter
  - [x] Playtested by the owner's daughter
- [x] 13d. Art style range, and Sparkwing remade as a WWII-era shooter
  - [ ] Playtested by the owner's daughter
- [x] 13c. Reference game 5: mystery-horror
  - [ ] Playtested by the owner's daughter
- [x] 14. AI service 2
- [x] 14b. Any game, quickly: the general route and first play in about 5 minutes
- [x] 15. Asset pipeline (built; the art bars it missed are in `docs/benchmark.md`, to return to after the console test)
- [x] 16. Quality benchmark tier and cost per game (built; similar-request pairs missed their bar, 1 of 6 clearly different against 5, because games share the library's HUD, menus and family parts; realistic style, custom-game depth and horror reliability are weak too; all in `docs/benchmark.md`, to revisit after the console test if it matters)
- [x] 17. Launcher, guided creation and the new logo
- [x] 18. Kid mode content settings per child
- [x] 19. Offline AI on a home PC (Forge Home done; making games locally is open)
- [x] 20. Games and ROMs onto the device (microSD and Forge Home; proved in the simulator and the x86-64 VM)
- [x] 21. Updates screen (microSD and Forge Home; proved through the screen in the x86-64 VM. Open: an update server and the release key)
- [x] 22. Recovery mode and factory reset (proved in the x86-64 VM; on aarch64 through the reset, see `docs/plans/session-22.md` section 13)
- [x] 23. Claude sign-in in the device app (the wall, boot, update and recovery tests pass in the x86-64 VM; not yet signed in with a real account)
- [ ] 24. Forge Studio in the PC helper

Still for the dev board (Phase 1 in [design.md](design.md)): Waydroid and Android stores, the small AI model on the NPU, the talk button on the device, and flashing the device over USB.

## Building in the background

Added 2026-12-12. How long a game takes to build is not known yet (sessions 14 and 16 will measure it). If it is more than a minute or two, waiting on the progress screen is the wrong experience, so a build is a background job:

- The player can leave the progress screen and play any game on the device, a retro game too, while the new one builds. A small badge in the launcher shows the build's stage, and a notice says when the game is ready to play. "Play the first level now" still applies when the build makes levels in order.
- This fits what is there: the AI service already runs in its own process, so it keeps working while a game plays. With cloud or home-PC models a build uses almost nothing on the device; with the on-device model it slows down or pauses while a demanding game runs.
- One build at a time per mode, others wait in a queue. A build started in kid mode stays a kid-mode build and goes through the kid filters and checks, whatever is played meanwhile.
- To decide in session 14's plan: whether build time counts toward a child's daily time limit, and what happens to a build when the device sleeps or the battery runs low.

## Forge Studio: big custom games on the PC

Added 2026-12-12. Making games on the console will keep getting better, but a handheld, a short wait and a talk button will always limit how big and detailed a game can get. Forge Studio is a part of the PC helper (session 19) for someone who wants to go further:

1. **Make it on the PC.** Start from a request, a guided outline or an existing game from the console, and build it with the strongest models the household has (cloud, or the PC's local model), with no time limit, under the same monthly budget (see the open decision below). Blender is used when it is set up.
2. **Refine it yourself.** Keep talking to the AI about it, and also change things directly: levels in a level view, text, art, sounds and tuning numbers. The game stays an ordinary game package (`game/1`), so nothing made here needs a special path on the console.
3. **Check it fits the handheld.** A preview window at 1280 × 720 runs the same runtime as the console, with the handheld speed check (CPU throttled), the bot and the depth report, and a meter for the package's size and memory against the device's limits. A game that does not fit can't be sent until it does.
4. **Send it to the console.** Through session 20's transfer: the console fetches it from the helper. On the console it is checked like every package on every load, lands unapproved for kid mode, and declares its content levels for the per-child settings (session 18). It can still be refined by voice on the console afterwards.

Session 24 builds it, after sessions 19 and 20 (the helper and the transfer) and 14 and 15 (the AI build and the asset pipeline it reuses).

## Open decision: AI build profiles

Open since 2026-12-11. Settle it in session 14's plan (AI service 2), using the cost-per-game numbers from session 16 once they exist.

**The question:** how Forge chooses which AI capabilities build a game, given which AI models the household has, how long they will wait for a game, and the most they want to spend on AI each month.

**The idea on the table: build profiles.** The adult sets them once in Settings, behind the PIN. Kid mode inherits them and can never raise them.

| Setting | Example options |
| --- | --- |
| Providers | Found from the keys and sign-ins entered, and whether the PC helper (session 19) is reachable |
| Time per game | Quick (about 1 to 2 minutes), Standard (about 5), Deep (15 or more, built in the background while the first level is played) |
| Monthly budget | A dollar cap ($5, $20, $50 or custom), with a cap per game worked out from it |
| Visual quality | Library only, generated 2D art, generated 3D (cloud), Blender on the home PC |

From what a profile allows, Forge picks the pipeline for each request:

- which model does each step: the cheapest that passes for questions, plan and building, and a stronger one only after a failed check or for a fully custom game
- how much art is generated, and how much comes from the library or the shared cache
- whether the PC helper's Blender worker is used
- how many playtest-and-fix loops are allowed
- what happens at the cap: a warning at 80%, and at 100% a fall back to offline models and cached art, never a hard stop

**Blender on the home PC (part of this decision).** If the PC helper can reach Blender, a model writes Blender Python, renders previews, checks them against the plan and exports game-ready glTF (low poly, baked textures, simpler versions for distance) into the shared asset cache. It is strong for vehicles, buildings, props, tracks and environments. Characters work better from an image-to-3D model first, then Blender clean-up and auto-rigging. Which model drives Blender is part of the decision: OpenAI's GPT-6.x Astra is known for Blender work and costs less per agent task on some published benchmarks, and Claude Fable and Opus can follow the same render-and-fix loop. Choose by running each through the quality benchmark on the same requests, not from demos.

**Whatever is chosen:**

- spending never goes over the adult's monthly cap, and usage is shown in Settings
- kid mode can never change providers, budgets or time limits
- every profile makes a playable game; better profiles add depth, art and polish, not basic function
- the benchmark records quality, time and cost per profile, so the defaults come from data

**Settled by session 16's numbers (2026-12-20):** the default for a new device is **Quick** (the cheapest profile meeting the gates and the style bar on about 90 percent of games: gates 28 of 28, style 14 of 16 judged, the misses being realistic). Cost per game, SDK estimate: Quick median $4.01 (90th $6.97, range $2.31 to $9.41, about 10 minutes to finish and 3 to a first level), Standard $10.88 ($26.62, 24 minutes), Deep $19.61 ($23.40, 35 minutes); the API-price estimate is 75 to 80 percent. Per-game cap from a monthly cap: monthly cap divided by the games the adult expects, never under the profile's 90th percentile; so $5 a month cannot pay for a Quick game at the 90th percentile ($7) and falls back to offline and cached art, $20 pays for about 5 median Quick games or 2 to 3 Standard, $50 for about 12 Quick or 4 Standard. The estimate before building is `ai-service/src/make/estimate.ts` (low and high dollars and minutes per profile and family, with a flag for families never measured), for session 17's plan screen.

**Still to settle:** whether kids see cost and time at all, or only the adult; whether kids see cost and time at all, or only the adult; and how a Claude plan's usage limits map onto a dollar budget.

## Brand

The logo is `assets/brand/forge-logo.png` (2016 × 780): an orange controller-shaped "F" mark beside a white FORGE wordmark whose O holds an orange play triangle. Its background is a dark, partly transparent haze with no fully transparent pixels, so it only looks right on a dark background.

In session 17:

1. Make clean versions in `assets/brand/`: the full logo on a fully transparent background, the mark alone as a square icon (256, 128, 64 and 32 px), and the wordmark alone. SVG redraws are best, since the shapes are simple; keep PNG exports beside them.
2. Replace the current logo everywhere with the new one: the launcher's top bar (today a flame and the word FORGE), the startup screen of the device app, the simulator's frame and window icon, the device app's window icon, and the top of `README.md`.
3. Use the logo's orange as the launcher's accent colour.

The mockups on the canvas below still show the old flame placeholder.

**Session 17b done (2026-12-21):** the launcher matches these mockups (see `docs/plans/session-17b.md`).

UI mockups for sessions 17 and 18 (home screen with 3D carousel, guided creation, questions and plan, progress screen) are on the canvas "Forge home and game-making screens" in the claude.ai Project.
