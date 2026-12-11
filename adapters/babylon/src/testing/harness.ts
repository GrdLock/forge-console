/** Test helpers: Havok from node_modules, and games on a NullEngine (no GPU, no window). */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type GameInput, formatErrors, validateRecipe } from "@forge/game-kit";
import { NullEngine } from "../babylon.ts";
import { type GameOptions, type RunningGame, createGame } from "../game.ts";
import { type Havok, loadHavok } from "../physics/havok.ts";

let havok: Promise<Havok> | null = null;

export function testHavok(): Promise<Havok> {
  const require = createRequire(import.meta.url);
  havok ??= loadHavok({
    wasmBinary: readFileSync(require.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
  });
  return havok;
}

export async function startTestGame(
  json: unknown,
  options: Partial<Omit<GameOptions, "engine" | "recipe" | "havok">> = {},
): Promise<RunningGame> {
  const v = validateRecipe(json);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  return createGame({
    engine: new NullEngine(),
    recipe: v.recipe,
    havok: await testHavok(),
    ...options,
  });
}

/** Run ticks, stopping early when the game ends; returns every tick's events. */
export function run(game: RunningGame, ticks: number, input?: (tick: number) => GameInput) {
  const results = [];
  for (let t = 0; t < ticks; t++) {
    const r = game.stepFrame(input?.(t));
    results.push(r);
    if (r.outcome !== "running") break;
  }
  return results;
}
