# Forge: System Design

Last updated 2026-12-11. This file is the master copy of the design. The earlier Claude Doc version on claude.ai is retired and no longer kept up to date.

## Vision and design goals

A pocket console where anyone, from age 7 up, describes a game out loud or in text, plays it seconds later, and keeps refining it by talking to the device. No PC, no code, no app store.

The closest existing device is the Anbernic RG DDS, a dual-screen Android handheld whose "AI Game Workshop" generates HTML5 games. It is a retro emulator with AI added on. Forge is built around creation from the first screen.

| Goal | What it means in practice |
| --- | --- |
| Creation first | Home screen opens on "Make a game"; playing is one button away |
| Adult and kid modes | Adult mode has everything unlocked; kid mode is PIN-locked with content filters and time limits |
| Games that actually work | A tested game kit the AI builds from, so output is playable far more often than raw generated code |
| Talk to refine | "Make the jump higher", "add a boss" edits the game in place, with undo |
| Make it yours | Draw your own hero on the touchscreen or with the D-pad and play as it (session 15), draw textures, record sound effects with the mic |
| Plays existing games too | RetroArch for your own retro game backups; Android games through Waydroid |
| Budget | Personal hobby build: aim for under about $400 in parts for the finished unit (approximate) |

## System overview

Five layers on the device, three services in the cloud:

- **Device:** Creator OS app (home screen) → game engine and sandbox (accent) → on-device AI (speech to text, safety filter, small offline model) → Linux OS → hardware.
- **Cloud:** coding model (writes and edits game recipes), moderation, backup and sync.

The engine on the device runs games; the cloud model only writes the small recipe and script files, and everything sent out is screened on the device first.

## Hardware architecture

A Linux-capable ARM compute module on a custom carrier board. The module carries the hardest parts (CPU, RAM, storage, high-speed routing), so the custom board is only power, display, controls and audio. That keeps the board 4-layer and the design within reach.

### Processor options

| Option | 3D graphics | Weaknesses | Verdict |
| --- | --- | --- | --- |
| Rockchip RK3588S module, 16 GB RAM | Mali-G610 GPU with Vulkan and OpenGL ES 3.2; handles low-poly 3D at 720p | Runs hot under 3D load, needs a fan; Linux GPU driver still maturing | **Chosen** |
| Qualcomm Snapdragon handheld chip (G3x class) | Much stronger 3D | Mostly Android; hard to buy and document as an individual | Maybe a version 2 |
| Raspberry Pi Compute Module 5 | Simple 3D only | Too weak for decent 3D games | Not suitable |
| RK3588 dev board (Orange Pi 5, Radxa ROCK 5B) | Same chip as the chosen module | Too big for a handheld | Software prototype |

### Core components

| Block | Proposed part | Notes |
| --- | --- | --- |
| Display | 5 inch IPS, 720p, capacitive touch | MIPI DSI; touch is needed for drawing |
| Controls | D-pad, A/B/X/Y, Start/Select, L/R shoulder buttons | Rubber domes under 3D-printed caps; shoulders press tactile switches |
| Talk button | Large push-to-talk key under the left thumb + 2 MEMS mics | The main way kids describe games |
| Audio | Codec + amplifier, 1 speaker, headphone jack | |
| Battery | Two protected Li-ion cells in the grips, about 5000 mAh total | Fuse and temperature sensor on the pack |
| Charging | USB-C with power delivery | Same port for data |
| Wireless | Wi-Fi + Bluetooth (on or beside the module) | Ready-made module, no radio design |
| Storage | 64 GB eMMC on the module + microSD slot | |
| Cooling | Copper heat plate + small fan over the chip | Vents out the back |
| Extras | Rumble motor, status LED, motion sensor (tilt controls) | |

Expect roughly 3 to 4 hours of 3D play per charge.

The battery is the part to treat with real care, since there is no outside review on this build: use cells with built-in protection, copy a charger chip's reference design exactly (or use a ready-made charger module), and add a fuse and a temperature sensor.

### Size and layout

About 200 × 92 × 26.5 mm with grips, close to a Nintendo Switch Lite but thicker for the fan. Front: screen in the middle, D-pad upper left, talk button lower left, ABXY upper right, speaker lower right, Start/Select under the screen. Top edge: L/R, power, USB-C, headphone jack, vents.

Concept files: [hardware/concept/](../hardware/concept/).

### Board

One board, about 194 × 84 mm, 4-layer, 1.6 mm. Front side: button pads, screen/touch/speaker/mic connectors, audio codec and amp, motion sensor. Back side: the compute module (with the fan over it), PMIC, charger, fuel gauge, fuse, USB-C, headphone jack, power and L/R switches, microSD, battery connectors, fan connector and a debug UART. See [hardware/concept/Forge-board-concept.png](../hardware/concept/Forge-board-concept.png) and [docs/hardware/board-fab-process.md](hardware/board-fab-process.md).

## Software stack

A small, locked-down Linux image boots straight into one full-screen app. Users never see a desktop, a file manager or a browser. How the software modules talk to each other is in [architecture.md](architecture.md).

| Layer | Choice | Why |
| --- | --- | --- |
| Bootloader | U-Boot with verified boot | Standard for ARM boards; signed images stop tampering |
| Operating system | Custom Linux built with Buildroot | Boots in seconds, only what the device needs |
| Updates | A/B partitions with signed RAUC updates, installed by an adult from the **Updates** screen (microSD card or Forge Home; an update server later) | A failed update rolls back instead of bricking |
| Graphics | DRM/KMS + Vulkan and OpenGL ES drivers, no desktop | Full-screen, fast, low memory |
| Shell app | Creator OS home: make, play, my games, gallery, settings | The product people actually see |
| App runtime | Electron, full screen under the `cage` kiosk compositor; the same app is the PC simulator | Chromium has the best WebGL on Mali; one sandboxed renderer per game. See [architecture.md](architecture.md) |
| Game runtime | Game packages on the Forge game library (from session 11), drawn by PixiJS 8 for 2D and Babylon.js for 3D (Havok physics only for recipe games; a 3D package's physics is the library's own), each behind an adapter; the game's code runs in a worker. Recipes on the game kit keep running on Babylon | See [plans/session-10.md](plans/session-10.md) and [engine-comparison.md](engine-comparison.md) |
| Sandbox | Each game runs in its own process with no network or file access | A broken game can't harm the device or leak data |
| Emulation | RetroArch | See [android-and-emulation.md](android-and-emulation.md) |
| Android | Waydroid container | See [android-and-emulation.md](android-and-emulation.md) |

### Why a game kit matters

Letting the AI write whole games from scratch is why many AI-made games come out broken, and 3D makes that worse. The AI builds from a game kit made and tuned by hand once: character controllers, cameras, enemies, pickups, health and menus that already feel good. The AI writes a short, engine-neutral **recipe** (parts, level layout, "when X happens, do Y" rules) plus small scripts only for what is unique to that game. A thin adapter turns recipes into a running game on the chosen engine, so the engine can be swapped without losing games. Each kit part is one self-contained file in a registry, so new kinds of parts (projectiles, switches, characters you talk to) are added without touching the core. The recipe format and the kit parts are described in [recipe-format.md](recipe-format.md).

A starter library of 20 to 30 templates (3D platformer, kart racer, first-person explorer, top-down adventure, 2D platformer, puzzle) gives the AI proven starting points. Art is the hardest part of 3D: start with a large built-in library of low-poly models, then add cloud text-to-3D generation. Games are not all one look: each game's art style comes from its request (realistic, gritty, pixel art, painterly, cartoon and more), and the platform lets a game use its own images and models (session 13d, see game-quality-plan.md).

**Game runtime 2 (planned in session 10, first game built in session 11).** Recipes turned out too thin: a dog race came out as a car on a bare track. From session 11 a game is a **game package**: data (levels, tracks, quests, text) plus small code modules written against the **Forge game library**, which holds the systems (entities and opponents, racing lines, tilemaps, dialogue, quests, saves and so on), as the hand-built game Dead Hours does. The library and the game's code run in a worker and only send a scene to draw, so the bot plays the real game headless, kid mode screens every word and picture at one boundary, and the same library serves 2D (PixiJS) and 3D (Babylon.js). Every 3D game also gets a look baseline from the renderer, not from the game: procedural textures per surface kind (named in data), a sun with soft shadows, sky and lamp lights, bloom, tone mapping and quality tiers that drop by measured frame time, see [plans/session-12-look.md](plans/session-12-look.md). Four hand-built reference games set the bar: a 2D platformer, a 3D racing game, a 2D top-down adventure and a 2D vertical shooter. Details in [plans/session-10.md](plans/session-10.md) and [game-quality-plan.md](game-quality-plan.md).

Session 11 built the library core (worker host under SES, scene boundary, package loader and static code check, the bot), the PixiJS adapter and the first reference game, *Lumi and the Lost Lanterns* (`games/lumi/`, 12 levels and a bonus garden in four worlds, with a world map, a cosmetics stall, helper mode and a boss). It ships with the device as a built-in game: an adult game that a kid sees only after an adult approves it. The art is procedural vector shapes with outlines, squash and stretch, blinking eyes and parallax; whether to switch to a CC0 art pack is for the first playtest to decide. The guide the AI reads to make packages is [`game-lib/GUIDE.md`](../game-lib/GUIDE.md).

The first playtest found the levels too short and flat: one way through, about 20 seconds each for the bot. Session 11b gave the library what deeper levels need (slopes, switch and beat blocks, wheels, lifts and falling platforms, hazards, enemy formations, wind, doors and rooms, chases and climbs where the screen moves by itself) and a **depth report**: each level declares a challenge (1 to 5) and a signature idea, and the bot measures its length, routes, height, mechanics, checkpoints, how the idea is used and its set pieces against a band for that challenge. A built-in level may not fall short. Lumi's 13 levels were rebuilt to it, the camera moved closer (zoom 1.25) so the hero reads on a 5 inch screen, and the backgrounds gained depth. The same rules apply to every reference game: stage variety and set pieces for the shooter, nights that each add something new for the horror game ([game-quality-plan.md](game-quality-plan.md)). Hints now name the button on the input in use (B on the device and a pad, J when testing with a keyboard), every screen has a way back, and Select leaves a game from any screen.

Session 13 built the third reference game, the top-down adventure *Tansy and the Windborne Map* (`games/tansy/`), and the library family under it (`game-lib/src/adventure/`): rooms of tiles, tools that open the world (a roll, a watering can, pods, a burr line, a leaf fan), puzzles the bot solves the way a person would (plates, switches, bells, blocks, pinwheels, sprouts, ice, the tide), gentle combat with five boss kinds, dialogue, quests, a shop, a map screen and a journal for a child who gets lost, and a map of lost corners whose sixteen pieces open a bonus area, the Margin. There is no game over and helper mode is the player's choice. The same 2D scene boundary carries it (`view: "top"`), so kid mode screens it exactly as it screens Lumi. Details in [plans/session-13.md](plans/session-13.md).

Session 13b built the fourth reference game, the vertical shooter *Sparkwing and the Six Sky Chimes* (`games/sparkwing/`), and the library family under it (`game-lib/src/shooter/`): Zuzu flies the Sparkwing over six stages to bring back the sky chimes Tinker Gristle's clockwork toys have taken, each stage its own place with its own idea (formations, canyon walls, the bomb, ice floes, the roll, then all of them), a boss that tests that idea, and the Starlight Run as a bonus. Foes are wind-up toys that pop into springs and stars; lives are shield pips, continues are unlimited from checkpoints and helper mode is the player's choice. The same 2D scene boundary carries it (`view: "aerial"`, with bullets in compact groups), so kid mode screens it exactly as it screens the other games. Details in [plans/session-13b.md](plans/session-13b.md).

Session 13d opened up the art styles and remade the shooter as *Sparkwing Squadron*, a WWII-era air war in the spirit of *1942*: Flight Lieutenant Wren Ashby flies the last fighters of Halcyra, an invented island country, up the Tidewater Coast to break Admiral Corvane's Iron Armada and light the six lighthouses again. Every plane, ship, coast texture, panel and the title is painted by the game's own scripts (`games/sparkwing/tools/paint/`, Canvas 2D in headless Chromium, nothing downloaded), with stencilled lettering, period sounds and music, and no real insignia. Planes fall away trailing smoke, ships settle into the sea, and crews bail out by parachute or row away: realistic machines fight, nobody is shown hurt. The library's systems, the six stage ideas, the bands, every screen, the save (a new version, so an old save starts fresh), helper mode and the id `builtin-sparkwing` are kept, so kid mode still sees it only once approved. Details in [plans/session-13d.md](plans/session-13d.md).

Session 13c built the fifth reference game, the first-person night-survival mystery *The Keeper of Wexley Hall* (`games/wexley/`), and the library family under it (`game-lib/src/horror/`, library 1.4): a night keeper in a closing museum of curiosities whose exhibits walk after midnight. The building is three floors joined by stairs (the halls and the Maritime Wing, the upper galleries, the Theatre and the Archive, and the boiler room, generator and cages below stairs), drawn as cells and dressed with 54 kinds of period furniture the page builds itself; furniture and props stand in the way of the keeper and the threats alike. Six nights each open a wing and wake a new exhibit with its own rule (the Lamplighter moves only unseen, the Diver hunts by sound, the Moth sees only a lit torch, the Troupe uses the vents, the Warden opens heavy doors), with rounds of tasks and puzzles, notes that give the answers, a camera monitor, and a Last Hour held at the lodge; the sixth is a finale with no Last Hour that ends at the front door. A compass and a journal map point to the current task on any floor, and the torch is a soft hand-held beam that lights what it hits. Nobody is shown hurt: a catch is a scare, and kid mode always plays the gentle setting. Its look is measured against the owner's own *Dead Hours* reference (dark but readable rooms, pools of lamplight, trim and believable surfaces).

Simple games come first; the path to advanced games (part registry, a richer engine contract, an AI tool loop, recipe v2 with variables, levels and scripts) is in [advanced-games.md](advanced-games.md).

### Updates

An adult opens **Updates** and presses each step: check, get it, install, restart. Updates come from the microSD card or from Forge Home. Only a signed, newer version is installed, the new system starts only on Restart, and one that doesn't come up is rolled back and the screen says so. Nothing is checked, fetched or shown while a game runs, and kid mode has no part of it. See [os-image.md](os-image.md#updates).

### Recovery and factory reset

When neither system starts, or Select, L and R are held while switching on, the device starts recovery: the factory system on its own read-only partition. It can try again, reinstall a signed system from the microSD card (back to the factory version at most), set a new PIN with the recovery code, show the last failed start's log, or erase everything. A factory reset (from Settings or recovery) needs the adult PIN or the recovery code, and erases so that nothing can be read back. Only a data partition that can't be read at all is erased without them, after A is held. Recovery changes nothing else, so a console in kid mode comes back in kid mode. See [os-image.md](os-image.md#recovery-and-factory-reset-session-22) and [install-and-recovery.md](install-and-recovery.md).

### Adult and kid modes

Each mode is its own profile with its own games and settings. Leaving kid mode always needs the adult PIN.

| Feature | Adult mode | Kid mode |
| --- | --- | --- |
| Getting in | Default profile, optional PIN | Own profile; leaving it needs the adult PIN |
| AI content rules | The cloud model's normal limits | Strict filter on requests and output; age-appropriate only |
| Game library | All games, plus games and ROMs brought in from a microSD card or the home PC (**Add games**) | Only games made in kid mode or approved by an adult |
| Emulator and Android | Everything | Only games and apps an adult has approved |
| Sharing | Anything | Off, or to approved devices only |
| Settings and dev tools | Full access: Wi-Fi, terminal, file transfer, AI accounts | Hidden |
| Time limits | None | A daily limit per child, set in adult mode |
| Content levels | None | Seven levels per child (scary, sudden frights, cartoon fighting, realistic fighting, blood, dark themes, language), set from an age preset and changed by an adult; strict unless raised |
| Activity history | Private | Adult can see what was asked for and made |

Each mode is a separate Linux user with its own folder, so kid mode can't reach adult games or settings. The PIN, the settings, the approved lists and the AI keys sit behind a small root helper (the guard), which switches to adult mode only for the right PIN. Built and proved in the VMs in session 9b: see [os-image.md](os-image.md).

## AI game-creation pipeline

A hybrid: a strong cloud model writes and edits games; small on-device models handle speech, safety checks and quick tweaks offline; a bigger model on a home PC (over Wi-Fi) is the stronger offline option.

### The create, play, refine loop

1. **Describe.** Hold the talk button and say what you want. On-device speech-to-text turns it into text; raw voice never leaves the device.
2. **Check the request.** An on-device filter screens it: strict in kid mode, light in adult mode.
3. **Plan.** Up to three quick questions, then the model designs the game from the request (one of the five families, or a game of its own when none fits; a named art style and why, a world, a level arc) and says it in plain words: "A cat who jumps on clouds and collects fish. Want that?"
3b. **Pick first (session 17b).** Before describing the game the player picks 2D or 3D, a kind of game (or Something else) and a look (default: let Forge choose from the idea). The AI is only offered that kind and never chooses these itself.
4. **Build.** In the background (sessions 14 and 14b): the rules with the first level and the art side by side, then the other levels side by side, each as its own short task, written as a game package on the Forge game library. For a request no family fits (a puzzle, cards, tower defence, sports, rhythm, a sim, fighting...) the AI writes the game's own code on the library's building blocks. The launcher shows the stage ("Building level 3 of 6: The Flooded Hall"); a build survives sleep and restarts, and pauses on a low battery.
5. **Auto-test.** Every level is built, statically checked and played by the bot (crashes, softlocks, unwinnable, too flat for its challenge); then a look check takes pictures where the game's own pilot has got to and a vision call judges them against the request, the style and what each level promises. Problems go back to the model in fix rounds without the player seeing them.
6. **Play.** With the Quick profile (the default) the first level is playable after about five minutes and the rest arrive while it is played; a standard build takes longer (measured in `docs/benchmark.md`). In kid mode the first level can be played early only after every kid check and a look check that found nothing unsuitable; otherwise it waits for an adult.
7. **Refine.** "Make it harder", "add a dragon", or edit by hand. Each change is a small edit with unlimited undo.
8. **Save and share.** Games save locally; in kid mode, sharing needs an adult's approval.

### Model choices

| Job | Where it runs | Candidates |
| --- | --- | --- |
| Speech to text | On device | Whisper-family small model |
| Safety screening | On device, then again in the cloud | Small classifier + rules; provider moderation |
| Writing and editing games | Cloud, then the home PC (session 19) | Claude, OpenAI or xAI; a local model on a PC running Forge Home (Ollama; `qwen3.5:9b` on a 10 GB card) |
| Quick offline tweaks | On device | A 1 to 4 billion parameter quantized model on the NPU |
| 3D models and art | Cloud first | Built-in low-poly library; cloud text-to-3D |

Text is typed on the launcher's own on-screen keyboard (a text field opens it, by touch or buttons; session 23b), so nothing needs a real keyboard.

AI accounts are covered in [ai-providers.md](ai-providers.md). A Claude subscription is signed in from the device itself (session 23): the adult scans a QR code, signs in at Anthropic's own page on a phone and types the code. The sign-in is kept like the keys and is adult-only.

### Running costs

Cloud AI costs a little every time a game is made or changed; for one household likely a few dollars to a few tens of dollars a month (approximate). Use a monthly spending cap and cache the game kit's docs in each request. The 20-request benchmark compares cost per game across models; the cheapest model that passes wins.

### The home PC (session 19)

**Forge Home** is a small branded app for the owner's PC, with a tray icon, in the launcher's look. It reads the PC's graphics card, memory, processor and disk, and recommends the best local model for that machine, with the reasons (a table in data, tested against made-up machines). It uses the owner's Ollama, or starts its own, and serves that one model with a 32k context. It unloads the model after ten minutes with no request, so the graphics card is free again. `pnpm helper:build` makes a folder that runs on its own (an installer comes later).

An adult pairs a handheld from the handheld's Home PC screen (Settings, "Home PC and ways of making games"): find the PC or type its address, then type the 8-letter code the PC shows. The handheld always calls the PC, never the other way round. The link is TLS pinned to the PC's certificate, and the guard keeps the handheld's token sealed. Kid mode has no way to the screen, and the shell and the AI service refuse every home PC request a kid's app makes. The pairing and the helper are for more than making games: session 20's transfers and session 24's Forge Studio use them.

**Making games on the home PC is open and unfinished** (the owner paused it on 2026-12-22). What is built:

- the route: cloud, then home PC, then the handheld;
- the local profile: two or three levels, one task at a time, a lean prompt, no painting, every kid check as on the cloud;
- the fixes from the end-to-end run (`docs/benchmark.md`, "Session 19").

What doesn't work yet: on this project's PC (an RTX 3080 10 GB), `qwen3.5:9b` didn't finish a single game in eleven attempts across six requests.

- It now designs games and builds their foundations.
- Its platformer levels keep failing the level checks: no goal, no single start, too few rows, or the bot can't finish them.
- The shooter's foundation never came together, and the adventure's areas never fit the schema.
- One build went over the 32k context, and Ollama refused it with error 400.

Until it works:

- **Building on the home PC is an adult's experimental switch, "Home PC (experimental)", and it is off by default.**
- **A kid's game is never made on the home PC**, whatever the setting says. The shell, the AI service and a kid's session each refuse it, and an adult can't move a kid's build there.
- With the switch on, an adult's game over the month's limit goes to the home PC. A build keeps the place it started, waits at its checkpoint if the PC goes away, and only an adult moves it.
- The PC sees only the request, never who asked.

What's next is in the plan's section 14.

### Children and content levels (session 18)

Kid mode serves up to six children, each with their own profile in the guard: an age preset (Strict 4 to 6, 7 to 9, 10 to 12, 13 and over), seven content levels, a daily limit, an optional player PIN, their own approved lists, history, saves, games and builds. An adult hands the device to a child; from kid mode a child can change who is playing only with that child's own player PIN. Levels run 0 to 3 on each axis and no setting can pass the hard limits (blood is always off; scary 2, sudden frights 2, cartoon fighting 2, realistic fighting 1, dark themes 2, language 1). Every game declares all seven axes in its manifest and is shown to a child only when an adult approved it for that child and it fits their levels; an unrated old game can't be given to a child. The AI is told the active child's levels and an age band, never a name. Details and the decisions are in [plans/session-18.md](plans/session-18.md).

## Kid mode safety

Kid mode is protected in layers, so one missed filter doesn't let something through:

- Voice is turned into text on the device; recordings never leave it
- Requests pass the on-device filter, then the provider's moderation
- The model gets kid-specific instructions with every request
- Every game's text and art is checked before it can be played
- No web browser, no chat with other people, no in-game purchases
- Emulator games and Android apps appear only after an adult approves them
- A kid never sees money, limits or profiles: the plan screen shows only "about N minutes", and a kid's build that would go over the month's limit waits for an adult instead of starting

From adult mode you can see what was asked for and made, change filter strictness, and set time limits. Product certifications (FCC, CPSIA, COPPA) are aimed at devices that are sold, so this personal build leaves them out.

## Roadmap

| Phase | When | What | Rough parts cost | Gate to move on |
| --- | --- | --- | --- | --- |
| 0. Simulator | Now | All software on the PC: simulator, game kit, AI service, modes, benchmark, OS image in VMs | $0 | Most benchmark requests give a playable game |
| 1. Software prototype | Months 1 to 3 | RK3588 dev board, touchscreen, USB gamepad; real speed, Waydroid, NPU model | $250 to $500 | Benchmark passes on real hardware |
| 2. Hardware prototype | Months 3 to 7 | Custom carrier board for the RK3588S module, 3D-printed shell, 1 or 2 units | $300 to $800 | Board boots, battery stays cool |
| 3. Family testing | Months 7 to 10 | Board v2 with fixes; adult and kid modes in daily use | $150 to $400 | Kids keep coming back to it |
| 4. Finished unit | Months 10 to 18 | Resin-printed, painted shell; polished game kit | $100 to $300 | Done |

Each phase starts once the gate before it is passed, so custom hardware money is only spent after the software is proven.

## The build plan: start here

Work in this order: one-time setup, then 13 Claude Code sessions that build the whole system on your PC (Phase 0), then the dev board, then custom hardware. Each step has a clear "done when" so you always know whether to move on.

### Step 1: one-time setup (about an hour)

- [x] In D:\git\forge-console, move `setup\claude-settings.json` to `.claude\settings.json`, then delete the `setup` folder and the two leftover files in `.git`
- [x] Set your git name and email for the repo (`git config user.name`, `git config user.email`)
- [x] Create a public GitHub repo named forge-console (GrdLock/forge-console), make the first commit, push
- [x] Install on the PC: Node.js LTS, pnpm, Python 3, VS Code, Claude Code. Later, for session 9: WSL2 with Ubuntu (done), and QEMU (install inside Ubuntu before session 9)
- [x] Open a terminal in the repo, run `claude`, then `/status` to check the project settings loaded and `/model opus`
- [x] In the claude.ai Project "AI Handheld", link the GitHub repo so every chat there reads this doc and `docs/decisions.md`

### Which tool and model for what

| Work | Where | Model |
| --- | --- | --- |
| Writing and changing code, running tests, git | Claude Code in the repo | See each session below |
| Architecture, recipe format, game kit core, auto-test bot | Claude Code, plan mode | Opus, high effort |
| Big features (Babylon adapter, templates) | Claude Code | Opus in plan mode, then `/model sonnet` to build once the plan is agreed |
| UI screens, settings, AI provider connectors, RetroArch, tests | Claude Code | Sonnet |
| Quick helper jobs, file cleanup, small scripts | Claude Code | Haiku |
| Linux image, boot and driver problems | Claude Code | Opus, high effort; Fable only when truly stuck |
| Design questions, "should we do X", research, parts choices | claude.ai Project "AI Handheld" | Opus |
| Schematic, board and CAD reviews | claude.ai Project (upload files or screenshots) | Opus |
| Updating this plan and decisions | `docs/design.md` and `docs/decisions.md` in the repo, via Claude Code; the Project reads them from GitHub once pushed | Any |

Switch models in Claude Code with `/model opus`, `/model sonnet` or `/model haiku`, and effort with `/effort high`. Leave effort at medium unless the table says high.

### Step 2: Phase 0, build it all on the PC (13 sessions)

One session per row, in order; ✅ marks the ones done. Start each in plan mode (Shift+Tab), agree the plan, then let it build. Paste the starting prompt as your first message.

| Done | # | Session | Model | Starting prompt | Done when |
| --- | --- | --- | --- | --- | --- |
| ✅ | 1 | Architecture and tooling | Opus, high, plan mode | "Read CLAUDE.md and docs/. Set up the monorepo (pnpm workspaces, TypeScript, Vitest, ESLint) and write docs/architecture.md: how the simulator, shell, game kit, adapter and AI service talk to each other." | `pnpm test` runs; architecture doc committed |
| ✅ | 2 | Game recipe format and game kit core | Opus, high, plan mode | "Design the engine-neutral game recipe format (JSON schema + validator) and the first kit parts: player controller, camera, pickups, enemy, goal. Write 3 sample recipes." | Sample recipes validate; kit parts have tests |
| ✅ | 2b | Kit part registry | Opus, high, plan mode | "Read docs/advanced-games.md. Replace the fixed part, goal, camera, action and event lists in game-kit with a registry, so a new part is one self-contained file. Keep the samples working unchanged." | Existing tests and samples pass; a test-only part needs no change outside its own file |
| ✅ | 3 | Babylon adapter and first 3 templates | `opusplan` | "Build adapters/babylon so recipes run in a browser. Templates: 3D platformer, top-down adventure, kart racer. Leave room in the contract for physics objects, named animations and loading levels (see docs/advanced-games.md), stubbed if needed." | All 3 sample games play with a gamepad; templates are recipes, not special cases in the adapter |
| ✅ | 4 | AI service and providers | `opusplan` | "Build ai-service as a tool loop: the model can validate the recipe, run checks and fix errors within a cost and time budget. Add kid/adult instructions, a stub safety filter, and providers for Claude, OpenAI, xAI and Ollama behind one interface. Output must be a valid recipe." | "Make a cat platformer" gives a playable game with each provider you have a key for |
| ✅ | 4b | Art, sound and look | `opusplan` | "Build the built-in asset library: low-poly models for the `lib:` names the templates and samples use (player characters, enemies, pickups, props, with idle/move/jump/attack animations), sound effects and a few music loops, all with licences that allow a public repo (CC0 or made for Forge). Plug the models in through the adapter's `AssetResolver` and the sounds through `SoundPlayer`, served as approved game assets. Add a lighting pass: shadows, simple particles for pickups and hits, better materials." | The 3 templates and 3 samples show real models, sounds and music instead of placeholders, and still run smoothly at 720p |
| ✅ | 5 | Launcher, modes and settings | Sonnet | "Build the shell: home screen, adult and kid modes, PIN, time limits, approved lists, AI accounts screen." | Kid mode restrictions pass their tests |
| ✅ | 6 | Simulator window | Sonnet | "Build the simulator: 1280×720 device frame, on-screen buttons, gamepad mapping, PC mic as the talk button with local speech-to-text, fake battery/heat/Wi-Fi." | Full loop works by voice: talk → game → play → refine |
| ✅ | 7 | Auto-test bot and benchmark | Opus, high | "Build the auto-test bot (crash, softlock, unwinnable checks) and the 20-request benchmark with a pass-rate and cost-per-game report, plus about 5 stretch requests for advanced games tracked separately." | Benchmark report runs for each model |
| ✅ | 7b | Recipe format v2 | Opus, high, plan mode | "Read docs/advanced-games.md. Add recipe v2: variables and conditions in rules, multiple levels and menus, save data, and sandboxed scripts with a step budget. Migrate v1 recipes." | v1 samples migrate unchanged; the stretch benchmark scores go up |
| ✅ | 8 | RetroArch integration | Sonnet | "Integrate RetroArch: launch games from the shell, controller mapping, kid-mode approved games." | A game launches from the home screen; kid mode hides unapproved ones |
| ✅ | 9 | Linux OS image | Opus, high (Fable if stuck) | "In WSL2, build the Buildroot image for ARM64 (QEMU) and x86-64 (VM) that boots straight into the shell, with A/B updates." | Image boots to the shell in both VMs; an update rolls back cleanly |
| ✅ | 9b | OS wall for kid mode | Opus, high, plan mode | "Read docs/os-image.md and docs/architecture.md. In the OS image, make adult and kid mode separate Linux users (PIN and AI keys behind a small root helper), move the AI service into its own process, and add RetroArch behind a network and file wall. Kid-mode tests for every part." | In both VMs, a process running as the kid user cannot read adult games, settings or AI keys; a retro game runs with no network |

Gate to Phase 1: at least 16 of the 20 benchmark requests come out playable (a suggested bar; adjust once you see real results). Session 7 results: 20/20 with haiku, sonnet and opus; see [benchmark.md](benchmark.md). Session 7b (format 2) raised the stretch scores from 20–25 to 75–95, and core stays 20/20.

### Step 3: Phase 1, the dev board

Buy: an RK3588 dev board with 16 GB RAM (Orange Pi 5 or Radxa ROCK 5B), a 5 inch touchscreen, a heatsink and fan, a USB gamepad, a USB mic, the board's power supply, and a microSD card or eMMC module.

| Done | Session | Model | Done when |
| --- | --- | --- | --- |
| ⬜ | Bring up the OS image on the board | Opus, high; Fable for stubborn boot or driver problems | Boots to the shell on the touchscreen |
| ⬜ | GPU speed and tuning | Opus | The 3 templates run smoothly at 720p |
| ⬜ | Local AI on the NPU | Sonnet | Offline tweaks work without internet |
| ⬜ | Waydroid and Android stores | Sonnet | A Play Store or Aurora game runs; kid approvals work |
| ⬜ | Flashing and recovery on the board: `pnpm device:flash` over USB, bootloader on SPI flash (see [install-and-recovery.md](install-and-recovery.md)) | Opus, high | A board wiped clean is reinstalled from the PC; recovery mode reinstalls a broken system |
| ⬜ | Talk button on the device (mic, speech to text) | Sonnet | Hold talk, a game is made, as in the simulator |
| ⬜ | Benchmark on real hardware | Sonnet | Passes the Phase 1 gate |

### Step 4: Phases 2 to 4, custom hardware

- [ ] 1. **Schematic** (Claude Code + KiCad, Opus high): start from the compute module maker's reference carrier board, then add power, audio, buttons and connectors. Include what flashing and recovery need: a Maskrom button, USB-C data to the chip, SPI flash, microSD and a debug header (see [install-and-recovery.md](install-and-recovery.md)). Review it in the claude.ai Project before layout.
- [ ] 2. **Board layout and checks**: run ERC and DRC, simulate the power circuits, 3D fit check in the shell, community review. See `docs/hardware/board-fab-process.md`.
- [ ] 3. **Shell** (Claude Code, Sonnet): turn the concept model into a printable shell with real mounting points; test-print at home.
- [ ] 4. **Order**: upload the files to JLCPCB or PCBWay with assembly; buy the module, screen and cells separately.
- [ ] 5. **Build and test**: first power-up on a current-limited supply through the debug port, then board v2 with fixes, family testing, and the finished resin shell.

### Habits for every session

- One task per session; `/clear` before the next one, `/compact` if a session runs long
- End each session by updating CLAUDE.md, `docs/decisions.md` and the design doc if anything changed, then commit
- Paste only the useful part of an error log, never the whole thing
- No Claude attribution ever appears in commits; if one slips through, amend the commit before pushing
- Big decisions get a quick sanity check in the claude.ai Project before Claude Code builds them

More detail: [claude-workflow.md](claude-workflow.md).

## Open decisions

- **AI build profiles:** settled in session 14 as quick, standard and deep, with quick the default since session 14b (confirmed by session 16's measured costs: Quick about $4 and 10 minutes, Standard about $11 and 24, Deep about $20 and 35) (see [decisions.md](decisions.md)); session 15 gave every made game its own painted pictures or sculpted models, drawn by code the AI writes (no Blender and no paid picture service).

Settled decisions are logged in [decisions.md](decisions.md).

## Checklist

- [x] Step 1: one-time setup
- [x] Step 2: Phase 0 sessions 1 to 9 (with 2b, 4b, 7b and 9b) on the PC
- [ ] Step 3: dev board, then the Phase 1 gate
- [ ] Step 4: custom board, shell and family testing
