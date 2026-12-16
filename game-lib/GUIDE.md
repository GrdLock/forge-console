# The Forge game library: a guide for making games

This guide is for the AI that writes game packages (and for anyone reading one). A game is **data plus a few lines of code** on top of this library. The library holds the systems; you choose and tune them. Everything here is checked: if a rule below is broken the package is refused before it is stored or played.

Status: library version `1.5`. The first family is the **2D platformer** (reference game: `games/lumi/`, *Lumi and the Lost Lanterns*). A game that fits no family is written with `defineGame` ("Games of your own"). Racing (3D, reference game `games/whizzwood/`) and the top-down adventure (reference game `games/tansy/`) have their own sections below.

## A package is a folder

```
games/<id>/
  forge-game.json        the manifest (below)
  text.json              every word a player can see, by key
  data/*.json            levels, looks, tiles, backgrounds, tuning, map, shop, story
  src/main.ts            the few lines of code
  assets/                optional pictures and sounds (base64 in the bundle)
```

`node scripts/games-build.ts games/<id>` (or `pnpm games:build`) checks it and writes a **bundle** (`.forge/games-built/<id>.forge.json`): one JSON value with the manifest, text, data, sources, the compiled `game.js` and the assets. The shell stores and plays bundles.

### The manifest (`forge-game.json`)

```json
{
  "format": "game/1",
  "id": "lumi",
  "title": "game.title",
  "description": "game.description",
  "dimension": "2d",
  "family": "platformer",
  "library": "1.1",
  "entry": "src/main.ts",
  "modules": [{ "path": "src/main.ts" }],
  "data": {
    "data/looks.json": { "schema": "looks" },
    "data/tiles.json": { "schema": "tiles" },
    "data/levels/1-1.json": { "schema": "platformer.level" }
  },
  "assets": {},
  "save": { "maxBytes": 4096 },
  "content": { "scary": 0, "violence": 0 }
}
```

- `title` and `description` are **text keys**; `text.json` must have them as `game.title` and `game.description` (and the manifest's values must equal them).
- Every file in `modules` and `data` gets its sha256 added by the build. Don't write hashes by hand.
- `madeIn` is never yours: the shell sets it.
- Data schemas you can name: `looks`, `tiles`, `backgrounds`, `platformer.level`, `platformer.tuning`, `platformer.world-map`, `platformer.shop`, `platformer.story`.
- Limits (over a limit is refused, not trimmed): code 200 KB, one data file 256 KB, `text.json` 64 KB and 2,000 keys, assets 20 MB, the bundle 32 MB.

### `text.json`: words only live here

A flat object of `key: string`. Keys look like `level.1-1.title`, `ui.start`. **No code or data file ever holds a sentence**: they hold keys. In kid mode the shell runs the strict filter over every string in `text.json` (and the title and description) before play, so write what a child may read. The player's name for the game is `game.title`; keep names in `text.json` only so they can be renamed.

Text with a number in it takes arguments: `"ui.lanterns": "Lanterns {0} of {1}"`, and the game passes numbers (never strings) as the arguments.

## The code (`src/main.ts`)

A platformer's code is one line:

```ts
import { definePlatformer } from "forge:lib";

export default definePlatformer({ player: "lumi", intro: "intro", ending: "ending" });
```

- `player`: the look id of the player (in `looks.json`).
- `intro` / `ending`: names of story sequences (in `story.json`); optional.

What the code may do is checked by a static scan (kid mode and adult mode alike):

- imports only from `"forge:lib"`, `"forge:lib/<system>"` and relative paths that stay inside the package;
- none of these anywhere (as a name, a property or a string): `eval`, `Function`, `globalThis`, `self`, `window`, `document`, `constructor`, `prototype`, `__proto__`, `postMessage`, `importScripts`, `fetch`, `XMLHttpRequest`, `WebSocket`, `Reflect`, `Proxy`, `with`, `debugger`;
- no template literals, no regular-expression literals, no `import()`;
- **every string literal must be a text key from `text.json`, a short id** matching `^[a-z0-9._:-]{1,40}$`, a `#rrggbb` colour or the empty string. So you can't build sentences in code.

The code runs in a worker under SES with a fixed 60 Hz step, deterministic for a seed (no clock, no `Math.random`: the library gives a seeded random). A step over 8 ms 30 times in a row, or once over 250 ms, stops the game. (The one step that sends a new level, a race or a world is allowed 4 s and is not counted, since building it happens once; every other step must stay small.)

## What may reach the screen (the scene boundary)

The game's worker sends scenes; the page checks every one. Anything not allowed is dropped and counted as a fault; over 600 faults ends the play ("This game stopped.").

- **Text**: only by key from `text.json`, with number or key arguments. Size 6 to 160 px.
- **Looks**: only ids in `looks.json`. **Themes** only in `tiles.json`, **backgrounds** only in `backgrounds.json`.
- **Sounds and music**: only the package's own assets or the built-in library:
  - sounds: `boing ding fall gate-open go hurt jump lap-bell lose pickup pop sparkle swoosh win`
  - music: `forest-walk happy-tune surf-rock`
- Numbers are finite and bounded; per-frame caps (1000 sprites, 64 texts, 32 effects, 16 sounds, 32 HUD icons).
- Effects: `dust sparkle pop confetti splash flash puff rain snow drip`.
- Colours are `#rrggbb` (or `$tint` inside a look).

## Art style: pick one from the request

The look of a game comes from the request. Cartoon is one choice, never the default: "a 1942 air war" is realistic and period, "an 8-bit dungeon" is pixel art, "a haunted manor" is dark. The plan step names the style (`cartoon realistic gritty pixel painterly dark minimal custom`) and the build follows it. Kid mode's rules are about what happens in a game, not how it looks: any style is fine in kid mode.

| Style | 2D | 3D |
| --- | --- | --- |
| Realistic and period | Pictures (`images.json`), `style.json` with `tiles.edges: "soft"`, `outline: 0`, `highlight: false`, `eye: "none"`, `fx: "period"`, `condensed`, `stencil` or `serif` lettering without outlines, a muted palette | Real surfaces (`concrete plaster rust cobble`), `wear` 0.2 to 0.4, `overcast` or `dusk`, the game's own models |
| Gritty and industrial | Dark textures, rust and concrete pictures, low-contrast themes | `rust concrete gravel`, `wear`, `gloom` or `storm`, `saturation` 0.7 |
| Retro pixel art | `pixels` images or sheets with `smooth: false`, `pixel.size` 3, the `pixel` font, a 16-colour palette | The Low tier's look: `grain` 0, primitives, flat colours |
| Painterly and storybook | Soft textures, `serif` or `display` lettering, gentle outlines | `bright` or `dusk`, `fabric`, `wood`, `bark` |
| Dark and moody | Dark themes, darkness with lights, `display` lettering | `night` or `gloom` |
| Minimal and flat | Vector shapes, no highlight, `outline: 0`, `plain` lettering | `painted`, `bright` |
| Cartoon | Everything as it is with no `style.json` | Everything as it is with no `mood` |

**Palettes.** Pick five to eight colours that belong together and keep to them: muted greens, greys and khaki for a period war; rust, soot and sodium orange for industry; two inks and paper for noir; a 16-colour palette for pixel art; bright primaries only for cartoon. At 40 px a tile, a look reads by its silhouette and two or three tones: a light top, a mid body and a dark underside.

**Examples that aren't all cute** (all made up; never copy a reference game, and reference games are not templates):

- a noir rooftop chase, a platformer in two inks and rain, `serif` titles, `eye: "none"`;
- a WWII bomber escort, a shooter with painted aircraft sheets, sea and coast textures, `stencil` headings, flak and smoke;
- a pixel-art dungeon, an adventure of `pixels` images, `pixel.size` 3 and the `pixel` font;
- a rust-belt rally at dusk, a racer on `asphalt` and `gravel` with `wear` 0.4 and `mood: "dusk"`;
- a bright cartoon bakery, today's defaults.

**Never** draw a real insignia, national marking, flag, logo or brand, and never copy a character from another game, film or book: invent your own markings and people.

### Pictures (`images.json`, schema `images`)

```json
{
  "fighters": { "asset": "fighters", "grid": [96, 96], "scale": 40 },
  "sea": { "asset": "tex-sea", "repeat": true },
  "key": { "pixels": { "palette": { "k": "#1b1b1b", "y": "#e8c547" },
           "rows": ["..kk..", ".kyyk.", "kyyyyk", "..kk.."] }, "scale": 8, "smooth": false }
}
```

- `asset` names a manifest asset of kind `image` (a PNG in `assets/`). `grid` cuts it into frames, numbered left to right, then top to bottom. `scale` is its pixels per tile (40 draws it at its own size); `smooth: false` keeps hard pixels; `repeat` marks a seamless texture for fills and backgrounds.
- `pixels` is pixel art as data: up to 16 palette letters (`.` is clear) and up to 64 rows of 64.
- Use a picture in a look as a shape, `{ "t": "image", "img": "fighters", "frame": 3, "x": -1, "y": -2, "w": 2, "h": 2, "tint": true }` (x, y, w, h in tiles like other shapes; `tint` multiplies it by the sprite's tint, for paint schemes), and give a part flipbook frames per state with `"frames": { "idle": { "list": [0, 1, 2], "fps": 12 } }`. Hit flashes and shadows of pictures work like those of vector looks.
- A tile style may take `"texture": "<image>"` (a seamless picture fills the tile in world space, so seams line up). A background layer may be `{ "kind": "image", "image": "<image>", "factor": 0.2, "height": 0.6 }`.
- Limits: PNG only, no animation, at most 2048 px a side and 4 MB a file, 128 picture files and 16 million pixels in all, 512 entries, 16 frames a state. Every picture file must be used by an entry; anything else is refused. **You don't write picture or model files when you make a game**: Forge repaints your vector looks in the game's medium and its artists draw or sculpt the hero and the rest of the cast from them (session 15). So give every look its real proportions, its own silhouette and separate parts for what moves (head, arms, legs, tail): the drawing that stands in for it keeps those parts, their size and their turning points. In a kid-made game each of those pictures is checked first; one that fails is left out and the vector look shows.

### The drawing style (`style.json`, schema `style2d`)

Every field is optional, and a missing one is the old look:

```json
{
  "tiles": { "outline": 0, "highlight": false, "rounding": 0, "edges": "soft" },
  "eye": "simple",
  "text": {
    "title": { "font": "stencil", "size": 1.2, "color": "#e9dfc4", "outline": null,
               "shadow": { "color": "#1a1712", "x": 2, "y": 3, "blur": 2 }, "caps": true, "spacing": 3 },
    "body": { "font": "condensed", "weight": 600, "outline": { "color": "#14120e", "width": 2 } }
  },
  "pixel": { "size": 3 }
}
```

- `tiles.outline` is the outline width in px round blocks, planks and switch blocks (old look 3, 0 none); `highlight` the light strip on top edges; `edges: "soft"` draws raised ground in aerial levels without a dark outline.
- `eye`: `cartoon` (the old white eye with a pupil), `simple` (a dark dot) or `none`.
- `fx`: `cartoon` (the old look: bright puffs with a highlight, star sparks, rings and a white hit flash) or `period` (a hot core going to soft black smoke, embers and falling pieces, a glint for a sparkle, a short warm hit flash). Pick `period` for any realistic, gritty or war game.
- `text` styles each text role: `body title heading menu hud story small`. Fonts come only from the built-in set, `rounded plain serif mono condensed stencil typewriter pixel display`; a package can't bring a font. `stencil` is a heavy stencilled capital (lower case draws as capitals), `pixel` a 5x7 pixel face (crisp at sizes in steps of 8 px), `condensed` and `display` are poster and title faces; the others are DejaVu Sans, Serif and Mono. Lettering that must look a particular way, such as a game's title, can be painted as an image instead.
- `pixel.size` (2 to 6) draws the world at that many screen pixels per art pixel; the HUD and text stay sharp.
- Level scenes may carry `decals` (looks laid once on the level: houses, craters, piers), and effects include `flak debris smoke-trail water-column chute`.

## Data

### Strings in data files

Data can't reach the screen, but strings in it are still limited to ids, names and colours: `^[A-Za-z0-9$#][A-Za-z0-9._:$#-]{0,63}$`, no spaces or punctuation. (Level `rows` are exempt; the level schema checks them.)

### `looks.json`: vector art as data

A map of `lookId -> look`:

```json
{
  "heart": {
    "size": [0.4, 0.8],
    "shadow": false,
    "float": 0.05,
    "parts": [
      { "shapes": [
        { "t": "circle", "x": -0.15, "y": -0.5, "r": 0.18, "fill": "#ff5e7e", "stroke": { "color": "#7a1f3a", "width": 0.05 } },
        { "t": "eye", "x": 0.1, "y": -0.6, "r": 0.1 }
      ], "pivot": [0, -0.4], "anim": { "idle": { "sy": [0.05, 4] }, "run": { "rot": [0.2, 12] } }, "z": 0 }
    ]
  }
}
```

- Origin is the feet (bottom centre); **y is up as negative** inside a look; units are tiles. `size` is half-width and height.
- Shapes: `ellipse`, `circle`, `rect` (optional `r` corner radius), `poly` (`pts` flat list), `line` (`pts`, `color`, `width`), `eye` (blinks and looks the way the sprite faces).
- `fill` / `stroke` are `#rrggbb` or `$tint`; `tint` on the look is the default tint.
- States: `idle run jump fall hurt hit attack special sleep happy kick block crouch throw down`. A part's `anim` per state is a wiggle: `rot`, `x`, `y`, `sx`, `sy` each `[amplitude, frequency]`, plus `hold` (a fixed rotation in radians) and `at` (a fixed move `[x, y]` in tiles): those two make a pose.
- **Poses**: a figure seen big (a fighter, a boxer, a goalkeeper) is built of limbs, each a part with its `pivot` at the joint: back arm, back leg, body, head, front leg, front arm. It faces right. Give every state it uses a clear pose: a limb hangs down at `hold` 0, about -1.5 reaches forward level and -2.6 reaches up. So `attack` is the front arm at -1.5 with the body turned a little, `kick` the front leg at -1.4 and the body at 0.25, `block` both arms at -2.3, `crouch` body, head and arms moved down by `at`, `hurt` the body at -0.3, `down` all of it low. A pose that can't be told from idle at a glance is missing.
- Up to 16 parts of 24 shapes each. Use a few good shapes rather than many: it looks better and draws faster. In the cartoon style, outlines and a highlight help; in other styles leave them out (see "Art style").
- A look may also use pictures: the `image` shape and flipbook `frames` (see "Pictures").

### `tiles.json`: themes

```json
{ "meadow": { "styles": {
  "1": { "fill": "#8a5a36", "edge": "#4a2e18", "top": "#5fd35f", "pattern": "dots", "accent": "#6d4526" },
  "2": { "fill": "#c8955a", "edge": "#6d4526" }
} } }
```

Style keys are tile codes `0`-`16`: `1` solid, `2` one-way, `3` ice, `4` spikes, `5` water, `6` crumbling, `7` cloud, `8` fake wall (draws as solid), `9` `10` slopes (`/` `\`), `11`-`16` switch blocks (red, blue, green; solid then ghost). A missing code uses solid's style; switch blocks are tinted by colour. `top` is a strip along any top edge (grass, snow, sand). Patterns: `none bricks dots crystals waves stripes clouds`.

### `backgrounds.json`: parallax scenery

```json
{ "sunny": { "sky": ["#7fd0ff", "#e6f8ff"], "layers": [
  { "kind": "sun", "color": "#fff3a8", "factor": 0, "y": 0.18 },
  { "kind": "clouds", "color": "#ffffff", "factor": 0.1, "y": 0.2, "seed": 3, "alpha": 0.95 },
  { "kind": "hills", "color": "#9fe39a", "factor": 0.3, "y": 0.9, "seed": 1 }
] } }
```

Layer kinds: `hills mountains clouds trees waves stars crystals cloudbank rain snow sun lighthouse`, `haze` (a soft band of colour, for air between layers), `far-hills far-trees` (paler, smaller, for the distance) and `foreground` (a strip along the bottom of the screen in front of the play, `shape` `grass reeds icicles cloudfront leaves`, `factor` 1 to 1.5, partly see-through). Indoors and in towns: `wall` (a back wall of blocks from `y` up), `girders` (steel trusses at height `y`), `pipes` (runs of pipe with joints and valves), `machines` (tanks, chimneys and housings standing on `y`), `pillars` (columns with arches), `cave` (stalactites above and a rocky ridge on `y`) and `city` (buildings with lit windows). Fit the kinds to the place: a factory, a castle hall or a cave never has hills and mountains behind it. `factor` 0 stays still, 1 moves with the world; `yFactor` is how much a layer follows a tall level up and down (default 0.35); `y` is the base as a share of the screen height; up to 12 layers. Three to five layers, far to near and paler with distance, read best: depth without noise behind the play.

### `tuning.json`: how it feels

Any of these (all optional, partial): `gravity maxFall walkSpeed runSpeed accel friction airControl jumpHeight coyote jumpBuffer jumpCut flutterFall flutterTime iceAccel iceFriction maxHearts helperHearts helperEnemySlow invulnSeconds stompBounce springBounce cloudBounce enemySpeed zoom`. `zoom` (1 to 1.6, default 1.25) is how close the camera sits in a level: at 1.25 the view is 25.6 × 14.4 tiles, so the player reads clearly on a 5 inch screen. Defaults are tuned for a friendly game (3 hearts, jump height 3.4 tiles, a flutter jump). Change little.

### Levels (`platformer.level`)

One file per level; the **file name (without `.json`) is the level id**.

```json
{
  "title": "level.1-1.title",
  "theme": "meadow",
  "background": "sunny",
  "music": "happy-tune",
  "dark": false,
  "rows": [ "…ASCII, one string per row, all the same length (4 to 120 rows, up to 400 wide, 20000 tiles in all)…" ],
  "signs": { "1": "sign.1-1.jump" },
  "deco": { "j": "bush" },
  "movers": [{ "x": 40, "y": 10, "w": 3, "dx": 6, "dy": 0, "speed": 2, "look": "mover" }],
  "wind": [{ "x": 30, "y": 2, "w": 20, "h": 10, "force": 8 }],
  "boss": { "look": "grumblecloud", "x": 40, "y": 8, "hearts": 3, "left": 30, "right": 50, "name": "boss.name" },
  "hint": "hint.1-1"
}
```

Instead of `rows`, a level can give `layout`: `{ "width", "height", "pieces": [{ "name", "x", "y", "rows" }] }`, small ASCII rectangles placed on an empty grid, later ones on top (a space leaves what is under it, `.` clears it). Name the pieces after the level's sections (`"start"`, `"switch-hall"`, `"boss-arena"`): it is how a person or the AI finds the part of a level to change.

**The view is 32 × 18 tiles at zoom 1 (25.6 × 14.4 at the default 1.25); one character is one tile; row 0 is the top (y down). A level is at most 400 wide, 120 tall and 20000 tiles in all** (the build refuses a bigger one: the page could not draw it). Characters:

| char | meaning | char | meaning |
| --- | --- | --- | --- |
| `#` | solid | `P` | player start (exactly one) |
| `=` | one-way platform (jump up through, stand on, drop through with Down) | `G` | goal flag (needed unless there is a boss) |
| `~` | ice | `*` | dewdrop (the currency) |
| `^` | spikes | `L` | star lantern (3 per level is the usual) |
| `w` | water (swim) | `K` | checkpoint |
| `c` | crumbling floor | `S` | spring |
| `o` | cloud (bounces) | `H` | heart pickup |
| `f` | fake wall (passable, hides things) | `1`-`9` | signs (text from `signs`) |
| `e` | walker | `h` | hopper (jumps) |
| `b` | flyer | `t` | shell walker (stomp, then kick) |
| `r` | roller | `s` | spiny (can't be stomped) |
| `/` `\` | slopes (walk up and down) | `[` `]` | red switch blocks, solid and ghost at the start |
| `(` `)` | blue switch blocks | `{` `}` | green switch blocks |

Any other character listed in `deco` is a passable decoration drawn with that look. Rules that keep a level winnable (the bot checks them):

- every jump the player must make fits the tuning (up to about 3 tiles high, about 7 wide with running);
- every lantern is reachable;
- stand a spring or a ledge under anything placed high; never leave a pit with no way out;
- put enemies on ground that exists and give flyers room;
- water is held in by solid ground on both sides and below, and **its way out is at the surface**: the player can't swim up onto a ledge higher than the water;
- a fake wall (`f`) is part of real rock (solid beside or above it), never a block on its own, and its pocket is walked or swum into **from the side** (you stand on its top: you can't drop into it from above);
- a lantern may hang in the air to be jumped for, but over ground you can stand on within a jump of it, not over a hole (the player would fall through the hole instead).

#### Level parts

Each is a list on the level (positions in tiles; a `y` is the row a thing stands on or is centred on):

- **`movers`** `{ x, y, w, path, dx, dy, speed, r, start }`: `line` back and forth by `dx`/`dy` (default), `loop` round a circle of radius `r` from angle `start` (a turning wheel), `fall` drops a moment after you land, `ride` waits for you and then travels once (a lift).
- **`switches`** `{ x, y, color, mode, seconds }`: land on one to flip that colour's blocks; `toggle` each hit, `timed` for `seconds` and back (show `ui.timer` counting down). **`beats`** `[{ color, seconds }]`: a colour that flips by itself.
- **`hazards`**: `spinner` (`balls`, `speed` turns a second, `double`), `swing` (`len`, `arc`, `speed`), `saw` (moves by `dx`/`dy`), `crusher` (`w`, `drop`), `geyser` (`h`, `on`, `off`, `offset`). Their looks: `hazard-pivot hazard-chain hazard-ball hazard-saw hazard-crusher hazard-geyser hazard-jet`.
- **`formations`** `{ kind, x, y, count, gap, pattern }`: a group of enemies as one idea (`row`, `wave`, `circle`, `hop`).
- **`wind`** `{ x, y, w, h, force }`: a zone that pushes (minus is left).
- **`doors`** `{ x, y, to: [x, y] }`: press Up to come out at `to` (look `door`). **`rooms`** `{ x, y, w, h, kind }`: the camera stays inside while you are in one (`challenge`, `secret`, `area`).
- **`scroll`** `{ axis, from, to, speed, chase }`: the screen moves by itself, along `x` (columns, `to` more than `from` + 32) or `up` (rows, `to` less than `from` - 18; it keeps pace with a player who climbs faster). Left behind, the player goes back to the checkpoint. `chase` is the look drawn at the trailing edge (a snowball, rising mist).
- **`boss`** `{ look, x, y, hearts, left, right, name }`.

Their looks: `switch`, `door`, `mover` and the hazard looks above, plus any `look` a part names.

### Level design: what makes a level good

The bot proves a level can be won; the **depth report** says whether it is worth playing. Give each level a `challenge` (1 little kids to 5 hardest) and a `signature` (the one mechanic it is built around, from `springs slopes crumble water switches beat-blocks movers lifts wheels falling-platforms hazards formations wind ice clouds dark chase rise doors secrets boss`). The report measures the level as the pilot plays it and as the route map sees it; a level short of its band is a `flat` finding (it blocks a built-in game, and is a warning for an AI game):

| challenge | pilot's time (s) | routes | checkpoints | height used (rows) | mechanics |
| --- | --- | --- | --- | --- | --- |
| 1 | 25-70 | 1 | 1 | 6 | 2 |
| 2 | 30-90 | 2 | 1 | 10 | 3 |
| 3 | 35-110 | 2 | 2 | 14 | 4 |
| 4 | 40-130 | 3 | 2 | 18 | 5 |
| 5 | 45-150 | 3 | 3 | 20 | 6 |

(A child takes about two to three times the pilot's time.) Build each level like this:

1. **One idea, four beats.** Use the signature in at least four places, at least 6 tiles apart: first where it is safe (no pit or hazard next to it), then with a little danger, then combined with another mechanic, then a final test. A boss is the exception: its fight is the beats.
2. **Routes.** From challenge 2 up, give a second way through most stretches: a high way on planks or clouds, a low way through a cave or water, with lanterns and dewdrops as the reason to take it. Ways split and meet again; they don't dead-end.
3. **A set piece.** At least one moment built from the parts above: a chase or a rising climb, a timed switch race, a ride on a lift, a bridge of falling platforms, beat blocks, a challenge room behind a door, or a boss.
4. **Rhythm.** Tension then rest: a checkpoint and a flat stretch after every hard part, dewdrops along the safe line, a sign before each new idea.
5. **Use the height.** Climbs, drops and stacked ways, not only a flat floor. Put lanterns where they need a detour, never behind a blind jump.

A stretch of a challenge 3 level, as layout pieces (the second way runs under the first, a sign before the idea, a checkpoint after):

```json
{ "name": "two-ways", "x": 40, "y": 14, "rows": [
  "  3      ====     ====        K   ",
  "########      S          #########",
  "######## ######### ##### #########",
  "########   *  *  *   L   #########",
  "##################################"
] }
```

Look at the result, too: `pnpm games:shots <game> [levels…]` takes 1280 × 720 screenshots where the pilot has got to (`--at 0.2,0.5,0.8`, shares of the way), into `.forge/shots/`.

### World map, shop, story

- **`platformer.world-map`**: `background`, `theme`, `music`, `start` (node id), `nodes` (`id`, `x`, `y` on the 32 × 18 map, `kind` `level|stall|bonus`, `level` (a level id), `name` (key), `world` 1-8, `requires` node ids, `requiresStars`), `edges` (`[a, b]` pairs), `finale` (a node id: finishing it is the ending).
- **`platformer.shop`**: `keeper` (a look), `items` (`id`, `kind` `color|hat`, `look` for hats, `color` for colours, `price`, `name` key, `needs` a flag).
- **`platformer.story`**: `sequences` of panels `{ look, text (key), background }`, named for `intro` / `ending`.

### Text keys the platformer needs

The runtime shows these, so `text.json` must have them:

`ui.start ui.continue ui.paused ui.resume ui.helper-on ui.helper-off ui.quit-map ui.back-title ui.complete ui.lanterns ui.lanterns-total ui.new-lanterns ui.coins ui.locked ui.needs-lanterns ui.stall-title ui.price ui.owned ui.equipped ui.back`

plus every key your data names (titles, signs, shop items, story panels, hints, boss name).

### Looks the platformer draws itself

The runtime uses these look ids, so `looks.json` should have them (a missing one draws nothing): your player's id, `enemy-walker enemy-hopper enemy-flyer enemy-shell enemy-shell-hide enemy-roller enemy-spiny`, `drop wave coin lantern lantern-dim heart heart-empty heart-pickup boss-heart checkpoint checkpoint-on spring goal sign mover helper-icon path-dot path-dot-dim node-level node-done node-locked node-stall node-bonus star-on star-off panel panel-hi swatch`, the shop keeper, any hats, and your boss. The placeholder look `$player` is swapped for the player's look and tint by the runtime.

## Racing games (`family: "racing"`, `dimension: "3d"`)

A racing game is data plus one line of code: `export default defineRacing({ intro: "intro", ending: "ending" });` (both story names are optional). The library supplies the race, rivals, laps, items, cups, garage, menus, pause and the bot; you supply the world: tracks, racers, vehicles, models, look, text and story.

**Make the race the request asks for.** Parts make many kinds of race: go-karts through a toy shop, rally cars on a mountain pass, boats down a river road, rabbits and foxes running a forest trail, sled dogs on snow, hover-bikes round a space station, beetles under a garden hedge. Pick the world, the racers, what they ride, the cups (one cup of three tracks or four cups of six), the story and the one idea each track is about from the request, and don't copy another game's names, tracks or story. The built-in racing game on the console is one answer to one request; its data is not a skeleton to fill in. The examples below are small and made up on purpose.

The 3D scene boundary is the 2D one with models and environments instead of tiles and backgrounds: models only from `models.json` or the built-in `lib:` list, environments only from `environments.json`, text only by key, caps per frame (300 objects, 64 effects, 16 markers, 16 HUD icons, 64 texts) and per scene (30,000 scenery instances, 6,000 road samples, 9 roads).

### Files

| File | Schema | What |
| --- | --- | --- |
| `data/tracks/<id>.json` | `racing.track` | One per track; the file name is the track id |
| `data/racers.json` | `racing.racers` | The racers (at least two; one may be `secret`) |
| `data/karts.json` | `racing.karts` | The parts a racer's vehicle is made of: `body`, `wheels`, `paint`, `flag` (call them what you like in text: hulls and sails, saddles and collars) |
| `data/cups.json` | `racing.cups` | Cups of 1 to 6 tracks (1 to 8 cups), the points table and the classes |
| `data/items.json` | `racing.items` | Item odds by place and the models they use |
| `data/tuning.json` | `racing.tuning` | Every number is optional: top speed, accel, brake, turn rate, grip, drift turn, gravity, boost, camera and field of view, countdown |
| `data/story.json` | `racing.story` | Story sequences: `{ look, text, background? }` panels |
| `data/models.json` | `models` | Vehicles, wheels, racers, flags, scenery as primitives |
| `data/environments.json` | `environments` | Sky, sun, fog, ground, water, weather, scatter sets |
| `data/looks.json` | `looks` | 2D art for the HUD, menus and portraits |

### A track (`racing.track`)

A closed loop of control points `[x, z, height]` (metres, Y up, +Z forward, +X right; the first point is on the start line), 8 to 160 of them, 450 to 2,200 m of road, 8 to 40 m wide (default 14). Everything else is placed by **distance `s` along the road** from the start line. A small made-up track:

```json
{
  "title": "track.bend", "challenge": 2, "signature": "jumps", "laps": 3, "environment": "riverbank",
  "points": [[0,0,0],[0,120,0],[90,200,6],[200,200,10],[260,100,4],[200,0,0],[100,-40,0]],
  "banks": [[2,0],[3,12],[4,0]],
  "sections": [
    { "from": 300, "to": 380, "surface": "mud", "edge": "hedge" },
    { "from": 520, "to": 580, "surface": "shallow-water", "edgeL": "rail" }
  ],
  "parts": [
    { "kind": "boost", "s": 150 },
    { "kind": "ramp", "s": 440, "lift": 14 },
    { "kind": "items", "s": 90, "count": 3 },
    { "kind": "coins", "from": 200, "to": 260 }
  ],
  "hazards": [{ "kind": "roller", "s": 360, "to": 420, "period": 6, "active": 2, "model": "log" }],
  "scatter": [{ "set": "reeds", "density": 12 }]
}
```

(Shortened for the guide; `pnpm games:build` names every missing or wrong field.) The parts:

- `banks` `[point index, degrees]`: a bank eases from one listed point to the next, so list a zero on each side of a banked bend.
- `sections` `{ from, to, surface, edge | edgeL | edgeR, verge, tunnel, bridge, sticky, gap, width }`: surfaces `road dirt sand mud ice snow boardwalk shallow-water glow`; edges `none kerb wall fence rail hedge cliff` (wall, fence, rail and hedge stop a vehicle; kerb, cliff and none do not, and one that leaves the road is carried back). `sticky` holds the vehicle to the road upside down (a loop). A `gap` is no road: it needs a `ramp` part within 70 m before it that carries a slow vehicle across.
- `parts`: `boost` pads, `ramp` (`lift` m/s up), `items` (a row of boxes), `coins` (a line of pickups, the game's money), `sign`.
- `branches` (at most 3): `shortcut`, `split` or `secret` roads that leave the main road at `from` and rejoin at `to`, given by their interior control points. A vehicle that drifts towards one is on it; a split opens gently (keep its first interior point at most about 20 m off the road at 40 m).
- `hazards`: `roller` (rolls across between `s` and `to`), `gate`, `drawbridge` (a span between `s` and `to` that is a gap while it is up), `geyser`, `crab`; each is time-based (`period`, `phase`, `active`). Hazards are models too: a roller can be a log, a barrel, a tumbleweed or a rolling snowball.
- `wind` (`force` m/s², sideways), `changes` (from the given lap: open or close a branch, change a surface, show a note), `scatter` (named sets from the environment, with a density along the road), `scenery` (single placed models).

Roads may cross only with 6 m between decks. At most 27% grade, and no bank over 32° outside a loop.

**Design to a challenge band** (`challenge` 1 to 5, `signature` its one idea). The depth report holds a track to its band, and a shortfall is a `flat` finding that blocks a built-in game: length (450 / 600 / 800 / 900 / 1,000 m), bends (3 / 5 / 7 / 8 / 10 turns tighter than 100 m radius, counted once each) and track features (1 to 5 of: two boost pads, a jump, two surfaces, a branch, a hazard, 20 banked samples, a loop, wind, a lap change, three tight bends, 10 m of climb). The signature needs its own proof (three boost pads and the pilot hitting two; three tight bends for drifting; a ramp for jumps; three surfaces; a branch for splits and shortcuts; wind; ice; two hazards; a loop). Make each track about a different idea and give it a different shape: a figure of eight, a long hairpin, a coast road, a loop round a lake.

### A racer, a vehicle part, a cup, an item

```json
"data/racers.json": { "pip": {
  "name": "name.pip", "kind": "boat", "model": "racer-duck", "portrait": "face-duck",
  "tint": "#ffd23f", "tint2": "#ff8c1a", "weight": 2, "personality": "bold", "skill": 0.8,
  "kart": "body.canoe", "wheels": "hull.plain", "paint": "paint.sun", "flag": "flag.none"
} }
"data/karts.json": { "body.canoe": {
  "name": "part.canoe", "kind": "body", "model": "boat-canoe", "bonus": { "handling": 1, "speed": -1 },
  "weight": -1, "owned": true
} }
"data/cups.json": { "cups": { "river": { "name": "cup.river", "tracks": ["bend", "falls", "delta"],
  "look": "cup-river", "after": "after-river" } }, "order": ["river"], ... }
"data/items.json": ... one `bubble` item uses the model you name for it
```

- A racer has a `kind` (`kart`, `car`, `runner`, `boat`: how it handles: cars are fast and wide turning, runners quick off the mark and nimble, boats heavy and drifting), a `model` (the racer; it sits on the vehicle's `seat` mount, or is the whole vehicle for a runner), a `portrait` look, a `weight` (1 to 5), a `personality` (`careful bold tricky steady`) and a `skill` (0.5 to 1) for rivals, and the parts it drives with. Keep the heads big and the back bright: the camera sees racers from behind.
- A vehicle part has stat `bonus`es (speed, accel, handling, drift, offroad; 3 is neutral), a `price` in coins, `owned` from the start, or a `reward` (a cup id: given for finishing that cup with a medal and not for sale).
- Cups list tracks in order; `rival` is a secret rival raced in the last race; `after` is a story sequence shown after the cup. `classes` are the difficulties (`speed` scale, rival `skill` band, `catchUp` the most a rival's pace is changed to stay near the player, `mistakes`).
- **Rivals are a contest, so tune them with the pace table.** A rival drives the same line as the pilot, scaled by its skill: the class's `skill` band (low to high by the racer's own `skill`) plus the cup's `pace` (0 to 0.2, added to every rival in that cup's tracks; the class's `cupStep`, default 1, says how much of it that class takes) plus the track's `rivalPace` (-0.1 to 0.15, for a track that is easy to drive well). Rivals also keep a gentle form, ±2% over a few seconds, so places change, and `catchUp` speeds up a rival that falls behind the player and slows one that gets far ahead, at most that fraction. Aim for the bot's pilot (a clean line, no mistakes) to win its first class (`breeze`) by a few per cent of the race, to be level with the field in the middle class and to lose a little in the last; `pnpm games:pace [game]` prints the table (places, lead in seconds, how many rivals stay within two seconds) and `tests/whizzwood-pace.test.ts` is the model for holding it.
- Items are by place: `berry bunch bubble puddle puff tailwind` are the six effects (a short boost, a big boost, a shield, a slick patch dropped behind, a shot that slows the one just ahead, and a long strong boost); you pick their models, looks and names, so a berry can be a fish, a rocket or a lollipop. They are gentle by default and can be switched off per cup. Rubber banding is small and only helps rivals who are behind.

### Models (`models.json`)

A model is up to 48 primitives (`box rbox sphere cylinder cone capsule torus wedge lathe`) with a colour (`#rrggbb`, `$tint`, `$tint2`), and optional `role` animation (`wheel` turns with speed, `spin bob wiggle sway pulse steer`), `glow`, `mounts` (`wheelFL wheelFR wheelRL wheelRR seat flag hat`) and `mount` (the mount kind a model fits). Model space: Y up, +Z forward, metres. A one-seat vehicle is about 2.4 m long and 1.7 m wide; roads are 14 m wide. One small made-up model:

```json
"boat-canoe": { "size": [0.8, 0.9, 2], "shadow": 1.4, "tint": "#c0392b", "parts": [
  { "s": "rbox", "p": [0, 0.3, 0], "size": [1.4, 0.5, 3.6], "c": "$tint" },
  { "s": "wedge", "p": [0, 0.3, 2.1], "size": [1.4, 0.5, 0.8], "c": "$tint" }
], "mounts": { "seat": [0, 0.7, -0.2] } }
```

A model may instead be the package's own glTF file (`.glb`, a manifest asset of kind `model`): `"freighter": { "gltf": "freighter", "size": [3, 4, 12], "shadow": 6, "scale": 1, "turn": 180, "animations": { "idle": "Idle", "move": "Sail" } }`. The file must hold everything itself (no outside buffers or pictures), use no Draco or meshopt, and stay within 30,000 triangles (200,000 for all models), 256 nodes, 16 clips, 64 joints, 1024 px textures and 4 MB; every clip named must be in it. A kid-made game can't bring model files.

### Text keys the racing runtime needs

`game.title ui.start ui.leave ui.skip ui.continue ui.choose ui.back ui.home.cups ui.home.trial ui.home.garage ui.home.options ui.coins ui.cups.title ui.cups.hint ui.cup.locked ui.medal.1 … ui.medal.4 ui.class ui.items.on ui.items.off ui.trial.title ui.best ui.garage.title ui.row.racer ui.row.body ui.row.wheels ui.row.paint ui.row.flag ui.prev ui.next ui.price ui.prize ui.prize.hint ui.equip ui.buy ui.too-dear ui.stat.speed ui.stat.accel ui.stat.handling ui.stat.drift ui.stat.offroad ui.stat.weight ui.options.title ui.opt.auto ui.opt.steer ui.opt.back ui.on ui.off ui.place ui.lap ui.time ui.count ui.go ui.finish ui.wrongway ui.hint.race ui.paused ui.resume ui.restart ui.quit ui.pause.hint ui.result.title ui.result.row ui.points ui.reward ui.new-best ui.cupend.title ui.unlocked`, plus every name, title, story line and note your data uses. The row names (`ui.row.body`, `ui.row.wheels`) say what the parts are in your game ("Hull", "Sail"). Hints name buttons through `{btn:…}` only. The HUD and menus use these looks: `panel-row panel-wide panel-tall panel-item bar-0 … bar-5 item-<id>` for each item, and one portrait per racer and story speaker.

### Controls

A gas, B brake, L or R drift (and a trick in the air), X use item, Y look back, Start pause, D-pad steer. Menus: up and down choose, left and right change, A chooses, B goes back. Helpers: auto-gas (on for a new save) and steering help (off), both on the pause and Helpers screens.

### The bot for racers

Every track is a level in three classes (`<track>`, `<track>:breeze`, `<track>:blaze`; the middle class is the bare name). The pilot is the rivals' driver, and `facts` reports `lead` (seconds ahead of the best rival, negative when behind) and `near` (rivals within two seconds); the start `seed` picks which branches it takes (bit 0 shortcuts and splits, bit 1 secrets), so test seeds 1, 2 and 3. A race is won when the player finishes.

## The look of a 3D game (surfaces, light, tiers)

The 3D renderer gives every 3D game textured surfaces, real light, shadows, glow and a tone-mapped sky and fog, with nothing to write: a game only names things. You never write a texture, a shader or a light, and a package that tries is refused at the scene boundary.

**Surface kinds** are the one vocabulary: `asphalt dirt grass sand snow rock wood brick metal painted fabric water`, and for worlds that aren't toys `concrete plaster tiles rust cobble gravel bark mud leather glass` (and `none`). Each is a texture the renderer paints once per page (procedural, 128 to 512 px by the quality tier, with a bump map baked from it) and shares everywhere. Textures are near white grain: a surface keeps the colour you gave it, the texture only adds the grain, the cracks, the planks, the fur. Use them like this:

- **Water** (in an environment): `"water": { "y": -1.2, "color": "#2fb8d8", "alpha": 0.8 }`. On a racing track `y` is measured from the road's lowest point and is below zero: -1 is a sea just under the road, -25 one far below a cliff.
- **Ground and road** (in an environment): `"look": { "ground": "grass", "road": { "road": "asphalt", "dirt": "dirt" }, "wall": "rock", "fence": "wood", "kerb": "painted", "hedge": "grass" }`. Every key is optional. With no `look` the ground kind comes from the ground colour (green grass, tan sand, white snow, purple or grey rock) and the road surfaces take sensible kinds (asphalt, dirt for dirt and mud, sand, wood for a boardwalk, water for shallow water, snow for ice). Lane lines and dashes are always `painted`, worn. The water plane takes `water`.
- **Models**: a model has a default `"surface"` (otherwise `painted`) and each part may name its own: `{ "s": "cylinder", ..., "surface": "wood" }`. Animals: `fabric` for fur and cloth; karts: `painted` body, `metal` for pipes and the underbody; trees: `grass` for leaves, `wood` for the trunk; houses `brick` with `painted` roofs; rocks `rock`; lamps `metal`; snow things `snow`. Glowing parts (`glow: true`) are never textured.
- **A level** (`LevelScene3D.look`) may set `time` (0 sunrise, 0.5 noon, 1 sunset: moves and warms the sun) and `ground`, and nothing else.
- **The environment's feel** (all optional, in `look`): `time`, `exposure` (0.5 to 2), `contrast` (0.7 to 1.6), `vignette` (0 to 1), `glow` (how strongly glowing parts bloom, 0 to 2), `lights` (0 to 4 point lights moved to the nearest glowing lamps; dark worlds get some by default), `grain` (0 smooth to 1.5 rough), `wear` (0 clean to 1 filthy: grime, scuffs and streaks over every surface) and `saturation` (0 grey to 1.5 vivid).
- **A mood** sets all of that in one word: `"mood": "bright" | "overcast" | "dusk" | "night" | "fog" | "storm" | "gloom"`. It shifts your sky, sun, ambient and fog toward its feel and fills the look fields you leave out (your own fields win). Pick one that fits the request: `overcast` or `dusk` for a period war, `gloom` for horror (dim, grey, worn, a strong vignette), `storm` brings rain, `night` lamps on. With no mood a world looks as it always did.

Light comes from the environment you already give: `sky` and `ambient` set the hemispheric sky and ground light, `sun` the one directional sun (and its soft shadow, cast by the player's vehicle, the nearest rivals and tall nearby props), `fog` the haze. Glowing parts and boost pads bloom. Lamps (any scenery model with a glowing part) light the road around them in dark worlds. Dark and night worlds work best with a pale `ambient`, a few lamp models with a glowing part along the road, and `lights` 2 to 4.

**Camera and menus.** The renderer keeps the camera out of things: a camera that would sit inside a prop, the land, the water or another vehicle is lifted and pulled in towards what it looks at (`CameraGuard` in the library; the racing family's bot test samples a whole lap with the same rules). A level with no road (a menu's stage) gets flat ground at the origin, where the racer stands, with the sky, sun and shadow of its environment, so a menu is never a blank backdrop. A world that should read as dusk or night sets `time` near 1, a lower `exposure` (1.2 to 1.5), a dim `ambient` and `lights` 2 to 3, and puts lamp models by the road: their light pools show on the ground. Every object also gets a soft contact shadow under it, on top of the sun's shadow.

**Quality tiers.** The device starts at Medium and drops to Low by itself if the frame time's 95th percentile goes over 33.3 ms. Low has no shadows, bump maps or bloom and paints smaller textures; Medium has one small sun shadow (the player and the nearest rivals, drawn every second frame) and a half-size bloom that only runs while something glowing is on screen; High (for a PC) paints 512 px textures with bigger shadows and more lamp lights. A game does nothing about tiers, but it should look right at Low: do not hide anything important in a shadow or a bump.

Keep it cheap: scenery and props in a few models and many instances, not hundreds of distinct models; lamps few and glowing parts small.

## Top-down adventures (`family: "adventure"`, `dimension: "2d"`)

An adventure is data plus one line of code: `export default defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" });`. The library supplies walking in eight directions, the stick, rolling, enemies, bosses, puzzles, dialogue, quests, a shop, the map and pause screens, helper mode, the save and the bot. You supply the world: areas (rooms of tiles and the parts in them), items and tools, enemies, people and their talk, quests, story and text.

**Make the adventure the request asks for.** The built-in one (a small animal with a stick and a lost map) is one answer to one request; its data is an example, not a skeleton. Pick the hero, the world, the one thing each area is about, the tools the hero finds and the goal from the request, and write your own names, rooms and words.

The scene is the 2D level scene with `view: "top"`: tile codes are the adventure's, text is by key, art by `looks.json` id. Lumi's side view is unchanged.

### Files

| File | Schema | What |
| --- | --- | --- |
| `data/world.json` | `adventure.world` | `start` (area and entry), starting `items`, the `chapters` in order (area ids; the last is the finale), optional `bonus`, `corners` (the total of lost map corners), `goal` |
| `data/areas/<id>.json` | `adventure.area` | One per area; the file name is the area id |
| `data/items.json`, `enemies.json`, `npcs.json`, `dialogue.json`, `quests.json`, `shop.json`, `story.json` | | Things, foes, people, talk trees, quests, the shop, story panels |
| `data/tuning.json` | `adventure.tuning` | Speeds, hearts, swing and roll feel (all optional) |
| `data/tiles.json`, `backgrounds.json`, `looks.json` | | Tile themes, backdrops and art, as in the platformer |

### An area

`kind` is `overworld`, `dungeon` or `interior`; `dark: true` darkens it and lights come from torches and the hero. An area is cut into **rooms** (one screen, 20 by 11 tiles by default; the camera snaps from room to room). Draw the tiles in `rows` (one string per row, characters below) or with `layout` pieces, name the characters in `legend`, then place `parts`. At most 400 by 120 tiles and 20,000 tiles in all, and at most 60 rooms.

Tile characters: `.` and `,` grass, `:` path, `_` stone floor, `'` wood, `;` sand, `i` ice, `#` wall, `T` tree, `h` hedge, `%` cracked rock (a pod or the bomb-like pods break it), `B` bush (cut with the stick), `R` rock, `o` pit, `v` water, `^ < >` ledges, `~` deep water, `-` and `=` bridges and shallows, `x` flowers, `&` snow tree, `s` snow, `l` lamp post, `[` `]` crystal pegs (up and down), `u` a tide tile (sand at low tide, water at high; an area's `tide: { low, high }` seconds sets the rhythm). The edge of a room is wall except where a doorway is carved; an exit on a floor tile needs the floor carved by hand.

Parts (each has `kind`, `x`, `y`, and an optional `when` condition, `id` and `opens`): `chest` (what it `gives`, locked by a `key`/`bigkey` if you say so), `key`, `crack`, `item`, `petal` (a heart petal: four make a heart), `corner` (a piece of the lost map), `berries`, `gate` (opened by a plate, switch, crystal, sequence, challenge, key or boss), `plate`, `switch` (can be timed), `crystal`, `sequence` (bells to ring in order), `pinwheel` (a gust opens it), `sprout` (grow it into a bridge or a ladder), `post` (a line to pull on), `torch`, `block` (push puzzle), `waystone` (where a dizzy hero wakes), `sign`, `npc`, `enemy`, `scrap` (a hint), `roller`, `challenge` (a rectangle that spawns foes when entered and opens gates when they are beaten) and `boss`.

Conditions: `has`, `flag`, `count`, `berries`, `quest`, `boss`, `visited`, `petals`, `corners`, `all`, `any`, `not`. Effects: `give`, `take`, `set`, `clear`, `add`, `quest`, `heal`, `shop`, `story`, `open`, `goto`, `petal`, `corner`. The same language runs dialogue, quests, gates and the bot.

### Tools and bosses

A tool is an item with a `tool` kind: `dash` (roll through), `grow` (water on a sprout), `pop` (pods), `line` (the burr line pulls the hero to a post), `gust` (spins a pinwheel), `sling`, `light`. A boss has a `kind` (`bud`, `shell`, `deep`, `vane`, `storm`), `phases` (each says which tool breaks it), `hearts`, and a `reward` of effects (an `{set:"ending"}` reward ends the game with the `ending` story).

### What the build and the bot hold you to

`checkAdventure` checks every cross-reference (items, areas, entries, dialogue, text keys, looks, story panels), that doorways meet and that parts stand on floor, and proves three design rules: the **key order** (small keys belong to their area; every order of spending them is tried, and a lock still in reach with no key left is an error), a **boss's weakness** (each phase's tool is one the hero starts the chapter with or finds in the boss's area) and that a chapter's **signature is first met somewhere safe** (no spikes within two tiles, and no pit unless crossing pits is the idea, as with a sprout or a line). The bot plays each **chapter** (an area on the main path, from its entrance to its goal) and the **whole game** from a new save, like a person: it works out the next objective from what it holds, walks there, fights, solves puzzles and reads the story. A softlock (no progress for a while), a crash, an unwinnable chapter or an unsafe start is a finding that blocks a built-in game. The depth report holds each chapter to its challenge (`challenge` 1 to 5 on the chapter area) in rooms seen, kinds of puzzle met in the chapter’s own areas, uses of its signature idea and seconds played:

| Challenge | Rooms | Puzzle kinds | Signature uses | Seconds |
| --- | --- | --- | --- | --- |
| 1 | 4 | 2 | 1 | 30 |
| 2 | 6 | 3 | 2 | 60 |
| 3 | 7 | 4 | 2 | 90 |
| 4 | 8 | 5 | 3 | 120 |
| 5 | 9 | 5 | 3 | 150 |

These are the final bands, lower in rooms than the first plan (6, 9, 11, 12, 14). A room is one 20 by 11 screen that holds a whole idea (a puzzle, a fight or a secret), the pilot takes 10 to 25 seconds a room, and a child takes two to three times the pilot's time: at the first plan's room counts a game of eight chapters would run well past an hour for a child. Held to these bands, the built-in game takes the pilot about 18 minutes (1059 s), which is 35 to 53 minutes for a child, inside the 30 to 60 the game is meant for.

The **curve** holds the whole game together: the chapters in play order (the bonus left out) never drop in challenge, each brings at least one kind of puzzle the game has not used before, the finale uses at least four tools, and the whole game takes the pilot 10 to 25 minutes. A **collect everything** run per area (`start("collect:<area>")`: the hero holds everything the finished game gives) must pick up every chest, petal, corner, key, item and berry patch the area holds, so a secret is never out of reach. A shortfall in a band or the curve is a `flat` finding; a piece left in a collect run fails the test.

Heart petals: four make a heart. Count them across the whole game (parts, quest rewards and the shop) so they come out in fours; the built-in game has 20 (five extra hearts, eight in all) and 16 lost corners, which open its bonus area.

### Rules of the world

There is **no game over**: at zero hearts the hero is dizzy and wakes at the last waystone with full hearts, keeping everything. Combat is gentle. **Helper mode** (off for a new save, on the pause menu, offered once after three dizzy spells in one area and never switched on by itself) adds hearts, slows foes and drifts a hint light toward the next objective. Keyboard hints name the key in use. Every screen has a way back (B on a pad, Esc leaves the game on a keyboard, Select on a pad).

### Screens

The title shows the start area behind it, the hero and a drifting look (`map-corner`), with Continue when there is a save; New game over a save asks first (No is the default, B is No). Story panels may name an `area` (and a `room` index) to show behind them; without one the start area shows. The pause menu has Keep playing, the **map**, the **journal**, the hero's things, the helping hand and Back to the title; every screen goes back with B and shows a button hint.

- **The map** opens with Y in play or from the pause menu. It draws the rooms the hero has seen as tiles of the area (`map-room` look, tinted), the hero where they stand and a star on the next chapter goal when it is in this area (a boss's arena, the part that gives the goal's item, a place to visit). Setting the flag `map-<area>` (a chest's `{ "set": "map-<area>" }`, the dungeon's **map page**) shows the area's whole layout and a banner (`ui.got-map`, optional). L and R change to another visited area.
- **The journal** lists the open quests with their next step in words, then the finished ones.
- **The quest line**: when the next step of an open quest changes, the HUD shows it for five seconds (the world's `goal` quest first).

Text keys the adventure needs are the `ui.*` ones in `REQUIRED_UI` (`adventure/area-check.ts`; the check names any missing), among them `ui.map`, `ui.map-hint`, `ui.journal`, `ui.journal-empty`, `ui.quest-finished`, `ui.new-sure`, `ui.yes` and `ui.no`, plus your own for names, talk and signs. The looks are in `REQUIRED_LOOKS`, including `map-room` (a rounded tile filled with `$tint`).

## Vertical shooters (`family: "shooter"`, `dimension: "2d"`, library `1.3`)

A shooter is data plus one line of code: `export default defineShooter({ craft: "sparkwing", intro: "intro", ending: "ending" });`. The library supplies the craft (eight-way movement, auto-fire on A, a bomb on B, a barrel roll on X, focus on L, wingmates' formation on R), the upward scroll, waves and formations, bullet patterns, ground and moving terrain, hazards, bosses, score and chains, the screens, the save, helper mode and the bot. You supply the stages, enemies, patterns, weapons, bosses, story, hangar colours and words.

**Make the shooter the request asks for.** The built-in one (a WWII-era fighter squadron breaking a blockade up a painted coast) is one answer to one request; its data is an example, not a skeleton. Pick the craft, the world, each stage's place and idea, the foes and the bosses from the request, and write your own names, layouts and words.

The scene is the 2D level scene with `view: "aerial"`: land seen from high above, a 24 by 18 tile playfield between two side panels that hold the HUD. Bullets go in the frame's compact `bullets` groups; enemies, bosses and the craft are sprites with a `lift` (their height, which places their shadow on the ground).

### Files

| File | Schema | What |
| --- | --- | --- |
| `data/world.json` | `shooter.world` | The `stages` in order, optional `bonus`, the `map` (stage select positions), the title's stage, an optional painted `titleArt`, the 12 callsign text keys for the high-score table |
| `data/stages/<id>.json` | `shooter.stage` | One per stage; the file name is the stage id |
| `data/enemies.json`, `patterns.json`, `weapons.json`, `bosses.json` | | Foes (hit points, armour, fire, drops, ground or air), bullet patterns, the craft's weapons, bosses |
| `data/story.json` | `shooter.story` | Story sequences (`intro`, `after-<stage>`, `ending`) of panels with words, a speaker and a stage to show behind |
| `data/hangar.json`, `tuning.json` | | Craft colours and how each one unlocks; speeds, pips, bombs, roll (all optional) |
| `data/tiles.json`, `backgrounds.json`, `looks.json` | | Tile themes, backdrops (`under`, `low` and `high` layers) and art |

### A stage

A stage is one tall level that scrolls up: at most 28 tiles wide and 400 tall. Rows count from the top; the camera starts at the bottom and rises at the stage's `speed` (keys by row, default 1.25 tiles a second, up to 2.5 for a canyon run). A wave spawns when the top of the view reaches its `row`. The scroll stops for the boss.

Tile characters: `' '` open sky (the `under` backdrop shows through), `~` deep sea, `-` shallows, `:` sand, `.` grass, `T` forest, `=` road, `,` dirt, `r` river, `w` dock, `#` cliff, `M` mesa, `^` crag, `*` snow, `i` ice, `%` marsh, `o` pond, `_` deck, `+` roof, `H` girder, `c` cloud. Only cliff, crag and girder are walls the craft can't fly through; legend characters can't be `H`, `M` or `T`. A `layout`'s `fill` (what is under every piece) is `~`, deep sea, unless set: for space, or any stage over open sky where the backdrop should show (stars, a far sea, a valley), give `"fill": " "`; `c` is a solid white cloud floor, not sky.

What a stage holds: `waves` (an `enemy`, a `formation` and a `count`, a `move` script, optional `fire`, a `leader`, a `beat`), ground `parts` fixed in the world, `movers` (moving terrain on a path, with `carries` riding on it; a wave can `ride` one too), `hazards`, `checkpoints`, `setpieces`, `forks` (two ways through), a `medal` (a secret revealed by a bomb, a shot at a part with `feather: true`, or a fork, and hinted by a crack, a bell or a glint), `boss`, `start` (power, weapon and bombs when the stage is tested alone), `ranks` (score for S, A and B), `music` and `bossMusic`.

- Motions: `line`, `path`, `swoop`, `sine`, `hover`, `dive`, `orbit`, `snake`, `ground`, `ride`, `turn`.
- Formations: `single`, `v`, `line`, `column`, `wall`, `ring`, `pincer`, `snake`, `stack`, `box`, `spiral`.
- Pattern kinds: `aimed`, `ring`, `spiral`, `wall`, `wave`, `rain`, `bloom`, `lance`, `burst`. A curving bullet turns for at most 2.5 s, then flies straight.
- Hazards: `vent`, `beam`, `fall`, `lightning`, `whirl` (pulls the craft), `fog`.
- Bosses: kinds `carrier`, `burrower`, `shell`, `floe`, `spinner`, `tower`, `gunship`, each with parts (`core`, `armour`, `shell`, `gun`, `arm`) and `phases` (from a share of the core's hit points, a `mode` of `guns`, `launch`, `burrow`, `shell`, `floe` or `spin`). A boss `tests` one signature. No phase is skipped and none ends before 8 s, however hard the craft hits.
- How a foe goes down (`death`): `boom` and `boom-big` burst in place (the old look); `wreck` falls away turning and trailing smoke, and `sink` settles into the ground under it (water) with ripples. A wreck with `crew: true` puts out a parachute. Wrecks are drawn only: they never hit, score or use the stage's random numbers, so a stage plays the same whichever death its foes have.
- A boss shows who flies or steers it with `pilot` (a look that floats away when it is beaten) or `crew: { look, leave }`, where `leave` is `float`, `chute` (three parachutes) or `boat` (the look rows away). Nobody is ever shown hurt: in a war game crews bail out and get away.
- `tuning.fx` picks the bursts for an armour plate breaking (`plate`), a boss going down (`down`) and a lost life (`lost`), from the effect names (default `gears`; `debris`, `smoke` and `flak` suit a period game). `tuning.flyover: { look, time }` sends a look across the screen when a bomb goes off (a flight of the squadron, say). `tuning.muzzle` names a look flashed at the guns each time the craft fires (and at its wingmates'), so its fire reads against sea and land. `tuning.clear` names a sound played once when a stage is cleared (a short fanfare such as the library's `ww-clear`); the stage's music goes on under it.

### What the build and the bot hold you to

`checkShooter` checks every cross-reference (enemies, patterns, looks, text keys, story panels, music), that every row has a gap of at least three tiles (with movers at their worst) and both ways of a fork can be flown, that nothing fires in the stage's first 6 s, that the boss tests the stage's signature, that the feather can be found, and that each declared set piece is real: a `canyon` is 40 rows with at most 12 open tiles, a `big-ship` a mover with six riders that crosses the set piece's rows, `floes` three solid movers with riders, a `convoy` six ground parts or a ground wave of six, a `climb` 20 rows of girders and a `gauntlet` three waves back to back.

Each stage has a `challenge` (1 to 5) and a `signature`: `formation`, `walls`, `bomb`, `floes`, `roll`, `remix`, `ground`, `fog`, `homing`, `lance`, `wingmates`, `chain` or `pattern`. Its beats come in order: **teach** (the idea with no bullets on screen), **danger**, **mix**; the signature is used at least four times, counting once more if the boss tests it. A boss fight can use only some signatures, and each needs its phase: `formation` a `launch` phase that sends formations plus an `armour` part (a wiped formation knocks off a plate), `walls` a `burrow` phase, `bomb` a `shell` phase or part, `floes` a `floe` phase; `roll` and `chain` come from the player, and a `remix` finale counts the earlier signatures its phases ask for. The others (`ground`, `fog`, `homing`, `lance`, `wingmates`, `pattern`) suit a stage's waves but no boss can be used with them, so the check refuses them for a stage with a boss. The bot flies every stage with and without the assist, and the depth report holds it to its band:

| Challenge | Seconds | Waves | Enemy kinds | Pattern kinds | Set pieces | Checkpoints | Calm stretches | Peak bullets | Hits at most |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 150–260 | 14 | 4 | 3 | 1 | 2 | 2 | 25–60 | 6 |
| 2 | 170–280 | 18 | 5 | 4 | 1 | 2 | 3 | 40–90 | 7 |
| 3 | 190–300 | 22 | 6 | 5 | 2 | 2 | 4 | 60–140 | 8 |
| 4 | 200–320 | 26 | 7 | 6 | 2 | 3 | 5 | 80–200 | 9 |
| 5 | 210–340 | 30 | 8 | 7 | 2 | 3 | 6 | 100–300 | 10 |

A calm stretch is at least 4 s with no enemy bullet on screen. Each stage brings at least 40% enemy kinds the stage before it didn't have. The **curve**: the whole game (`start("game")`, every stage in order from a fresh save, each stage's declared start power no more than the pilot carried in) takes the pilot 18 to 32 minutes (1080 to 1920 s), challenges never drop, and each stage's peak is at least 70% of the one before. A shortfall is a `flat` finding and blocks a built-in game.

### Rules of the world and screens

Each life has a shield of 3 pips; a hit takes a pip and two seconds of blink. **Continues are unlimited**: Keep going? (on Yes) goes back to the last checkpoint with full lives and keeps the score. **Helper mode** (pause menu, off for a new save, offered once after the third continue in a stage and never turned on by itself): 5 pips, slower bullets, the hitbox always shown and a bomb that goes off by itself to save the last pip. Foes pop into springs, gears and stars.

**Lettering.** With a `style.json`, every text the shooter draws takes a role: the HUD is `hud`, story panels `story`, the game's title and other big words `title`, screen headings `heading`, menu rows `menu`, hints and small print `small`, everything else `body`. Without a style the text is drawn as before.

Screens: the title (the title stage scrolling behind, Continue when there is a save; New game over a save asks first, No is the default), story panels, the stage intro, play, pause (Keep flying, helper on and off, back to the last checkpoint, back to the title), Keep going?, the results (score, foes beaten, best chain, the feather, no-hit, continues and a rank), a callsign for a new high score, stage select, high scores, the hangar (colours unlocked by ranks and medals) and the ending with credits. Every screen goes back with B and shows a button hint. `world.titleArt` names a HUD look the size of the whole screen (32 by 18 tiles, a painted picture with the game's name in it): it is drawn in place of the title words, the emblem and the side panels, with the menu on the right, so leave the right of the picture quiet.

**Panels and text.** The screens are laid out for panel looks of these sizes (tiles, a tile is 40 px): `menu-panel` 10 by 8, `menu-wide` 17 by 11, `menu-small` 9 by 5.2, `story-box` 24 by 4 and a `cursor` bar 9.2 by about 1. Every text is measured in its own font against the smallest panel under it (one at least 120 by 48 px; planes, markers and the cursor are not panels), and one that doesn't fit is drawn smaller, down to 60%. `pnpm games:walk` fails on any text that would need more, lists every shrunk one in `.forge/walk/<game>-text-fit.txt`, and works on every 2D game. Keep menu rows short (about 16 letters) and stage names under about 20. The text keys it needs are `REQUIRED_UI` and the looks `REQUIRED_LOOKS` (`shooter/stage-check.ts`; the check names any missing).

## Night-survival horror (`family: "horror"`, `dimension: "3d"`, library `1.4`)

A horror game is data plus one line of code: `export default defineHorror({ intro: "intro", ending: "ending" });`. The library supplies the keeper (first person: walk, turn, step aside, run, sneak, a torch with a battery), doors and shutters, lights on circuits, the camera monitor, hiding places, notes, puzzle panels, threats with one brain and traits from data, the night's clock and its director, the Last Hour at the lodge, the journal with the map, the compass to the current task, catches and retries from checkpoints, the gentle setting, the save and the bot. You supply the building, the nights, the threats, the story and the words.

**Make the game the request asks for.** The built-in one (a night keeper in a closing museum of curiosities, with exhibits that move) is one answer; its building and nights are an example, not a skeleton. Pick the place, the threats and their rules, the nights and the story from the request.

Scary content is declared in the manifest: `content.scary`, `content.violence` and `content.jumpScares` (0 to 3), and a game with any jump scares must also give `content.gentle` (the levels of its gentler setting). Kid mode always plays the gentle setting, and a game with jump scares and no gentle setting is refused there. Nobody is shown hurt: a catch is a scare, not violence.

### Files

| File | Schema | What |
| --- | --- | --- |
| `data/building.json` | `horror.building` | Floors, rooms, stairs, lamps, cameras, props, furniture, named doors and points, the lodge |
| `data/nights/<id>.json` | `horror.night` | One per night, in story order |
| `data/threats.json` | `horror.threats` | Each threat's model, senses, speeds and traits, and its catalogue card |
| `data/story.json` | `horror.story` | Story sequences, the night order, the credits, the title camera |
| `data/tuning.json` | `horror.tuning` | Walk, sneak and run speeds, turning, stamina, battery, eye height, noise radii, power drain |
| `data/models.json`, `environments.json` | | The threats' and props' models; the building's light and mood (`gloom`) |

### The building

At most 3 floors, each at most 64 by 48 cells of 2 m, with a `level` (its height in metres). Draw each floor in `rows`, one character a cell: `#` wall, `.` floor, `d` door, `k` staff door, `H` heavy door (only a threat with `override` opens it), `S` lodge shutter, `v` vent (only threats with `vents`), `h` hiding place, `=` stair, `~` shallow water (loud to wade), `w` window, `c` glass case, `o` furniture that blocks, space outside. **Zones** are the rooms: a rectangle, a name (text key), surfaces for floor, walls, dado and ceiling (`parquet`, `wallpaper`, `marble`, `carpet`, `panelling`, `ceiling`, `plaster`, `brick`, `concrete`, `tiles`, `wood` and the rest of the surface kinds), tints, a ceiling height, a light colour, an ambience loop and `safe: true` where nothing hunts.

- **Stairs** join two cells on two floors (`{ a, b }`); walking onto one carries the keeper to the other end. Put a `stairs-up` piece on the lower end and `stairs-down` on the upper end so it looks like a stair.
- **Doors** found in the rows can be named (`doors`: `id`, `at`, `locked`, `open`, `key`); an effect unlocks, opens, shuts or locks a named door. Lock a wing's door in the building and unlock it on the night that opens it.
- **Fixtures** (`bulb`, `tube`, `sconce`, `chandelier`, `exit-sign`, `case-light`, `work-lamp`, `desk-lamp`) each sit on a `circuit` an effect turns off and on. **Cameras** (at most 16) are what the monitor shows.
- **Furniture** dresses the rooms: name a `kind`, a place and a `yaw` (and a `tint`); the page builds it. Wall pieces hang on the wall the place's cell edge touches: `portrait`, `landscape`, `mirror`, `plaque`, `notice-board`, `wall-clock`, `radiator`, `pipes`, `fuse-box`, `breaker-panel`, `keypad`, `curtains`. Floor pieces: `plinth`, `bust`, `statue`, `mannequin`, `grandfather-clock`, `bench`, `chair`, `armchair`, `sofa`, `table`, `desk`, `lodge-desk`, `crt`, `telephone`, `bureau`, `filing-cabinet`, `locker`, `bookcase`, `shelves`, `archive-boxes`, `crate`, `crates`, `dust-sheet`, `sheeted-figure`, `barrier`, `sign-stand`, `coat-stand`, `glass-cabinet`, `vitrine`, `candelabra`, `rug`, `palm`, `fireplace`, `piano`, `counter`, `trolley`, `ladder`, `bucket`, `easel`, `workbench`, `wardrobe`, `wax-figure`, `stairs-up`, `stairs-down`, `boiler`, `generator`, `cage`, `bell`. Mark the cell of a piece that stands in the way `o`, so the keeper and the threats walk round it; leave doorways, the arches and the cells of things to use clear. Dress every room: an empty room looks unfinished.
- **Props** are models (a sleeping exhibit). A prop whose model is a threat on tonight's night is hidden while that night runs.
- The **lodge**: the seat, the way the desk faces, the left and right shutters (and a `hatch`), and where a visitor waits at each.

### A night

`title`, `subtitle`, `adds` (the one line on the night card), `challenge` (1 to 5), `signature` (`watch`, `quiet`, `dark`, `hide`, `power`, `remix`, `custom`), `new` (what it adds: a `threat`, `rule`, `room` or `tool`), `hourSeconds` and `rounds` (hours of rounds before the Last Hour), `start` (where the keeper sits, the items and flags they carry), then:

- **Tasks** in order (`text` and `hint` keys; a task is done when its flag is set, or by its `done` condition). The compass and the journal's map point to the nearest thing that moves the current night on, on any floor (by way of the stairs).
- **Interact**: things to use, each a `kind` (`pickup`, `note`, `recording`, `card`, `panel`, `switch`, `lever`, `hide`, `desk`, `exit`), a place, a `prompt`, an `if` condition and `do` effects. A `note` with `clue: <puzzle>` shows that puzzle's answer in its text (`{0}` onward; a sequence's parts count from 1). The `desk` ends the rounds; on a night with no Last Hour, put the `desk` where the night ends (the front door).
- **Puzzles**: `keypad` (digits), `diagram` (breakers up and down) and `sequence` (parts in order, named by `parts`). The answer is the save's own, so every player reads it from the clue.
- **Events** on the start, a flag, an hour or entering a zone, with **effects**: `flag`, `clear`, `give`, `take`, `sub`, `read`, `blackout`, `flicker`, `light`, `door`, `wake`, `sleep`, `sound`, `noise` (at a point: hearing threats come), `scare`, `checkpoint`, `battery`, `power`, `hide`, `monitor`.
- **Threats** on the night: which, where it starts (a point), and when it wakes (`start`, a flag or an hour). Wake them as the night goes on, not all at once.
- **The Last Hour**: `seconds`, the `plan` of visits (at `t`, `who` comes to `left`, `right` or `hatch` and waits), the default `wait`, and the `power` it starts with. Leave it `null` on a finale.

### Threats

Speeds (patrol and chase), `hear` (a factor on noise), `seeLit` and `seeDark` (metres; 0 for blind), `fov`, `lose` (seconds out of sight before it gives up), `reach`, a `loop` and an `alert` sound, and traits: `statue` (moves only while unseen: not in the torch, not on a watched camera), `drawnToLight` (sees only a lit torch), `lureable`, `vents`, `ping` (knows roughly where you are every n seconds unless you are hidden), `override` (opens heavy doors after n seconds), `noDoors`. Each has a catalogue `card` that teaches its rule without saying it, and a `rule` said plainly on the "found you" screen. Give each night's new threat a rule the nights before didn't have.

### What the bot holds you to

The pilot plays every night with the assist: it reads the work order, walks to each task by the stairs and doors, works the panels, sits at the desk and keeps the Last Hour. A night it can't finish fails the game's tests; the depth report counts its rooms, tasks, threats and their traits, notes, hiding places, puzzles, scares, Last Hour visits and how often the keeper was caught.

## Games of your own (`family: "custom"`, library `1.5`)

When no family fits (falling blocks, match three, tower defence, football, cards, rhythm, an endless runner, a first-person maze, farming, fighting...) you write the game itself with `defineGame`. The library still does the work every game shares: the 60 Hz step, the title screen, level select, how to play, pause, results, best scores and stars, saves, sound, drawing and the bot. You write the rules. `dimension` is `"2d"` or `"3d"`. Samples (how the library is used, never skeletons to fill in): `game-lib/samples/`.

### The contract (`defineGame`)

```ts
import { body2d, defineGame, score, type Body, type Combo, type Ctx } from "forge:lib";

interface Drop { id: number; x: number; y: number; v: number; kind: string }
interface S { me: Body; drops: Drop[]; next: number; points: number; hearts: number; safe: number; chain: Combo; hurt: number }

function spawn(s: S, g: Ctx): void {
  s.drops.push({ id: s.next++, x: 2 + g.rand() * 28, y: -1, v: Number(g.data.speed ?? 5), kind: g.chance(0.3) ? "rock" : "plum" });
}

export default defineGame<S>({
  dimension: "2d",
  controls: { left: "ctl.run", right: "ctl.run", a: "ctl.dash" },
  levels: ["01-orchard", "02-windy-hill"],
  goal: "win",
  start: (g) => {
    g.every("drop", Number(g.data.gap ?? 0.8));
    return { me: body2d.body(16, 15.2, 1, 1.6), drops: [], next: 0, points: 0, hearts: 3, safe: 1, chain: score.combo(), hurt: 0 };
  },
  update: (s, g) => {
    if (g.due("drop")) spawn(s, g);
    s.safe = Math.max(0, s.safe - g.dt);
    s.me.vx = g.pad.x * (g.pad.held("a") ? 16 : 9);
    s.me.x = Math.max(1, Math.min(31, s.me.x + s.me.vx * g.dt));
    score.stepCombo(s.chain, g.dt);
    for (const d of s.drops) {
      d.y += d.v * g.dt;
      if (!body2d.overlap({ x: d.x, y: d.y, w: 0.8, h: 0.8 }, s.me)) continue;
      d.v = 0;
      d.y = 99;
      if (d.kind === "plum") {
        score.hit(s.chain, 2);
        s.points += 10 * score.multiplier(s.chain);
        g.sound("pickup");
        g.effect("sparkle", s.me.x, s.me.y - 1);
        g.float("hud.plus", s.me.x, s.me.y - 2, [10 * score.multiplier(s.chain)], "#ffe08a");
      } else if (s.safe === 0 && !g.assist) {
        s.hearts--;
        s.hurt++;
        s.safe = 1.2;
        g.sound("hurt");
        g.shake(1.2);
        g.hitstop(4);
      }
    }
    s.drops = s.drops.filter((d) => d.y < 18);
  },
  world: () => ({ background: "orchard", view: "flat", music: "harvest" }),
  draw: (s, d, g) => {
    d.camera(16, 9);
    for (const o of s.drops) d.sprite(o.kind, o.x, o.y + 0.4, { id: "d" + String(o.id), t: g.time });
    d.sprite("picker", s.me.x, 16, { id: "me", flip: s.me.vx < 0, state: s.me.vx ? "run" : "idle", t: g.time, alpha: s.safe > 0 && g.tick % 8 < 4 ? 0.4 : 1 });
    d.panel(0, 0, 1280, 64, "#1c1426", { alpha: 0.8 });
    for (let i = 0; i < s.hearts; i++) d.hud("heart", 40 + i * 44, 50);
    d.text("hud.points", 1250, 34, { anchor: "r", size: 30, role: "hud", args: [s.points, Number(g.data.target ?? 200)] });
  },
  status: (s, g) => ({
    outcome: s.hearts <= 0 ? "lost" : s.points >= Number(g.data.target ?? 200) ? "won" : "playing",
    progress: s.points / Number(g.data.target ?? 200),
    score: s.points,
    hurt: s.hurt,
  }),
  pilot: (s) => {
    const want = s.drops.filter((d) => d.kind === "plum").sort((a, b) => b.y - a.y)[0];
    if (!want || Math.abs(want.x - s.me.x) < 0.3) return null;
    return want.x > s.me.x ? { right: true } : { left: true };
  },
  facts: (s) => ({ points: s.points, hearts: s.hearts }),
});
```

- **State is plain data**: numbers, strings of at most 64 characters, booleans, null, arrays and plain objects. No functions, classes, Map, Set, Date, `undefined` values, `NaN` or infinity, and nothing shared by two places. The library copies, hashes and restores it (the bot, the pilot and saves all depend on that). Keep everything that changes in the state: a module-level `let` breaks replays and is a fault. Constants at module level are fine.
- **`start(g)`** makes a level's state. **`update(s, g)`** runs one 60 Hz step and changes `s`. **`draw(s, d, g)`** only reads. Nothing random or timed outside `g`: use `g.rand()`, `g.int`, `g.pick`, `g.shuffle`, `g.chance`, `g.time`, `g.tick`, `g.dt`, and timers `g.after`, `g.every`, `g.due`, `g.left`, `g.stop`.
- **Levels**: `levels` lists every level id in play order, each with a file `data/levels/<id>.json` (schema `custom.level`), read as `g.data` (frozen: copy what you change). The library reads `goal`, `seconds` (how long a `survive` level lasts), `stars` (three rising scores, or falling times with `"starsBy": "time"`); the rest is yours: maps as `rows` of letters, waves, speeds, opponents, charts. Put what makes levels differ in the data, never in `if (g.index === 3)`. Other tables (cards, units, fighters) go in `data/<name>.json` (schema `custom.data`), read with `g.file("<name>")` inside `start`, `update` and `draw` (not at module level: there is no `g` there).
- **Goals**: `win` (reach the end; report `progress` 0 to 1, rising as the player gets on), `score` (get as much as possible; the run must end), `survive` (last `seconds`; the library wins it), `versus` (beat an opponent; report `progress`). `status` returns `outcome`, `progress`, `score`, `hurt`. Let a win animation finish before `outcome` says `won`.
- **Length**: a level lasts a player one to four minutes. The bot plays perfectly and fast, so it should still need at least 15 s; set targets, waves and boards for that.
- **`facts(s)`** reports numbers about the run (`{ "rows-cleared": s.rows }`): names are lower-case letters, digits, `.`, `-` and `_`, anything else is dropped.
- **`g.assist`** is the bot proving the level can be finished: nothing may hurt or beat the player while it is true. **`g.gentle`** is the easy setting (kid mode always has it): more hearts, slower foes.
- **Map letters** in `rows` are lower-case letters, digits or `.`, since the code compares with them (`row.charAt(x) === "w"` passes the code check, `"W"` and `"#"` do not).
- **Strings in code** are text keys, short ids (`^[a-z0-9._:-]{1,40}$`), `#rrggbb` colours or the empty string. No template literals (join ids with `+` and `String(n)`), no regular expressions, no sentences. Words go in `text.json`; a number in them is `{0}`; a button is `{btn:a}` or an argument `{ button: "a" }`, never the word "A".
- **Types**: the code is type checked in strict mode (an index into a list is taken to exist, so check it yourself where it may not). `g.data.x` is `unknown`: wrap it (`Number(g.data.speed ?? 5)`, `g.data.rows as string[]`).

### The standard screens

Title, level select, how to play (from `controls` and `game.how`), pause, results and the ending are drawn for you from text keys `ui.*`, `game.title`, `game.how`, `game.ending`, `level.<id>` and your `ctl.*` keys. Don't build your own title, pause or game-over screen, and don't use Start. Your HUD is hidden while one is up. Extra screens inside play (a shop between waves, a hand of cards) are yours.

### Drawing a 2D game

The screen is 32 x 18 tiles at zoom 1 (40 px a tile, 1280 x 720 px). Sprites and effects are placed in tiles with y down; text, panels, bars and HUD icons in screen pixels unless `world: true`.

- `world(s, g)` gives the level once: `tiles` (a flat array, row by row, of codes whose colours are in `tiles.json`), `width`, `height`, `theme`, `background`, `music`, `view`: `"flat"` (boards, arenas, seen straight on or from above), `"side"` (platform worlds), `"top"`, `"aerial"`. Change single tiles with `d.edit(x, y, code)`; call `g.rebuild()` when the whole world changes. With no tiles, the background fills the screen.
- `d.camera(x, y, zoom)` is the centre of the view. A board game fits its board: `zoom = Math.min(32 / (w + 2), 18 / (h + 3))`.
- `d.sprite(look, x, y, { id, t, state, flip, rot, scale, tint, alpha, z, flash })`: x is the middle, **y is the feet** of the look. Give moving things a stable `id` and always pass `t: g.time` so they animate. States: idle run jump fall hurt hit attack special sleep happy.
- `d.panel(x, y, w, h, color, { alpha, radius, border, borderWidth, world })`, `d.bar(x, y, w, h, value, color, { back, world })` (from the top-left corner), `d.text(key, x, y, { size, anchor, args, color, role, world, wrap })` (y is the middle of the line), `d.hud(look, x, y, scale)`, `d.slot(where, key, { args, size, color, role })`, `d.bullets(look, [x, y, ...])` for many small things, `d.light` in a dark level, `d.dim`, `d.fade`.
- HUD lines: `d.slot("top-left", "hud.coins", { args: [s.coins] })`. The places are top-left, top, top-right, bottom-left, bottom and bottom-right; lines put in one place go under each other, so they never meet. Use it for every plain HUD line, and keep boards, big words and floating numbers out of those corners.
- Draw order: tiles, then panels drawn before the first sprite (the well, the table, the ring: draw it first), sprites by `z`, then panels drawn after the sprites, bars, text. So a panel behind your HUD and menu text comes after the sprites, and never over the place where play happens.

### Drawing a 3D game

Metres, y up, +x right (east), +z away (north). Up on the pad is usually +z. `world(s, g)` returns `environment` (in `environments.json`), `music`, `ground` (a flat floor at height 0: `{ w, d, surface, tint }`, centred on the origin; or a grid of patches with `cols`, `palette` (`{ surface, tint }` each) and `cells` (indexes into it, row 0 at the far edge) for fields), `blocks` (boxes: centre, size, `surface`, `tint`, `glow`, `ramp: "north"` and so on) and `scenery` (many copies of a model). Surfaces for blocks: asphalt concrete brick metal rust wood stone sand grass snow painted glass none.

- Each frame: `d.camera(camera.chase(x, y, z, yaw, back, up, ahead, fov))`, `camera.firstPerson(...)`, `camera.orbit(...)` or `camera.topDown(...)`, then `d.object(model, x, y, z, { id, yaw, scale, tint, state, t, speed })` for what moves. `yaw` 0 faces +z. Effects take x, y, z. `g.float` in 3D takes screen pixels. `chase` and `orbit` keep themselves out of the level's blocks; a camera you work out yourself does too when you give it `on: [x, y, z]`, the place of whoever it is about. Big things you draw as objects don't count, so keep them off the line between the two.
- Use `body3d` for walls and floors: the list of blocks you draw is the list you collide with. For an endless runner, keep the player near z = 0 or send a fresh stretch with `g.rebuild()` every hundred metres or so; draw obstacles as objects.
- A first-person game needs light: walls the player can read from six metres away, so an `ambient` well above night even for a dark mood, wall tints no darker than #6b6259, and glowing lamps or crystals at junctions. Indoors and underground has a ceiling (a block over the corridors), never open sky: under a roof the page adds a soft light that goes along with the camera. Landmarks at junctions and a small map drawn with panels. Something carried in the hand stays small and low in a corner.

### Building blocks

Each is an object in `forge:lib`; signatures are in the reference.

- `board`: grids. Match three: `swapCells`, `findMatches(b, 3)` (groups), clear them, `collapse(b)` (says what fell from where, for the animation), `refill`. Falling blocks: `rotateShape`, `fits`, `turnWithKicks`, `stamp`, `dropDistance`, `fullRows`, `clearRows`. Also `region`, `neighbours`, `holes`, `columnHeights`.
- `body2d`: boxes with speed against a board of tiles (`move`), `overlap`, `touching`, `bounceCircles` (balls, pucks), `keepInside`, `friction`, `separate`, `nearest`.
- `body3d`: walkers and balls against blocks (`moveWalker`, `moveBall`, `wallsFromRows`, `raycast`, `canSee`, `surfaceBelow`).
- `move`: paths over a board (`path`), things following waypoints (`walker`, `walk`, `furthest` for tower targets), `seek`, `flee`, `turnToward`, `angleTo`.
- `brain`: `choose(s, options, score, skill)` picks an option well or badly by skill (an opponent's difficulty dial); `bestMove(game, position, depth)` looks ahead in a turn game.
- `turns`: decks and hands (`makeCards`, `draw`, `playCard`, `discardHand`), dice, whose turn it is, and an action queue so things happen one at a time where the player can see them.
- `waves`: spawn schedules (`schedule`, `dueSpawns`), `ramp` for rising difficulty, fair bags (`bag`, `nextFromBag`, `peekBag`).
- `beat`: a song clock, charts, `judge`, `missPassed`, `upcoming`. Call `g.songTime(clock.t)` every step so the music keeps to it.
- `score`: combos and multipliers. `menu`: a cursor over lists and grids. `camera`: following and 3D cameras. `clock`: tweens.

### The pilot: the bot that proves the game can be played

Write one of: a function `pilot(s, g)` that returns the buttons to hold now (best when the right move is easy to say: follow the path, catch the nearest, press on the beat, play the best card); `{ search: { value, every, depth } }`, which tries buttons on copies of the state and keeps what gives the best `value` (good for dodging and arenas; `value` must reward getting closer to the goal smoothly); a turn game's pilot can call the same `brain` the opponent uses. The pilot sees the whole state. It must win every level with the assist within about three minutes of play, and should usually win without it. For a button that must be pressed afresh, let go between presses: `g.tick % 6 === 0 ? { a: true } : null`. A menu or shop inside play needs the pilot to choose too.

### What the bot holds a game of your own to

Blocks: a crash; a scene fault (an unknown look, model, sound or text key; too many of anything); a step over 50 ms or a 95th percentile over 2 ms; two runs with the same seed that differ; no button that changes anything; nothing changing for 10 s, or no progress for 40 s, while the pilot plays; a level the pilot can't win with the assist (or, for `score`, can't beat doing nothing at least two to one, or a run that never ends); being hurt in the first two seconds; winning with no input; a fact the design named that the game doesn't report; a crash or fault under random buttons; words that stay over other words or run off the screen (it knows how wide letters are); a camera inside a block, or a hero behind one for long. Warns: a declared button that never does anything; a level that can't be lost; a last level easier than the first.

### Making it a good game

- **One core loop, done well.** Say it in a sentence and build that first. It should feel like a real game of its kind, with the rules players of that kind expect.
- **Controls answer at once.** Act on the step the button goes down; buffer presses (`g.pad.buffered("a")` then `g.pad.use("a")`); repeat held directions in grids (`g.pad.repeat`).
- **Every action is felt**: a sound, an effect, a small scale or flash, a rising number. Big moments get `g.shake` and `g.hitstop`. Move things smoothly with tweens; never let pieces jump from place to place.
- **The player always knows what to do**: the goal and how close it is on screen, what each button does in the first seconds of level 1 (a hint line that goes away), what is about to happen (the next piece, the next wave, the opponent's plan).
- **Use the whole screen.** Fill 1280 x 720: make the board, arena or pitch as large as fits, put the HUD in bands at the edge or panels beside the board, and never leave a small play area in an empty screen. Characters are 1.5 to 4 tiles tall in an arena or a fight, not specks.
- **Levels rise**: level 1 teaches with room to make mistakes; each later level adds something new (a piece, a foe, a rule, a place) and is a bit harder; rest follows effort; the last is a finale. Levels should look different too (theme, background, environment).
- **Fair**: show danger before it hurts, give a moment of safety after a hit, never take control away for long.
- **Nothing spills**: a letter is about 0.6 of its `size` wide, so a line of 20 letters at 28 is about 340 px; make the panel that wide, the size smaller or the words shorter. Lines in a panel are at least 1.4 times their size apart, and one panel never covers another's words.
- **Play has edges**: a board, well, ring or pitch has a frame and its own ground, darker or plainer than the background behind it, so the player sees where it ends.
- **Readable**: text at least 20 px, light on a dark panel; things you collect, things that hurt and the player in clearly different colours and shapes.
- **Cheap steps**: no work that grows with the level every frame; search the map once and keep the answer in the state.

### Notes by kind of game

- **Falling blocks**: a 10 by 20 board, seven shapes of four from a fair bag, next and held pieces, soft and hard drop, a ghost where it will land, wall kicks, a lock delay of about half a second, rows that flash before they clear, speed rising by lines. The pilot tries every column and turn and scores heights, holes and rows.
- **Match three**: a cursor, pick up and swap; a swap that makes nothing swaps back; matches pop, pieces fall with easing, new ones drop in, chains count up and are worth more; four or five in a row make a special piece; never start with a match, and reshuffle when no move is left; goals per level (collect twenty of one kind, clear the frosting, a score in so many moves). The pilot looks for the swap that clears most of what the level wants.
- **Cards and boards**: show the hand big, what each card costs and does, and what the opponent means to do next; energy each turn; the action queue shows each effect; at least ten kinds of card that work together, new ones after a win; an opponent with a skill dial. A turn is never stuck: ending it is always possible.
- **Football and other team sports**: a pitch with lines and goals wider than the ball needs, one ball owned by `body2d`, the nearest teammate to the ball is the one you control (with a marker), pass, shoot with power, tackle; teammates and rivals keep places in a formation that shifts with the ball and one chases; keepers; throw-ins can be simple bounces; a clock and a score; opponents get quicker and cleverer by level. Scores stay close: keepers save most shots from far out or straight at them, rivals tackle and shoot on target, and if the pilot wins by more than about three goals the rivals are too weak. After a goal everyone goes back to their places for a kick-off. The pitch has a centre circle, a halfway line and boxes, the whole goal is on screen, players never stand inside each other, the ball is drawn big with a shadow and over the players, and each team's name is beside its score in its colour.
- **Tower defence**: a path seen clearly, build spots or free cells, a cursor, three to five towers that differ (fast, splash, slow, long range), upgrades and selling, money from kills, waves with names and a preview of the next, foes that differ (fast, armoured, many, flying), lives. The pilot builds by a plan from the level's data.
- **Rhythm**: notes travel to a line on the beat, judged perfect or good or missed with a word each time, combo, energy that fails a song; charts that follow the song's melody and drums, easy first; the song in `songs.json` at the chart's tempo.
- **Runners**: lanes or a jump and a slide, speed that rises, patterns of obstacles with always one way through, coins that draw the safe line, power-ups, a distance counter. A level is a distance to reach. Dress the edges of the track closely (trees, fences, huts, banks within a few metres, something different every hundred metres), keep the camera low and near so the runner fills about a fifth of the screen's height, make obstacles big and unlike the ground in colour, and give each level its own time of day.
- **First-person mazes**: walls from `rows`, turning at a steady rate, doors and keys, things to find, a map that fills in, landmarks at junctions, a light you carry.
- **Farming and other sims**: a day clock, tiles to till, plant, water and harvest, crops that grow in visible stages, money, a shop, a goal per season, nothing lost for ever; make days short (about a minute) and time pass quicker on request.
- **Fighting**: side view, two fighters each 8 to 10 tiles tall (looks drawn at that size, limbs as parts with a pose for every move), standing on a floor at about y 16, always facing each other and never inside each other (push them apart to about 3 tiles). Walk, jump, crouch, a quick punch, a slow kick, a throw and a special with a meter, blocking by holding back. Every move has start, hit and recovery steps and a reach; draw the matching state for all of them. Hit stop, knockback, a spark where it lands, and hit stun longer than the punch's recovery so two or three moves chain into a combo, counted on screen. Health bars across the top that drain towards the middle, rounds with pips, a timer. The opponent's reactions, blocking and choices get better by level, and each opponent favours different moves. Hints only in the first level's first seconds. The pilot keeps its distance, blocks and punishes.

### Looks, sounds and songs for a game of your own

Looks, tiles, backgrounds, models and environments are written as for the families above. `sfx.json` (schema `sfx`) holds sounds as numbers: `{ "coin": { "wave": "square", "from": 880, "seconds": 0.18, "notes": [0, 7], "volume": 0.4 } }` (waves: square triangle saw sine noise; `to` slides the pitch, `noise` mixes hiss in, `vibrato`, `muffle`). `songs.json` (schema `songs`) holds songs: `tempo`, `patterns` (instrument to 16 or 32 steps, four a beat; 0 silent, -1 hold, else a MIDI note or up to four; instruments lead bass pad pluck kick snare hat noise), `order`, `mix`. Their names are used like the built-in ones: `g.sound("coin")`, `music: "market-day"`. A model part can be `smooth: true` (a ball, a head) instead of faceted.

## Saves

At most 4 KB of JSON: numbers, booleans and short ids (`^[a-z0-9._:-]{1,40}$`), keys short ids, nested at most 3 levels. Kept per game and per mode. A save that breaks any rule is a fresh start, never a partial one. The platformer keeps its own (levels done, lanterns, dewdrops spent, owned cosmetics, helper mode, map node).

## How a game is tested (the bot)

Every game exposes the same test interface: `levels`, `start(level, { seed, assist })`, `step(pad)`, `status`, `pilot`, `facts`, `scene`. `playLevel(game, level, { seed, assist })` (from `@forge/game-lib`) runs a level headless and reports `crash`, `unsafe-start`, `unwinnable` or `softlock`. The platformer's pilot searches button macros against the real simulation, steered by a distance field, so it plays the game the player plays. **A finding blocks the package.** Run it yourself:

```
pnpm games:build          # checks and builds every game under games/
pnpm games:test           # the bot plays every level of every built game
```

## Helper mode and the difficulty assist

The platformer has a **helper mode** (more hearts, slower enemies) the player turns on in the pause menu. The bot's `assist: { invulnerable: true }` is separate: it makes the pilot unhurtable so level reachability can be proved.

## Checklist before you hand a package over

1. `pnpm games:build` is clean (shape, hashes, data schemas, static code check).
2. Every key your data and look names exists in `text.json`.
3. `pnpm games:test` passes: every level, chapter or stage finishes, no scene faults, no `flat` findings (each meets its challenge band).
4. Title, description and every text are fine for a child.
