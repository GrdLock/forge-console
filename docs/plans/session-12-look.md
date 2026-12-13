# Session 12: the 3D look baseline

The owner's rule (`docs/game-quality-plan.md`, "A 3D look baseline"): every 3D game gets textured surfaces and real lighting from the renderer, cheap enough for the handheld and costing the AI nothing to build. Modelled on Dead Hours (read-only reference: canvas-painted tileable textures with baked bump maps, tints, a hemispheric light and a few pooled point lights, fog, ACES tone mapping, bloom on emissive parts).

## What was built

- **Surface kinds** (`game-lib/src/world3d/look.ts`): `asphalt dirt grass sand snow rock wood brick metal painted fabric water`. A level environment has an optional `look` (ground, road surface kinds, wall, fence, kerb, hedge kinds; time, exposure, contrast, vignette, glow, lights, grain), a model has a default `surface` and each part may name one, and a level scene may set `time` and `ground`. Everything is validated (`check3d.ts`), with sensible defaults per environment (ground kind from the ground colour, lamps for dark worlds).
- **Textures** (`adapters/babylon/src/scene3d/texture-paint.ts`, `textures.ts`): pure painters (tileable value noise, grain, blobs, cracks, strokes) paint a near-white texture per kind, deterministic per seed, 128/256/512 px by tier, with a wrapping Sobel bump map baked from the brightness. One kind is painted per frame (so a level never stalls), once per page, cached for the session. UVs come from a vertex's world position (or the model's own space) by its dominant normal axis, in tiles of the kind's size, so seams line up. Colours stay the game's: vertex colours tint the near-white grain. A mesh has one sub-mesh per kind under a multi-material, with one shared material per kind.
- **Lighting** (`lighting.ts`): the sky/ambient hemispheric light and the environment's sun (the sun's height and warmth from `time`), one soft shadow map (PCF) sized by tier, following the camera target and snapped to texels, cast by the nearest objects (budgeted by mesh count) and tall nearby scenery in 48 m chunks; a pool of point lights moved to the nearest glowing fixtures with a fade; a glow layer on glowing parts in their own colour.
- **Atmosphere:** the sky gradient, clouds and sun stay (unlit, not tone mapped); the fog stays linear (existing tuning and culling depend on it); ACES tone mapping with exposure, contrast and a light vignette through the scene's image processing, with unlit materials (sky, glow, decals, effects, blob shadows, billboards) exempted.
- **Quality tiers** (`quality.ts`): Low (128 px, no bump, no shadows, no bloom, no lamp lights, fewer particles, no weather), Medium (256 px, bump, 1024 shadow map over 34 m with 24 casters, bloom, 2 lamp lights) and High (512 px, 2048 map over 48 m, 90 casters, 4 lights). `TierGovernor` starts at Medium on the device and steps down one tier when the p95 over a 120-frame window is above 33.3 ms. The dev page takes `?tier=low|medium|high|auto`.
- **Frame cost work:** materials are frozen once a level has settled (a large saving: the engine otherwise re-derives every sub-mesh's shader each frame), after a spread-out warm-up of every mesh's shaders; the shadow render list is never edited in place (the engine re-checks every shader in the scene when it is); shadow casters are picked nearest-first within a budget.

## Measuring

`pnpm games:fps whizzwood [--tier low|medium|high|all|auto] [--cpu 1,4] [--levels a,b] [--x '{"bloom":false}']` prints p50/p95/p99, the world build time and the texture paint time (all kinds, and the longest single paint). `pnpm games:shots --tier low|medium|high` for pictures. Results are in `docs/decisions.md`.

## Not done / deviations

- Fog stays linear rather than exponential; tuning and culling use its near/far.
- No distance-based texture fade or detail texture; the tile sizes were chosen to hide repeats at chase-camera distance.
