/**
 * Cameras. `stepCamera` is pure: given where the player is, it returns where the camera
 * should be and what it looks at. Smoothing is frame-rate independent.
 */
import { z } from "zod";
import type { GameInput } from "../input.ts";
import { type Vec3, DEG, add, forwardFromYaw, lerp, scale, smoothingFactor } from "../math/vec3.ts";
import { setting } from "../schema-helpers.ts";

const followSpeed = (def: number) =>
  setting(def, 1, 30, "How tightly the camera keeps up (higher = snappier)");
const fov = (def: number) => setting(def, 30, 110, "Field of view, degrees");

export const followCameraSettings = z.strictObject({
  part: z.literal("camera.follow"),
  distance: setting(7, 2, 30, "Distance behind the player, metres"),
  height: setting(3, 0, 20, "Height above the player, metres"),
  orbitSpeed: setting(120, 0, 360, "Turn speed with L and R, degrees per second"),
  followSpeed: followSpeed(8),
  fov: fov(60),
});

export const chaseCameraSettings = z.strictObject({
  part: z.literal("camera.chase"),
  distance: setting(6, 2, 30, "Distance behind the player's heading, metres"),
  height: setting(2.5, 0, 20, "Height above the player, metres"),
  lookAhead: setting(4, 0, 20, "How far ahead of the player the camera looks, metres"),
  followSpeed: followSpeed(6),
  fov: fov(70),
});

export const topdownCameraSettings = z.strictObject({
  part: z.literal("camera.topdown"),
  height: setting(14, 3, 60, "Height above the player, metres"),
  pitch: setting(60, 30, 90, "Angle looking down, degrees (90 = straight down)"),
  yaw: setting(0, -180, 180, "Fixed direction the camera faces, degrees"),
  followSpeed: followSpeed(8),
  fov: fov(50),
});

export const sideCameraSettings = z.strictObject({
  part: z.literal("camera.side"),
  distance: setting(12, 3, 60, "Distance from the play area, metres"),
  height: setting(2, -10, 20, "Height above the player, metres"),
  followSpeed: followSpeed(8),
  fov: fov(50),
});

export const cameraSettings = z.discriminatedUnion("part", [
  followCameraSettings,
  chaseCameraSettings,
  topdownCameraSettings,
  sideCameraSettings,
]);
export type CameraSettings = z.output<typeof cameraSettings>;

export interface CameraPose {
  readonly position: Vec3;
  readonly lookAt: Vec3;
  readonly fov: number;
}

export interface CameraState {
  readonly position: Vec3 | null;
  readonly lookAt: Vec3 | null;
  /** The direction the camera faces; the player's stick is read relative to it. */
  readonly yaw: number;
}

export interface CameraTarget {
  readonly position: Vec3;
  /** Facing or heading of the player, degrees. */
  readonly yaw: number;
}

/** Height on the player the cameras aim at. */
const AIM_HEIGHT = 1;

export function initialCameraState(settings: CameraSettings, playerYaw = 0): CameraState {
  const yaw = settings.part === "camera.topdown" ? settings.yaw : playerYaw;
  return { position: null, lookAt: null, yaw: settings.part === "camera.side" ? 0 : yaw };
}

/** Where the camera wants to be this frame, before smoothing. */
function desiredPose(
  settings: CameraSettings,
  yaw: number,
  target: CameraTarget,
): { position: Vec3; lookAt: Vec3 } {
  const aim = add(target.position, [0, AIM_HEIGHT, 0]);
  switch (settings.part) {
    case "camera.follow": {
      const back = scale(forwardFromYaw(yaw), -settings.distance);
      return { position: add(add(target.position, back), [0, settings.height, 0]), lookAt: aim };
    }
    case "camera.chase": {
      const fwd = forwardFromYaw(yaw);
      return {
        position: add(add(target.position, scale(fwd, -settings.distance)), [
          0,
          settings.height,
          0,
        ]),
        lookAt: add(aim, scale(fwd, settings.lookAhead)),
      };
    }
    case "camera.topdown": {
      const back = settings.height / Math.tan(settings.pitch * DEG);
      return {
        position: add(add(target.position, scale(forwardFromYaw(yaw), -back)), [
          0,
          settings.height,
          0,
        ]),
        lookAt: target.position,
      };
    }
    case "camera.side":
      return {
        position: add(target.position, [0, settings.height + AIM_HEIGHT, -settings.distance]),
        lookAt: aim,
      };
  }
}

export function stepCamera(
  settings: CameraSettings,
  state: CameraState,
  target: CameraTarget,
  input: GameInput,
  dt: number,
): { state: CameraState; pose: CameraPose } {
  let yaw = state.yaw;
  if (settings.part === "camera.follow") {
    yaw += (Number(input.r) - Number(input.l)) * settings.orbitSpeed * dt;
  } else if (settings.part === "camera.chase") {
    yaw =
      state.position === null
        ? target.yaw
        : lerpAngle(yaw, target.yaw, smoothingFactor(settings.followSpeed, dt));
  }

  const want = desiredPose(settings, yaw, target);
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
