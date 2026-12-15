/** The game families the worker can run: family name to the factory that makes a game. */
import type { RuntimeFactory } from "../core/runtime.ts";
import { createAdventureRuntime } from "../adventure/runtime.ts";
import { createHorrorRuntime } from "../horror/runtime.ts";
import { createPlatformerRuntime } from "../platformer/runtime.ts";
import { createRacingRuntime } from "../racing/runtime.ts";
import { createShooterRuntime } from "../shooter/runtime.ts";
import { createCustomRuntime } from "../general/runtime.ts";

export const RUNTIMES: Record<string, RuntimeFactory> = {
  platformer: createPlatformerRuntime,
  racing: createRacingRuntime,
  adventure: createAdventureRuntime,
  shooter: createShooterRuntime,
  horror: createHorrorRuntime,
  custom: createCustomRuntime,
};
