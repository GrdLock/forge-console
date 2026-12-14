# Session 13c plan: reference game 5, a mystery-horror game of night survival

Written 2026-12-14. Session 13c of [game-quality-plan.md](../game-quality-plan.md): the 13c row, the level-depth rules for the horror game, the 3D look baseline and the art style rule. It is planned on Opus. The supervising session reviews this plan before any code is written, and again at the look checkpoint (step 6 of the build order). **Building starts only after session 13d's platform work has landed** (its steps 2 to 8), so the two sessions never edit the same adapter files at once.

## Context

- **What exists.** Four reference games run on the Forge game library (`game-lib/`). Lumi is a 2D platformer, Whizzwood a 3D racer, Tansy a top-down adventure and Sparkwing a vertical shooter (library 1.3). Each one added a family to the library with its own bot, pilot, depth report, challenge bands and full set of screens. The 3D scene boundary (`level3d`, `frame3d`, checked by `scene/check3d.ts`) is built around roads, and the 3D renderer (`adapters/babylon/src/scene3d/`) has the look baseline: procedural surfaces, sun and hemispheric light, pooled lamp lights, bloom, ACES, and the Low, Medium and High tiers with a governor.
- **What 13d brings, and what this session depends on** ([session-13d.md](session-13d.md)):
  - **B1, a package's own glTF models** (`.glb` assets, the GLB check, loading from bundle bytes). This is essential: every threat and most props are the game's own models.
  - **B2, the new surfaces** (`concrete plaster tiles rust cobble gravel bark mud leather glass`), plus **`wear`, `saturation` and the `gloom` and `night` moods**. Essential.
  - **A4, text roles and the built-in font names** (`serif`, `typewriter`, `display`, `mono`). This session carries roles and fonts into the 3D overlay. It uses only what that set holds without any download: where a name has no font file, it resolves to 13d's fallback (DejaVu Serif and Sans Mono, which the OS image already builds, and the system's serif and monospace on a PC). Nothing in this game needs a particular font file to look right.
  - **A1, image shapes in looks and `images.json`**, for paper, cards and the lodge's dials in the 3D overlay.
  - **A3 and B1's shell rule**: a kid-made bundle can't carry `image` or `model` assets.
  - **Decision 9's proof tools**: the golden scene hashes and `games:shots --baseline/--compare`. They prove the other four games don't change.
  - **The painting kit pattern** (Sparkwing's `tools/paint/`): Canvas 2D painters in headless Chromium writing committed PNGs. This session writes its own painters for model textures; it does not move Sparkwing's.
  - **C1 and C2, the style section and the `horror`/`dark` style hint**. The guide's horror entry is written here.

  If 13d changes any of these while it builds, this plan follows what landed, and the report says where.
- **Dead Hours, studied** (`D:\Games\NewHorrorGame`, read-only, about 5,400 lines in Babylon.js). Its shape is the model for this family. The game is mostly data:
  - `content.js` holds six nights. Each has a task list with hints, an AI table (where each threat starts, its wake rule such as `{ flag, hour }` or `start`, its zones and its aggression), a lockdown timeline (`[seconds, who, door L/R/V, hold]`) and scripted events (`on: start | flag | hour | zone`).
  - `director.js` runs the clock. It ticks off tasks and fires events, writes a checkpoint after each task, and runs the lockdown: each visitor goes through approach, wait at the door, bang or breach. It also runs the finale's escape.
  - `power.js` drains power at a base rate, plus more per shut door, the sealed vent and the cameras. Power can black out.
  - `animatronic.js` has one brain with five personalities set by flags. They are statue (frozen while lit), blind hunter by sound, drawn to light, vent crawler, and a slow presence that is pinged to the player and overrides heavy doors. The states are patrol, investigate, search, chase, door-bang, travel, vent and siege. Senses are sight cones scaled by light, sneaking and stillness, and hearing by noise radius. Hiding beats a chase unless the threat saw you get in.
  - `grid.js` uses 2 m cells for collision, line of sight and A* with door rules.
  - `puzzles.js` and `consts.js` give every puzzle its answer in one table. The posters, panels, hints and test bot all read from it.
  - **It looks good on cheap means.** Every texture is painted on a canvas (terrazzo, tile, carpet, stains, cracks, grain). Darkness, EXP2 fog and the flashlight do the work: a spotlight with a painted cookie and a bounce light. A pool of 2 to 4 point lights hops to the nearest live fixtures, while lamps further away are glowing geometry. Static geometry is merged into chunks per material, only the current floor is drawn, and there are no shadow maps below High. Bloom, film grain and a little chromatic aberration finish it, with ACES at contrast 1.2. Flickers and blackouts are cheap and very effective. `dead-hours-lighting-pass.png` shows it.
  - **What not to carry over.** It is 20 to 30 minutes a night, which is too long here. It uses `Math.random` and wall-clock timers, where Forge must be deterministic. Its puzzles are DOM panels. Its touch layout assumes a big tablet.
- **Five Nights at Freddy's, studied for ideas only:** a fixed post, two doors and a vent, cameras that cost power, threats with their own rules, the hour clock, and a bonus "choose the threats' levels" night. Nothing is copied: no pizzeria, no animatronic mascots, no phone calls, no names, characters, layouts or look. The genre's common ideas are used, in our own form.
- **The device has no thumbsticks.** It has a D-pad, ABXY, L and R, Start and Select, and a touchscreen. First-person movement has to work on the D-pad (decision 3).

## Decisions for this session

1. **3D, first person.** Night-survival horror lives on darkness, a torch beam, depth, and something standing in a doorway at the end of a corridor. That needs real light and space. The owner's rule is that it looks real and grim, and 13d gives 3D its own models, grim surfaces and moods. Dead Hours proves it runs on cheap means in Babylon. 2D (top-down) would lose the fear of not seeing behind you, and it would be a fifth top-down game. The cost is new 3D work: an interior builder, a torch, positional sound and a CCTV view. The frame-time gate is the 3D one, p95 at most 33.3 ms at 4x CPU throttle on Medium.
2. **A fifth library family, `horror`** (`game-lib/src/horror/`), as data plus one line of code:

   ```ts
   defineHorror({ player: "keeper", intro: "intro", ending: "ending" })
   ```

   Nights, the building, threats and their wake rules, the director's timelines, power, lights, doors, cameras, puzzles with solution tables, items, story, notes and recordings are all data checked by schemas, with a guide entry. `FAMILIES` gains `horror`. The **library version** goes up one minor from whatever 13d leaves: **1.5** if 13d moves to 1.4 for images and models (likely, since older libraries can't load them), otherwise **1.4**. The other four games keep their versions and their manifests stay unchanged.
3. **Controls on the D-pad: smooth tank movement.** Up and Down walk, Left and Right turn smoothly, L held is sneak and R held is run. The camera glides, and a small look-assist eases the view toward the nearest interactable or a threat in view. A drag on the right of the touchscreen also turns and looks up and down. The alternative, a step-by-step grid crawler, is in owner question 2.
4. **A night has two halves, as in Dead Hours.**
   - **Rounds:** midnight to 5 AM, about 5 minutes. You explore the building and do the night's work order. Threats wake by their rules, and you sneak, hide, use the torch carefully, solve puzzles, and find notes and recordings.
   - **The Last Hour:** 5 to 6 AM, about 2 to 3 minutes. You hold the **Porter's Lodge**: two shutters, a hatch, door lamps, the cameras and a failing generator.

   A night is 7 to 9 minutes when played well, and the whole game is 45 to 55 minutes (more with retries).
5. **Scares are content, declared and gated.**
   - The manifest's `content` gains two **optional** fields, so no other manifest changes: `jumpScares` (0 to 3), and `gentle`, the content levels of the game's gentler setting.
   - **Gentle** means no jump scares. A catch fades to black, the night returns to the last checkpoint, and the screen names what found you and its rule. Sting sounds are off, there is less camera shake, and threats are a little slower with longer warnings. Everything else, the look included, stays.
   - **Kid mode always plays a game that has `gentle` in its gentle setting.** The shell forces it, and the page enforces it at the scene boundary (decision 6). Until session 18's per-child settings, this is a **built-in adult game that kid mode sees only once an adult approves it**.
6. **The line that must hold is still the scene boundary.**
   - Text is only by key, and models, sounds and images only from the manifest or the library.
   - New for 3D: positional sounds, the torch, lights by fixture id, doors, the CCTV view and post effects, all bounded and checked.
   - Scares are checkable. Sting sounds are a named class, and a frame may carry a `scare` level. With `gentle` set by the shell (never by the game), the page drops sting sounds, caps shake, flash and sudden volume, and turns a `scare` frame into a fade. A game can't turn this off.
   - What the page can't see, such as a threat model simply standing near the camera, is the gentle setting's job inside the library, and later the vision and art checks (sessions 14 to 16, and 18). This plan doesn't claim more.
7. **The game is original.** Working title: ***The Keeper of Wexley Hall***. A web search on 2026-12-14 found no game called *Wexley Hall*. It is set in a closing museum of curiosities, with five exhibits that move at night, each with its own rule. The mystery is why. There are no animatronics, no pizzeria and no phone calls.
8. **It looks real and grim, and nothing depends on a download** (the supervisor's rule, 2026-12-14: no fonts, model packs, textures or music fetched by the owner). Every model, texture, image, sound and letter comes from what is in the repo, what the OS image already builds, or what this session makes itself: procedural surfaces, glTF models built by a script, images painted by a script, script-made audio, and 13d's font set with its fallbacks. 13d's mention of Poly Haven props and owner downloads for 13c is withdrawn.
   - The threats and props are the game's own glTF models, built by a script: a mesh kit in TypeScript writing GLB files. Their textures are painted by Canvas painters in headless Chromium, the same way as Sparkwing's art. Everything is committed and deterministic.
   - Rooms come from the library's interior builder with 13d's surfaces, plus a few new ones, under the `gloom` mood.
   - **The look checkpoint comes before any game logic.** Contact sheets of every room, threat, the lodge, the CCTV view and the title go to `.forge/sheets/`, and the session stops for the supervisor.
9. **Every night can be won without help, proved by a fair pilot.** The pilot plays from **cues a player could have** (what is in view and lit, what is heard and from where, what the cameras show while up, the door lamps), not from the threats' inner state. Every night is cleared with the assist and without it. The whole game is played from a fresh save, and both endings are reached.
10. **Sound and music are made by script** (`scripts/make-sounds.ts`), CC0, our own. There are no voices: recordings and notes are subtitled text with a gramophone-crackle texture under them.

---

## The library gains a horror family (`game-lib/src/horror/`)

```
game-lib/src/horror/
  data.ts        schemas: horror.building, .night, .threats, .puzzles, .items, .story, .tuning, .catalogue
  building.ts    rows + legend per floor → cells, zones, doors, stairs, hide spots, vents, fixtures, cameras, props
  grid.ts        collision (a circle against cells), line of sight, A* with door rules, zones, random cells in zones
  player.ts      tank movement, sneak, run, stamina, noise, torch and battery, hiding, sitting at the post, look-assist
  senses.ts      sight (range by light, sneaking and stillness, field of view, line of sight), lit-by-torch,
                 hearing (noise events with a radius), and the player's cues (what a player could know)
  brain.ts       one brain, traits from data; states patrol, investigate, search, chase, door, travel, vent, siege, script
  director.ts    the clock, tasks, flags, wake rules, scripted events, checkpoints, the Last Hour, the finale
  power.ts       the generator: drain per consumer, the outage, refuelling, circuits
  lights.ts      fixtures by circuit, breakers, blackouts, flickers, which fixtures are lit
  doors.ts       door kinds: plain, staff (needs a key), heavy (an override takes time), shutter (the lodge's, uses power)
  cameras.ts     the CCTV points, static when a threat is near or a camera is out, the camera list by night
  puzzles.ts     puzzle kinds over a solution table (below), solved through in-world panels
  items.ts       the inventory, keys, lures, batteries
  story.ts       notes, recordings, catalogue cards, night cards, endings
  scares.ts      scripted scares and stings, their spacing, and what the gentle setting does with each
  runtime.ts     defineHorror, the screens, the HUD, the save, the bot interface
  save.ts        the save (below), damaged → fresh
  pilot.ts       the fair pilot (below)
  night-check.ts the build-time check (below)
  depth.ts       the depth report, its bands and the curve
  fixture.ts     a tiny two-night game in a four-room building with one threat of each trait, for the tests
```

`api.ts` gains `defineHorror`, `host/runtimes.ts` gains `horror`, and `package/data-schemas.ts` the new schema names. Everything runs at 60 Hz with the library's seeded random. There is no clock and no `Math.random`, so a night replays exactly for a seed.

### The building (`horror.building`, `data/building.json`)

- **Floors.** Up to 3, each at most 64 × 48 cells of 2 m. A floor is `rows` of characters with a `legend`, as in the other families.

  | char | cell | char | cell |
  | --- | --- | --- | --- |
  | `#` | wall | `.` | floor |
  | `d` | door (plain) | `k` | staff door (key) |
  | `H` | heavy door (override) | `S` | lodge shutter |
  | `v` | vent or hatch (threats with `vents` only) | `h` | hide spot (a wardrobe, a case, a curtain) |
  | `=` | stairs (a link to another floor) | `~` | shallow water (loud to walk in) |
  | `w` | window (blocks, lets light through) | `c` | display case (blocks, can be seen through) |
  | ` ` | outside the building | | |

- **Zones** are named rectangles. Each has surfaces for floor, walls and ceiling (13d's kinds plus this session's, below), tints, `wear`, a ceiling height (2.6 to 8 m), its ambience loop, and whether it is `safe` (the lodge and the stairs).
- **Fixtures** are lamps by position, with a kind (`bulb tube sconce chandelier exit-sign case-light work-lamp`), a colour, a range, a `circuit`, and an optional `flicker`.
- **Cameras** are CCTV points with a yaw, pitch, field of view and an id. **Props** are model instances placed by cell, with a facing and a scale. **Points** are named spots: the spawn, the threats' homes, siege waypoints.
- **Interactables** are by id and position, with a `kind` (`pickup note recording card panel switch lever terminal hide door-control`) and conditions in a small language: `night >= 2`, `flag`, `has`, `count`, `not`. This is the adventure family's condition and effect language, reused.

### A night (`horror.night`, `data/nights/<n>.json`)

| Field | What |
| --- | --- |
| `title`, `subtitle`, `challenge` (1 to 5), `signature` | The signature is one of the library's named ideas (list under the depth report) |
| `new` | What this night adds: `{ threat?, rule?, room?, tool? }`. The check needs at least one, and the depth report proves it is used |
| `hourSeconds` | Real seconds per hour of the rounds (50 to 80). The clock stops at 5 AM until the Last Hour starts |
| `tasks` | `[{ id, text, hint }]` (text keys). The hint is shown after 60 s without progress, or at once in helper mode |
| `threats` | Per threat: `{ at, wake: "start" \| { flag?, hour? }, zones, aggro }`, Dead Hours' wake rules |
| `events` | `[{ on: { start \| flag \| hour \| zone }, do: [effects] }]`. Effects come from a fixed list: `blackout s`, `flicker s`, `sound name at`, `noise at r`, `sub key`, `door id open/shut`, `light circuit on/off`, `wake threat`, `aggro +n`, `scare id`, `setpiece id`. There is no code in data |
| `setpieces` | `[{ id, kind, from, until }]`. The kinds are `blackout chase flood lockdown escape siege`, each proved by the check and measured by the report |
| `lastHour` | `{ seconds, plan: [{ t, who, door: "L" \| "R" \| "hatch", hold? }], cameras: [ids] }`, or `null` for the finale |
| `checkpoints` | After every task (automatic), plus named ones |
| `rest` | Zones or stretches where nothing wakes (at least challenge + 1 calm stretches, measured) |
| `start` | `{ items, flags, power, battery }`, so a night can be tested alone. The `game` run checks that each night's start is no more than what the night before left |

### Threats (`horror.threats`)

One brain, with traits from data:

- **Speeds:** patrol and chase, in m/s.
- **Senses:**
  - `hear` (a factor on noise radius);
  - `seeLit` and `seeDark` (ranges);
  - `fov`;
  - `omni` (sees all round).
- **Traits:**
  - `statue`: frozen while lit by the torch or watched on a camera;
  - `drawnToLight`: sees only a lit torch, and dives at it;
  - `lureable`: goes to a lure's noise;
  - `vents`: travels by `v` cells;
  - `ping`: knows roughly where you are every n seconds unless you are hidden;
  - `override`: opens heavy doors after a few seconds;
  - `noDoors`: can't open doors;
  - `lose`: seconds before it gives up a chase.
- **Presentation:** its model, the clips for each state, its loop sound and alert sound, and its catalogue card (the rule as a hint).

Brain rules ported from Dead Hours:

- A threat that sees you get into a hide spot finds you.
- A chase ends after `lose` seconds out of sight, followed by a search round the last place it knew.
- A door with a threat in its cell can't shut.
- The lodge is never entered during the rounds unless the night says so (helper mode: never).

Aggression grows with the hour and with `aggro`, as small factors on speed and senses, clamped and checked.

### The Last Hour (`director.ts`)

You sit at the lodge desk. Left and Right turn between the **left shutter**, the **desk** and the **right shutter**. Down looks at the **hatch** (the old dumbwaiter), and Up raises the **camera monitor**.

- Each visit in the plan walks a threat to its door and then **waits** for `wind` seconds (by night and setting). While it waits, its **door lamp** shows it and its sound gives it away.
- If the shutter is open when the wait ends, the threat comes in: a catch.
- If the shutter is shut for 3 s or more, the threat bangs twice (each bang costs power) and leaves.
- A shutter shut for no reason only costs power.

Power drains a little all the time, and more for each shut shutter, the sealed hatch and the raised monitor. At 0 the shutters open and the lights die. The Last Hour ends at 6 AM.

Leaving the lodge during the Last Hour for more than 6 s sends everything hunting, as in Dead Hours.

### Puzzles with solution tables (`horror.puzzles`, `puzzles.ts`)

Each puzzle names a kind and its answer, and lists its **clues**: interactables or props that show a part of the answer. The answer lives in one place only. Posters, notes, the panel, the hint and the pilot all read it.

| Kind | Answer | Panel |
| --- | --- | --- |
| `keypad` | Digits (3 to 6) | A keypad close-up; the D-pad moves, A presses |
| `sequence` | An order of named parts (valves, bells, levers) | Parts in the world, used in order; a wrong one resets |
| `switches` | On or off per switch, with lamps that show a logic rule live | A switch board close-up |
| `colours` | A colour per dial | Dials that turn |
| `sum` | Valves or weights adding to a target | A gauge |
| `diagram` | Up or down per breaker, matching a diagram on a wall | The breaker board |
| `match` | Pairs (plugs to sockets by shape) | A board |

- **Answers are seeded per new game** (question 7). The clue text uses keys with number arguments (`"clue.clock": "The hands stopped at {0}:{1}."`), and props showing colours are tinted from the table, so the clues always agree with the answer.
- **Every puzzle is untimed** and pauses the threats, as in Dead Hours.
- **A puzzle panel is a 3D close-up.** The camera moves to the prop, a cursor ring marks the part, and digits are overlay text with number arguments. There is no DOM.

### Scares (`scares.ts`)

- **Kinds:**
  - `sting`: a sound alone;
  - `glimpse`: a threat crossing a far doorway, or a figure that is gone when lit;
  - `flicker`;
  - `bang`: a door or the hatch;
  - `catch`: the jump scare when a threat reaches you.
- **Spacing:** at most 4 scripted scares a night, and never two within 45 s. After a catch or a set piece there is at least 20 s of calm.
- **The full setting:** a `catch` is a 1.2 s jump scare. The threat's own clip plays close to the camera, with the `scare` frame level 3, a sting and shake.
- **The gentle setting:**
  - `sting` and `catch` lose their sound and their flash and shake;
  - a `catch` becomes a 0.6 s fade with the threat's silhouette far off, then the "found you" card;
  - glimpses and flickers stay, since they are atmosphere, not shocks.

  The library does this, and the page enforces the parts it can check (decision 6).

### Screens, HUD and save

**Every screen is built, with a way back from each** (B in menus, as in the other games).

| Screen | What |
| --- | --- |
| **Brightness** | Shown on the first start and in Settings: "Turn up until the left mark is just visible." It sets exposure within a bounded range |
| **Title** | The hall's front at night in fog, rain on the lamps, a slow push in. Continue / New game / Nights / Settings / Extras / Leave |
| **Story** | The opening, three panels: the auction house's letter (typed), arriving in the rain, the porter's handover note (`serif` italic in ink colour on painted paper). One panel after each night (the logbook), three at the end |
| **Night card** | "Night 2 — The Sounding Room — 12:00 AM", with the night's new thing named in one line |
| **Settings** | Scares (Full or Gentle; locked to Gentle in kid mode), helper mode (off until chosen; never called "easier"), brightness, sound, music, subtitle size, camera shake, look-assist |
| **Pause** | Resume, the journal (tasks, notes, recordings, catalogue cards, the map of the floors you have seen), settings, restart from the checkpoint, quit to title |
| **Found you** | After a catch (or the gentle fade): the threat's name, its rule from its catalogue card, then Retry from the checkpoint or Quit |
| **Dawn** | 6 AM, the night's results: time, tasks, catches, notes, recordings and cards found, a short line from the logbook. Then Next night |
| **Nights** | Night select for cleared nights, with each night's best |
| **Extras** | The **Catalogue** (each exhibit you have met as a slow turntable in its case light, with its card), recordings to replay, endings seen, the bonus night once open, and credits |
| **Endings** | Two (below), each with its own last panels, then the credits |
| **Credits** | Names and licences (fonts, tools) |

**HUD** (small, out of the way, with text roles `hud` and `small`):

- the time and night, top left;
- the task, under it;
- torch battery and power as two thin bars, top right;
- the interact prompt at the bottom ("A — Read the work order"), with every hint naming the key or button in use (`{btn:…}`);
- subtitles above it.

At the lodge, the door lamps and the hatch lamp are diegetic (in the 3D room) and also echoed as HUD icons.

**The save** (package rule 4 KB; aimed under 2 KB):

- the night reached, the checkpoint (task flags as bits, items as counts, power, battery, clock, phase);
- recordings, notes and cards found as bitsets;
- the puzzle seed;
- endings seen, and nights cleared with their best times and fewest catches;
- the bonus night's best per preset;
- the settings.

A damaged save, one over the limit or one with a wrong version is a fresh start.

---

## The scene boundary (the line that must hold)

The 3D protocol (`scene/protocol3d.ts`, `check3d.ts`) gains an interior level and frame fields. The racing scenes are unchanged, and a racing game's frames are byte-identical (the golden scene hashes).

| Change | Rule in the check |
| --- | --- |
| `LevelScene3D.interior` | At most 3 floors of 64 × 48 cells. Cell codes are from the fixed list. Zones name known surface kinds, with finite tints and heights. At most 64 doors, 400 fixtures, 16 cameras and 2,000 props, each prop a known model. Everything is inside the floor's bounds. A level with an `interior` has no roads |
| `FrameScene3D.lights` | Fixture indices for off and flickering, at most 400. A global dim from 0 to 1 |
| `FrameScene3D.doors` | Open from 0 to 1 per door index |
| `FrameScene3D.torch` | `{ on, x, y, z, dx, dy, dz, power: 0–1, narrow: 0–1 }`. Inside the level, the direction a unit vector |
| `FrameScene3D.view` | `"eye" \| "cctv"`. `cctv` names a camera index and a `static` from 0 to 1 |
| `FrameScene3D.post` | `grain`, `vignette`, `chroma` and `blur`, each within a bound. The page clamps the rest |
| `FrameScene3D.sounds3d` | At most 16 a frame: `{ name, x, y, z, vol }`. The names are package or library sounds |
| `FrameScene3D.ambience`, `tension` | A loop name, and 0 to 1 (drives the drone and heartbeat in the adapter's audio) |
| `FrameScene3D.scare` | 0 to 3 |
| `Object3D.state` | Gains `walk run reach crawl hang fly scare`. A model maps them to clips in `models.json` `animations` |
| `EFFECT3D_NAMES` | Gains `dust-motes steam drip ripple wax-drop` |
| Text roles in 3D | 13d's `SceneText.role` and fonts, drawn by the 3D overlay too |
| Images in the 3D overlay | 13d's image shape in looks, painted by the overlay (paper behind notes, the lodge's dials) |

**Kid-mode screening at the boundary:**

- Text is still only by key from the screened `text.json`, and roles are a fixed list.
- Models, sounds and images come only from the manifest (hash-checked) or the library. Nothing new crosses as bytes or URLs.
- **The page gets `gentle` from the shell, never from the game.** Under it the page:
  - drops any sound in the library's `sting` class (`sting-1 sting-2 sting-3 catch` and the package sounds the manifest marks `sting`);
  - caps `camera.shake` at 0.15 and `post.chroma` at 0.2;
  - limits a sound's volume rise within 100 ms;
  - turns a frame with `scare >= 2` into a 0.4 s fade.

  Each clamp is counted as a fault only when the game was not in gentle setting itself, so a well-made game shows no faults.
- A test plays the night-1 catch in gentle and asserts no sting reaches the audio and no `scare` frame reaches the renderer.

The 2D check is unchanged.

## Content levels and kid mode (rule 3)

- **Manifest:** `"content": { "scary": 3, "violence": 1, "jumpScares": 3, "gentle": { "scary": 2, "jumpScares": 0 } }`. `jumpScares` and `gentle` are optional, so the schema change leaves Lumi, Whizzwood, Tansy and Sparkwing's manifests as they are. The check refuses a `gentle` level above the full one.
- **The shell:**
  - `builtin-wexley` is an adult game, and kid mode sees it only once an adult approves it, then loses it again when un-approved (13b's shell test pattern);
  - a kid-mode play of any package that declares `gentle` carries `gentle: true` to the page whatever the request says;
  - a kid-mode play of a package with `jumpScares > 0` and **no** `gentle` setting is refused until session 18 ("This game has no gentle setting");
  - adult mode passes the game's own setting.
- **Tests:**
  1. The manifest schema: optional fields, and refusing a `gentle` above full.
  2. The shell: not found in kid mode until approved, playable once approved, hidden once un-approved.
  3. The shell: in kid mode the play reply always has `gentle: true`, and a request can't turn it off.
  4. The shell: kid mode refuses a jump-scare game with no gentle setting.
  5. The page clamps (above), on a fake audio and a fake renderer.
  6. The library's gentle catch makes no `scare` frame and no sting.
  7. `games:e2e` plays night 1 in kid mode (approved), up to and including a forced catch, and asserts the fade path.
  8. A kid-made bundle with `model` assets is refused (13d's rule, kept).
- **Session 18** reads `content` and `gentle` for per-child settings. This session only declares them.

---

## The game: *The Keeper of Wexley Hall* (working title)

**Premise.** Wexley Hall is a private museum of curiosities on a foggy northern coast, founded in 1889 by the collector **Cornelius Wexley**. After 130 years it is closing. In seven days its collection goes to auction, and the auction house hires a night keeper to watch it while it is packed. You are **Ada Rook**, the new keeper. The last one, **Tobias Marsh**, left in the middle of a shift and never came back for his wages. His logbook is in the lodge.

**The mystery.** The exhibits move at night. Each night's work order takes you into a new wing, and the catalogue cards, Marsh's logbook and five wax-cylinder recordings of Cornelius tell the rest. Cornelius built the hall's last exhibit himself, the **Warden**, a clockwork curator meant to "keep the collection together, always". It has kept doing so for a century, and every exhibit it keeps is one it won't let leave. Selling the collection is the one thing it was built to stop.

**Endings.**

- **Clocked out** (the normal ending): in the finale you wind the Warden down in the workshop and run for the front door before the hall's locks catch you. At dawn the vans arrive.
- **The last exhibit** (needs all five recordings): you play Cornelius's last recording to the Warden, in which he tells it the collection was never meant to be kept forever. It returns each exhibit to its case, opens the doors, and takes its own place in the empty hall. You walk out at dawn.

**Nobody is shown hurt.** Catches are scares, not violence. There is no blood or gore, and nothing dead is shown. Grim comes from the look and sound: dust, damp, wax, brass, glass eyes, dark rooms and the sound of something moving.

### The exhibits (the threats)

| Threat | Exhibit | Rule (its trait) | Wakes from | Counter |
| --- | --- | --- | --- | --- |
| **The Lamplighter** | A wax figure of a Victorian lamplighter, 2.1 m, with his hooked pole and a dead lantern | `statue`: moves only while unseen (not in your torch, not on a camera you're watching) | Night 1 | Keep it lit or watched while you move; back away facing it |
| **The Diver** | A brass diving suit from the maritime wing, lead boots, its helmet glass fogged | Blind, `hear` 1.5, `lureable`, heavy and slow, never stops for light | Night 2 | Sneak, avoid water and run, wind-up lures, shut doors |
| **The Moth** | A taxidermy moth with a 2.4 m wingspan, pinned on brass rods in a broken bell jar | `drawnToLight`: sees only a lit torch, from far off, and dives fast | Night 3 | Torch off in its wing (the red lens, a tool), use the case lights |
| **The Troupe** | Three marionettes from the puppet theatre, 1.2 m, jointed wood, chipped paint, cut strings | `vents`: travels by the hatches and the dumbwaiter, fast, hunts in turn | Night 4 | Hide spots (they lose you), seal the lodge hatch |
| **The Warden** | Cornelius's clockwork curator in a frock coat, a porcelain mask, gears behind a glass chest, its key turning | `ping` 22 s, `override`, slow and relentless | Night 5 | Hide when the clocks chime (its ping), keep moving, heavy doors buy seconds |

Each has a **catalogue card** in its wing. The card describes the exhibit as a museum would and teaches the rule without saying so ("Mr. Wexley asked that the figure always be kept in good light").

### The building

Three floors and about 30 rooms, opened wing by wing:

- **Ground floor:** the Entrance Hall with its grand stair, the **Porter's Lodge**, the West Gallery (portraits), the Wax Hall, and the Maritime Wing with its flooded lower gallery.
- **Upper floor:** Natural History (taxidermy hall, mezzanine, specimen drawers), the Puppet Theatre, the Archive, the Lantern Room (magic-lantern slides) and Cornelius's Study.
- **Below stairs:** the boiler room, the generator, the store cages, the coal chute and the **Workshop** where the Warden was built.

Each wing has its own surfaces, light colour and ambience, so no two look alike.

### The nights

Each night adds something new and keeps everything before it, so night 5 asks for all of it.

| # | Night | Ch. | New | Signature | Rounds: tasks and puzzles | Set piece | Last Hour | Rest |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **The Inventory** | 1 | Threat: the Lamplighter. Tools: torch, cameras. Room: Wax Hall | `watch` | Read the work order; take the torch; check the cameras; tag the Wax Hall figures; mend the fuses (`diagram`); open the supply locker (`keypad`, the stopped clock in the hall) | **Blackout** at 3 AM: the lights fail, you go to the fuse room by torch while the Lamplighter is somewhere in the dark | Left shutter only, 3 visits, door lamps. About 2 min | The lodge; the West Gallery before 2 AM |
| 2 | **The Sounding Room** | 2 | Threat: the Diver. Rule: noise (run, water, doors). Tool: wind-up lures. Room: Maritime Wing | `quiet` | Close the tide gates in the order on the harbour chart (`sequence`); the chart-room keypad (ship's bell counts) | **Flood**: the pump fails, the lower gallery fills to the knee, and you reach the pump through loud water with the Diver in it | Both shutters, 5 visits; the Diver can only be heard | The chart room; the lodge |
| 3 | **Specimens** | 3 | Threat: the Moth. Rule: light is dangerous. Tool: the red lens. Rooms: Natural History, upper floor | `dark` | Restore the specimen-case lights (`switches`); file the specimens by the catalogue's rule into numbered drawers (`match`); collect the key to the upper stair | **Chase**: the Moth breaks its jar on the mezzanine, and you run the gallery loop to the lift with the torch off | Both shutters and the skylight lamp: lodge lamps off while the Moth is above. 6 visits | The specimen store; the stair |
| 4 | **The Last Performance** | 4 | Threat: the Troupe. Rule: hiding. Room: Puppet Theatre and Archive. Tool: the lodge hatch | `hide` | The theatre's lighting board (`colours`, from the costumes on the stage); the archive safe (`keypad` in three pieces: a slide in the Lantern Room, the theatre bill, the logbook) | **Lockdown**: the archive shutters close behind you and the Troupe searches for 60 s while the lock times out; you hide, and move when they pass | Both shutters and the hatch, 8 visits | Cornelius's Study; the lodge |
| 5 | **Below Stairs** | 5 | Threat: the Warden. Rule: the generator (refuel, route power). Room: below stairs | `power` | Refuel and start the generator (`sequence` from the sticker); vent the boiler to 55 (`sum`); open store cage 7 (`keypad` from the crate tally); find the Workshop key | **Siege**: the Warden overrides the heavy door at the stair while you restart the generator, with the others awake above | Everything: both shutters, the hatch, and the Warden overriding one shutter (shut it twice); power is tight. 10 visits | The cage store; the lodge |
| 6 | **Closing Time** (finale) | 5 | Rule: every exhibit awake and every door open; no Last Hour. Tool: the Warden's key | `remix` | Take each exhibit's key part from its case (the Lamplighter's lantern, the Diver's valve, the Moth's pin, the Troupe's crossbar) using its rule; carry them to the Workshop; wind the Warden down (`match`) | **Escape**: from the Workshop to the front door through the whole hall with the Warden following. The true ending replaces this with the walk-out | — | The Workshop before the key is turned |
| — | **The Auction** (bonus) | 5 | Choose each exhibit's level from 0 to 5; presets with medals | `custom` | The Last Hour only, 4 minutes | — | — | — |

**Beats per night** (the signature in four uses: safe first, with danger, mixed with another idea, then the final test). Night 1 is the example:

- **Teach.** At midnight the Lamplighter stands behind glass in the Wax Hall. On a camera it moves only when you switch away.
- **Danger.** Tagging the figures with it loose in the hall.
- **Mix.** The blackout: watching it with a draining torch.
- **Test.** The Last Hour's left shutter, where it comes when unseen.

Each night's beats are tagged in its data and measured by the report.

**More than one way.** From night 2, most objectives have two routes, each with its reason: the back corridor or the service lift, the vents (too small for you but a lure carrier), or the mezzanine or the floor. Every hide spot, route and interactable is proved reachable by the night check.

### Look (real and grim, not cartoony)

- **Mood.** 13d's `gloom` for the hall, and `night` with rain and fog for the title.
  - Exposure is low, saturation 0.6 to 0.8, the vignette strong.
  - Fog is dark and close (13d keeps fog linear; this session adds an `exp2` fog for interiors only, behind an environment flag, so Whizzwood is untouched).
  - Grain and a touch of chromatic aberration on Medium and High.
- **New surface kinds** (added to `look.ts` and `texture-paint.ts` by the same pure painters; the existing kinds' hashes don't change):
  - `parquet` (herringbone, worn paths);
  - `wallpaper` (damask, peeling seams, damp stains);
  - `marble` (veined, chipped);
  - `carpet` (runner patterns, worn);
  - `panelling` (dark wood dado);
  - `ceiling` (plaster coffers with cracks).

  With 13d's `plaster`, `tiles`, `concrete`, `rust`, `glass`, `leather` and `brick`, every room has its own pair of walls and floor.
- **Lights.**
  - The torch is a spotlight with a painted cookie (a dirty lens ring), a bounce light, a battery dim and a flicker at 20%.
  - A pool of fixture lights (2 on Low, 3 on Medium, 4 on High) hops to the nearest lit fixtures with a fade. Other lamps are emissive geometry with bloom.
  - Case lights, exit signs and the lodge's lamps give colour points in the dark.
  - There is no sun and no sun shadow map indoors. On High the torch casts one soft shadow (512 px), from the threats and the props near it.
- **Models made by a script** (`games/wexley/tools/models/`, run by `pnpm wexley:models`):
  - **A mesh kit in TypeScript:**
    - lathe (turned profiles: lamps, vases, helmets, bell jars);
    - extrude with bevel (frames, cases, cabinets, panels);
    - loft along a curve (rails, the moth's wing veins);
    - bevelled boxes and capsules;
    - noise displacement for cloth and wax;
    - mirroring;
    - planar and box UVs;
    - vertex colours for dirt in corners.
  - **Rigs.** Threats are rigid parts in a node hierarchy, which suits wax, brass, wood and clockwork. Clips are node keyframes, so there is no skinning: `idle walk run reach scare` and per threat `crawl` (Troupe), `fly` (Moth), `hang` (Troupe at rest).
  - **Textures** are painted by Canvas painters in headless Chromium (as Sparkwing's): wax skin with pores, cracks and a melt sag; glass eyes; brass with verdigris and dents; canvas and rubber; moth scales and frayed edges; chipped paint on wood; velvet; paper labels. There are base colour and normal maps, at 512 px (1024 for faces).
  - **The writer** builds GLB files (a JSON chunk and a BIN chunk, embedded PNGs) inside 13d's limits: at most 30,000 triangles a model, 1024 px textures, 4 MB a file. They are committed, deterministic for a seed, with a `--check` mode that rebuilds and compares hashes.
  - **About 60 props:** cases, cabinets, plinths, portraits in frames, chairs, crates, ship models, specimen drawers, the stage, the lodge desk and monitor, the generator, the boiler, pipes, ladders and dust sheets.
  - **Budget:** the game's assets at most 16 MB in all, checked by a test (aim 8 to 12).
- **The title** is the hall's façade, built from the same kit, with rain and a lit window.

### Sound and music (script-made, no downloads)

`scripts/make-sounds.ts` gains, all CC0 and recorded in `LICENSES.md`:

- **Footsteps** on parquet, stone, carpet, metal, water and stairs.
- **Doors:** creak, shut, the shutter motor and slam, the hatch, a heavy door being overridden.
- **Lights:** the torch click, a lamp buzz, a breaker clunk, the generator start and run, power down.
- **Cameras:** the switch and static.
- **Threat loops:**
  - Lamplighter: a creak of wax and a faint gas hiss;
  - Diver: lead boots and the air pump's bubble;
  - Moth: wings;
  - Troupe: wooden clatter and strings;
  - Warden: ticking and a chime.
- **The clock** chimes the hour.
- **Stings** `sting-1 sting-2 sting-3 catch`, in the `sting` class.
- **Ambiences** per wing: room tone, rain on glass, drips, a ship's creak, a ticking hall, wind in the eaves.
- **Music, kept sparse.** A title piece (a music box slightly out of tune over a low drone), a dawn theme, two ending pieces and a credits piece. 16 kHz mono, each loop ending where it starts, at most 4 MB in all.

Tension is a drone and a heartbeat the adapter mixes from `tension`. Recordings are subtitled with a crackle bed. Sounds are positional (WebAudio panners in `adapters/babylon/src/scene3d/audio.ts`), so you can hear which side a threat is on.

---

## The Babylon adapter (`adapters/babylon/src/scene3d/`)

| File | Job |
| --- | --- |
| `interior.ts` (new) | Builds floors, walls, ceilings, skirting, door frames, stairs and windows from the cells. They are merged into 8 × 8-cell chunks per surface kind, with world-space UVs and frozen. Only the player's floor is drawn (the stairwell shows the next one). Fixtures are emissive geometry |
| `torch.ts` (new) | The spotlight with its cookie (painted once), the bounce light, battery dim and flicker; the High-tier shadow |
| `lighting.ts` | The fixture pool, fed by the frame's lit fixtures, nearest first with a fade (Dead Hours' pool, kept to 2, 3 or 4 by tier) |
| `cctv.ts` (new) | The camera view: the main camera moved to the CCTV point, and a post process with scan lines, noise, `static`, a timestamp and a slight fisheye. The adapter owns the shader |
| `post.ts` (new) | Grain, vignette, chroma and blur from `post`, through the default rendering pipeline, by tier |
| `audio.ts` | Positional sounds, the ambience loop crossfade, and the tension drone and heartbeat |
| `overlay.ts` | 13d's text roles and fonts, and image shapes in looks |
| `quality.ts` | The horror tiers (below) on the same governor |

**Tiers:**

| Tier | Settings |
| --- | --- |
| **Low** | 128 px textures, no bump, 2 pool lights, no post, no torch shadow, fog nearer |
| **Medium** (the device default) | 256 px with bump, 3 pool lights, grain and vignette, bloom on emissives at a quarter size, the torch cookie |
| **High** | 512 px, 4 pool lights, the torch shadow, chroma, steam and dust-mote particles |

The governor steps down when p95 is over 33.3 ms. Dead Hours' numbers suggest about 130 draw calls and 45,000 triangles in the busiest view, with one floor drawn.

## The night check (refused at build time, with the reason)

A night is refused, with the reason, if any of these fail:

- **Reach.** Every interactable, hide spot, stair link and point can be reached by the player's collision circle from the spawn, with the doors and keys of that night. Dead Hours' `validate.mjs`, ported.
- **Threat routes.** Every threat can path to every zone it patrols and to its Last Hour doors, by its own door rules.
- **The start.** No awake threat within 20 m of the spawn, nothing waking in the first 20 s, and 5 s of grace.
- **Puzzles.** Every puzzle's clues are present and visible on its night. The answer table is complete for any seed, and every part shown by a clue matches the answer.
- **Tasks.** Each task can be finished in order with what that night has. Items needed exist before they are needed.
- **The Last Hour.** Every visit's wait is at least 2 s longer than the reaction a player needs (turning to the door and shutting it, 1.4 s). Visits to the same door are at least 6 s apart. The power is enough: a door oracle that shuts only during waits finishes with at least 15% (25% in helper mode).
- **Scares.** At most 4 scripted, spaced 45 s or more, never during a puzzle or in the first 30 s.
- **Set pieces.** Each one is really there: `blackout` turns off at least 80% of the fixtures for at least 20 s; `flood` turns at least 20 cells to water on the path; `chase` starts a chase with a free route of at least 40 m to safety; `lockdown` shuts doors round the player for at least 45 s with at least 3 hide spots inside; `escape` gives a route of at least 120 m; `siege` has an override on the path.
- **New.** The night's `new` names something no earlier night used.
- **Names.** Every model, surface, sound, text key and threat exists.

## The bot, the pilot and the depth report

**The pilot** (`pilot.ts`) plays through the real simulation's buttons, as the other pilots do.

- **What it knows.** It reads only `cues()`:
  - threats in view, lit and in line of sight;
  - sounds heard, with direction and loudness;
  - what the monitor shows while it is up;
  - door and hatch lamps;
  - the map of rooms seen;
  - the solution table, as a player who read the clues knows it (it must have visited each clue first).
- **The planner.** It orders the tasks and finds items and keys, using A* over the grid with a danger cost near known and heard threats. It turns over its shoulder every few seconds, as a careful player does.
- **A rule per threat:**
  - Lamplighter: keep it in the beam or back away facing it;
  - Diver: sneak within its hearing, go round water, throw a lure the other way;
  - Moth: torch off or red lens in its wing, walk by the case lights;
  - Troupe: hide when they clatter close, wait until the sound fades;
  - Warden: hide at the chime, then take the far route.
- **The Last Hour.** It watches the lamps and the monitor, shuts a door while its lamp shows a visit, opens it after the bangs, seals the hatch at the scuttle, and keeps power above the oracle's line.
- **Assist and fairness.**
  - With `assist.invulnerable`, nothing catches it: this proves the night can be finished.
  - **Without the assist, it must clear every night in the full setting and in helper mode with at most the band's catches**, and the gentle setting must give the same result. This is the fairness proof.
- **Softlock.** It is measured on `progress` (tasks done, then Last Hour seconds), which must rise within 45 s.

**Checks** for every game (crash, safe start, softlock, step budget, missing text and models), plus:

- every night cleared with and without the assist;
- every route side taken;
- every note, card and recording collected on a collect-all run;
- the whole game played from a fresh save to **both** endings (`game` and `game:true`), with the save valid and under the limit;
- the bonus night's presets survived;
- step time under budget in the busiest moment (all five threats awake).

**The depth report** (`horror/depth.ts`, through `depth()`), per night:

| Measure | How |
| --- | --- |
| Time | Rounds and the Last Hour, from the pilot's run with the assist |
| New | The night's `new` thing used in play (the threat woke and moved, the rule mattered, the room was entered, the tool used) |
| Signature beats | Tagged `teach danger mix test`, each happening in order. `teach` with no threat able to reach you |
| Set piece | Present (by the check) and inside the rounds between 25% and 85% of the night |
| Threats | How many were active, their chase seconds, and how many times each sensed the pilot |
| Puzzles | Count and kinds |
| Routes | Objectives with two ways, and each side's reason found |
| Rest | Calm stretches (20 s or more with `tension` under 0.2), at least challenge + 1, alternating with tense ones |
| Scares | Scripted scares, their spacing, and catches (full setting) |
| The Last Hour | Visits, doors used, power left on the pilot's run, closest call (the shortest margin) |
| Fairness | Catches without the assist |
| Story | Notes, cards and recordings placed and found |

**Challenge bands** (first numbers, tuned to the pilot's pace once built; the final numbers go in the guide):

| Ch. | Night minutes | Tasks | Puzzles | Threats awake | Rooms used | Last Hour visits | Rest | Scripted scares | Catches at most (no assist) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6 to 9 | 5 | 2 | 1 | 6 | 3 to 5 | 2 | 1 to 2 | 2 |
| 2 | 6 to 9 | 4 | 2 | 2 | 7 | 4 to 7 | 3 | 2 to 3 | 2 |
| 3 | 7 to 10 | 4 | 2 | 3 | 8 | 5 to 8 | 4 | 2 to 3 | 3 |
| 4 | 7 to 10 | 4 | 3 | 4 | 9 | 7 to 10 | 4 | 2 to 4 | 3 |
| 5 | 7 to 11 | 4 | 3 | 5 | 10 | 8 to 12 | 5 | 3 to 4 | 4 |

**The curve** (game-wide, `curve()`, printed by `pnpm games:test`):

- Nights never drop in challenge.
- Each night adds a new threat, rule, room or tool (the bonus is exempt).
- The finale asks for at least four earlier signatures.
- The Last Hour's visits broadly rise.
- The whole game's pilot time is 40 to 60 minutes.

A shortfall is a `flat` finding: it blocks a built-in game and is a warning for an AI game.

**Signatures the library names:** `watch`, `quiet`, `dark`, `hide`, `power`, `remix`, `chase`, `lure`, `cameras`, `puzzle`, `custom`.

---

## Tests

**The library** (Vitest, on the fixture):

- **The grid:** collision, line of sight through cases and windows but not walls, A* with each door rule.
- **Senses:** range by light, sneak and stillness, field of view, omni, hearing radius.
- **Brains**, one test per trait:
  - statue frozen in the beam and on a watched camera;
  - blind hunter going to a noise and a lure;
  - drawn-to-light diving at the torch and ignoring the red lens;
  - vents;
  - ping;
  - override timing;
  - noDoors;
  - a seen hide found, an unseen hide safe;
  - lose and search.
- **The director:**
  - wake rules by flag and hour;
  - events by start, flag, hour and zone, each once;
  - checkpoints after tasks, and a restart restoring them;
  - Last Hour visits (shut in time: bang and leave; open: catch; power cost per bang);
  - leaving the lodge starting the hunt.
- **Power:** drain per consumer, the outage opening the shutters, refuelling.
- **Lights:** breakers, blackouts, flickers, circuits.
- **Puzzles:** each kind's panel against its table for several seeds; clue arguments matching answers.
- **Scares:** spacing; the gentle catch with no sting and no scare frame.
- **The save:** a finished game's save under 2 KB; damaged and old saves are a fresh start.
- **Determinism:** the same seed and inputs give byte-identical scenes over a whole night.

**The boundary and kid mode:** tests 1 to 8 under "Content levels and kid mode", plus:

- `check3d` for every new field (out of range, unknown names and over the caps are dropped and counted);
- racing frames unchanged (golden hashes);
- the CSP strings unchanged.

**The adapter:**

- every existing surface kind paints the same pixels (13d's hashes);
- each new kind paints, tiles and has a bump map;
- interior chunks merge by surface and line up at seams;
- the fixture pool picks the nearest and fades;
- the CCTV post process is applied only in the `cctv` view;
- positional sound pans by side (on a fake audio context).

**The models:** every GLB passes 13d's check; the `--check` rebuild matches the hashes; the assets are under 16 MB.

**The game:**

- every night cleared with and without the assist, in full, gentle and helper;
- every route side taken, every story item found;
- the whole game to both endings;
- every night in its band, beats and curve;
- the bonus presets survived.

## Scripts

- `pnpm wexley:models` builds the models and paints their textures (`--check` compares hashes).
- `games:build`, `games:test` and `games:e2e` include the game. `games:test` gets `--full` for the two whole-game runs.
- `pnpm games:walk wexley` plays the real dev page with real key presses through every screen:
  - brightness, title, story, settings (both scare settings), night 1 rounds and Last Hour, a catch and retry, dawn, nights, extras, the catalogue;
  - with `--throttle 6 --fps 5`, every night's start, printing the build times.

  It fails on any scene fault or a stopped host.
- `pnpm games:fps wexley` runs at 1x and 4x, per tier, at:
  - each night's busiest room;
  - the blackout and the flood;
  - the CCTV view;
  - the Last Hour with everything awake;
  - the escape.

  It also prints the interior build time and the model load time.
- `pnpm games:shots wexley [nights] [--at …] [--tier]` takes 1280 × 720 screenshots where the pilot has got to, including the CCTV view and a gentle catch.
- `scripts/sheets` (or a mode of `games:shots`) writes the contact sheets (below).

## The look checkpoint (before any game logic)

After the adapter work, the surfaces, the models and the building's rooms exist (with threats placed in poses), and before the director, brains and nights are written, the session writes to `.forge/sheets/`:

- `wexley13c-rooms-1.png` to `-3.png`: every room from two angles, by torch and by fixture light, at Medium.
- `wexley13c-threats.png`: each threat as a turntable in its case light, in its wing in the dark, lit by the torch at 3 m and close up (the catch framing), with every clip's key pose.
- `wexley13c-lodge.png`: the lodge's three views, the hatch, the monitor up, and door lamps on and off.
- `wexley13c-cctv.png`: each camera's view with and without static.
- `wexley13c-title.png`: the title, a story panel, a note on paper in the `typewriter` and `serif` italic roles (with and without 13d's font files, to prove the fallbacks read well), the night card, dawn and the found-you card.
- `wexley13c-tiers.png`: one room at Low, Medium and High.

The session looks at them itself. The bar is grim and real, not cartoony: wax that looks like wax, brass that looks used, rooms that look damp and old, readable in the dark without being flat. It fixes what's off, then **stops for the supervisor's review**.

## Gates (before the report)

- `pnpm check`.
- `pnpm games:build` and `pnpm games:test` (all five games; `--full` for Wexley's whole-game runs).
- `pnpm games:walk wexley`, normal and `--throttle 6 --fps 5`. The other games' walks still pass.
- `pnpm games:fps wexley`: p95 at most 33.3 ms at 4x CPU on Medium at every measured moment (60 fps the goal at 1x), with the build and load times printed. `games:fps whizzwood` no worse than before.
- `pnpm games:e2e`, including Wexley in kid mode, approved, gentle.
- `pnpm games:shots` for all five games. Lumi, Tansy, Sparkwing and Whizzwood are compared with `--compare` against baselines at the same build, and must be identical.
- Contact sheets written and looked at.
- **The other four games unchanged:** no manifest or data file of theirs is touched, and the golden scenes hold. Whizzwood and `game-lib/src/racing/` are session 12's; Sparkwing's data is 13d's.

## Docs

- `game-lib/GUIDE.md`: a horror section, covering:
  - the building's rows, legend, zones and fixtures;
  - nights, wake rules, events and set pieces;
  - threat traits and how to give each threat a rule a player can learn from a clue;
  - the Last Hour;
  - puzzles and solution tables;
  - scares, their spacing and the gentle setting;
  - what the night check and the bot hold you to, with the bands;
  - the new 3D scene fields;
  - the new surfaces;
  - a dark-style example that isn't this game (a lighthouse keeper's night, say) and a gentle spooky example.
- `.claude/CLAUDE.md`:
  - a 13c line in the decisions (the horror family, 3D first person, the interior scene, content `jumpScares` and `gentle`, kid mode forcing gentle);
  - the repo map (`games/wexley/`, `game-lib/src/horror/`, `tools/models/`);
  - Commands (`wexley:models`, the games scripts with `wexley`).
- `docs/decisions.md` (newest first), `docs/design.md` (the fifth reference game, content levels and gentle settings), and `docs/architecture.md` (the interior scene, positional audio, CCTV, the page's gentle clamps).
- The 13c box in `game-quality-plan.md` stays unticked.

## Build order (small commits, `pnpm check` green after each, pushed per milestone)

Starts only after 13d's steps 2 to 8 have landed (its platform). Sparkwing's game work in 13d (its steps 9 to 15) can go on alongside, since this session doesn't touch `games/sparkwing/` or the shooter library.

1. `docs: session 13c plan` (this file). **Stop for review.**
2. `feat(game-lib):` the content fields (`jumpScares`, `gentle`) and the shell's kid-mode rules (gentle forced, refusing a jump-scare game without gentle), with tests 1 to 4.
3. `feat(game-lib):` the interior scene and the new frame fields in `protocol3d.ts` and `check3d.ts`, with their tests. Golden hashes held.
4. `feat(adapter-babylon):` the interior builder, torch, fixture pool, CCTV, post, positional audio, the 3D overlay's roles, fonts and images, the new surfaces and interior fog, the horror tiers, and the page's gentle clamps (test 5). Whizzwood compared after each commit.
5. `feat(games):` the Wexley mesh kit, model builder, texture painters, every threat and prop, `building.json` (rooms dressed and lit, no logic), the sounds and the title scene.
6. **Look checkpoint:** sheets written, looked at, fixed, then **stop for the supervisor**.
7. `feat(game-lib):` the horror family: grid, senses, player, brain, director, power, lights, doors, cameras, puzzles, items, story, scares, runtime and the save, on the fixture with the library tests.
8. `feat(game-lib):` the night check, the pilot, the depth report and the curve.
9. `feat(games):` Wexley's screens and night 1, passing the bot and its band. Then nights 2 to 5, each in its own commit and each passing before it is pushed. Then the finale with both endings, the bonus night, and credits.
10. `feat(scripts):` walk, fps, shots and e2e for Wexley (tests 6 and 7).
11. `docs:` the guide, CLAUDE.md, decisions, design and architecture.
12. Every gate, the sheets looked at again (final sheets `wexley13c-final-*.png`), pushed, GitHub Actions green, then the report.

## Not this session

- **Per-child content settings** (session 18). This session only declares the levels and forces gentle in kid mode.
- **The AI making horror games** (session 14). The guide teaches the family, but the AI's tools don't build packages yet.
- **Generated art** (session 15), and **anything downloaded**: no model packs, photo textures, fonts or music.
- **Voices.**
- **Skinned characters** (rigid parts only).
- **Exponential fog outdoors.**
- **Real reflections.**
- **Restyling the other four games.**

If time runs short, the bonus night is cut first, then the catalogue turntables are replaced by stills. A night, a screen, an ending, the checkpoint or a kid-mode test is never cut.

## Risks

| Risk | What we do |
| --- | --- |
| Script-built models look like primitives, not grim exhibits | The checkpoint comes before game logic, with rounds of fixes against the sheets. Rigid wax, brass, wood and clockwork suit a mesh kit, and the dark hides edges. If they still fall short, the threats lean harder on the dark: tighter framing, case light from below, the torch's falloff, silhouettes over detail. There is no download to fall back on |
| First-person tank controls feel clumsy on a D-pad | Look-assist, smooth turning with acceleration, and a short playtest of night 1 in the simulator before nights 2 to 5. The grid-step alternative is held in question 2 |
| The frame time on the handheld (many lights, post) | One floor drawn, merged chunks, a small fixed light pool, no shadows below High, post by tier, and the governor. `games:fps` at 4x on every heavy moment |
| A fair pilot is hard to make strong enough | Its rules mirror the catalogue cards, so a pilot failure points at an unfair night, and the night is fixed, not the pilot given more knowledge. The assist run proves completion separately |
| Too scary for the family playtest | The gentle setting is the playtest default for a child (forced in kid mode), and the owner picks the setting for adults |
| 13d changes or slips | This session starts only after 13d's platform lands, and plans on what landed. The parts it needs are listed above |
| Session 12 or 13d edit the same files | 13c edits no racing, Whizzwood or Sparkwing files. Adapter edits start only after 13d's adapter work is pushed. It commits only its own files |

## Open issues (no download allowed)

- **Handwriting.** No handwriting lettering can be made without a font file, and a painted picture of handwriting would put words outside `text.json`. Instead: `serif` italic in ink colour on painted paper (question 9).
- **Stencilled and display lettering** (`display`, `typewriter`) look as intended only if 13d's font set holds those files. Without them they fall back to serif and mono. The title is then the hall's façade with its name in `serif` capitals with wide spacing, which still reads as period and grim.
- **Organic detail** (cloth folds, faces) is limited to what a script-built mesh and a painted texture can give. The threats are designed as rigid exhibits so this matters less (question 5).

## Questions for the owner (each with a recommended default)

1. **Name, setting and cast.** Recommended: *The Keeper of Wexley Hall*, set in a closing museum of curiosities. The cast is Ada Rook (you), Tobias Marsh (the last keeper, by his logbook), Cornelius Wexley (the founder, by his recordings) and the five exhibits: the Lamplighter, the Diver, the Moth, the Troupe and the Warden. The id is `wexley` (`builtin-wexley`). Renames are `text.json` changes.
2. **Movement.** Recommended: smooth tank controls on the D-pad (Up and Down walk, Left and Right turn, L sneak, R run), with look-assist and touch to look. The alternative is grid steps of 2 m with quarter turns, which is simpler to play and to test but stiffer in a chase.
3. **Content levels.** Recommended: full `{ scary: 3, violence: 1, jumpScares: 3 }`, gentle `{ scary: 2, jumpScares: 0 }`. It is an adult built-in game, and kid mode sees it only once approved and always plays it gentle.
4. **The gentle setting.** Recommended: no jump scares at all (a catch is a fade and a card), no stings, less shake, slightly slower threats. The alternative is "few", with one softened scare at catches only.
5. **How real the threats look.** Recommended: rigid-part exhibits (wax, brass, wood, clockwork) built by the script's mesh kit with painted textures, which suit a mesh kit and the dark. The alternative is softer, more organic shapes from the same kit (noise displacement and subdivision), at more triangles and build time. Both work without downloads.
6. **Length.** Recommended: six nights of 7 to 9 minutes (45 to 55 minutes in all), plus the bonus night, The Auction.
7. **Puzzle answers.** Recommended: new answers for each new game (seeded), with the clues always agreeing. The alternative is fixed answers, as in Dead Hours.
8. **Voices.** Recommended: none. Subtitles over a gramophone crackle for the recordings, and `typewriter` and `serif` italic text for notes. Text-to-speech varies by device and isn't in the image.
9. **Handwritten notes.** Recommended: `serif` italic in ink colour on painted, stained paper, since a handwriting font would be a download and a painted image of handwriting would carry words outside `text.json` (kid-mode screening). The alternative is plain `typewriter` for every note.
10. **Difficulty.** Recommended: helper mode, off until chosen (slower threats, longer waits, a safe lodge during the rounds, slower drain, hints at once), and the bonus night for players who want it hard. There is no separate hard mode.
11. **Music.** Recommended: script-made, sparse and mostly drones, with the music-box title. Nothing downloaded.
