/**
 * Events the game session itself reports. Every kit has them. Parts that emit their own
 * events register them alongside the part (for example goal.race's lap events).
 */
import { defineEvent } from "./define.ts";

export const CORE_EVENTS = [
  defineEvent({ name: "game.start", description: "the game begins (once)" }),
  defineEvent({
    name: "pickup.collected",
    description: "a pickup is collected; target is its id or tag",
  }),
  defineEvent({
    name: "enemy.defeated",
    description: "an enemy is defeated; target is its id or tag",
  }),
  defineEvent({ name: "player.hurt", description: "the player is hit and loses health" }),
  defineEvent({ name: "player.fell", description: "the player falls below world.killY" }),
  defineEvent({
    name: "zone.entered",
    description: "the player walks into a zone; target is its id or tag",
  }),
  defineEvent({
    name: "timer.elapsed",
    description: "fires once, when.seconds into the game",
  }),
  defineEvent({
    name: "condition",
    description: "fires each time when.if becomes true (format 2)",
  }),
  defineEvent({
    name: "level.started",
    description:
      "the player starts a level, the first one included; target is its id. Only in games with levels (format 2)",
  }),
  defineEvent({
    name: "level.completed",
    description: "the player meets a level's goal; target is its id (format 2)",
  }),
] as const;
