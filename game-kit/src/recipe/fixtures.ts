/** A small valid recipe for tests to start from and break on purpose. Not exported by the package. */
import type { RecipeInput } from "./schema.ts";

export function minimalRecipe(): RecipeInput & Record<string, unknown> {
  return {
    formatVersion: 2,
    meta: { title: "Test Run" },
    player: { controller: { part: "player.platformer" } },
    camera: { part: "camera.follow" },
    level: [
      { id: "ground", size: [20, 1, 20], position: [0, -0.5, 0], material: "grass" },
      { id: "flag", role: "zone", size: [2, 3, 2], position: [0, 1.5, 8] },
    ],
    entities: [
      {
        id: "coin",
        part: "pickup.collectible",
        position: [0, 1, 2],
        repeat: { count: 3, step: [1, 0, 0] },
      },
      {
        id: "crab",
        part: "enemy",
        path: [
          [3, 0, 4],
          [-3, 0, 4],
        ],
      },
    ],
    goal: { part: "goal.reach", target: "flag" },
  };
}
