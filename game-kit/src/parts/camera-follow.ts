/** Follow camera: behind and above the player; L and R orbit around them. */
import { z } from "zod";
import { add, forwardFromYaw, scale } from "../math/vec3.ts";
import { defineCamera } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";
import { AIM_HEIGHT, followSpeed, fov } from "./camera-base.ts";

export const followCameraSettings = z.strictObject({
  part: z.literal("camera.follow"),
  distance: setting(7, 2, 30, "Distance behind the player, metres"),
  height: setting(3, 0, 20, "Height above the player, metres"),
  orbitSpeed: setting(120, 0, 360, "Turn speed with L and R, degrees per second"),
  followSpeed: followSpeed(8),
  fov: fov(60),
});

export const followCamera = defineCamera({
  settings: followCameraSettings,
  description: "Behind and above the player; L and R turn it around them",
  initialYaw: (_, playerYaw) => playerYaw,
  turn: (s, state, _target, input, dt) =>
    state.yaw + (Number(input.r) - Number(input.l)) * s.orbitSpeed * dt,
  desiredPose(s, yaw, target) {
    const back = scale(forwardFromYaw(yaw), -s.distance);
    return {
      position: add(add(target.position, back), [0, s.height, 0]),
      lookAt: add(target.position, [0, AIM_HEIGHT, 0]),
    };
  },
});
