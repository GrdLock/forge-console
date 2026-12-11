/** The game families the worker can run: family name to the factory that makes a game. */
import type { RuntimeFactory } from "../core/runtime.ts";

export const RUNTIMES: Record<string, RuntimeFactory> = {};
