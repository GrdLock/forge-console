/**
 * What every pickup shares: touched by the player to collect, optionally coming back after a
 * while. `definePickup` builds a pickup part from its settings and what collecting it does.
 */
import { z } from "zod";
import { type Vec3, add, clamp, distance } from "../math/vec3.ts";
import type { PlayContext } from "../kit/context.ts";
import { type EntityOf, type PartSchema, defineEntity } from "../kit/define.ts";
import type { PlayerObservation } from "../runtime/commands.ts";
import { setting } from "../schema-helpers.ts";
import { PLAYER_HEIGHT, PLAYER_RADIUS } from "./body.ts";

/** Settings every pickup has. */
export const pickupFields = {
  respawn: setting(0, 0, 120, "Seconds until it comes back after being collected (0 = never)"),
  spin: z.boolean().default(true).describe("Spin in place (a hint for the adapter)"),
  bob: z.boolean().default(true).describe("Float up and down (a hint for the adapter)"),
};

/** Extra reach when touching a pickup, metres. */
export const PICKUP_REACH = 0.25;

export interface PickupState {
  readonly available: boolean;
  /** Seconds until it comes back; only counts down while collected. */
  readonly respawnIn: number;
}

export const initialPickupState = (): PickupState => ({ available: true, respawnIn: 0 });

/** Collect a pickup. `collected` is false if it wasn't available; `gone` if it never comes back. */
export function collectPickup(
  settings: { readonly respawn: number },
  state: PickupState,
): { state: PickupState; collected: boolean; gone: boolean } {
  if (!state.available) return { state, collected: false, gone: false };
  return {
    state: { available: false, respawnIn: settings.respawn },
    collected: true,
    gone: settings.respawn === 0,
  };
}

/** Count down a collected pickup's respawn. `respawned` is true on the frame it returns. */
export function tickPickup(
  settings: { readonly respawn: number },
  state: PickupState,
  dt: number,
): { state: PickupState; respawned: boolean } {
  if (state.available || settings.respawn === 0) return { state, respawned: false };
  const respawnIn = state.respawnIn - dt;
  if (respawnIn <= 0) return { state: { available: true, respawnIn: 0 }, respawned: true };
  return { state: { available: false, respawnIn }, respawned: false };
}

/** Whether the player's body (a capsule) touches a pickup `size` metres across at `position`. */
export function touchesPickup(position: Vec3, size: number, player: PlayerObservation): boolean {
  const center = add(position, [0, size / 2, 0]);
  const bodyY = clamp(
    center[1],
    player.position[1] + PLAYER_RADIUS,
    player.position[1] + PLAYER_HEIGHT - PLAYER_RADIUS,
  );
  const nearest: Vec3 = [player.position[0], bodyY, player.position[2]];
  return distance(nearest, center) <= PLAYER_RADIUS + size / 2 + PICKUP_REACH;
}

type PickupSettings = PartSchema & z.ZodType<{ readonly respawn: number }>;

/** A pickup part: shared touch and respawn behaviour, plus what collecting it does. */
export function definePickup<S extends PickupSettings>(def: {
  readonly settings: S;
  readonly description: string;
  /** What collecting it does to the game. */
  readonly collect: (pickup: EntityOf<S>, ctx: PlayContext) => void;
  /** Collecting it makes the player faster or jump higher (for the auto-test bot). */
  readonly boost?: (pickup: EntityOf<S>) => { readonly speed?: number; readonly jump?: number };
}) {
  return defineEntity({
    settings: def.settings,
    description: def.description,
    traits: { collectable: true, ...(def.boost ? { boost: def.boost } : {}) },
    priority: 0,
    init: initialPickupState,
    update(thing, ctx) {
      const r = tickPickup(thing.entity, thing.state, ctx.dt);
      thing.state = r.state;
      if (r.respawned && thing.visible)
        ctx.command({ type: "visible", id: thing.id, visible: true });
    },
    touch(thing, ctx) {
      const { entity } = thing;
      if (!thing.state.available || !touchesPickup(entity.position, entity.scale, ctx.player))
        return;
      const r = collectPickup(entity, thing.state);
      thing.state = r.state;
      def.collect(entity, ctx);
      ctx.collected(thing);
      if (r.gone) ctx.remove(thing);
      else ctx.command({ type: "visible", id: thing.id, visible: false });
    },
  });
}
