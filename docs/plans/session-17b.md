# Session 17b: the launcher, redone to match the owner's mockups

Status: plan, waiting for the go-ahead. Nothing below is built yet.

The owner said session 17's launcher "looks nothing like" their designs and that there are "3D effects and a lot more changes". Session 17 was built without the designs. They are now in `docs/mockups/launcher/` (`Main`, `Create`, `Ask`, `Making`; `canvas.json` has their notes). This session treats them as the spec: layout, depth, colours and motion. Only three things differ on purpose: the logo (the repo's, not the placeholder flame), the fonts (the library's, no downloads) and the accent (#fb8328, with the mockup's dark blue-black surfaces).

What stays from session 17 and 18, restyled but not changed in behaviour: the plan screen's profile choice, dollar range, month limit and "build anyway" choices for adults; kid mode's title, style and "about N minutes" only; held kid builds; the build badge and ready toast; background builds; the Children screens (`shell/ui/children.ts`) and their hook in `main.ts`; all approvals, levels and mode rules, which stay in the shell and the guard (the UI only shows them).

## What the mockups say, read closely

All four are 1280 x 720 boards on `#0E1220`, text `#F4F6FB`, muted `#A9B1C7`/`#D5DAE8`, panels `#1B2136`, `#232A44`, `#1B1424`, rounded 14 to 26 px, with a "key" bevel (`inset` highlight and shadow) on every button.

**Home (Main).** Padding 28/48. Behind everything: a perspective grid floor (`rotateX(68deg)` on a 420 px high plane, 80 px grid lines at 16% white-blue) and a large blurred accent glow (900 x 360, 12% opacity, `blur(90px)`). Top bar: a round player badge (initial on the accent circle, name, "Adult mode"), the logo centred with an accent text-shadow glow, Wi-Fi, battery with percentage and clock on the right. Tabs as pills: My Games (selected: white pill, dark text), Retro, Android, Kid's approved. The carousel: a 330 px stage with `perspective: 1100px; perspective-origin: 30% 50%` and a row of 236 px square tiles, 20 px apart. The selected tile is `translateZ(90px)` with an accent ring (`0 0 0 4px bg, 0 0 0 8px accent`); the others are `translateZ(-24px × distance) rotateY(±24deg)`, left ones turned one way, right ones the other. Each tile has a floor reflection (`-webkit-box-reflect`). "Make a game" is always the first tile: dashed 3 px accent border, `#1B1424` fill, a round accent talk-icon key, "Make a game" and "Hold Talk and tell me". Game tiles: an illustrated cover (sky, sun or moon, two hills, ground, a round hero with eyes), a 2D/3D pill top left, the title on a dark strip at the bottom. Under the carousel: the selected title (30 px) and its meta line ("Racing · made by you · played yesterday"). Bottom: four round key buttons (album, retro, kid mode lock, settings) and the hints (A Play, Y Change it, accent talk key Hold to talk).

**Create.** Title "What kind of game?" and a four-step stepper (1 Type, 2 Style, 3 Your idea, 4 Questions; the current step is an accent pill). Two 420 x 190 3D cards, 2D and 3D, each with a small illustration, a big "2D"/"3D" and a pill ("Flat, side or top view", "A world you move through"); the picked one is `translateZ(50px) rotateY(±10deg)` with the accent ring, the other is pushed back and turned. Under them a label ("2D GAME TYPES") and a five-column grid of genre chips (92 px, dot, name; picked: white, lifted `translateZ(40px) rotateX(8deg)`); the last chip is always "Something else" with a dashed accent border. 2D chips: Platformer, Adventure, Racing, Shooter, Puzzle, Runner, Fighting, Pet & farm, Rhythm, Something else. 3D chips: Racing, Platformer, Explorer, Kart battle, Obstacle course, Something else. Footer: a tip, B Back, Next. The board's note: "the kid picks 2D or 3D, then a game type (or Something else for fully custom). The AI never decides these on its own."

**Ask.** Title "A few quick questions" with the pick as a subtitle ("2D · Platformer · Spooky-cute"). Left, 610 px: a chat look (the request as a bubble on the right, an assistant bubble with a short note, e.g. why a TV-show game gets original characters), then every question as a label with its options as chips on one screen; the picked chip is the accent colour and lifted 3 px. Right: THE PLAN card, tilted (`rotateY(-9deg) rotateX(3deg)`, deep shadow), with the title, the pitch (rewritten as answers change) and cast figures (illustrated, named). Footer: a line of kid-safety text, B Change something, "Make it!".

**Making.** Header "FORGE IS MAKING YOUR GAME" in accent caps, the title at 44 px, and "2D racing · cartoon style" on the right. Left, 520 px: the plan's pitch card, then the stage list: done stages have a green tick circle, the current one a pulsing accent circle on a dark row with "4 of 6" at the right, later ones a hollow ring and muted text. Right: "FRESH FROM THE ART STUDIO", a three-column grid of art tiles (122 px picture, caption); the newest is ringed, and a pulsing placeholder tile says "Drawing: turbo flames". Bottom: an accent progress bar, "About 50 seconds left", and hints: A "Play <a game> while you wait", B "Change my idea".

## Screens and files

New module split, so `main.ts` (2025 lines) does not grow:

- `shell/ui/home.ts`: the home (top bar, tabs, carousel, selected line, hints). `main.ts` keeps routing and the shared helpers and calls `homeScreen(deps)`.
- `shell/ui/carousel.ts`: the carousel's pure layout (`poses(selected, count)` returns each tile's transform and shadow class) and the key handling (left/right, L/R for tabs). Pure functions go to `ui-logic.ts` or `shell/src/carousel.ts` so they are unit-tested.
- `shell/ui/cover.ts`: draws a cover as inline SVG from a `CoverSpec` (below).
- `shell/ui/create.ts`: the Create screen (stepper, 2D/3D cards, genre chips) and the Ask screen (chips, the tilted plan card). The old `describeScreen`, `questionScreen` and `planScreen` in `main.ts` move here and are restyled; the profile and limit block from session 17 moves into the plan card unchanged in behaviour.
- `shell/ui/making.ts`: the Making screen (replaces `buildScreen`; the "Games being made" list keeps its screen).
- `shell/ui/theme.css` (inlined by the build into `index.html`'s style block, or kept as a marked block like session 18 did): tokens (colours, radii, the key bevel, fonts), the floor, the glow and every new screen's CSS. The old rules for screens that are not redone (settings, PIN, activity, accounts, drawings) stay; they pick up the new tokens so they match without a redesign. Session 18's marked block at the end of `index.html` stays and is restyled to the tokens.
- `shell/ui/children.ts`: only its markup classes change to the new tokens; its behaviour and hook in `main.ts` stay.
- Other screens (Settings, PIN, approvals, accounts, activity, drawings, children) get the new top bar, background and key buttons through the shared header, but not new layouts.

Brand and fonts: the top bar uses `assets/brand/forge-wordmark.svg` (the generated `WORDMARK_SVG`) with the accent glow, the mark is the player-badge fallback. Fonts are the library's: headings and the big numerals in `DejaVuSansCondensed-Bold` (with `ForgeStencil` for the small all-caps labels such as THE PLAN), body in `DejaVuSans`. They load with `@font-face` from `assets/library/fonts/`, served by the dev servers and copied by `device/scripts/build.ts` into the app (to check in the first commit: the file URLs work from the sandboxed launcher page in the simulator and the device build; if not, they are inlined as data URLs by `scripts/make-brand.ts`, which already generates `brand.generated.ts`). Nothing is downloaded.

## Home: tabs, tiles and what is shown

Tabs map to what exists, per mode:

| Tab | Adult mode | Kid mode |
| --- | --- | --- |
| My Games | all games the mode may see (built-in, made, packages) | exactly what `games.list` gives a kid today |
| Retro | the retro list (`retro.list`) | the approved retro games, as today |
| Android | shown only if an approved-apps list request exists (none does), so the tab is **not shown** until the Android session adds one | same |
| Kid's approved | adult only: the games and ROMs approved for kids (from `approvals.get`), with the toggle Y changes | not shown (a kid does not see an approvals shelf) |

Tabs that would be empty or do not exist are left out, not greyed out. The shelf's content is filtered by the shell exactly as now; the UI adds no new request and widens nothing in kid mode (a test proves the kid shelf equals today's list). Settings, Activity, AI accounts and Switch mode stay behind the round key buttons at the bottom and Start (the menu from session 17 stays as the full list).

The player badge: kid mode shows the active child's name (session 18's `children` data, already in the status the launcher gets) and its initial; adult mode shows "Adult" (the mockup's "Kai" is sample data, not a name we know). The line under it reads "Adult mode" or "Kid mode".

Tile order: Make a game first, then newest first, "NEW" ribbon kept for just-finished builds. A build still going gets a tile too ("Cloud Hopper, being made", with a progress ring and the stage), so it is visible on the carousel as well as in the top-bar badge.

## Covers

`CoverSpec` = `{ title, dim: "2D" | "3D", palette: { sky, sun, hill, ground, hero }, heroKind, picture? }`, produced by a pure function `coverFor(game)` in `ui-logic.ts`:

1. A picture of the game's own, if one exists: a built package may carry a `cover` or the first level's picture in its images. Session 15's art is in `images.json`; if a texture/background named `cover`, `title` or the first level backdrop exists in the bundle the shell already holds, the shell sends a small data URL for it as `GameSummary.cover` (new optional field; kid mode only for games the kid may see, same filter as the list; a kid-made game carries pictures only with the art check's stamp, which `kidMayCarry` already enforces, so nothing new reaches a kid). This is a later commit and optional: if a bundle has no such picture the generated cover is used, and nothing breaks.
2. Otherwise a generated cover as in the mockup (sky, sun/moon, two hills, ground, a round hero with eyes). The palette comes from the game's look when it has one (`style.json`/`looks` palette, the first four colours) and otherwise from a stable hash of the title (`coverHue`, extended to five colours by fixed lightness steps), with the hero colour from the cast's first member when the manifest has one. Time-of-day and a night or sea variant come from the family and style words (racing: road instead of hills; shooter: clouds and a plane silhouette; adventure: a path; horror: a moon and a house; custom: the default). All of it is inline SVG, drawn once when the tile is created.
3. The tag, "2D" or "3D", from the new `GameSummary.dimension` (manifest `dimension` for packages, "3d" for recipe games, `"retro"` for ROMs, which get a console-shaped cover with the system name).

Shell changes for this (all read-only, derived from data the shell already holds): `GameSummary` gains `dimension`, `family` and an optional `cover`; `RomSummary` already has the system. No new request; the three new fields are part of `games.list`. Tests: the fields are present for adult and kid lists, the kid list still has the same ids, and no cover data is sent for a game the kid may not see.

## The carousel technique, and its frame cost

Layout is done in CSS 3D with transforms only: the stage has `perspective` and each tile carries one `transform` (translateZ, rotateY) and a `box-shadow`/ring class. Selecting a tile changes only the transform and a class on its neighbours, with `transition: transform .35s cubic-bezier(.2,.8,.2,1)`: that is compositor work (no layout, no paint, no per-frame script). To make the strip follow the selection, the whole row is one element moved by one `translateX` (also a compositor transform), so a 30-game shelf costs the same as a 5-game one. Details:

- Every tile and the row get `will-change: transform` only while moving (added on key press, removed on `transitionend`), so the device does not keep 30 layers.
- The reflection: `-webkit-box-reflect` repaints the tile each frame it moves on some GPUs. To stay cheap it is replaced by one static, pre-rendered reflection per tile (a flipped copy of the same inline SVG, masked with a linear gradient, `opacity .16`) that sits under the tile in the same transformed element, so it moves with it for free. Only the selected tile and two neighbours on each side get a reflection; the rest are off screen or tiny.
- The floor and the glow are static elements: the floor is one transformed plane with a CSS grid gradient, the glow a blurred circle rasterised once (`filter: blur` on a static element is painted once, never animated). Neither moves.
- Only tiles within three of the selection are rendered with their SVG; the rest are `content-visibility: hidden` placeholders until they come near (a shelf of 100 games stays fast).
- D-pad left/right move the selection one tile; holding repeats at 120 ms; L and R switch tabs (R = next, L = previous); A plays or opens; Y is "Change it" (adult: refine the game, also for kids on their own games, as in session 17); X changes the hero as before; Start opens the menu; the talk button keeps its voice path. All of it goes through `nav.ts`, which already maps the host buttons and keys to focus moves and custom events; the carousel listens to `forge-left`/`forge-right`-style events from it rather than adding a second key handler.
- `prefers-reduced-motion` and a "low power" flag (battery low, or the heat notice) turn the transitions off and flatten the tilt, so the carousel jumps instead of animating.

Frame cost check (done in the verification, with numbers in the report): the Playwright run records `Performance` trace frames while holding Right across 30 tiles at 4x CPU throttle in software rendering, and reports the p95 frame time (target at most 16.7 ms on the PC at 1x, and no frame over 33 ms at 4x), plus a check that no layout or paint happens during the motion (`Layout` and `Paint` events counted in the trace stay at zero while the carousel moves).

## Create: the type pick reaches the AI service

Today `make.questions` and `make.design` take only the request text, and the design step chooses the family itself from the request. The owner says the AI must never decide the dimension or type on its own. So:

1. **Protocol (`shell/src/protocol.ts`):** both requests gain an optional `pick: { dimension: "2d" | "3d"; type: string }`. `type` is one of the chip ids below. The shell validates it against a fixed table (unknown values are refused with `invalid`), so a request cannot smuggle text in through it. `make.questions` still returns the questions; for the new flow the launcher calls it with the pick so the questions fit the type.
2. **Chip table (`shell/src/game-types.ts`, shared with the UI, pure, tested):** each chip maps to `{ dimension, family, hint }`:

   | Chip (2D) | Family | Notes |
   | --- | --- | --- |
   | Platformer | `platformer` | |
   | Adventure | `adventure` | |
   | Shooter | `shooter` | |
   | Racing | `custom` with hint "2D top-down racer" | the racing family is 3D only |
   | Puzzle | `custom` with hint "puzzle" | |
   | Runner | `custom` with hint "endless runner" (or a one-screen `platformer` with auto-scroll, the AI may use the platformer's auto-scroll chase; the hint says so) | |
   | Fighting | `custom` with hint "fighting game, gentle in kid mode" | kid screen still applies |
   | Pet & farm | `custom` with hint "pet care or farm, boards and timers" | |
   | Rhythm | `custom` with hint "rhythm game on the song clock" | the song clock is a library block |
   | Something else | `custom`, no hint | the AI reads the request |

   | Chip (3D) | Family | Notes |
   | --- | --- | --- |
   | Racing | `racing` | |
   | Platformer | `custom` (3D) with hint "3D platformer" | there is no 3D platformer family; the old recipe platformer is kept for old games, not for new ones |
   | Explorer | `custom` (3D) with hint "3D explorer" | |
   | Kart battle | `racing` with hint "kart battle: items and rivals matter more than lap time" | the racing family has items |
   | Obstacle course | `custom` (3D) with hint "obstacle course" | |
   | Something else | `custom` (3D), no hint | |

   Horror (the fifth family) has no chip in the mockup; it stays reachable through "Something else" (3D) or by describing it, and kid mode still refuses it where `familyAllowed` does today. If the owner wants a chip for it, it is one more table row.
3. **AI service:** `designGame` and `askQuestions` take `pick?: { dimension, family, hint? }`. In the design step the families offered to the model (`families` in `designGame`) are narrowed to the chosen one (still intersected with `familyAllowed` for the mode and audience, so kid mode cannot be talked into horror), the prompt gets a plain line ("The player chose a 3D game of type kart battle. Make exactly that: family racing, dimension 3d, ..."), and for `custom` the `custom.dimension` is forced to the pick and checked after the model answers (a design that disagrees is sent back once like the variety check, then refused). The same line goes into the questions prompt so the questions are about the type, not about picking one. The pick travels through `remote/client.ts`, `remote/server.ts` (validated with zod like `answers`) and `maker.ts`'s `design`/`questions` options. If the chosen family is not available on this device (`availableFamilies()`), the chip is greyed and the shell tells the launcher (a `make.types` read request is not added: the launcher gets the available families from the existing plan data, see below).
4. **Availability:** the Create screen must not offer what cannot be built. The shell already knows `availableFamilies()` through the maker; the launcher gets them in the `make.questions` reply... but the chips come before that call. So one tiny read-only addition: `make.types` (both modes) returning the chip ids that can be built in this mode (kid mode: no horror-only, no chip that maps to a family `familyAllowed` refuses for the child's levels). It is read-only and added to the request count test.
5. **Kid mode:** the same chips, filtered by `make.types`. The pick never widens what a kid can make: the family filter and the level screens are applied after the pick, in the AI service and again in the shell when the build starts. Tests prove a kid pick of a refused type is refused, and that a pick cannot change the mode.
6. **Style step (2 of 4):** the mockup's "Style" step picks the look. The AI's design step already names a style from the request; the new step offers six style chips (cartoon, pixel art, painterly, realistic, gritty, "surprise me") plus the kid's own drawing, passes the pick as `style` in the same `pick` object, and "surprise me" leaves it to the AI as today. The owner's rule "cartoon is not the default" holds: nothing is preselected.
7. **Your idea (3 of 4):** the existing describe screen (text, voice via talk, examples, Draw your hero), now step 3. **Questions (4 of 4):** the Ask screen.

The flow is therefore: Type, Style, Your idea, then Questions and the plan on one screen. Voice: pressing Talk on the home still goes straight to "Your idea" with no type picked, and the type then comes from the chips shown after the transcript (a one-line "What kind of game?" step is inserted), so a spoken request never skips the pick. Keeping behaviour: a voice request with the pick skipped can still be made by choosing "Something else".

## Ask: questions and the plan on one screen

All questions come as chips beside THE PLAN. Today `make.questions` returns up to three questions and `make.design` runs after the answers. The mockup updates the plan live as chips change ("pitch" rewritten from the answers), which the real flow cannot do without a design call per tap. Plan:

- Questions arrive first (as now); the screen shows them as chips and, at the right, a plan card that starts from a **local draft** (title from the request, pitch from the request and the picked type and style, cast empty) so the screen is never blank.
- When the player presses "Make it!" the shell runs `make.design` with the answers, the card fills in with the real title, pitch and cast from the design, and the screen holds on it with "Make it!" (adult: with the profile/cost/limit block) and "B Change something" (back to the chips). So the plan card shows the real design before anything is built, as session 17's plan screen did, and the build starts only on the second press. For speed, `make.design` is started in the background as soon as the player answers the last question (a new call replaces a pending one, the old one is dropped by the shell), so the card is usually ready when they look.
- `make.design`'s reply gains `cast: { name: string; role: string }[]` (from the design's cast; text already screened by the AI service) and `pitch` (the plan summary). The shell sends only names and roles, never ids or prompts. The cast figures are generated from the name (a round face in a palette from the name's hash), the same SVG function as covers.
- The title line "2D · Platformer · Spooky-cute" comes from the pick and the plan's style.
- Kid mode shows the same screen with the title, pitch, cast, style and "about N minutes" only. No money, no profile chips, no cap text. The adult block keeps session 17's behaviour: Quick, Standard, Deep, the range, the unmeasured note, the limit line, "Build it anyway (this once)", "Use Quick", "Change the limit". It sits under the cast on the plan card.
- The assistant bubble (the mockup's note about TV characters) is the model's own short note when it sends one (`questions` may carry a `note`; if not, the bubble is left out). No fake bubbles.

## Making

`shell/ui/making.ts` replaces `buildScreen`. It reads only what the build exposes:

- Title, type line (`family`/`dimension` from the build, new fields on `BuildView`), and the style.
- The pitch: stored on the build when it starts (`BuildView.pitch`, the plan summary, already screened).
- The stage list from the build's real events. The shell already turns events into one stage line; it additionally keeps a small ordered list `stages: { id, label, state, detail? }[]` in `BuildView`, built from the event kinds: Planning (questions, designing, plan-ready), Foundations, Levels (n of m), Drawing (painting/painted, with "4 of 6" from the counts), Checking, Final polish (looking, fixing), Ready. Done stages tick when a later event has been seen, the current one pulses, the rest are hollow. The labels are the mockup's friendly words, chosen per family ("Building the track" for racing, "Building the levels" otherwise).
- Art tiles ("fresh from the art studio"): `painted` events carry a name today. The shell adds `art: { name: string }[]` to the build view; the picture itself comes from the preview bundle when the AI service's preview (`onPreview`) includes images (`images.json` pictures), as small data URLs, one per painted name, capped at six, and only in the build's own mode (the preview is already stored per mode and kid-checked by the art check before it can be carried). Where the build has no picture for a name (the fake AI, the code-drawn stand-ins) the tile shows the generated illustration (the same `cover.ts` figure functions) with the name. The last tile is the pulsing "Drawing: <next name>" placeholder when a `painting` event is the latest. The mockup's own note says art appears "as it is drawn", so tiles are added as events arrive, newest ringed.
- Time left: from the estimate for the build's profile and family (`estimate.ts`'s midpoint, the same rough figure every screen uses) minus the elapsed time, shown as "About N minutes left" (rounded to the nearest minute, "About a minute left" at the end, never negative; when the build runs over, "Taking a little longer than usual"). The progress bar is the share of stages done, plus a smooth fill within the current stage from the level counts. The shape of all of this is `makingProgress(build, now)` in `ui-logic.ts`, tested. Kid mode shows the same, with no money.
- Hints: A "Play <a game> while you wait" (the first level when `preview.playable`, as now; otherwise the last game played, or the shelf: it goes back to the home, where the build's tile and badge are); B "Change my idea" (only when the build has not started its levels: it cancels the build, which is allowed, and returns to the chips with the answers kept; once levels are being made B only leaves the screen, as "Leave this screen" does today, because changing an idea mid-build would throw work away; the hint text says which). X: stop (adult and kid, with the confirm as today).
- It still runs in the background with the badge and toast. Kid builds held for a grown-up show the held text in the stage list's first row.

## Order of commits

Small, each passing `pnpm check`, conventional messages, no attribution, owner's git identity:

1. `docs: session 17b plan` (this file).
2. `feat(ui): theme tokens, library fonts, floor and glow, shared top bar` (CSS and the new header only; every old screen still works; font URLs proven in the dev page, the simulator and the device build).
3. `feat(shell): game summaries carry dimension, family and an optional cover` (protocol, library, tests, kid list unchanged).
4. `feat(ui): covers, carousel layout and tabs` (`ui-logic.ts` `coverFor`, `poses`, tab list per mode; unit tests first).
5. `feat(ui): the home carousel` (`home.ts`, `carousel.ts`, nav events; frame-cost check).
6. `feat(ai): the chosen type and dimension reach questions and design` (`game-types.ts`, `make.types`, protocol `pick`, AI service options, remote wire, tests incl. kid refusals).
7. `feat(ui): create steps` (stepper, 2D/3D cards, chips, style step).
8. `feat(ui): questions and the plan on one screen` (`make.design` reply gets `pitch` and `cast`; adult and kid views).
9. `feat(shell): builds keep their pitch, stages and painted names` (`BuildView` additions, `builds.ts`, tests).
10. `feat(ui): the making screen` (`making.ts`, `makingProgress`).
11. `feat(ui): restyle children and the other screens to the new tokens` (session 18's marked block, menu, settings, approvals...).
12. `docs: session 17b decisions, kid-mode note, plan ticked`.

## Tests

Tests come first for anything touching kid mode.

- `ui-logic.test.ts`: `coverFor` (deterministic, five colours, a picture wins over generated, retro cover), `poses` (selected, distance, edges, one tile, empty), tab lists per mode (kid: My Games and Retro at most; adult: plus Kid's approved; Android absent), `makingProgress` (ticks, "4 of 6", time left never negative, over-run text), the draft pitch, the wrapped/shortened title helper.
- `shell` tests: `games.list` fields for both modes; the kid list's ids are the same as before the change; `make.types` per mode and per child levels; `make.questions`/`make.design` with a `pick` (valid, unknown refused, kid refused family refused, mode unchanged); `design` reply carries `pitch` and `cast`; `BuildView` stages and art in order for the fake build; request-count test updated.
- `ai-service` tests: the pick narrows the offered families, `custom` dimension forced and checked, the prompt line is present, kid horror still refused, an unavailable family refused, the wire (client/server) validates the pick.
- Source checks (`tests/`): the launcher CSS and TS contain no `-webkit-box-reflect`, no `requestAnimationFrame` in the carousel files, no `setInterval` animation (the "transforms only" rule), and no web-font URL (no downloads).
- Existing tests keep passing; the session 18 children tests are untouched.

## Screenshots to compare with each mockup

1280 x 720, headless Chromium in software, driven only by D-pad keys (arrows, Enter, Escape, `q`/`e` for L/R, `m` for Start, `x`/`y`), in `pnpm launcher` with the canned AI, adult and kid, and once in the simulator frame (composited as in session 17):

| Mockup | Our screenshot(s) |
| --- | --- |
| `Main` | adult home (Make a game selected; a game selected; Retro tab; Kid's approved tab), kid home (child badge), a made game with its generated cover, a build tile |
| `Create` | step 1 with 2D and with 3D picked and a chip picked, "Something else", kid view |
| `Ask` | questions answered, the plan card in kid view and in adult view (with the profile block, over-limit state) |
| `Making` | early (planning), mid (drawing, art tiles, pulsing placeholder), ready, kid view, held kid build |

Each is saved to `.forge/shots-s17b/` as `<mockup>-<mode>-<state>.png` next to a render of the mockup itself (the `.dc.html` files need `support.js`, which is not in the repo, so the mockups are rendered by a small scratch page that fills the `{{ }}` values from each file's `Component` sample data and removes the Google font links; that page stays in the scratchpad, not the repo), and a side-by-side sheet per screen is attached to the report. The report also lists, per screen, anything that deliberately differs (logo, fonts, sample names).

## Open points for the owner (defaults chosen, change on request)

- No Android tab until an approved-apps request exists (the Android session adds it; the tab is one table row then).
- The "Adult" badge name is "Adult" because the device has no adult name; a name field in Settings is easy to add if wanted.
- Chips without a family (Puzzle, Runner, Fighting, Pet & farm, Rhythm, 2D Racing, 3D Platformer, Explorer, Obstacle course) are built as `custom` games with a hint; results will be measured with the general set from session 14b before the next quality session.
- Horror has no chip (the mockups have none); it stays under "Something else".
- Cover pictures from a game's own art are a late, optional commit; generated covers ship first.
