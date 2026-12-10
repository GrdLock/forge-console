# game-kit

The engine-neutral game recipe format, the hand-tuned kit parts and the game runtime. Plain TypeScript: no engine, DOM, Node or other Forge imports, so it runs in the sandboxed game, the auto-test bot and the AI service alike. Format guide: [docs/recipe-format.md](../docs/recipe-format.md).

- `src/recipe/`: the recipe schema (Zod, the source of truth), validator, migrations, `repeat` expansion and the kid-mode text collector
- `src/parts/`: kit parts. Player controllers (platformer, top-down, kart), cameras, pickups, enemies and goals, each a settings schema plus pure logic
- `src/runtime/`: the game session (frame in, commands out) and the rules engine
- `src/testing/fake-world.ts`: a minimal stand-in adapter for headless play in tests
- `schema/recipe.v1.schema.json`: generated JSON Schema (`pnpm schema`)
- `samples/`: three sample games, validated and played headless by `src/samples.test.ts`

Still to come: the auto-test bot (Phase 0, session 7).
