/**
 * What every camera shares: settings for smoothing and field of view, and the step that
 * smooths toward where a camera part wants to be. Frame-rate independent.
 */
import type { z } from "zod";
import type { GameInput } from "../input.ts";
import { lerp, smoothingFactor } from "../math/vec3.ts";
import type { CameraPose, CameraState, CameraTarget } from "../kit/context.ts";
import type { CameraBaseSettings, CameraPartDef } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";

export type { CameraPose, CameraState, CameraTarget } from "../kit/context.ts";

export const followSpeed = (def: number) =>
  setting(def, 1, 30, "How tightly the camera keeps up (higher = snappier)");
export const fov = (def: number) => setting(def, 30, 110, "Field of view, degrees");

/** Height on the player the cameras aim at. */
export const AIM_HEIGHT = 1;

type Settings<D extends CameraPartDef> = z.output<D["settings"]> & CameraBaseSettings;

export function initialCameraState<D extends CameraPartDef>(
  def: D,
  settings: Settings<D>,
  playerYaw = 0,
): CameraState {
  return { position: null, lookAt: null, yaw: def.initialYaw(settings, playerYaw) };
}

export function stepCamera<D extends CameraPartDef>(
  def: D,
  settings: Settings<D>,
  state: CameraState,
  target: CameraTarget,
  input: GameInput,
  dt: number,
): { state: CameraState; pose: CameraPose } {
  const yaw = def.turn ? def.turn(settings, state, target, input, dt) : state.yaw;
  const want = def.desiredPose(settings, yaw, target);
  const t = smoothingFactor(settings.followSpeed, dt);
  const position = state.position === null ? want.position : lerp(state.position, want.position, t);
  const lookAt = state.lookAt === null ? want.lookAt : lerp(state.lookAt, want.lookAt, t);
  return { state: { position, lookAt, yaw }, pose: { position, lookAt, fov: settings.fov } };
}

/** Blend between two angles in degrees along the shorter way round. */
export function lerpAngle(from: number, to: number, t: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  return from + diff * t;
}
