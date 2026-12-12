# Game recipe format (version 2)

> **Newer games are game packages, not recipes.** From session 11 the AI makes a game as data plus a few lines of code on the Forge game library; see [`game-lib/GUIDE.md`](../game-lib/GUIDE.md). Recipes still play (the Babylon recipe runtime is unchanged) and are described below.

A **recipe** is a short JSON file that describes a whole game: which kit parts it uses and how they're tuned, the level layout, and "when X happens, do Y" rules. The AI writes recipes; it never writes engine code. The game kit (`game-kit/`) validates and runs them, and an engine adapter (`adapters/babylon/`) draws them. Written in Phase 0, session 2 (2026-12-10); format 2 (variables, conditions, levels, menus, save data and scripts) added in session 7b (2026-12-11). Format 2 only adds fields: every version 1 recipe is a valid version 2 recipe, and plays exactly the same.

- Source of truth: the core sections in `game-kit/src/recipe/schema.ts`, plus each kit part's own definition (see [Adding a part](#adding-a-part))
- JSON Schema (generated, committed): `game-kit/schema/recipe.v2.schema.json` (and the frozen `recipe.v1.schema.json`). Regenerate with `pnpm schema`; a test fails if it drifts
- Templates: `game-kit/templates/` (3D platformer, top-down adventure, kart racer). Samples: `game-kit/samples/` (Cat Cloud Jump, Forest Gem Quest, Beach Kart Race, and Key Dungeon, which uses every format 2 feature)

## World conventions

| Thing | Convention |
| --- | --- |
| Axes | Y up, +X right, +Z forward (away from the start camera) |
| Units | Metres, seconds, m/s, degrees |
| Yaw | Degrees, clockwise seen from above: 0 faces +Z, 90 faces +X |
| Positions of the player and enemies | Their feet (bottom centre) |
| Positions of level objects | Their centre |

This is Babylon.js's default (left-handed) system. Other adapters convert (Three.js and glTF flip Z).

## Templates and samples

Templates are the starting points the AI builds games from (design.md: "the model picks a template"). Each is an ordinary recipe, small and plain, in `game-kit/templates/` and named after its `meta.template` value. No adapter treats a template specially.

| Template | File | What's in it |
| --- | --- | --- |
| 3D platformer | `platformer-3d.json` | Platforms, a lift, a hazard, stars, a stompable enemy, a flag to reach |
| Top-down adventure | `topdown-adventure.json` | A walled garden, three keys that open a gate, a chasing guard, an exit |
| Kart racer | `kart-racer.json` | A looped track, four checkpoints, boost pads, three laps against the clock |

The samples in `game-kit/samples/` are finished games built from them. Both are exported as raw JSON (`TEMPLATES`, `SAMPLES` from `@forge/game-kit`); run `validateRecipe` before playing one. Tests check every template validates and can be won and lost headless.

## Shape of a recipe

| Field | Required | What it is |
| --- | --- | --- |
| `formatVersion` | Yes | `2` (a `1` is migrated) |
| `meta` | Yes | `title` (40 chars), optional `description` (200 chars), `template` |
| `world` | No | `gravity` (20), `sky`, `killY` (falling below it costs a life), `music` |
| `player` | Yes | `controller` (a player part), `model`, `spawn`, `yaw`, `health`, `lives` |
| `camera` | Yes | A camera part |
| `level` | No | Level objects: `shape`, `role`, `size`, `position`, `rotation`, `material`, `model`, `hidden`, `motion`, `repeat` |
| `entities` | No | Pickups and enemies, each with `id`, `part`, `position` and its part's settings |
| `goal` | Yes | A goal part |
| `rules` | No | Up to 50 "when X, do Y" rules |
| `hud` | No | Which of score, health, lives, timer to show, plus an optional collected-items counter and up to 3 `variables` (`{var, label}`) |
| `variables` | No | Format 2: up to 20 named numbers (see [Format 2](#format-2-variables-levels-menus-save-data-and-scripts)) |
| `next` | No | Format 2: the level that meeting the top-level goal leads to |
| `levels` | No | Format 2: up to 8 more levels |
| `menus` | No | Format 2: up to 8 menus |
| `save` | No | Format 2: `level` and `bestScore` (both `false` by default) |
| `scripts` | No | Format 2: up to 10 named scripts, 4000 characters each |

Every setting has a default and hard limits. A value outside the limits is **rejected, not clamped**, so the AI sees the limit in the error and fixes it. Unknown fields are rejected too.

### Level object roles

| Role | Behaviour |
| --- | --- |
| `solid` | Can be stood on and bumped into (default) |
| `hazard` | Hurts on touch and bounces the player up |
| `zone` | Trigger area for goals, checkpoints and `zone.entered` rules; invisible unless it has a `model` |
| `decor` | Looks only |

`motion` makes an object move along a path (moving platforms). `hidden` objects are invisible and don't collide until a rule shows them.

### Ids, tags and `repeat`

- Ids are lowercase letters, digits and dashes, and must be unique.
- `tag` groups things (default: the id). Rules, goals and the HUD counter take a **target**, which matches an id or a tag.
- `repeat: { count, step }` makes a row of copies with ids `<id>-1`, `<id>-2`, … that share the tag. Limits are counted after expansion: 400 level objects, 200 entities.

### Assets

`lib:<name>` refers to the built-in library and `gen:<id>` to a cloud-generated model (later). Version 1 checks only the format; an adapter shows a plain shape when it doesn't know an asset.

The built-in library lives in `assets/library/`: low-poly models, sound effects and music loops, all CC0 (sources in `assets/library/LICENSES.md`). The names, kinds and one-line descriptions the AI sees are in `game-kit/src/assets/catalog.ts`; `manifest.json` maps each name to its file and clips, and a test keeps the two in step. A model is sized to its thing: a level object's model is as tall as its `size` box and fills its width (turned a quarter if that lines it up), any other model fits a cube of the thing's size. Characters and enemies play their own `idle`, `move`, `jump`, `attack` and `hurt` clips where they have them.

The kit also plays default sounds and effects for common events (`game-kit/src/assets/feedback.ts`): a jingle and sparkle on a pickup, a pop on a defeated enemy, a bump when hurt, a fanfare on winning and so on. They are keyed by event, so they work the same for every part.

## Kit parts

| Part | Key settings (defaults) |
| --- | --- |
| `player.platformer` | `maxSpeed` 6, `acceleration` 40, `airControl` 0.6, `jumpHeight` 2.5 m, `coyoteTime` 0.1 s, `jumpBuffer` 0.12 s, `jumpCut` 0.5, `doubleJump` false |
| `player.topdown` | `maxSpeed` 5, `acceleration` 50, `dash` true (X), `dashSpeed` 14, `dashTime` 0.15, `dashCooldown` 0.6 |
| `player.kart` | `topSpeed` 18, `acceleration` 12, `braking` 25, `reverseSpeed` 5, `coastDrag` 4, `steering` 110°/s |
| `camera.follow` | Behind and above; L/R orbit. `distance` 7, `height` 3 |
| `camera.chase` | Behind the heading, looks ahead. `distance` 6, `height` 2.5, `lookAhead` 4 |
| `camera.topdown` | Fixed angle. `height` 14, `pitch` 60°, `yaw` 0 |
| `camera.side` | Side-on, for 2.5D. `distance` 12, `height` 2 |
| `pickup.collectible` | `value` 10 points |
| `pickup.health` / `pickup.life` | `amount` 1 |
| `pickup.boost` | `kind` speed or jump, `multiplier` 1.5, `seconds` 3 |
| `enemy` | `behaviour` patrol (along `path`) / chase (from home, `aggroRadius` 6, `giveUpRadius` 10) / guard; `defeatBy` stomp / attack (B) / none; `damage` 1, `knockback` 6, `health` 1, `points` 50 |
| `goal.reach` | `target` zone |
| `goal.collect` | `target`, optional `count` (default: all) |
| `goal.defeat` | Optional `target` (default: every enemy that can be defeated) |
| `goal.survive` | `seconds` |
| `goal.race` | `checkpoints` (zone ids in order; the first is the start and finish line), `laps` 3 |

All pickups can `respawn` after some seconds. Every goal except `survive` takes an optional `timeLimit`. Buttons: A jumps or accelerates, B attacks or brakes, X dashes, L and R turn the camera.

### Adding a part

Parts, rule actions and events are registered, not hard-coded (`game-kit/src/kit/`). Each is one self-contained file that defines its settings (a Zod schema with defaults and limits), its behaviour, the text a player sees and a one-line description for the AI:

- `definePlayer`, `defineCamera`, `defineEntity` (or `definePickup` for pickups), `defineGoal`, `defineAction`, `defineEvent` in `kit/define.ts`. The examples are in `parts/` and `actions/`.
- Parts act on the game only through the context the session hands them (`kit/context.ts`): score, health, hits, bounces, events, commands, showing and removing things.
- A built-in part is its file plus one line in `BUILT_IN` (`kit/builtin.ts`); then run `pnpm schema`. Tests can build their own kit with `createKit([...BUILT_IN, myPart])` and change nothing else (`kit/registry.test.ts` does this).
- Within each phase of a frame, entities run by their part's `priority` (pickups 0, enemies 1), then in recipe order.

## Rules

```json
{ "when": { "event": "pickup.collected", "target": "gem", "count": 3 },
  "do": [{ "action": "despawn", "target": "gate" }, { "action": "message", "text": "The gate is open!" }] }
```

- **Events:** `game.start`, `pickup.collected`, `enemy.defeated`, `player.hurt`, `player.fell`, `zone.entered`, `checkpoint.passed`, `lap.completed`, `timer.elapsed` (with `seconds`).
  Format 2 adds `condition`, `level.started` and `level.completed`.
- **Filters:** `target` (id or tag, or a level id for the level events); `count` fires once on the nth match; `once` fires only the first time. Format 2 adds `if` (a condition) and `level` (only while that level is being played).
- **Actions:** `addScore`, `heal`, `damage`, `show`, `hide`, `despawn`, `boost`, `message`, `sound`, `win`, `lose`. Format 2 adds `set`, `add`, `goto`, `menu`, `save`, `run`, and the `if` item.
- Events caused by actions are not fed back into the rules in the same frame, so rules can't loop. Level events are queued to the next frame.

## Format 2: variables, levels, menus, save data and scripts

See `game-kit/samples/key-dungeon.json` for all of these in one small game.

**Variables.** `"variables": { "coins": { "initial": 0, "min": 0, "max": 99, "save": true } }`. Names are lowerCamelCase, up to 24 characters, and can't be `score`, `health`, `lives`, `time`, `best` or `level`. Values are numbers only, kept within `min` and `max`. `set` and `add` (`amount` defaults to 1, and may be negative) change them; a `message` can show one with `{coins}`, and `hud.variables` shows up to 3.

**Conditions** read variables and the built-in numbers `score`, `health`, `lives`, `time` (seconds played) and `best` (the best score saved): `{ "var": "keys", "op": ">=", "value": 3 }` (ops `== != < <= > >=`, default `==`), or `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`. They are used:

- in a rule's `when.if`, which must also be true for the rule to fire;
- by the `condition` event, which fires each time its `when.if` turns true (a rising edge, checked every frame);
- in an `if` item inside a `do` list: `{ "action": "if", "test": {...}, "then": [...], "else": [...] }`. `then` and `else` hold plain actions only, so there's no nesting;
- in a menu option's `if`, which greys the option out while false.

**Levels.** The top-level `level`, `entities`, `player.spawn` and `goal` are the level `main`. `levels` adds up to 8 more, each `{ id, title?, level, entities, spawn, yaw, goal?, next?, sky?, music? }`. Meeting a level's goal goes to its `next` level; the last level's goal wins the game. `goto` jumps to any level. Ids are unique across the whole game, and a rule can target things in any level. Score, health, lives and variables carry over, and each thing keeps whether it was removed or shown, so a hub you return to is as you left it. A level without a goal is a hub: the player must leave it with a `goto`.

**Menus.** `{ id, title, text?, options: [{ label, if?, do }] }`, with 1 to 6 options. The `menu` action opens one (at `game.start` for a title screen, or on `zone.entered` for a shop). An open menu pauses the game; the D-pad moves the highlight, skipping greyed-out options, and A picks. Picking runs the option's `do` and closes the menu. Menu text can show variables with `{name}`.

**Save data.** Variables marked `save: true`, plus `best` (with `save.bestScore`) and the furthest level reached (with `save.level`). It is saved when a level is completed, when the game ends, and by the `save` action. Save data is at most 32 named numbers (`cleanSaveData` refuses anything else). `createSession(recipe, { saved })` starts from it, and `session.saveData()` reads it.

**Scripts** are for logic that rules can't express. `"scripts": { "boss-down": "addScore(100 * vars.swords);" }` and `{ "action": "run", "script": "boss-down" }`. Forge Script is a small language that looks like JavaScript and runs in the kit's own interpreter (`game-kit/src/script/`):

- `let`, `const`, numbers, `true`, `false`, `null`, text in quotes, objects and lists, `+ - * / %`, comparisons (`==` and `!=` are strict), `&& || !`, `? :`, `if`, `else`, `while`, `for (…; …; …)`, `break`, `continue`, `return`, and `//` comments. No functions, classes, `new`, `this`, imports or closures.
- It reads `vars.<name>` (and can set it), `score`, `health`, `lives`, `time`, `best`, `level`, `event` (the event that ran the rule) and `player` (`position`, `velocity`, `grounded`), plus `random()` (seeded: the same game plays the same), `min`, `max`, `abs`, `floor`, `ceil`, `round` and `sqrt`.
- Every rule action except `run` is a function: `addScore(5)`, `show("door")`, `message({ text: "Hi" })`. Arguments are checked against the action's own schema when called.
- **Step budget:** every step counts. A run may take 5000 steps and a frame 20000; running over stops the script with an error, and the game goes on. A script error is a `script.error` event, which the auto-test bot reports as a crash.
- **Kid mode:** text can't be joined or built in a script, and any text a script shows must be a literal written in it, so `collectPlayerText` sees every string the player can see.
- A script with a syntax error fails validation with its line and column.

## Validation

`validateRecipe(json)` runs three steps and returns either the recipe with defaults filled in, or up to 20 errors, each with a `path`, a `code` and a plain message for the AI:

1. **Version:** a missing or newer `formatVersion` is rejected with a clear message; older versions are migrated step by step (`game-kit/src/recipe/migrate.ts`). Version 1 to 2 changes only `formatVersion` (and a `$schema` link to the v1 schema).
2. **Structure:** the Zod schema (types, ranges, unknown fields, lengths).
3. **Meaning:** unique ids (across all levels), targets that exist, variables, levels, menus and scripts that exist, scripts that parse, variable limits, a reach goal that points at a zone, enough pickups for a collect goal, a defeatable enemy for a defeat goal, race checkpoints that are zones, patrol enemies with a path, `giveUpRadius` ≥ `aggroRadius`, a spawn above `killY`, and the size limits after `repeat`.

**Kid mode:** `collectPlayerText(recipe)` returns every string a player will see (title, description, HUD labels, messages, level titles, menu titles, text and option labels, every text literal in every script, and any field a part lists in `playerText`) for the safety filter. `createKit` refuses a part with a free-text field it doesn't list, or with text inside a list, and refuses a part that reuses a built-in's name. A test also walks the JSON Schema and fails if a new free-text field appears.

## Runtime contract (for adapters)

`createSession(recipe, { saved? })` returns a session. Each frame the adapter calls `session.step(dt, input, observations)` and carries out the returned commands. See `game-kit/src/runtime/commands.ts`.

- **In:** `GameInput` (stick and buttons) and what the adapter's physics did to the player: position (feet), velocity, grounded.
- **Out:** `player.velocity`, `player.facing`, `player.teleport`, `player.animation`, `move` (enemies and moving platforms), `visible`, `remove`, `camera`, `sound`, `message`, `hud`, `outcome`, plus the frame's events.
- **Format 2** sends `level.unload` and `level.load` (then the new level's `visible` and `remove` state and a teleport to its spawn), `menu` (title, text, options with `enabled`, the highlighted option) and `menu.close`, and `save` (the save data, for the host to keep). Adapters build every level, the first included, from `levelContent(game, id)` (`game-kit/src/runtime/levels.ts`), including its sky and music. A version 1 game never sends these.
- **Room for later formats** (no recipe sends these yet, but adapters handle them): `physics.spawn` and `physics.push` for physics objects the adapter's physics owns, with `observations.physics` reporting their bodies and contacts back; `animation` to play a named animation on a thing.
- **Player animations:** the session asks for `idle`, `move`, `jump`, `fall`, `attack` and `hurt` when the player's state changes. A model without a named animation ignores it.
- **The adapter owns** rendering, audio and the player's collision with solids. **The kit owns** movement feel (it integrates gravity and jumps), cameras, enemies and moving platforms (kinematic), pickups and touch tests, rules, score, health, lives and the outcome.
- Sizes used for touch tests: player 1.6 m tall with a 0.4 m radius (`game-kit/src/parts/body.ts`). Adapters should size the player collider to match.
- The Babylon adapter (`adapters/babylon/`) runs all of this on Havok physics at a fixed 60 ticks per second; `pnpm play` opens it in a browser.
- Deterministic: the same recipe, input and observations give the same commands. `game-kit/src/testing/fake-world.ts` is a minimal stand-in adapter used by the tests (and later the auto-test bot).
