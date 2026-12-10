/** Engine-neutral game recipe schema, kit parts and the auto-test bot. No engine, DOM or Node imports. */
export const MODULE_NAME = "@forge/game-kit";

export * from "./input.ts";
export * from "./math/vec3.ts";
export * from "./parts/body.ts";
export * from "./parts/camera.ts";
export * from "./parts/enemy.ts";
export * from "./parts/goal.ts";
export * from "./parts/pickup.ts";
export * from "./parts/player-kart.ts";
export * from "./parts/player-platformer.ts";
export * from "./parts/player-topdown.ts";
export * from "./recipe/errors.ts";
export * from "./recipe/expand.ts";
export * from "./recipe/json-schema.ts";
export * from "./recipe/migrate.ts";
export * from "./recipe/schema.ts";
export * from "./recipe/semantic.ts";
export * from "./recipe/text.ts";
export * from "./recipe/validate.ts";
export * from "./runtime/commands.ts";
export * from "./runtime/rules.ts";
export * from "./runtime/session.ts";
