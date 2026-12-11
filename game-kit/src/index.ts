/** Engine-neutral game recipe schema, kit parts and the auto-test bot. No engine, DOM or Node imports. */
export const MODULE_NAME = "@forge/game-kit";

export * from "./input.ts";
export * from "./math/vec3.ts";
export * from "./kit/builtin.ts";
export * from "./kit/context.ts";
export * from "./kit/create-kit.ts";
export * from "./kit/define.ts";
export * from "./kit/registry.ts";
export * from "./parts/body.ts";
export * from "./parts/camera-base.ts";
export * from "./parts/camera-chase.ts";
export * from "./parts/camera-follow.ts";
export * from "./parts/camera-side.ts";
export * from "./parts/camera-topdown.ts";
export * from "./parts/enemy.ts";
export * from "./parts/goal-base.ts";
export * from "./parts/goal-collect.ts";
export * from "./parts/goal-defeat.ts";
export * from "./parts/goal-race.ts";
export * from "./parts/goal-reach.ts";
export * from "./parts/goal-survive.ts";
export * from "./parts/pickup-base.ts";
export * from "./parts/pickup-boost.ts";
export * from "./parts/pickup-collectible.ts";
export * from "./parts/pickup-health.ts";
export * from "./parts/pickup-life.ts";
export * from "./parts/player-kart.ts";
export * from "./parts/player-platformer.ts";
export * from "./parts/player-topdown.ts";
export * from "./recipe/errors.ts";
export * from "./recipe/expand.ts";
export * from "./recipe/items.ts";
export * from "./recipe/json-schema.ts";
export * from "./recipe/migrate.ts";
export * from "./recipe/schema.ts";
export * from "./recipe/text.ts";
export * from "./recipe/validate.ts";
export * from "./runtime/commands.ts";
export * from "./runtime/levels.ts";
export * from "./runtime/rules.ts";
export * from "./runtime/save.ts";
export {
  MAX_SCRIPT_LENGTH,
  ScriptSyntaxError,
  parseScript,
  stringLiterals,
} from "./script/parse.ts";
export * from "./runtime/session.ts";
export * from "./templates.ts";
export * from "./assets/catalog.ts";
export * from "./bot/bot.ts";
export * from "./bot/driver.ts";
export * from "./bot/reach.ts";
export * from "./assets/feedback.ts";
