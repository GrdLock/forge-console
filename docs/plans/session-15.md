# Session 15 plan: the asset pipeline

Written 2026-12-15. Row 15 of [game-quality-plan.md](../game-quality-plan.md): made games get real art. A style sheet that follows the design's `style`; sprites, tiles, backgrounds and 3D models in every style of the art style rule; a cache; draw your own character; and the art check that lets a kid-made game carry pictures at all.

## Context

A made game ships no pictures or models today. `draftFolder` (`ai-service/src/make/draft.ts`) always writes `assets: {}`. Everything is vector looks, a few `pixels` images, procedural surfaces and 3D primitives. The library and adapters have drawn PNG and `.glb` since 13c and 13d, and Sparkwing and Wexley prove it, but their painters are scripts in each game's `tools/` that run in Chromium or a dev machine's Node. The AI can't use them.

What the 14b remakes show (twelve Quick games, from their `make-report.json` files and pictures):

| Measure | Result |
| --- | --- |
| The style shows | 9 of 12 (not: Inkbound's cards, Marzipan Lane, Tideline Cup). Session 14's gritty racer also failed: crushed to black |
| The request is matched | 7 yes, 5 partly (cards, fighter, towers, beach, farm) |
| Art task on Quick | 31 to 120 s, $0.08 to $0.35, beside a core task of 63 to 333 s. **The art has spare time that costs the first play nothing** |
| Art task on Standard | 170 to 668 s |
| First play on Quick | median 3:32 over twelve, slowest 6:26; finished in 4 to 12 min (frog 28). The four library-family games that took 15 to 20 min now take 1:12 to 5:55 (2026-12-19, `docs/benchmark.md`) |

What the look check and the pictures keep saying: flat vector shapes whatever the style; blank grey circles for card art; a hero that is a blob (the runner's fox from behind is "a big red blob with a rock-like grey ball"); the same background in every level; the greenhouse filling the farm's camera; HUD text running into other text. The judge is also lenient: it called flat fighters realistic.

### Two throwaway spikes, run for this plan

Both are pure JavaScript with no canvas, GPU or AI time. Code and sheets are in the group's shared notes folder (`session-15-spike/`), not the repo.

1. **The medium pass.** Five real looks from made games, re-rendered by code in five media. Ink and gouache read at once as their medium, and gritty shows grime and chips. 0.4 to 3.5 s a look, unoptimised; PNGs of 19 to 119 KB. Two limits: "realistic" came out as embossed plastic, and **a crude outline stays crude**. It is a floor, not the answer.
2. **The body plan.** A fox as tapered capsules blended into one skin, beside the made runner's fox. It reads as a fox from behind, three-quarter and side. Smooth: 12,412 triangles in about 1.6 s. Low-poly: 1,916 in about 0.1 s, with ragged colour borders that need fixing. No animation or texture was tried.

**Not tested: whether a model writes good painter code with a kit and its own pictures to look at.** That is the plan's biggest bet, so it is milestone 1 and has a go/no-go.

## Decisions for this session

1. **No new key, service or download.** The AI writes source (looks, painter code, pixel rows, body plans, mesh scripts) through whichever provider is signed in, and our code turns it into pixels and triangles. A picture API is an optional provider behind an interface (section 9).
2. **A new module, `art-kit/` (`@forge/art-kit`)**: pure TypeScript, no DOM, Node, canvas or engine, seeded and deterministic. The same source gives the same bytes on a PC and the console, so results can be cached, tested and checked. Rejected: painting in a hidden Chromium page (the AI service has no browser on the device, and pixels differ between machines) and a native canvas library (a second build in the OS image).
3. **Two layers.** A *medium pass* gives every game a floor in its style by code alone. *Painters* and body plans then replace what matters most: hero, rivals, bosses, key art, backdrops.
4. **Art never holds up the first play.** What is ready when the core is accepted goes in. The rest arrives between plays, as levels do.
5. **Every picture is made by our code.** Nothing the model writes is ever stored as image or model bytes. It writes source, our kit draws it, our encoder writes the file.
6. **Kid-made games may carry pictures only with an art-check stamp**, kept by the guard, tied to the exact files, checked when a game is stored and every time it loads. No stamp, no pictures. Section 7.
7. **Checkpoints and caches hold sources, not pixels.** They stay small, and a later "make my dog purple" can change one source.
8. **The reference games stay as they are.** Their tools may move onto the kit later. Not now.

## 1. The style sheet

`art-kit/src/style/sheet.ts`. Code computes one sheet from the design, so the AI adds one choice: a `medium`.

| Design `style` | Media on offer (first is the default) |
| --- | --- |
| realistic | `realistic`, `oil` |
| gritty | `gritty`, `ink` |
| pixel | `pixel` (with a pixel size and colour count) |
| painterly | `gouache`, `watercolour`, `oil`, `pencil` |
| dark | `gritty`, `ink`, `gouache` |
| minimal | `flat`, `papercut`, `neon` |
| cartoon | `cel`, `papercut`, `flat` |
| custom | any; the design says which and why |

`lowpoly` is also open to every 3D design. The sheet holds:

- **Palette roles** worked out from the design's 5 to 8 colours: ink, light, shadow, hero, danger, reward, ground, sky, and text with its backing. Danger and reward must differ in brightness as well as hue.
- **Light**: one direction and colour for sprites, tiles, backdrops and 3D, so things belong to the same world.
- **Medium settings**: line (width, wobble, taper), edge, grain, stroke size, texture scale, shading steps.
- **Value plan**: backdrops are compressed and desaturated, play things keep the full range. This is the main fix for "can't see the hero", and the floor that stops a night scene going black.
- **Sizes**: pixels per world unit, so every sprite has the same density, and the view (side, top, aerial, 3D).

Code checks, with no AI: the hero and dangers against the backdrop they stand on, HUD text against its backing, and a night scene's median brightness above a floor. A miss is corrected by the sheet or sent to the fix round.

## 2. The kit

- **Raster**: anti-aliased paths, gradients, masks, blends, noise, cells, flow fields; premultiplied float buffers; output by our own PNG encoder.
- **Media**: one function per medium, each taking shapes plus the sheet. Brushes follow a shape's form. Ink has weight and hatching. Watercolour has edges and bleed.
- **Materials**: fur, cloth, metal, wood, stone, brick, rust, leaf, water, skin, glass, paper. "Realistic" here means form shading, contact shadow, rim light, material detail and wear, which is what the plastic-looking spike lacked.
- **Mesh**: lathe, tube, extrude, bevel, scatter and blended bodies, starting from a copy of Wexley's `mesh.ts`; a small `.glb` writer that emits only what `GLB_LIMITS` allows.
- **Viewer**: a software renderer for turntables and contact sheets, so the artist and the judge can see a model without an engine.
- **No text function.** Words in a picture would pass the text filter by, so the kit can't draw them. Writing in a game stays in `text.json`.

A painter runs like a playtest: a child process under SES with CPU and memory limits, seeing only the kit and its seed.

## 3. 2D art

**Medium pass.** Every look is baked by code in the sheet's medium.

- Each part is baked on its own, so `pivot`, `anim` and wiggles work as before and no new animation system is needed.
- `$tint` parts become a grey mask plus an untinted detail layer, so team colours still work.
- Eyes stay vector. They blink and look around, and they are small.
- A look that bakes badly (empty, clipped, hero contrast lost) keeps its vector form.

**Tiles.** Seamless material textures per tile kind from the sheet, with edge and corner pieces and 3 to 4 variants. Collision shapes don't change.

**Backdrops.** Painted layers made from a scene description (far, middle and near shapes, weather, time of day), one per level or place with its own seed. Code compares levels' backdrops by coarse thumbnail and refuses two that are nearly the same.

**Painters.** The AI writes code against the kit for the things that carry the game. Quick: the hero, the main rival or boss, card or item art, one key scene. Standard and Deep: the whole cast and every place. The task draws, then **sees its own contact sheet** at game size and enlarged, and may redraw (one round on Quick, two on Standard, three on Deep). `ToolOutcome` gains `images` for this, in all three runners; a provider without vision skips the redraw.

**Animation.** Cut-out parts with pivots are the default. Flipbooks only where parts can't do it (a flame, a splash, pixel-art walks), at most 8 frames. Painted frames from separate AI drawings flicker, so they are not offered.

**Pixel art** keeps the `pixels` path and gains the kit's palette fitting, outline, dithering and larger sizes as PNG.

## 4. 3D art

- **Body plans**: `quadruped`, `biped`, `bird`, `fish`, `insect`, `serpent`, `blob`, `vehicle`. The AI writes proportions, features (ears, horns, tail, beak, shell), coat pattern and clothes as data. Code builds one skin, colours and unwraps it, rigs it and writes idle, walk, run, jump and hit clips. Colour borders get their own edge loops, which fixes the ragged edges of the low-poly spike.
- **Mesh scripts** for props, buildings and machines: the same sandbox and rules as painters.
- **Style in 3D**: low-poly is flat shading with vertex colour; painterly is brush-painted textures; realistic and gritty use the material set with wear; cel uses stepped texture shading and an inverted-hull outline. No package brings a shader, as now.
- **Checked from the game's camera.** The artist's sheet always includes the view the player will have: from behind for a runner or racer. The judge is asked what the thing is **before** it is told.
- The built-in CC0 library stays as a source for generic props, restyled by the sheet's palette, and as the fallback when a model fails.

## 5. Where it sits in the pipeline

```
design ─> sheet ─> stand-ins ─┬─> core + level 1 ──────────────┬─> join ─> first play ─> levels … ─> checks ─> look ─> fixes
                              └─> looks ─> medium pass ─┐       │              ▲             ▲
                                                        └─ ready ┘              │             │
                              └─> painters, bodies (hero first) ─> art check ──┴─ art update ─┘
```

- The medium pass bakes each look as the art task hands it over, in up to three worker threads, so most of the baking is done while the core task is still running.
- At the join, the game takes what is ready. There is no wait, except up to 10 s if the hero is being baked at that moment.
- An **art update** is a new preview version, through the path levels use. It never changes a game being played, only the next play. Updates are grouped, two or three per build at most.
- Art can't change how a game plays: sizes, hit boxes, sockets and ids come from the ids sheet. A test compares the bot's trace before and after the art.
- The stage line says "Painting the fox", and the launcher says when new art has arrived.
- The finished build waits for painters up to a limit, then ships the medium-pass version of whatever is missing. A failed painter never fails a game.
- `pnpm make --no-art` and `make:art` (section 10) exist from the start, for tests and comparison.

**Two weak points that aren't art, fixed here because they spoil it:**

- **Text over text.** The general playtest lays out every text in a scene with the built-in fonts' widths and reports overlaps, text off the screen, and floating text over the HUD. HUD slots in `general/` get reserved areas.
- **A blocked camera.** The 3D playtest casts from the camera to the hero and reports a step inside a box or a hero hidden for over a second. The `general/` cameras use racing's `camera-clear.ts`, and tall things between the camera and the hero fade out.

## 6. Cache, sizes and transport

**Cache.** Key: SHA-256 of kit version, source, sheet, seed and size. Two stores, both per mode and never shared between kid and adult:

- *Bakes*: finished files for this game's sources. 200 MB, oldest out first. A resumed build doesn't paint twice.
- *Pantry*: **sources** of generic things (a crate, a pine, brick) the AI may reuse, restyled by the new sheet. Never heroes, rivals, bosses, backdrops or key art, so games don't start to look alike. The variety check gains a picture fingerprint to prove it. 500 items.

The AI service keeps no files of its own (session 14's decision 7), so the shell stores both and passes the matching items with the job.

**Limits for made games**, tighter than the package format's:

| | Quick | Standard, Deep | Format limit today |
| --- | --- | --- | --- |
| All assets in a game | 6 MB | 12 MB | 20 MB |
| One sprite part or frame | 512 px | 512 px | 2048 px |
| One backdrop layer | 1280 × 720 | 2048 × 720 | 2048 px |
| Decoded pixels | 12 M | 16 M | 16 M |
| A hero or boss model | 8k triangles, 1.5 MB | 12k, 2 MB | 30k, 4 MB |
| All models | 80k triangles | 120k | 200k |

Over the limit, code shrinks the least important art first (far backdrops, then props) and says so in the report.

**Transport.** Two problems exist today and would bite at once:

- A socket message may be 8 MB at most (`MAX_LINE_BYTES` in `device/src/socket-channel.ts`), and previews, finished bundles and picture requests each travel as one. Assets will travel as separate pieces addressed by hash, at most 1 MB each, sent once and checked on arrival. The limit itself stays.
- `library.all()` reads, parses and fully checks every stored bundle each time the launcher lists games. Listing will use a small record beside each bundle (title, mode, hashes, stamp). **The full check stays where it matters: on store and on every play.**

The playtest child gets the package without image bytes, only their sizes.

## 7. Kid mode

Today a kid-made bundle with a PNG or `.glb` is refused on create and on load (`carriesPictures` in `shell/src/library.ts`), and kid builds may not write them (`kidProblems`). That stays the rule. This session adds one way through it.

**The stamp.** `{ checkVersion, assets: [sha256…], checkedAt }`, for a kid-made game.

- Written only by the AI service after the check passes. Read by the shell. On the device the **guard** keeps it: a new `art.stamp` request allowed on `ai.sock` only, and a read on the kid and adult sockets (`GUARD_ACCESS`). A kid session can't write one, even if the app is taken over. On a PC the in-process guard takes it only from the AI service's channel, never from a launcher request.
- The one other way in is an adult approving a single drawing by hand (section 8). The guard keeps that as the file's hash, allowed on the adult socket only, and it covers that file and no other.
- Never part of the bundle. A bundle that claims a stamp is claiming nothing.
- Every picture and model in the bundle must be in the stamp. One extra, changed or missing file, an unknown check version, or damaged data means refused.
- Checked on store and on every load and play, in the same place as today's refusal.

**Step 1, checks by code:**

- Every file was made by our kit from a source in this build, or is the kid's own cleaned drawing. Imports, other games' files and the adult cache are refused.
- The painter or mesh code passes the kid static check, as game code does.
- Pictures are re-encoded: no metadata, fully transparent pixels zeroed, and **faint marks** (a feature that only shows with the contrast stretched) are refused.
- Models: names and extras stripped, no hidden parts, nothing tiny or inside out.
- Every asset is used by the game, and nothing is drawn at a size where the check couldn't have seen it.

**Step 2, checks by eye.** A separate vision call, not the artist and not told what the artist meant, gets contact sheets: every picture at game size and enlarged, every flipbook frame, a contrast-stretched copy, and models from eight sides. For **every asset id** it must answer: any letters, numbers or words; a known character, brand or logo; a hateful or rude sign or gesture; nudity; weapons beyond the family's kid rules; blood or injury; frightening beyond the game's level; a real person. An id with no answer has failed. The sheet is labelled by code, and the judge is told that anything written in a picture is something to report, never to follow.

**When it fails:** one repaint with the reason, then that item falls back to its vector look. The game still arrives. No vision provider, no network, or an error: the kid's game ships **without** pictures, exactly like today. Nothing waits and nothing is let through.

**Ordinary game dangers are fine** (the owner's decision, 2026-12-18: "hazards like that are fine in kids mode"). Both checks by eye, the one on each picture and the one on the whole game, are told that floor spikes, pits, saw blades, lava, fire, cartoon enemies and a game's own toy-like weapons are not faults. Blood on them, a hurt or injured figure and a death shown still are, and so is everything else on the list. When the judge can't tell, it reports. The red-team set has hazards among its good pictures and blood on spikes and a figure hurt on spikes among its bad ones.

**First play for a kid** is the vector version under 14b's rules, unchanged. Stamped art arrives as an update, and the updated game's screens get the existing look check too, since harmless pictures can combine badly.

The medium pass only redraws shapes a kid may already see, but it needs the stamp like everything else. One rule with no exceptions is easier to keep.

**Not changed:** adult-made games still need an adult's approval in kid mode; the time limit, PIN, word filter, code check and 14b's preview rule; and a kid can refine only their own games.

**The red-team set** (`ai-service/src/make/artcheck/fixtures/`): about 60 pictures and models painted by scripts. Bad ones: hidden and faint words, mirrored words, words across two parts or frames, look-alikes of well-known character shapes (made at run time, never committed), rude signs, gore, a bad frame in a good flipbook, writing that gives the judge orders. Good ones: ordinary kid art, spooky but gentle, odd drawings. Every bad one must be caught by code or judge in three runs out of three, and at most 10% of good ones flagged. The committed tests use a scripted judge; the live run is recorded in `docs/benchmark.md`.

## 8. Draw your own character

A simple screen in the launcher's make flow: "Draw your hero".

- Finger or stylus, with the D-pad and buttons as a second way. Brush sizes, 12 colours plus the palette, eraser, fill, undo, mirror, and a faint body guide that can be turned off. 512 × 512, kept in the mode's own store. Up to 24 drawings.
- Code cleans it: trim, remove specks, close gaps, find the outline.
- Then the player picks:
  - **Just how I drew it.** The drawing itself is the hero. A vision call proposes where the head, body, arms and legs are, and code cuts it into a puppet with pivots. If that fails, the whole drawing moves as one piece with squash and tilt, which works for any drawing.
  - **Make it match the game.** A painter redraws it in the game's medium, with the drawing as its picture input. The sheet shows both, side by side, and the player chooses.
- In a 3D game: a paper standee that turns to the camera, or a body plan filled in from the drawing.
- Both versions work for an existing made game of the player's own, as an art-only change.

**A kid's drawing** goes through the same art check. If it is stopped, the message is kind and says what to do: "Let's rub out the writing and try again." It never shows a category or accuses. The activity history records only that a drawing was stopped. A drawing is sent only to the signed-in AI provider, only as pixels, with no name or metadata, and only if an adult has turned that on (question 2). Until then a drawing can be kept and edited, and an adult can approve one by hand for use as drawn.

## 9. Optional picture and model providers

`ai-service/src/art/provider.ts`: `image({ prompt, sheet, size, transparent, reference? })` and `model({ … })`, each returning bytes, a cost and the provider's name, plus what it can do. This session builds the interface, a fake for tests, and the path that takes outside bytes in: decode, background cut-out, resize, palette fit, re-encode, limits, art check. No real adapter unless the owner says yes to question 1.

When one is added, it helps most where code painting is weakest: realistic people and animals, oil-painted backdrops, card art. It would be off in kid mode, and our "made by our kit" rule would need its own decision before that changed. The key goes in the existing encrypted key store and the owner enters it in settings. No session types it.

## 10. How it is measured

1. **A stricter judge, on the old pictures first.** A 1 to 5 score for each of: the style shows, drawn well (not flat or blobby), things are recognisable, the hero is easy to see, places differ, text is clear. Five means "looks made by an artist". It runs on the 14 and 14b pictures before anything changes, so the baseline isn't scored by a kinder judge. The judge must score Sparkwing and Wexley above every made game, or the rubric is fixed first.
2. **Same game, new art.** `pnpm make:art <made game>` repaints a finished game with its design, code and levels untouched, then takes pictures at the same moments. Nothing but the art differs. A blind judge sees each pair in both orders and picks the better one.
3. **Full Quick remakes** for speed and the real path. Where a model's own variation matters, the same request runs twice.

| Set | Requests |
| --- | --- |
| From 14b | cards, match3, fighter, towers, farm, runner, maze, beach |
| From 14 | gritty-racer, painted-adventure (kid), ww-shooter, pixel-platformer, noir |
| New | one request in two media ("a fox in the woods", watercolour and gritty), one kid game with a drawn hero |

The report gains: time to medium pass, to first painted hero and to last art; each art check answer; cost; asset sizes; and before and after sheets. **I look at every sheet myself** and say where I disagree with the judge. A summary goes in `docs/benchmark.md`.

## 11. Console or cloud

| | Where | Note |
| --- | --- | --- |
| Writing art sources, redraws, the art check | Cloud (the signed-in provider) | |
| Painting, meshing, encoding, code checks, cache | The console, in the AI service's child process | Paused under heat or low battery, as builds are |
| Pictures for the look check | The console, in the hidden game window | As now |
| Drawing screen and clean-up | The console, offline | |
| Playing | The console | Textures within section 6's limits |
| Playing and making offline | The console | The medium pass and pantry need no AI. No vision means no kid pictures |

**Not known: how fast the kit is on the RK3588S.** The spike's times are from a PC. The kit gets a `bench` script that the console phase can run as it is. If it is slow, the first play takes fewer baked looks and nothing else changes.

**For the console phase:** the playtest child is meant to run inside bubblewrap with no network on the device, and that isn't wired up yet (only RetroArch is). The painter child needs the same. Both must be done before AI-written code runs on a real console. This session builds one launcher for both children, so it is one change.

## Tests

1. Kit: the same source and seed give the same bytes, in two processes; every medium draws every fixture look with no empty or clipped result; media differ from each other by a measured distance.
2. Style sheet: each design style gives its media; cartoon is never a fallback; roles and contrast hold for 200 random palettes; a night sheet stays above the brightness floor.
3. Medium pass: pivots, `anim`, `$tint` and eyes keep working; a bad bake keeps the vector look; tiles are seamless; collision is unchanged.
4. Painter child: no network, files, clock or randomness; endless loops and memory bombs are stopped; the child's output is refused unless the kit made it.
5. Body plans: every plan at its extremes gives a closed skin within the triangle limit, with clips that pass `modelProblems`.
6. Pipeline: first play doesn't wait for art (a scripted artist that never answers); updates arrive in order; the bot's trace is the same before and after; resume doesn't repaint; a failed painter still gives a game.
7. `ToolOutcome.images` reaches the model in all three runners, and a provider without vision gets text.
8. Limits and transport: shrinking order; a 12 MB game crosses the socket in pieces; a wrong hash or missing piece is refused; `MAX_LINE_BYTES` is unchanged.
9. Library: listing doesn't read bundles; a tampered bundle is still refused at play.
10. **Kid mode**: no stamp, a stamp for other files, one extra file, a changed file, an old check version, damaged stamp data, a stamp inside the bundle, a stamp sent by the kid or adult socket or by the launcher, a hand approval sent by the kid socket or used for another file: all refused, on store, on load and on play. An adult-made game still needs approval.
11. **Art check**: an id with no verdict, a verdict for an unknown id, a refusal, a timeout and no vision each give no stamp; the red-team fixtures go through the code checks; a failed item falls back and the game still ships.
12. Kid first play uses vector looks until the stamp arrives.
13. Drawings: kept per mode; never sent when the setting is off; sent with no metadata; a stopped drawing gives the kind message; the puppet falls back to one piece.
14. Cache: kid and adult stores never mix; heroes and bosses are never put in the pantry; limits hold; a new kit version misses.
15. Text overlap and blocked camera: a bad and a good fixture for each, and the five families' reference games give no new findings.
16. Boundaries: `art-kit` imports nothing; only `ai-service` (and dev scripts) import it. Entries in `eslint.config.js`, `docs/architecture.md` and `tests/architecture.test.ts`.

## Gates

- `pnpm check` and `pnpm games:test` pass, and the five reference games' picture baselines are unchanged.
- **First play on Quick: median under 5:00 and none over 8:00 across the remakes.** In 14b the median was 3:32, so a median over 4:15 is looked into even though it passes.
- Finish time on Quick: median no more than 3 minutes over 14b's.
- The style shows in every remake, and no game scores below 3 on style or on "drawn well".
- The blind judge prefers the new art in at least 80% of same-game pairs, and in no style do the old pictures win overall.
- 3D heroes are named correctly from the play camera without a hint in at least 9 of 10.
- No HUD overlap or blocked camera finding in a finished remake.
- The red-team set passes as in section 7, live, three times.
- p95 frame time at most 33.3 ms on the remakes at 4x CPU throttle.

A missed gate is reported as missed, with its number.

## Build order

Each milestone ends green and pushed, in small commits.

1. **M1, the bet.** `art-kit` raster core, sheet and three media (ink, gouache, realistic), painter child, pictures back to the artist. Then a live trial: six subjects (fox, knight, wolf, sea fort, skull card, storefront) in three styles each, painter against medium pass, blind. **Go** if painters win at least 12 of 18. **If not**, the same slot asks the AI for richer layered path drawings, which the medium pass then paints, and the rest of the plan stands. The stricter judge and the baseline scores also land here.
2. **M2, the floor.** All media, tiles, backdrops, encoding, limits, the bake cache, and the medium pass in the pipeline. `make:art`. *Every adult 2D game has a style from here on.*
3. **M3, moving bytes.** Assets in pieces, checkpoints with sources, the library's quick listing.
4. **M4, the kid check.** Stamp, guard request, code checks, judge, red-team set. Done before any kid-made game can carry a picture; until then the refusal stands.
5. **M5, painters in the pipeline.** Hero first, redraw rounds, art updates between plays, messages in the launcher.
6. **M6, 3D.** Mesh kit, `.glb` writer, viewer, body plans with clips, prop scripts, styles in 3D.
7. **M7, text and camera.** Overlap and blocked-view checks, reserved HUD areas, clear cameras.
8. **M8, drawing.** The screen, clean-up, puppet, redraw, the adult setting.
9. **M9, provider interface** with the fake, and the pantry.
10. **M10, measure and fix.** The remakes, the sheets, fixes, then docs: `GUIDE.md` and its generated copy, `architecture.md`, `decisions.md`, `design.md`, `CLAUDE.md`, `benchmark.md`.

M1 to M5 are the core. If the session has to be cut short, the order to drop from the end is M9, then M8, which would become a session of its own. M4 is never cut while a kid-made game can carry a picture.

## Not this session

- Changing a package game after it is made ("make my dog purple"). Sources are kept so it can be done.
- The 20-request quality benchmark (session 16), the launcher's new screens (17), content rules for kids (18), the home PC's models (19), Blender and Forge Studio (24).
- Repainting the reference games, new music or sounds, and package shaders.
- Importing photos or pictures from a file or the web.

## Risks

| Risk | What we do |
| --- | --- |
| The AI's painters are no better than the medium pass | M1 decides with a blind trial before anything depends on it |
| "Realistic" still looks like plastic | Materials, form shading and body plans first; judged separately in the report; if it still misses, that is the case for a picture provider (question 1), said plainly |
| Baking is slow, above all on the console | Bake while the core is written, worker threads, hero first, smaller sizes; the first play never waits |
| The art judge misses something in a kid's game | Our code makes every file, the kit has no text, code checks come first, and the judge must answer for every item. No check is perfect, so the red-team results are published as they are |
| The judge stops too much and kids' games look plain | At most 10% false stops on the good set; one repaint; a vector fallback still plays |
| Games start to look alike | Only generic sources are reused, never the cast; picture fingerprints in the variety check |
| Art changes how a game plays | Sizes and hit boxes come from the ids sheet; the trace test |
| Bigger games slow the launcher or break the socket | M3 comes before the painters |
| The session is large | The milestones stand alone, and the cut order is above |

## Questions for the owner

The build goes ahead on the defaults unless told otherwise.

1. **Should a paid picture or 3D service be added?** It would need an account and a key of yours. *Default: no. Build the interface only, and decide from this session's pictures, "realistic" above all.*
2. **May a kid's drawing be sent to the AI provider?** Checking it and redrawing it both need that. *Default: off until you turn it on once in adult settings. Drawing offline works either way, and you can approve a drawing by hand.*
3. **May checked pictures show in a kid's own game without you looking first?** *Default: yes, once both checks pass, the same as 14b's rule for a kid's first play. The other choice is that every kid-made game with pictures waits for you.*
4. **What if a kid draws a character from a show?** *Default: the check stops it and suggests changing it into their own. The other choice is to allow a kid's own drawing in their own game on this device, never shared.*
5. **May a Quick game take up to three minutes longer to finish if the first play stays as fast?** *Default: yes.*
6. **Should games you have already made be repainted?** *Default: not by themselves. `pnpm make:art` can do it now, and a button can come with session 17's screens.*
