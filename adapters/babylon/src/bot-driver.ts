/**
 * Lets the game kit's auto-test bot play a game on Babylon and Havok instead of the fake
 * world, to check a game on real physics. Nothing here knows any part or template.
 */
import type { BotDriver, DriverFactory } from "@forge/game-kit";
import { type AbstractEngine, NullEngine } from "./babylon.ts";
import { createGame } from "./game.ts";
import type { Havok } from "./physics/havok.ts";

/** A bot driver that runs each game headless (a NullEngine unless another engine is given). */
export function babylonBotDriver(
  havok: Havok,
  engine: () => AbstractEngine = () => new NullEngine(),
): DriverFactory {
  return (recipe) => {
    const game = createGame({ engine: engine(), recipe, havok, feedback: false });
    const driver: BotDriver = {
      session: game.session,
      step: (input) => game.stepFrame(input),
      place: (feet) => game.placePlayer(feet),
      get player() {
        const seen = game.lastObservations?.player;
        return { position: seen?.position ?? game.player.feet, grounded: seen?.grounded ?? false };
      },
      dispose: () => game.dispose(),
    };
    return driver;
  };
}
