/**
 * The starter templates the AI builds games from, and the finished sample games. Both are
 * plain recipes (JSON in game-kit/templates and game-kit/samples): nothing about them is
 * special to any adapter. Raw JSON: run validateRecipe before playing one.
 */
import kartSample from "../samples/beach-kart-race.json" with { type: "json" };
import catSample from "../samples/cat-cloud-jump.json" with { type: "json" };
import forestSample from "../samples/forest-gem-quest.json" with { type: "json" };
import dungeonSample from "../samples/key-dungeon.json" with { type: "json" };
import kartTemplate from "../templates/kart-racer.json" with { type: "json" };
import platformerTemplate from "../templates/platformer-3d.json" with { type: "json" };
import topdownTemplate from "../templates/topdown-adventure.json" with { type: "json" };

/** Starter templates, keyed by their `meta.template` name. */
export const TEMPLATES: Readonly<Record<string, unknown>> = {
  "platformer-3d": platformerTemplate,
  "topdown-adventure": topdownTemplate,
  "kart-racer": kartTemplate,
};

/** Finished sample games built from the templates, keyed by file name. */
export const SAMPLES: Readonly<Record<string, unknown>> = {
  "cat-cloud-jump": catSample,
  "forest-gem-quest": forestSample,
  "beach-kart-race": kartSample,
  "key-dungeon": dungeonSample,
};
