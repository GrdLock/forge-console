/** Chase camera: stays behind the player's heading and looks ahead (karts). */
import { z } from "zod";
import { add, forwardFromYaw, scale, smoothingFactor } from "../math/vec3.ts";
import { defineCamera } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";
import { AIM_HEIGHT, followSpeed, fov, lerpAngle } from "./camera-base.ts";

export const chaseCameraSettings = z.strictObject({
  part: z.literal("camera.chase"),
  distance: setting(6, 2, 30, "Distance behind the player's heading, metres"),
  height: setting(2.5, 0, 20, "Height above the player, metres"),
  lookAhead: setting(4, 0, 20, "How far ahead of the player the camera looks, metres"),
  followSpeed: followSpeed(6),
  fov: fov(70),
});

export const chaseCamera = defineCamera({
  settings: chaseCameraSettings,
  description: "Behind the player's heading, looking ahead; for driving",
  initialYaw: (_, playerYaw) => playerYaw,
  turn: (s, state, target, _input, dt) =>
    state.position === null
      ? target.yaw
      : lerpAngle(state.yaw, target.yaw, smoothingFactor(s.followSpeed, dt)),
  desiredPose(s, yaw, target) {
    const fwd = forwardFromYaw(yaw);
    return {
      position: add(add(target.position, scale(fwd, -s.distance)), [0, s.height, 0]),
      lookAt: add(add(target.position, [0, AIM_HEIGHT, 0]), scale(fwd, s.lookAhead)),
    };
  },
});
