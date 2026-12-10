/** Side camera: looks at the play area side-on, for 2.5D platformers. */
import { z } from "zod";
import { add } from "../math/vec3.ts";
import { defineCamera } from "../kit/define.ts";
import { setting } from "../schema-helpers.ts";
import { AIM_HEIGHT, followSpeed, fov } from "./camera-base.ts";

export const sideCameraSettings = z.strictObject({
  part: z.literal("camera.side"),
  distance: setting(12, 3, 60, "Distance from the play area, metres"),
  height: setting(2, -10, 20, "Height above the player, metres"),
  followSpeed: followSpeed(8),
  fov: fov(50),
});

export const sideCamera = defineCamera({
  settings: sideCameraSettings,
  description: "Side-on view of the play area, for 2.5D games",
  initialYaw: () => 0,
  desiredPose: (s, _yaw, target) => ({
    position: add(target.position, [0, s.height + AIM_HEIGHT, -s.distance]),
    lookAt: add(target.position, [0, AIM_HEIGHT, 0]),
  }),
});
