/** Top-down camera: a fixed angle looking down on the player. */
import { z } from "zod";
import { DEG, add, forwardFromYaw, scale } from "../math/vec3.ts";
import { defineCamera } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";
import { followSpeed, fov } from "./camera-base.ts";

export const topdownCameraSettings = z.strictObject({
  part: z.literal("camera.topdown"),
  height: setting(14, 3, 60, "Height above the player, metres"),
  pitch: setting(60, 30, 90, "Angle looking down, degrees (90 = straight down)"),
  yaw: setting(0, -180, 180, "Fixed direction the camera faces, degrees"),
  followSpeed: followSpeed(8),
  fov: fov(50),
});

export const topdownCamera = defineCamera({
  settings: topdownCameraSettings,
  description: "A fixed angle looking down on the player",
  initialYaw: (s) => s.yaw,
  desiredPose(s, yaw, target) {
    const back = s.height / Math.tan(s.pitch * DEG);
    return {
      position: add(add(target.position, scale(forwardFromYaw(yaw), -back)), [0, s.height, 0]),
      lookAt: target.position,
    };
  },
});
