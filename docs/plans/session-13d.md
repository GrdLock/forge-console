# Session 13d plan: a range of art styles, and Sparkwing remade as a WWII-era shooter

Written 2026-12-14. Session 13d of [game-quality-plan.md](../game-quality-plan.md) (the 13d row, and the rule "A range of art styles, not one cartoon look" under Reference games). It comes before 13c, which needs it. Planned on Opus; the supervising session reviews this plan before any code is written, and again at the look checkpoint (step 10 of the build order).

## Context

- **What the owner found.** All four reference games came out cute and cartoony. The shooter, asked for in the style of *1942* (WWII planes shooting each other), came out as a fennec fox in a dragonfly biplane fighting wind-up toys (`.forge/sheets/sparkwing-looks.png`). The decision is in `docs/decisions.md` (2026-12-14).
- **What pushes the cartoon look today** (from reading the code):
  - 2D art is vector shapes only (`game-lib/src/looks/schema.ts`): no gradients, no textures, no images.
  - The tile painters draw a fixed 3 px outline and a highlight strip on every block, rounded clouds and one-way planks (`adapters/pixi/src/tiles.ts`, and the same habits in `aerial.ts` and `topdown.ts`).
  - The `eye` shape is a built-in blinking cartoon eye (`adapters/pixi/src/looks.ts`).
  - Every text is system-ui at weight 800 with a thick dark outline (`adapters/pixi/src/renderer.ts`, `drawTexts`). On the device, system-ui is DejaVu Sans, the only font in the image.
  - Manifest assets of kind `image` exist in the package schema, but nothing declares how to use one and nothing draws one.
  - 3D models are primitives or the CC0 library (Quaternius, KayKit, Kenney), all toy-like, and a package can't bring its own glTF. The look system can go dark, but every default is bright.
  - The AI prompts say "cartoon action and mild peril are fine" in adult mode (`ai-service/src/prompts/index.ts`). Kid mode says "enemies are silly creatures". The guide's examples are cute.
  - The shooter library hard-codes some cartoon choices: defeated parts turn into `gears`, the boss's pilot floats off under an umbrella, and enemies only `boom`.
- **What must not move.** Lumi, Tansy and Whizzwood look and play exactly as before. Session 12 owns Whizzwood and `game-lib/src/racing/`; it may be working in this checkout, so this session never edits or commits those files. Kid mode is never weakened. No downloads unless the owner does them.

## Decisions for this session

1. **No look is built in.** Every cartoon habit in the platform becomes a choice a game makes, and leaving the choice out gives exactly today's look. Lumi and Tansy don't change a byte of data, and their screenshots stay pixel-identical. That is proved before and after (decision 9).
2. **2D games may draw pictures.** A package gets images in two forms:
   - **PNG assets** in its `assets/` folder, declared in the manifest as kind `image`.
   - **Pixel images written as data**: a palette and rows of characters, up to 64 × 64, in `images.json`. The AI can write pixel art as text before session 15's image pipeline exists.

   Looks, tile themes, background layers and level decals use images by id. A scene never carries an image, a URL or bytes; it still names only looks, themes and backgrounds.
3. **The 2D adapter's habits become a package's style file** (`style.json`, schema `style2d`):
   - tile outlines (width or none), highlight strips, rounding;
   - the eye's drawing;
   - text styles per role, with fonts from a built-in set;
   - pixel-art scaling.

   Absent means today's look.
4. **3D games may bring their own glTF models** (`.glb` assets, checked and size-limited, loaded only by the Babylon adapter from bytes). The look system gains non-toy surfaces and named **moods**. Defaults change only where a world asks for a mood, so Whizzwood is untouched.
5. **The AI picks a style from the request.** The plan step gains a `style`, `GUIDE.md` gains a style section, adult mode stops saying "cartoon", and kid mode keeps its content rules while dropping words that are about looks.
6. **Sparkwing is remade as a WWII-era air-combat shooter.** It keeps its id `builtin-sparkwing` (decision 11), the shooter family's systems, the six-stage structure with its signatures, every screen, the bonus, the save, helper mode and the bands. The places, aircraft, ships, enemies, bosses, story, art, lettering, sounds and music are all new and original.
7. **Sparkwing's art is painted by a script, not downloaded** (recommended; alternatives under "How the art gets made"). Painters in `games/sparkwing/tools/paint/` draw every plane, ship, ground texture, decal, panel and the title with Canvas 2D in headless Chromium (Playwright, already a dev dependency). They write PNGs into `games/sparkwing/assets/`, deterministic for a seed and committed.
8. **Kid mode's line is the same line.** Pictures come only from the manifest (hash-checked) or the built-in library, never from a scene. A kid-made game may not carry PNG or glTF assets until session 15's art check exists, so the shell refuses them. Pixel images and vector looks stay allowed in kid-made games, because they are data the AI already writes. Fonts come only from the library: a package can't bring a font, since a font can draw any picture for any letter.
9. **Proof that the old look is unchanged** comes in two parts, both taken before any adapter change:
   - **Golden scene hashes:** a Vitest test steps Lumi, Tansy and the shooter fixture with their pilots and hashes the scene messages.
   - **Baseline screenshots:** `games:shots` gains `--baseline <dir>` and `--compare <dir>`, a pixel diff with zero tolerance for Lumi, Tansy and the shooter fixture, and for Whizzwood at the same game build.
10. **The look checkpoint comes before any game logic changes.** Once the platform pieces and the painters exist, contact sheets go to `.forge/sheets/sparkwing13d-*.png`: every stage strip, every aircraft and ship, the title, a story panel and the HUD. The session stops there for the supervisor's review.
11. **The id stays `builtin-sparkwing`.** It is a built-in adult game, so kid mode sees it only once approved. The id is not shown to players, and the shell's approved lists, saves and tests name it. Renaming would orphan an approval and a save for no gain. The save's `version` goes up, so an old Zuzu save is a fresh start.

---

## Part A: the 2D platform

### A1. Images: declared, bundled, limited, drawn

**Declaring.** A new data file `images.json` (schema `images`) maps an image id to one of two kinds:

```json
{
  "fighters": { "asset": "fighters", "grid": [96, 96], "scale": 40, "smooth": true },
  "sea": { "asset": "tex-sea", "scale": 40, "smooth": true, "repeat": true },
  "key": { "pixels": { "palette": { "k": "#1b1b1b", "y": "#e8c547" },
                       "rows": ["..kk..", ".kyyk.", "kyyyyk", "..kk.."] },
           "scale": 8, "smooth": false }
}
```

- `asset` names a manifest asset of kind `image`. `grid` cuts it into frames, numbered left to right and top to bottom. `scale` is the image's pixels per tile at 1280 × 720 (40 means drawn at native size). `smooth: false` uses nearest-neighbour scaling, and `repeat` marks a seamless texture for fills.
- `pixels` is pixel art as data: up to 16 palette letters (`.` is clear) and up to 64 rows of 64. It has the same no-sentences rule as other data strings, since the rows are letters, not words.

**Using an image.** An image is used by id in four places:

| Where | How |
| --- | --- |
| A look's part (`looks.json`) | A new shape `{ "t": "image", "img": "fighters", "frame": 3, "x", "y", "w", "h", "tint": true }`, beside the vector shapes, so a picture can carry parts that wiggle. A part may also have `frames: { idle: { list: [0, 1, 2], fps: 12 }, … }`, flipbook frames per state. `tint: true` multiplies the image by the sprite's tint, which is how paint schemes and the hangar colours work: a grey camouflage mask under an untinted detail layer |
| A tile theme style (`tiles.json`) | `texture: "<image>"` fills the tile's shapes with a seamless image in world space, so seams line up as the 3D textures do. `image: "<image>", frames: [..]` draws a tile from a sheet: variants picked by a stable hash of the place, or `autotile: 16` for a 4-bit neighbour mask (pixel-art platformers) |
| A background layer (`backgrounds.json`) | A new kind `image` with `image`, repeating sideways (and up for aerial levels) at the layer's factor |
| Level decals (new, below) | Looks laid on the ground once per level: houses, trees, craters, piers, road marks. They are baked into the tile chunks, so they cost nothing per frame |

**Limits** (`game-lib/src/package/limits.ts`; over a limit is refused, not clamped):

- PNG only in this session (WebP waits until a game needs it): 8-bit RGBA, RGB, grey or palette, no animation (`acTL` refused).
- Each image at most 2048 × 2048 px and 4 MB; at most 128 image assets.
- At most 16 million pixels decoded across all images in a package (64 MB of RGBA), so a small file can't unpack into a memory bomb.
- At most 512 entries in `images.json`, and at most 16 frames per state.
- All assets together stay inside the existing 20 MB asset limit. Sparkwing's own budget is 12 MB, checked by a test.

**Bundling.** `scripts/game-folder.ts` already reads `assets/`. `games:build` gains the image check (`game-lib/src/package/png.ts`: signature, `IHDR` width, height, depth and colour type, no `acTL`, the declared size matching) and fills `kind: "image"` and `bytes` in the manifest, as it does for sounds. The package check (`load.ts` with `data-schemas.ts`) refuses:

- a look, theme, background or decal naming an image id that isn't in `images.json`;
- an image entry naming an asset that is missing or isn't of kind `image`;
- a frame outside the grid;
- an image over a limit.

**Sending.** Nothing new crosses the scene boundary for images. The page's vocabulary is unchanged: looks, themes and backgrounds are names, and the package check has already proved every image they use.

**Drawing** (`adapters/pixi/src/images.ts`, new):

- At level start, the page decodes each image the package uses once. It takes the bytes from the bundle (already hash-checked), makes a `Blob` and calls `createImageBitmap`. No URL is fetched, so the CSP's `img-src 'self' data: blob:` is unchanged.
- It checks that the decoded size equals the header's, cuts frames into Pixi textures, and builds pixel images into small textures from their palette rows.
- A decode failure is a fault in `host.stopReason`, and the look falls back to its vector parts, or to nothing.
- `looks.ts` draws image shapes as Pixi sprites inside the part's container, so the wiggles, pivots, flip, rotation, tint and alpha all work.
- **Silhouettes for images.** The ground shadow (aerial `lift`) uses the image tinted black. The white hit flash uses a white silhouette texture baked once per frame on a canvas (`source-in` white), because a Pixi tint can't make white.
- `tiles.ts`, `aerial.ts` and `topdown.ts` fill shapes with `texture` through Pixi 8 texture fills with a world-space matrix, and draw sheet tiles and decals into the cached chunks.
- `background.ts`, `aerial-backdrop.ts` and `top-backdrop.ts` draw `image` layers as tiling sprites.

### A2. Level decals (one scene addition)

`LevelScene.decals?: { look, x, y, rot?, sx?, sy?, tint?, layer?: "ground" | "over" }[]` lists looks laid on the level once, at most 4000. The check:

- refuses an unknown look or a non-finite or out-of-range number (more than 4 tiles outside the level, `rot` within ±50, scale within ±20);
- drops anything over the cap and counts it;
- leaves a level without `decals` unchanged.

The adapter bakes `ground` decals into the tile chunks (under sprites) and `over` decals into a second cached layer (tree tops over the low layers, say). A tile edit redraws only its chunk, decals included. The shooter's stages gain `decor` (below) to fill this. The platformer and adventure don't use it yet, so their scenes are unchanged.

### A3. Kid mode stays safe (CLAUDE.md rule 3)

| Layer | What holds |
| --- | --- |
| The scene check (layer 4) | Unchanged in kind. Sprites, HUD icons, bullets and decals name looks, and levels name themes and backgrounds, all from the package's own files. No scene field takes an image id, URL or bytes. The new text `role` is a fixed enum (A4) |
| The package check | Every image use resolves to a declared image, every declared image to a manifest asset of kind `image` with a matching hash, inside the limits. A bundle with an image asset that no image entry uses is refused, so nothing rides along unseen |
| The shell | `createPackage("kid", …)` and a kid's refine refuse any bundle with `image` or `model` assets ("pictures in a kid-made game need the art check": session 15 adds the check and a `screened` stamp, and lifts this). Adult-made and built-in games may carry them, and kid mode plays those only once an adult approves, as today |
| The page | Images decode only from the bundle's own bytes. The CSP is unchanged (a test asserts the exact string), and nothing is fetched |
| Fonts | Only the library's fonts (A4). A package naming a font file, or carrying an asset that isn't a sound, music, image or model, is refused |
| Pixel images | Data the AI writes, screened as vector looks are today. Both can draw letters, so the honest line for any AI-made picture is the vision check (session 14) and the art check (session 15); this plan doesn't claim more. The no-sentences rule still holds on the rows |

Tests are listed under Tests (kid mode 1 to 8).

### A4. The style file: the adapter's habits become choices

`style.json` (schema `style2d`), every field optional, absent meaning today:

```json
{
  "tiles": { "outline": 0, "highlight": false, "rounding": 0, "edges": "soft" },
  "eye": "simple",
  "text": {
    "title": { "font": "stencil", "size": 1.0, "color": "#e9dfc4", "outline": null,
               "shadow": { "color": "#1a1712", "x": 2, "y": 3, "blur": 2 },
               "caps": true, "spacing": 3 },
    "body":  { "font": "condensed", "weight": 600, "outline": { "color": "#14120e", "width": 2 } }
  },
  "pixel": { "size": 3 }
}
```

- **Tiles:**
  - `outline` is the block, plank and switch outline width in px (default 3, 0 for none).
  - `highlight` turns the light strip on top edges on or off (default on).
  - `rounding`, 0 to 1, sets how round clouds, one-way plank ends and aerial shore blobs are (default today's).
  - `edges: "soft"` draws the aerial and top-down painters' shores, cliff faces and region edges as soft gradients and foam lines with no dark outline, filled with the theme's `texture` where it has one. The default, `"cartoon"`, keeps today's drawing.
- **Eye:**
  - `cartoon` (today's white eye with pupil, shine and blink) is the default.
  - `simple` is a dark dot that still blinks.
  - `none` draws nothing.

  The eye stays a shape a game chooses to use; this only changes how it is drawn.
- **Text styles by role.** `SceneText` gains `role?: "body" | "title" | "heading" | "menu" | "hud" | "story" | "small"`. The check drops an unknown role and counts a fault, and the text keeps its key and is shown as `body`. Library runtimes set roles where they know them; the shooter runtime sets them in this session, and the platformer and adventure runtimes don't yet, so their scenes are unchanged. A role's style holds:
  - `font`, from the built-in set;
  - `weight`;
  - `outline` (colour and width, or `null`);
  - `shadow`;
  - `caps`;
  - `spacing` (letter spacing);
  - a default `color`;
  - a `size` factor.

  With no style file, every text is drawn exactly as `drawTexts` draws it now.
- **The built-in font set** (`assets/library/fonts/`, served from `'self'` at `/library/fonts/` like the library's sounds, so `font-src 'self'` holds). **Nothing is downloaded** (changed 2026-12-14, see question 6): every font is either one the OS image already installs or one Forge draws itself.

  | Name | Look | Font | Where it comes from (licence) |
  | --- | --- | --- | --- |
  | `rounded` | Today's: system-ui 800 with an outline | the system font | no file (on the device, fontconfig's DejaVu Sans) |
  | `plain` | A clean sans | DejaVu Sans, regular and bold | the OS image |
  | `serif` | Book and storybook | DejaVu Serif, regular and bold | the OS image |
  | `mono` | Terminals | DejaVu Sans Mono, regular and bold | the OS image |
  | `condensed` | Posters and military labels | DejaVu Sans Condensed, regular and bold | the OS image |
  | `stencil` | Stencilled crates and period titles | Forge Stencil (capitals; lower case draws as capitals) | made for Forge (CC0) |
  | `typewriter` | Dossiers and notes | DejaVu Sans Mono for now | the OS image |
  | `pixel` | Retro pixel art | Forge Pixel (5x7 on a 6-pixel cell, full ASCII) | made for Forge (CC0) |
  | `display` | Grand titles (fantasy, horror) | DejaVu Serif Condensed Bold | the OS image |

  - **The OS image's fonts.** `BR2_PACKAGE_DEJAVU=y` installs the whole DejaVu 2.37 set (Sans, Serif, Mono, Sans Condensed, Serif Condensed, with bold, oblique and light faces) into `/usr/share/fonts/dejavu/`. The nine faces above are copied from the image's own build output (`~/forge-os/out/<target>/target/usr/share/fonts/dejavu/`, byte for byte the same in both targets) into the library, so the PC simulator and the device draw the same letters. The Bitstream Vera and Arev licences allow this; the full text sits beside them as `DejaVu-LICENSE.txt`. About 4.4 MB.
  - **Forge's own fonts.** `scripts/make-fonts.ts` writes `ForgeStencil.ttf` and `ForgePixel.ttf` from glyph data in `scripts/fonts/` (bars, slanted strokes and ring arcs for the stencil; 5x7 bitmaps for the pixel face) with a small TrueType writer, the same bytes every run. They are original to Forge, so there is nothing to license. A font a face lacks a letter for falls to its partner: stencil to condensed, pixel to mono, display to serif.
  - **Title lettering** that has to look a particular way (Sparkwing's title and stage titles) is painted by the game's painters as images, so it needs no font at all.
  - **Loading.** The PixiJS renderer loads only the fonts a game's style names, from the library, before the first text is measured (`adapters/pixi/src/fonts.ts`). A game with no style file loads nothing and looks as it does now.
  - **Later, if wanted:** a made typewriter face (slab-serif, monospaced) in the same way, and Buildroot's `liberation` or `cantarell` packages if a game ever needs another sans.
- **Pixel art.** `pixel.size` (2 to 6) draws the world (tiles, decals, sprites, bullets, effects) into a render texture at 1/size resolution and scales it up with nearest-neighbour, so even vector shapes come out as true pixels. Positions snap to the art pixel. The HUD and text stay sharp unless a role sets `font: "pixel"`. Images with `smooth: false` are nearest-neighbour on their own, without this.

**Proof that the defaults are today:**

- The golden scene hashes and the zero-tolerance screenshot diff (decision 9) for Lumi, Tansy and the shooter fixture, run after every adapter commit.
- `adapters/pixi` unit tests on a fake Pixi assert that with no style file the tile painter's calls match today's: the outline width 3 and the highlight strip, and the text style object equals today's literal.

### A5. Scene protocol changes in one table (the line that must hold)

| Change | Rule in the check |
| --- | --- |
| `LevelScene.decals` | Known looks only, finite and in bounds, at most 4000; over the cap dropped and counted. Absent: the scene is as before |
| `SceneText.role` | One of seven names; anything else dropped and counted |
| Effects `flak debris smoke-trail water-column chute` | Added to `EFFECT_NAMES` (`chute` is a small parachute drifting down; there is no fire effect) |
| Nothing else | Images, fonts and style options never appear in a scene |

The 3D check gains nothing for package models beyond what `models.json` already names (B1).

---

## Part B: the 3D platform

### B1. A package's own glTF models

**Declaring.** A `.glb` file in `assets/` is a manifest asset of a new kind, `model`. `models.json` entries become one of two forms: today's primitive model, or

```json
{ "gltf": "freighter", "size": [3, 4, 12], "shadow": 6, "scale": 1, "turn": 180,
  "animations": { "idle": "Idle", "move": "Sail" }, "mounts": { "flag": [0, 6, -5] } }
```

The scene names a model by its id, as today, and `check3d` is unchanged.

**The check** (`game-lib/src/package/glb.ts`, engine-neutral, runs in `games:build`, the package check and the page):

- the GLB container: magic, version 2, lengths, a JSON chunk then a BIN chunk;
- embedded only: no `uri` in any buffer or image;
- `extensionsUsed` and `extensionsRequired` within an allow list (`KHR_materials_emissive_strength`, `KHR_texture_transform`, `KHR_mesh_quantization`, `KHR_materials_unlit`). Draco and meshopt are refused, since they need a decoder in the page;
- at most 30,000 triangles a model (counted from the index or position accessors) and 200,000 in all;
- at most 256 nodes, 16 animations and 64 joints;
- embedded textures PNG or JPEG, at most 1024 × 1024 each (read from their headers);
- at most 4 MB a file;
- every clip named in `animations` exists.

**Loading.** Only `adapters/babylon/src/scene3d/models.ts` touches Babylon. It hands the bundle's bytes (a `Uint8Array`) to `LoadAssetContainerAsync` with the `.glb` plugin, so nothing is fetched and the CSP is unchanged. It then instances the container as it does for `lib:` models today, with roles from `animations`, the textured materials kept, and the look baseline's lighting, shadows and tiers applied. A model that fails to load shows as a box and is a fault in `host.stopReason`.

**The test model** is a small GLB written by a test helper from code (a box with a texture and one animation). There is no download, and the fixture lives in `adapters/babylon/src/scene3d/testing/`.

**Kid mode:** the same rule as images (A3). A kid-made game can't carry `model` assets until session 15.

### B2. Non-toy surfaces and moods

- **New surface kinds** (`look.ts`, `texture-paint.ts`), painted by the same pure painters:
  - `concrete`: pours, cracks and stains;
  - `plaster`: chipped, with lath showing;
  - `tiles`: grout lines and cracked tiles;
  - `rust`: flaking over metal;
  - `cobble`;
  - `gravel`;
  - `bark`;
  - `mud`;
  - `leather`;
  - `glass`: smooth, with a sheen.

  The existing twelve paint exactly as before. A test hashes each existing kind's painted pixels for a seed and size, and the hashes are recorded before the change.
- **A world's `wear`**, 0 to 1 (default 0): grime, scuffs, streaks and rust over every surface. **`saturation`**, 0 to 1.5 (default 1): set through image processing.
- **Moods:** `WorldLook.mood` is one of:
  - `bright`;
  - `overcast`: a grey sky, a weak flat sun, soft shadows;
  - `dusk`;
  - `night`: moonlight with a blue ambient, lamps on;
  - `fog`: exponential-looking fog by a nearer linear fog and a pale sky;
  - `storm`: dark clouds and rain, from the existing weather;
  - `gloom`: low exposure, low saturation, a strong vignette, wear 0.4, for horror (13c).

  A mood sets the sky, sun, ambient, fog, exposure, contrast, saturation and vignette, and the environment's own fields still win.
- **Less bright defaults only where they don't change Whizzwood.** With no `mood`, every value is today's, so Whizzwood is untouched. What changes is the guide, which tells AI games to pick a mood that fits the request, and new 3D games get `mood` in their examples. Proof: the Whizzwood screenshot diff at the same game build (decision 9) and the texture hashes.

### B3. Model packs with a realistic or gritty style

**Recommendation: no pack in 13d.** Sparkwing is 2D, so nothing in this session would use one, and B1 already lets a game bring its own models. 13c (the horror game) is the first to need realistic props. Its plan should name them, and the owner downloads them then:

- **Poly Haven** models (CC0 1.0, polyhaven.com/license): photo-scanned props (crates, barrels, chairs, lamps, shelves, doors), taken at 1k textures. A dozen props come to about 10 to 20 MB, so the library's size rule (about 6 MB, no LFS) would need the owner's yes.
- **ambientCG** (CC0 1.0) for photo textures, only if the procedural surfaces fall short in 13c.

13d adds a `style` tag (`toy | realistic | gritty | stylised`) to each library model's manifest entry and catalog description. Today's models are all `toy`. This lets the AI pick by style later.

---

## Part C: the AI side

### C1. A style section in `game-lib/GUIDE.md`

A new section, "Art style: pick one from the request", near the top, before the families. It covers:

- **The rule:** the style comes from the request. Cartoon is one choice, never the default. Kid mode is about content, not looks.
- **The styles, and how to build each one from the library's parts, in 2D and 3D:**

  | Style | 2D | 3D |
  | --- | --- | --- |
  | Realistic and period | Images, `edges: soft`, no outlines, `condensed`, `stencil` or `serif` lettering without outlines, a muted palette | Real surfaces, `wear`, `overcast` or `dusk`, own models |
  | Gritty and industrial | `rust`, `concrete` and dark textures, `wear`, low saturation | `gloom` or `storm` |
  | Retro pixel art | `pixels` images or `smooth: false` sheets, `pixel.size` 3, `pixel` font, a 16-colour palette | Low tier, `grain` 0, primitives |
  | Painterly and storybook | Soft textures, `serif` or `display` lettering, gentle outlines | `bright` or `dusk`, `fabric` and `wood` |
  | Dark and moody | Dark themes, lights in the overlay, `display` | `night` or `gloom` |
  | Minimal and flat | Vector shapes, no highlight, `plain` | `painted`, `bright` |
  | Cartoon | Today's defaults | Today's defaults |

- **Palette advice per style,** and how a look reads at 40 px.
- **Examples that aren't all cute:**
  - a noir rooftop chase (platformer);
  - a WWII bomber escort (shooter);
  - a pixel-art dungeon (adventure);
  - a rust-belt rally at dusk (racing);
  - one cartoon example.

  All are made up and none is from a reference game.
- **Images:** `images.json`, the shapes and fills that use images, the limits, and pixel images as data. Also, from the art style rule and the examples-not-templates rule: never draw a real insignia, flag, logo or brand, and never copy a character.
- **`style.json`**, with every option and its default.

The existing looks section loses "Use a few good shapes with outlines and a highlight" as a rule and keeps it as advice for the cartoon style.

### C2. Prompts take the style from the request

- **Adult mode** (`MODE_NOTES.adult`): "Follow the request closely, including its art style, setting and tone. Action and peril are fine. Keep within your normal content limits." The word "cartoon" goes.
- **Kid mode** keeps every content rule:
  - gentle and age-appropriate;
  - no blood, death or gore;
  - nothing scary or rude;
  - no real brands, people or places;
  - no links or personal details;
  - unsuitable requests get a suitable version;
  - easy to win.

  "Enemies are silly creatures that get bopped, not killed" becomes "Enemies are beaten without harm shown (they pop, flee, are knocked out or fly away), never killed". One line is added: "Any art style is fine (pixel art, realistic, painterly, cartoon); these rules are about what happens, not how it looks". Nothing is loosened. A test pins every kid-mode rule phrase, and the safety filter is not touched.
- **The plan carries a style.** `propose_plan` (`ai-service/src/tools.ts`) gains a required `style`, one of `cartoon realistic gritty pixel painterly dark minimal` or `custom` with a 40-character style note (screened like the title). `planPrompt` asks the model to take the style from the request ("in the style of", eras, named looks) and never to default to cartoon. `Plan` gains `style`, and `buildPrompt` passes it on as one line ("Art style: realistic (WWII period)").
- **A small hint.** `styleHint(request)` (`ai-service/src/style.ts`) is a keyword table (`pixel`, `8-bit`, `retro`, `realistic`, `gritty`, `noir`, `WWII`, `1940s`, `painted`, `storybook`, `horror` and so on). It adds "The request suggests: …" to the plan prompt and fills `style` if a provider omits it.

**The line with session 14.** 13d only carries a style name from the request through the plan into the build prompt and the guide. The recipe tools the AI uses today have no images, so a recipe game gets the style in its colours, models and words only. Session 14 builds the real design step: premise, world, a style sheet, choosing `style.json` and images for a package, and the vision check.

**Tests** (C3) are small and cost nothing to run (fake provider):

1. "a 1942 style game with WWII planes shooting each other" gives `styleHint` = realistic with the period, and the plan prompt contains the hint.
2. A plan with `style: "pixel"` reaches the build prompt.
3. The adult mode note has no "cartoon".
4. The kid mode note keeps every content rule (pinned phrases).
5. `propose_plan` without a style gets the hint's style, or `custom` when there is no hint.
6. The old filter test, "adult mode allows cartoon action that kid mode blocks", keeps passing unchanged.

---

## Part D: Sparkwing remade as a WWII-era shooter

The owner's request: "1942 which has world war ii style planes shooting each other." It is studied for its feel only: a vertical scroll over sea and land, propeller planes in formations, a loop to escape, big bombers and warships. Nothing is copied: no plane types, names, stage layouts, patterns, music, the "1942" name or anything like it, and none of its kind's (*1943*, *19XX*, *Strikers 1945*) look or content.

### D1. Setting, story and cast (all original; the owner may rename, question 1)

- **Working title: *Sparkwing Squadron*** (the id stays `sparkwing`, decision 11). A quick search for the title is done before it is fixed; the 13b search found no game called *Sparkwing*.
- **World.** A made-up 1940s-style coast: the island country of **Halcyra** and its **Tidewater Coast**. There is no real nation, flag, battle or leader, and no ideology. The enemy is **the Iron Armada**, a rogue fleet under **Admiral Corvane** that has seized the coast's harbours and put out its lighthouses. Halcyra's last fighter squadron, the **Sparkwing Squadron** (its emblem is a swift with a spark for a tail), flies six sorties to break the blockade.
- **Story.** Told by radio and briefing panels, with three at the start, one after each stage and three at the end.
  - Each stage frees a stretch of coast, and its lighthouse comes back on (the old Sky Chimes become **the six lights**).
  - At the end the Armada's flagship strikes its colours, the crews row ashore, and the lights of the whole coast come on.
  - Nobody is shown hurt.
- **Cast:**
  - **Flight Lieutenant Wren Ashby**, the player's pilot;
  - **Squadron Leader Isa Morrow**, on the radio in the intros;
  - **Chief Hollis Brand**, the ground crew chief in the hangar;
  - **"Dutch" and "Penny"**, the two wingmates;
  - **Admiral Corvane**, heard on the radio, never seen up close.

  There are no portraits; recommended, since faces drawn by a script look uncanny. The story panels show planes, ships, the map table and the coast, with name plates on the radio lines.
- **Markings.** Only invented emblems:
  - Halcyra: a pale swift on a dark-blue tail band;
  - the Armada: a slate-grey hull band with a plain white anchor-and-bar.

  There are no roundels, stars, crosses, suns, eagles, real codes or real camouflage schemes by name. The look checkpoint checks this by eye.
- **Content** is `{ scary: 0, violence: 2 }` (owner question 5): realistic machines fight, and nobody is shown hurt.
  - Planes trail smoke and fall away, and their crews' parachutes open.
  - Ships list, smoke and sink, and their crews row away.
  - Ground guns are knocked out in debris and dust.
  - There is no blood and no fire on people.

  It stays a built-in adult game that kid mode sees only once approved.

### D2. Aircraft, ships and ground targets (invented types, real-looking)

Every type is invented and painted plan-view, as a WWII recognition chart would show it, but matches no real model:

- **The player's plane, the *Swift*:** a single-engine fighter with tapered wings, a bubble canopy and a big three-blade propeller. It has five bank frames, a propeller disc in three blur frames, roll frames, a damaged state with a smoke stain, and paint schemes by tint (sea grey, olive, desert, night, natural metal, and a polished silver for the bonus).
- **Armada aircraft:**
  - *Hake*: a light fighter that flies in Vs and lines;
  - *Corvid*: a twin-engine heavy fighter;
  - *Skua*: a gull-winged dive bomber that swoops;
  - *Marlin*: a float plane that orbits;
  - *Bulwark*: a four-engine bomber, big, with turrets as parts;
  - *Albatross*: a six-engine flying boat, the 40-second set piece;
  - *Nightjar*: a night fighter that homes.
- **Armada ships and boats:**
  - patrol boats;
  - torpedo boats;
  - armed freighters;
  - flak barges;
  - river gunboats;
  - armoured barges (shelled: only a strike cracks them);
  - an escort carrier;
  - an icebreaker cruiser;
  - destroyers;
  - the flagship dreadnought.
- **Ground targets:**
  - coastal guns in cliff casemates;
  - pillboxes;
  - flak guns;
  - searchlight towers;
  - rail guns;
  - armoured cars on roads;
  - crane guns on the docks.
- **Pickups:**
  - supply canisters on parachutes, coloured by weapon;
  - ammo tokens (the old P chips);
  - squadron badges for score;
  - the strike token (the bomb);
  - a wingmate flare;
  - an armour plate (a shield pip);
  - **gold wings**, the hidden medal, one per stage.

### D3. Gameplay, re-dressed (the library's systems, unchanged in kind)

| Old | New | Library change |
| --- | --- | --- |
| `spread` seeds | **Machine guns**: a widening fan of tracer | Data only |
| `lance` beam | **Heavy cannon**: slow, piercing shells | Data only |
| `bees` sparks | **Rockets** that turn gently onto targets | Data only |
| Bomb | **Squadron strike**: a flight of friendly bombers sweeps over (a look passing above, data), the screen-clearing shock and a short shield | `tuning.bomb.flyover` (a look and a time), optional |
| Barrel roll | Barrel roll (the plane's roll frames) | None |
| Wingmates (birds) | Two escort fighters | Data only |
| Enemies "pop into gears" | Planes **wreck**: a 1.2 s fall, turning and shrinking with smoke, then a `chute` for crewed types. Boats and ships **sink**. Ground targets leave **debris** | `enemy.death` gains `wreck` and `sink`. The effects for armour plates, a boss going down and a continue become data (`tuning.fx`), defaulting to today's `gears`, `boom` and `gears` so the fixture is unchanged |
| The boss's pilot under an umbrella | The crew's parachutes (a plane), or a boat lowered (a ship) | `boss.pilot` becomes `boss.crew: { look, leave: "float" \| "chute" \| "boat" }`, `float` by default |
| Golden feathers, callsigns, hangar colours | Gold wings; callsigns *Kestrel, Ranger, Swift, Comet, Falcon, Badger, Lark, Tempest, Rook, Lancer, Gannet, Piper*; paint schemes | Data only |
| Brass-and-wood side panels | Riveted instrument panels: dials for the chain, a fuel-style power gauge, a stencilled score | Data and images |
| Text | Roles: `title` and `heading` stencil, `menu` and `hud` condensed, `story` typewriter, `body` condensed | The shooter runtime sets `role` on its texts |

Everything else holds:

- lives as shield pips, unlimited continues from checkpoints, and helper mode offered once after the third continue in a stage;
- the chain, ranks and high scores;
- every screen, with a way back from each;
- the save (its version goes up);
- the pilot, the stage check, the depth report, the bands, the beats, variety and the curve.

`tuning.fx`, `death: wreck | sink`, `crew` and `flyover` each get library tests on the fixture. With them absent, the fixture's golden scene hashes don't change.

### D4. The stages (the ideas carry over; the places change)

The six signatures, the boss kinds, the set-piece kinds, the challenge curve and the bands were all proved in 13b, so they stay. Each stage gets a new place, enemy mix, hazard dressing, set piece and boss, and layouts are re-cut where the new place needs it (a fjord is narrower than a canyon). The tile codes stay; only their themes change.

| # | Stage | Ch. | Place and look | Enemy mix | Hazard / moving terrain | Signature | Fork | Set piece | Boss (kind, tests) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Gull Point** | 1 | Grey-green sea, a harbour town with slate roofs, piers, a lighthouse, morning haze | Hakes in Vs and lines, patrol boats, flak barges | A swing bridge opening, a freighter crossing | `formation` | (none: two lanes round the lighthouse) | **The convoy**: armed freighters steaming up under you (8 guns) | **The escort carrier *Saltjaw*** (`carrier`): it launches Hake flights, and wiping a flight knocks off a deck-gun plate |
| 2 | **Kessel Fjord** | 2 | Dark cliffs over a narrow fjord, a rail line on a ledge, waterfalls, snowcaps on the tops | Cliff guns in casemates that open, Skuas (`swoop`), torpedo boats | Cliff walls; sliding boom nets; a rail bridge | `walls` | East arm (supply cache) or west arm (the gold wings' cracked casemate) | **The fjord run**: low and fast through the narrows (scroll 2.5) | **The rail gun *Thunderbore*** (`burrower`): out of tunnel mouths on either side while the cliffs close in |
| 3 | **Saltreed Delta** | 3 | A brown estuary in rain and fog, reed beds, channels, stilt villages | Armoured barges (shelled), Marlins (`orbit`), gunboats on pontoons | Fog banks hiding pillboxes (with glints); pontoon movers | `bomb` | Reed channel (strike tokens) or open water (badges) | **The river convoy**: barges and gunboats crossing the estuary | **The Bastion**, a concrete river fort (`shell`): a strike cracks its armoured roof when the blast doors open |
| 4 | **Rimefast Shelf** | 3 | A snowy coast and glacier, then dark sea crowded with pack ice | Flak on floes, Corvids (`dive`), icebreaker launches | **High-level bombs** falling in lanes with their shadows first (the old icicles); drifting floes | `floes` | Over the glacier (bomb lanes, badges) or along the sea (floes, a canister) | **The floe field**: a fight among a dozen floes, each with a gun | **The icebreaker cruiser *Hailstrand*** (`floe`): its berg splits as you hit it |
| 5 | **Ashmoor Docks** (night) | 4 | An industrial port at night: dry docks, cranes, warehouses, rail yards, searchlights and flak | Nightjars (`turn`), crane guns, flak towers, searchlight towers | **Searchlight beams** (a roll passes through), **flak bursts** on a timetable (the old vents), sliding gantries | `roll` | Over the warehouses (flak, the gold wings) or along the dock (guns on rail cars, a canister) | **The Albatross**: a six-engine flying boat passing under you for 40 s (12 parts) | **The flak tower *Watchfire*** (`spinner`): roll through its sweeping searchlights to its gun gaps |
| 6 | **Corvane's Anchorage** (finale) | 5 | Above the clouds at dawn into a storm, then the Armada's fortified harbour: gantries, breakwaters, the fleet at anchor | Everything before, remixed, plus Bulwark bombers (`bloom` turret fire) | Lightning; gantry girders (solid); barrage balloons as falling hazards' telegraphs | `remix` | Three ways in: through the gantries, the storm side, or along the breakwater | **The climb**: threading the dry-dock gantries | **The dreadnought *Ironcrown*** (`tower`): five phases, one per earlier idea (its fighter flights, the harbour walls closing, an armoured turret only a strike cracks, drifting hulks as floes, searchlights), then the ending |
| — | **Moonlight Run** (bonus) | 5 | Night over the whole coast, moonlight on the sea, the six lights burning | The hardest waves, remixed | Every hazard, briefly | `chain` | Two | **The gauntlet** | **The Armada's ace in the *Black Kestrel*** (`gunship`), a rematch; reward: the polished-silver Swift |

**Look per stage** (muted and period):

- Gull Point: grey-green and slate, with white surf.
- Kessel Fjord: basalt, dark water and snow.
- Saltreed Delta: ochre, olive and rain-grey.
- Rimefast Shelf: white, blue-grey and black sea.
- Ashmoor Docks: sodium orange and blue-black, with searchlight white.
- Corvane's Anchorage: dawn gold to storm slate, then iron grey.
- Moonlight Run: navy and silver.

Bullets are warm tracer streaks and dull flak orbs with a soft dark ring, so they read on any ground without glowing like candy.

### D5. How the art gets made (no downloads)

| Option | For | Against |
| --- | --- | --- |
| **A. Painted by a script into PNGs** (recommended) | Gradients, soft shadows, weathering, panel lines and real texture: the only option that can look real. Deterministic and reproducible. It proves the image path the AI will use in session 15 | The most work: a small painting library and a painter per type |
| B. Detailed vector shapes only | No platform work for images | No gradients or texture, so it still reads as vector art. It doesn't prove images |
| C. CC0 packs the owner downloads | Fast | Few CC0 WWII top-down packs, inconsistent styles, licences to check one by one, and the art isn't ours |

**The recommended pipeline** (`games/sparkwing/tools/paint/`, run by `pnpm sparkwing:paint`):

- **The painting kit** (`kit.ts`, plain TypeScript on a `CanvasRenderingContext2D`):
  - seeded noise;
  - layered gradients;
  - soft drop shadows;
  - panel lines and rivets along paths;
  - weathering (exhaust streaks, chipped paint, salt stains);
  - camouflage masks from noise blobs;
  - specular highlight bands;
  - a plan-view aircraft builder from parameters: fuselage profile, wing planform with taper and sweep, tailplane, engines and nacelles, canopy glass with reflections, propeller disc, guns, markings;
  - a ship builder: hull plan, decks, superstructure blocks, turrets, funnels, wake and foam;
  - terrain texture painters, all seamless at 256 px: sea at three depths with swell and glints, surf, sand, grass, crop patchwork with hedgerows, ploughed earth, forest canopy, reeds, mud, rock and cliff, snow, ice, pack ice, concrete, slate and tile roofs, rail and road, dock planks.
- **Painters per sheet:** fighters, bombers, ships, boats, ground, pickups, decals (houses, trees, craters, piers, cranes, haystacks, rail cars), panels, the title art, story panels and paint masks. Each writes a PNG, an `images.json` fragment and its frames.
- **The runner** opens headless Chromium (Playwright, `--disable-gpu` for the same pixels every run), runs each painter on a canvas, reads the PNG back and writes it to `games/sparkwing/assets/`. The files are committed. A test checks that the manifest hashes match the files and that the total is under 12 MB, and a `--check` mode repaints and compares hashes.
- **Size and resolution:** native 40 px a tile. Fighters are about 64 × 64 px, the *Bulwark* about 200 px, ships up to 160 × 600 px, cut into parts that match the boss parts. Expected total: about 6 to 9 MB.

The painters are Sparkwing's tools, not library code. The painting kit could move to `game-lib/tools` for session 15 if that session wants it, but this plan doesn't move it.

### D6. The look checkpoint (before any game logic changes)

After the platform (Parts A and B) and the painters, and before step 11, contact sheets go to `.forge/sheets/`:

- `sparkwing13d-stages-1.png` to `-3.png`: each stage's strip at 20%, 50% and 80% of the way, with sample sprites, bullets, effects, decals, low and high layers, and the HUD panels. It uses a static strip per theme on the 2D dev page, as 13b's look checkpoint did.
- `sparkwing13d-aircraft.png`: every plane in every frame (banks, roll, damaged, flash), with its shadow at three lifts, on sea and on land, with the paint schemes.
- `sparkwing13d-ships.png`: ships, boats, boss parts and ground targets.
- `sparkwing13d-title.png`: the title screen, a story panel, the stage intro, results and pause, all with the new lettering.
- `sparkwing13d-old-vs-new.png`: Lumi and Tansy baseline against now (they should be identical), and old against new Sparkwing.

The session looks at them itself, fixes what's off, and then **stops for the supervisor's review** before the shooter data is rewritten.

### D7. Sounds and music

`scripts/make-sounds.ts` gains period sounds, all CC0 and recorded in `LICENSES.md`:

- `prop` (a short engine pass);
- `guns`;
- `cannon`;
- `rocket`;
- `flak`;
- `boom-ship`;
- `splash-big`;
- `siren` (a short rising warning);
- `radio` (a click and a hiss).

Six new music loops in a period voice: a snare-drum march, low brass by filtered saw stacks, a string pad, and a quiet piano for the story. The names are `ww-coast ww-fjord ww-delta ww-ice ww-docks ww-storm`, plus `ww-boss` and `ww-title`. Like 13b, they are 16 kHz mono, at most 4 MB in all, and each ends where it starts. The old `sky-*` loops stay in the library for AI games. If the owner wants richer music, CC0 loops they download swap in by name (question 7).

### D8. Data and files

The same files as 13b, rewritten:

- `world`, `stages/*.json` (7), `enemies`, `patterns`, `weapons`, `bosses`, `story`, `tuning`, `hangar`;
- `looks.json` (now image looks plus small vector parts, about a third of today's 387 KB);
- `tiles.json` (textures and soft edges);
- `backgrounds.json`;
- new: `images.json` and `style.json`;
- `text.json`;
- `assets/*.png`.

`src/main.ts` stays one line, and `tools/` keeps its stage builders (re-cut per stage) beside the new `paint/`.

---

## Tests

**Kid mode and the boundary** (rule 3), each a Vitest test:

1. The 2D check: `decals` with an unknown look, non-finite or out-of-range numbers, or over the cap are dropped and counted. A level without decals is unchanged. An unknown text `role` is dropped and counted and the text shows as body.
2. The package check:
   - refuses a look, theme, background or decal naming an unknown image;
   - refuses an image naming a missing asset, a wrong-kind asset or a frame outside its grid;
   - refuses an unused image asset;
   - refuses a PNG over a size or pixel limit, an animated PNG, bytes that aren't a PNG, and a declared size that doesn't match;
   - refuses pixel rows breaking the format or the no-sentences rule;
   - refuses an asset of an unknown kind.
3. The GLB check: refuses an external `uri`, a disallowed extension (Draco), triangles or textures over the limit, a broken container and a missing clip, and passes the generated test model.
4. The shell: a kid-made `createPackage` or kid refine with an `image` or `model` asset is refused. An adult-made one is stored, and kid mode sees it only once approved and loses it when un-approved.
5. `builtin-sparkwing`: not found in kid mode until approved, playable once approved, hidden again once un-approved (13b's shell test, kept). `games:e2e` plays the remade game in kid mode.
6. The game page CSP strings are unchanged (exact match), and the page never builds a URL from a package asset other than a `blob:` (a test on the image loader with a fake `createImageBitmap`).
7. Fonts: a style naming a font outside the built-in set is refused by the schema; every built-in font name but `rounded` names files that are in the library, and nothing else is there but the licence; the made fonts match their script byte for byte, and every file is whole (checksum, tables) and covers the letters a game writes.
8. Prompts: the kid-mode content rules are pinned, and the adult note has no "cartoon" (C2).

**Platform:**

- Golden scene hashes for Lumi, Tansy and the shooter fixture (decision 9), unchanged after every commit.
- The images schema and the pixel-image decoder (rows to RGBA).
- `style2d` defaults.
- With no style file, the tile, aerial and top-down painters call today's outline and highlight (fake Pixi), and `drawTexts` builds today's exact style object.
- Image shapes in a look: frames per state, flip, tint and silhouettes.
- Texture fills line up across chunk seams (world-space matrix).
- Decals bake into chunks, and a tile edit redraws one chunk with its decals.
- `pixel.size` renders through a render texture at 1/size.
- 3D: every existing surface kind paints the same pixels (hashes); each new kind paints, tiles seamlessly and has a bump map; moods resolve to their values; no mood is today's values; a package glTF model loads from bytes and instances (the generated model, on the 3D test page).

**The shooter library additions** (on the fixture): `death: wreck` and `sink`, `tuning.fx`, `boss.crew` with each `leave`, the strike `flyover` and text roles. With none of them set, the fixture's scenes are byte-identical.

**The game:** as 13b:

- every stage cleared with and without the assist;
- every fork side flown and every gold wings found;
- the whole game from a fresh save;
- every stage in its band, beats, variety and the curve;
- the save under 2 KB, and an old-version save a fresh start;
- the assets under 12 MB, with hashes matching.

## Gates (before the report)

- `pnpm check`.
- `pnpm games:build` and `pnpm games:test` (all four games; `--full` for Sparkwing's `game` run).
- `pnpm games:walk` for whizzwood, lumi, tansy and sparkwing, normal and `--throttle 6 --fps 5`.
- `pnpm games:fps sparkwing`: p95 well under 16.7 ms, aimed at 12 ms or less, and at most 1% of frames over 20 ms, at 1x and 4x CPU. Measured at the busiest wave of each stage, every boss, the convoy, the Albatross and the floe field. The image decode time at level start is printed.
- `pnpm games:fps lumi` and `tansy`: no worse than before (the same numbers within noise).
- `pnpm games:e2e`.
- `pnpm games:shots` for all four games, with `--compare` against the baselines for Lumi and Tansy (identical) and Whizzwood (identical at the same build).
- Contact sheets written and looked at.
- **Lumi, Tansy and Whizzwood unchanged:** no data file of theirs is touched, the golden scenes hold and the screenshots are identical. Whizzwood's data and `game-lib/src/racing/` are session 12's, so this session leaves them alone even where a 3D change could use them.

## Docs

- `game-lib/GUIDE.md`:
  - the style section (C1);
  - images and `style.json`;
  - decals;
  - the new effects and text roles;
  - the shooter's `wreck`, `sink`, `crew`, `fx` and `flyover`;
  - glTF models, the surfaces, `wear`, `saturation` and moods in the 3D look section;
  - the asset kinds and limits.
- `.claude/CLAUDE.md`:
  - a decisions bullet for 13d (images, style options, fonts, glTF, surfaces and moods, the AI's style, kid mode's rule on pictures);
  - the Sparkwing line rewritten for the remake;
  - the repo map (`games/sparkwing/tools/paint/`, `assets/library/fonts/`);
  - `pnpm sparkwing:paint` and `games:shots --baseline/--compare` in Commands.
- `docs/decisions.md` (newest first).
- `docs/design.md`: art styles, and the fourth reference game as remade.
- `docs/architecture.md`: images and models reach the engine only through the adapters from bundle bytes, and the font set lives in the library.
- The 13d box in `game-quality-plan.md` stays unticked.

## Build order (small commits, `pnpm check` green after each, pushed per milestone)

1. `docs: session 13d plan` (this file). **Stop for review.**
2. `test:` golden scene hashes for Lumi, Tansy and the shooter fixture. `feat(scripts):` `games:shots --baseline/--compare`. Baselines taken for Lumi, Tansy, the shooter fixture and Whizzwood (into `.forge/baselines/`, not committed).
3. `feat(game-lib):` the `images` schema, PNG and pixel-image checks, image shapes, `texture` and sheet tiles, `image` background layers, level decals, text roles, `style2d`, the new effect names, and the package and scene checks with tests 1 and 2.
4. `feat(shell):` kid-made bundles can't carry `image` or `model` assets (test 4).
5. `feat(adapter-pixi):` image loading and drawing, silhouettes, texture fills and soft edges in the three painters, image backgrounds, decals, the style options (outline, highlight, rounding, eye, text roles and fonts, pixel), and the new effects. Baselines compared after each commit.
6. `feat(assets):` the font set: DejaVu from the OS image's build, and Forge Stencil and Forge Pixel written by `scripts/make-fonts.ts`; the PixiJS renderer loads the style's fonts from the library.
7. `feat(game-lib):` the GLB check and `gltf` model entries. `feat(adapter-babylon):` loading from bytes. New surfaces, `wear`, `saturation` and moods. Whizzwood compared, and texture hashes checked.
8. `feat(ai-service):` the plan's style, the hint, the mode notes and the tests. `docs(game-lib):` the style section of the guide.
9. `feat(games):` the Sparkwing painting kit and painters, `images.json`, `style.json`, themes, backgrounds and the sounds and music.
10. **Look checkpoint** (D6): sheets written, looked at, fixed, then **stop for the supervisor**.
11. `feat(game-lib):` the shooter's `wreck` and `sink`, `fx`, `crew`, `flyover` and text roles, with the fixture tests.
12. `feat(games):` Sparkwing remade: the manifest, text, story, enemies, bosses, weapons, hangar, the title and story scenes, and stage 1, passing the bot and its band. Then stages 2 to 6, each in its own commit and each passing before it is pushed. Then the Moonlight Run, the ending and credits.
13. `feat(scripts):` shots, fps and walk for the remade screens. The e2e and shell tests (test 5).
14. `docs:` the guide, CLAUDE.md, decisions, design and architecture.
15. Every gate, the sheets looked at, pushed, GitHub Actions green, then the report.

## Not this session

- **Generated art and the art check** (session 15), and the AI making packages with images (session 14). The AI can name a style now, but can't make a PNG.
- **WebP and audio formats beyond today's.**
- **Model packs** (B3): left for 13c to name, with the owner downloading them.
- **Exponential fog** (still linear, as in session 12).
- **Portraits of the cast.**
- **Restyling Lumi, Tansy or Whizzwood.** They keep their cartoon look, which is now a choice.

If time runs short, the Moonlight Run's new boss art is cut first: it reuses the *Nightjar* art at a larger size. A stage, a screen, the checkpoint or a kid-mode test is never cut.

## Risks

| Risk | What we do |
| --- | --- |
| Script-painted planes still look like clip art | The checkpoint comes before game logic. The painters get rounds of fixes against the sheets, the bar being a period recognition chart: light from the top left, soft shadows, panel lines, weathering. If they fall short, the owner is asked about option C (packs) for the planes only |
| Images cost frame time or memory on the handheld | Frames are cut once, bullets stay pooled, decals are baked into chunks, and the pixel limit is 16 MP. `games:fps` runs at 4x, and the decode time is printed |
| Byte-for-byte proof breaks on unrelated noise (antialiasing, timing) | Baselines are taken on the same machine, build and seed. If a diff appears, it is fixed in code, not by raising the tolerance |
| Session 12 changes Whizzwood mid-session | Its baseline is retaken at the same game build before comparing. This session edits no racing or Whizzwood file |
| A real insignia or real plane slips in by likeness | Invented planforms from parameters, invented emblems, a review at the checkpoint, and this list of what to avoid in the guide |
| The session is very large | The build order keeps each step shippable. The platform (steps 2 to 8) is useful on its own even if the game slips |

## Questions for the owner (each with a recommended default)

**Answered 2026-12-14:** the owner took every recommended default below ("go with your best recommendations, as this is just a reference game"). Question 6 was changed the same day: nothing is downloaded (see below).

1. **Name and cast.**
   - Recommended: *Sparkwing Squadron* as the title, with the pilot Wren Ashby, Squadron Leader Isa Morrow, Chief Hollis Brand and the wingmates Dutch and Penny.
   - The country is Halcyra, the enemy the Iron Armada under Admiral Corvane, and the plane the *Swift*.
   - All renames are `text.json` changes.
2. **Setting.**
   - Recommended: a made-up 1940s coast with a rogue fleet as the enemy, so there is no real nation, war, battle or leader, and no flags or ideology.
   - The alternative is a made-up war between two made-up nations. It means more story, and is closer to real history than this game needs.
3. **Era details.**
   - Recommended: propeller aircraft only (no jets), plus warships, flak, searchlights, barrage balloons, the convoy and rail guns.
   - There are no real plane types, ships, battles, insignia or camouflage names. Radio-and-briefing story panels, with no portraits.
4. **How real-looking.**
   - Recommended: painted, detailed and top-down at native resolution, with soft shadows, panel lines, weathering and a muted period palette.
   - The alternative is chunky pixel art at 3x (closer to the arcade, and simpler to paint), which the platform supports either way.
5. **Should a child still find it friendly?**
   - Recommended: yes in what happens, no in how it looks. It looks like a real air war: smoke, flak, sinking ships. But nobody is shown hurt: crews parachute and row away, and the finale ends in a surrender, not a sinking with all hands.
   - Content `{ scary: 0, violence: 2 }`, an adult game kid mode sees only once approved.
   - If you'd prefer `violence: 1`, the wrecks become "forced down" (planes glide away smoking) and nothing sinks.
6. **Fonts.**
   - **Changed 2026-12-14** (the owner: "this won't be possible in the future so the session needs to work with whatever fonts it can"). There is no download step and no `.forge/downloads/fonts/`.
   - The set is the OS image's DejaVu faces, copied from its build into the library, and two fonts Forge draws itself (Forge Stencil and Forge Pixel). Sparkwing's title and stage titles are painted as images. See "The built-in font set" above.
7. **Music.**
   - Recommended: new script-made period loops first.
   - If you want richer music, three or four CC0 orchestral or march loops you download (OpenGameArt, CC0 only) swap in by name.
8. **3D model packs.**
   - Recommended: none now. 13c names a small Poly Haven set (CC0) when it needs props.
   - That will need your yes to grow the library past about 6 MB.
9. **Difficulty.**
   - Recommended: unchanged from 13b. That means shield pips, unlimited continues from checkpoints, and helper mode offered once after the third continue in a stage.
