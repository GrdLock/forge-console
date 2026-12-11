/**
 * What the auto-test bot plays a game through. The fake world (headless, used by the AI
 * service on every check) is one driver; an engine adapter can be another, so the same bot
 * can play a game on real physics.
 */
import type { GameInput } from "../input.ts";
import type { Kit } from "../kit/create-kit.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Recipe } from "../recipe/schema.ts";
import type { FrameResult } from "../runtime/commands.ts";
import type { GameSession } from "../runtime/engine.ts";
import { createFakeWorld } from "../testing/fake-world.ts";

/** Frames per second the bot plays at. */
export const BOT_FPS = 60;

export interface BotDriver {
  readonly session: GameSession;
  /** Play one 1/60 s frame with this input. */
  step(input: GameInput): FrameResult;
  /** Put the player's feet here, standing still. */
  place(feet: Vec3): void;
  /** Where the player is now and whether it stands on something. */
  readonly player: { readonly position: Vec3; readonly grounded: boolean };
  /** Let go of the game when the bot is done with it (an engine scene, say). */
  dispose?(): void;
}

/** Starts a fresh game for the bot. Called more than once per test. */
export type DriverFactory = (recipe: Recipe) => BotDriver;

/** The headless fake world (game-kit/src/testing/fake-world.ts). */
export const fakeWorldDriver =
  (kit: Kit): DriverFactory =>
  (recipe) => {
    const session = kit.createSession(recipe);
    const world = createFakeWorld(session.game);
    const dt = 1 / BOT_FPS;
    return {
      session,
      step(input) {
        const result = session.step(dt, input, world.observe());
        world.apply(result, dt);
        return result;
      },
      place: (feet) => world.place(feet),
      get player() {
        return world.player;
      },
    };
  };
