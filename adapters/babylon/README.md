# adapters/babylon

Runs game recipes on Babylon.js with Havok physics. The only place allowed to import the engine (CLAUDE.md rule 2). Built in Phase 0, session 3.

## Play in a browser

```sh
pnpm play
```

Opens a dev page at http://localhost:5173 with a picker for the templates and samples. Keyboard: WASD or arrows move, Space = A, J = B, K = X, L = Y, Q/E = L/R, Enter pauses. Any standard gamepad works too (stick or D-pad, face buttons, shoulders, Start). Press A after a win or loss to play again.

## Using it

```ts
const havok = await loadHavok({ wasmUrl }); // the shell decides where the wasm comes from
const game = createGame({ engine, recipe, havok, input, hud, sound });
game.run(); // or game.stepFrame(input) for one tick without rendering (tests, the bot)
```

`recipe` must come from `validateRecipe`. Nothing in the adapter knows any template or kit part: it carries out the kit's commands (`game-kit/src/runtime/commands.ts`) and draws what the recipe describes. `src/no-special-cases.test.ts` fails if a part or template name appears in the source.

## Files

| File | Job |
| --- | --- |
| `src/game.ts` | Session, scene and the fixed 60 Hz loop: observe → `session.step` → commands → player move → Havok step |
| `src/commands.ts` | Carries out each kit command (exhaustive: a new command doesn't compile until handled) |
| `src/world/level.ts` | Builds a level from `levelContent`: meshes by role, static and kinematic bodies, show/hide/remove, riding lifts |
| `src/world/shapes.ts`, `materials.ts`, `sky.ts` | Shapes with matching Havok shapes, the built-in materials, the sky presets |
| `src/world/actors.ts` | Player and entity visuals behind `AssetResolver` |
| `src/physics/havok.ts` | Loading Havok and stepping it by hand |
| `src/physics/player-body.ts` | The player's collision: a Havok character controller moved with the kit's velocity |
| `src/physics/objects.ts` | Physics objects: spawn, push, bodies and contacts back to the kit |
| `src/animation.ts` | Named animations: a model's own, or a small made-up motion for placeholders |
| `src/hud.ts`, `src/audio.ts` | DOM HUD overlay; sounds |
| `src/input/browser-input.ts` | Gamepad and keyboard to `GameInput` |
| `dev/` | The browser dev page (Vite) |

## Stubbed for now

- **Models:** every `lib:` and `gen:` asset shows a placeholder (a capsule for the player, coloured shapes for the rest). The low-poly library plugs in through `AssetResolver`.
- **Sound:** each sound plays a short blip pitched from its name; music is silent.
- **Physics objects, `animation` and levels:** fully handled, but no v1 recipe uses them yet.
