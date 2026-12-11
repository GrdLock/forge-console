# Growing into advanced games

Forge starts with simple, pre-structured games built from kit parts and "when X, do Y" rules. The goal is to grow into more advanced games later (dungeon crawlers with keys and bosses, multi-level platformers with shops, physics puzzles) without a rewrite. Written 2026-12-10, after Phase 0 session 2.

## What already helps

- **Versioned recipes with migrations** (`formatVersion`, `game-kit/src/recipe/migrate.ts`): new features arrive as a new format version and old games keep loading.
- **Deterministic runtime, frame in and commands out**: the bot and tests can drive any game, however complex.
- **Sandboxed game renderers**: richer game logic can run without being able to harm the device.
- **A small engine contract**: the kit talks to the engine only through commands, so new abilities are new commands, not engine rewrites.

## Changes to make now, while they are cheap

### 1. Kit part registry (session 2b, before session 3): done

Done on 2026-12-10: see "Adding a part" in [recipe-format.md](recipe-format.md). Until then, the player controllers, cameras, entities, goals and actions were fixed lists in the Zod schema (`discriminatedUnion`) and `switch` statements in `runtime/session.ts`. Replace them with a registry:

- Each part registers its own Zod settings schema, defaults and limits, its runtime behaviour (step, touch, events) and its docs for the AI.
- The recipe schema and the generated JSON Schema are built from the registry.
- Rule actions and events register the same way.
- Adding projectiles, vehicles, characters you talk to, inventory, switches or puzzles then means adding a part file, not editing the core.

Done when: the existing parts, actions and the three samples work unchanged through the registry, and adding a test-only part needs no change outside its own file.

### 2. Room in the engine contract (session 3): done

Done on 2026-12-10: see "Runtime contract" in [recipe-format.md](recipe-format.md). Havok runs physics objects; the session already asks for player animations; levels are built through `levelContent`, and `level.load` / `level.unload` swap them. Until then:

The adapter only handles the player's collisions today, and everything else moves kinematically. Design the adapter for these now, even if only stubbed:

- **Physics objects** owned by the adapter (pushable crates, thrown objects, things that react to hits), with commands to spawn them and apply forces, and collision events sent back to the kit.
- **Named animations** (walk, jump, attack) played by command.
- **Loading and unloading a level** by command, so games can have more than one.
- Keep the three templates as recipes, never special cases in the adapter.

### 3. AI service as a tool loop (session 4): done

Done on 2026-12-10: see [ai-providers.md](ai-providers.md). Until then:


Advanced games won't come out right in one AI reply. Build `ai-service` so a request can run as a loop in which the model calls tools: validate the recipe, run the bot, read errors and logs, then fix and retry. Every request has a cost and time budget. Simple games finish in one pass; advanced ones get more turns. This also fits Claude subscription sign-in, which runs through the Agent SDK.

### 4. Stretch tier in the benchmark (session 7)

Add about 5 advanced requests (for example "a dungeon crawler with keys and a boss", "a 3-level platformer with a shop"). They are tracked over time but are not part of the Phase 1 gate.

## Recipe format version 2 (session 7b, done 2026-12-11)

| Feature | What it unlocks |
| --- | --- |
| Variables and conditions in rules (`set`, `add`, `if`) | Keys and doors, switches, quest steps, "if you have the key, open the door" |
| Multiple levels and menus, with progress carried between them | Worlds, hubs, shops, title and game-over screens |
| Save data | Progress that survives closing the game |
| Small scripts for unique logic | Anything the kit's parts and rules can't express |

Scripts run in the kit's own small interpreter (Forge Script, `game-kit/src/script/`) with an exact step budget, so a bad script can't freeze the game. We chose it over QuickJS: it runs synchronously inside the session, counts steps exactly, needs no WebAssembly or new dependency, and exposes only what games need. Scripts can only read game state and call rule actions: no engine, network or file access. A migration moves every v1 recipe to v2 unchanged. Details: [recipe-format.md](recipe-format.md#format-2-variables-levels-menus-save-data-and-scripts); results: [benchmark.md](benchmark.md).

## Optional: freeform games (adult mode only)

As a last resort for games the kit can't express, the AI could write a whole Babylon game directly, run in the same locked-down game renderer. It would be a separate game type, off in kid mode, so it never weakens the tested kit. Decide after recipe v2 is in use.
