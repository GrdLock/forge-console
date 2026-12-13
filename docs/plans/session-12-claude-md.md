# Session 12: edits for `.claude/CLAUDE.md`

Session 12 does not edit `.claude/CLAUDE.md` (the file is the coordinating session's to change). These are the exact edits, by hand or from that session.

## 1. Decisions so far, the "Game runtime 2" bullet

At the end of that bullet, after "Lumi's 13 levels rebuilt", add:

```
. Session 12 (done): racing is a library family (`game-lib/src/racing/`: road frame with shortcut, split and secret branches, four vehicle kinds, rivals on a racing line, items, hazards, cups, garage, helpers, menus, bot and depth report) on a 3D scene boundary (`level3d`, `frame3d`, checked by `scene/check3d.ts`); `adapters/babylon/src/scene3d/` draws it (no Havok: a package's physics is the library's own) and `runPackagePage3d` is the 3D page; the device game page picks the adapter by the manifest's `dimension`. The second reference game is *Whizzwood Rally* (`games/whizzwood/`, `builtin-whizzwood`: nine tracks in three cups, eight racers and a secret rival), generated from `tools/`. The 3D frame-time gate is p95 at most 33.3 ms (60 fps the goal)
```

## 2. Repo map

Replace the `adapters/babylon/` line's parenthesis "(future: a 3D scene renderer for game packages in session 12, `adapters/three/`, `adapters/godot/`)" with "(and, from session 12, `src/scene3d/`: the 3D scene renderer for game packages; future: `adapters/three/`, `adapters/godot/`)".

Replace the `games/` line's "(session 11: `lumi/`, a 2D platformer)" with "(`lumi/`, a 2D platformer, and `whizzwood/`, a 3D kart racer)".

## 3. Commands, "Game packages"

`pnpm games:fps [game]` and `pnpm games:shots [game] [levels…]` pick the 2D or the 3D dev page by the game's dimension (the 3D page is on port 5187, `FORGE_3D_PORT`; the PixiJS one on 5186). The 3D page: `pnpm play:3d`, then `http://localhost:5173/?game=whizzwood` (`&assist=1`, `&test=1`, `&debug=1`, `&seed=N`).

Add to the same Commands bullet (after `pnpm games:e2e`): `pnpm games:walk [whizzwood|lumi]` plays the real dev page with real key presses through every screen (title, story skip and read-through, every menu, a race with pause and quit) and fails on any scene fault or if the host stops (not in `pnpm check`; the kid-mode `games:e2e` also goes title → story → menus → race). A track's `scatter` entry can take `clear` (metres kept off the sight lines across bends).

Also in Commands: `pnpm games:walk <game> --throttle 6 --fps 5` walks every level start on a slow page (CPU slowed 6 times, 5 frames a second) and prints the level build times. In "Decisions so far" (game runtime 2): the page watchdog allows 2 s of silence, forgives a late check up to three times and does not count the page's own level build; the one worker step that sends a level may take 4 s; a stop is explained in `host.stopReason`.

## 4. The 3D look baseline (session 12, phase 5)

In "Decisions so far", the "Game runtime 2" bullet, after "...The 3D frame-time gate is p95 at most 33.3 ms (60 fps the goal)", add: "Every 3D game gets a look baseline from the renderer (`adapters/babylon/src/scene3d/`: `texture-paint.ts`, `textures.ts`, `lighting.ts`, `quality.ts`): 12 procedural surface kinds named in data (an environment's `look`, a model's or part's `surface`, a level's `look`; `game-lib/src/world3d/look.ts`), a sun with one soft shadow map, hemispheric light, pooled lamp lights, bloom on glowing parts, ACES tone mapping, and Low/Medium/High tiers with a governor that steps down when p95 goes over 33.3 ms. Packages never write textures or shaders. See `docs/plans/session-12-look.md` and the 'look of a 3D game' section of `game-lib/GUIDE.md`."

In "Commands", the `pnpm games:fps` text: add "`--tier low|medium|high|all|auto`, `--cpu 1,4`, `--levels a,b` (3D prints the world build and texture paint times too)", and `pnpm games:shots` "`--tier`".

