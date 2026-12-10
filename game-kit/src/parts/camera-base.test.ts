import { describe, expect, it } from "vitest";
import { NO_INPUT, makeInput } from "../input.ts";
import { type Vec3, distance, distanceXZ } from "../math/vec3.ts";
import { defaultKit } from "../kit/builtin.ts";
import type { CameraPartDef } from "../kit/define.ts";
import { type CameraState, initialCameraState, lerpAngle, stepCamera } from "./camera-base.ts";

const DT = 1 / 60;

/** A camera part from the default kit with its parsed settings. */
interface Camera {
  readonly def: CameraPartDef;
  readonly settings: never;
}
function parse(part: string, extra: object = {}): Camera {
  const def = defaultKit.registry.cameras.get(part)!;
  return { def, settings: def.settings.parse({ part, ...extra }) as never };
}

function settle(
  { def, settings }: Camera,
  position: Vec3,
  yaw: number,
  seconds = 5,
  start?: CameraState,
) {
  let state = start ?? initialCameraState(def, settings, yaw);
  let pose = stepCamera(def, settings, state, { position, yaw }, NO_INPUT, DT).pose;
  for (let t = 0; t < seconds; t += DT) {
    const r = stepCamera(def, settings, state, { position, yaw }, NO_INPUT, DT);
    state = r.state;
    pose = r.pose;
  }
  return { state, pose };
}

describe("cameras", () => {
  it("rejects unknown camera parts", () => {
    const camera = defaultKit.recipeSchema.shape.camera;
    expect(camera.safeParse({ part: "camera.drone" }).success).toBe(false);
    expect(camera.safeParse({ part: "camera.side" }).success).toBe(true);
  });

  it("follow: sits behind and above the player and looks at them", () => {
    const s = parse("camera.follow");
    const { pose } = settle(s, [0, 0, 0], 0);
    expect(pose.position[0]).toBeCloseTo(0);
    expect(pose.position[1]).toBeCloseTo(3);
    expect(pose.position[2]).toBeCloseTo(-7);
    expect(pose.lookAt[1]).toBeCloseTo(1);
    expect(pose.fov).toBe(60);
  });

  it("follow: snaps on the first frame, then smooths toward a moving player", () => {
    const s = parse("camera.follow");
    const first = stepCamera(
      s.def,
      s.settings,
      initialCameraState(s.def, s.settings),
      { position: [0, 0, 0], yaw: 0 },
      NO_INPUT,
      DT,
    );
    expect(first.pose.position[2]).toBeCloseTo(-7);
    const moved = stepCamera(
      s.def,
      s.settings,
      first.state,
      { position: [0, 0, 10], yaw: 0 },
      NO_INPUT,
      DT,
    );
    expect(moved.pose.position[2]).toBeGreaterThan(-7);
    expect(moved.pose.position[2]).toBeLessThan(3);
    const settled = settle(s, [0, 0, 10], 0, 5, first.state);
    expect(settled.pose.position[2]).toBeCloseTo(3, 3);
  });

  it("follow: L and R orbit around the player", () => {
    const s = parse("camera.follow");
    const r = stepCamera(
      s.def,
      s.settings,
      initialCameraState(s.def, s.settings),
      { position: [0, 0, 0], yaw: 0 },
      makeInput({ r: true }),
      0.5,
    );
    expect(r.state.yaw).toBeCloseTo(60);
    expect(distanceXZ(r.pose.position, [0, 0, 0])).toBeCloseTo(7);
  });

  it("chase: stays behind the heading and looks ahead", () => {
    const s = parse("camera.chase");
    const { pose, state } = settle(s, [0, 0, 0], 90);
    expect(state.yaw).toBeCloseTo(90);
    expect(pose.position[0]).toBeCloseTo(-6);
    expect(pose.lookAt[0]).toBeCloseTo(4);
  });

  it("chase: turns the short way round", () => {
    expect(lerpAngle(170, -170, 0.5)).toBeCloseTo(180);
    expect(lerpAngle(-170, 170, 0.5)).toBeCloseTo(-180);
  });

  it("topdown: looks down at the set pitch from the set height", () => {
    const s = parse("camera.topdown", { height: 10, pitch: 45 });
    const { pose } = settle(s, [5, 0, 5], 123);
    expect(pose.position[1]).toBeCloseTo(10);
    expect(distanceXZ(pose.position, [5, 0, 5])).toBeCloseTo(10);
    expect(pose.lookAt).toEqual([5, 0, 5]);
  });

  it("topdown: straight down at pitch 90", () => {
    const s = parse("camera.topdown", { pitch: 90 });
    const { pose } = settle(s, [0, 0, 0], 0);
    expect(distanceXZ(pose.position, [0, 0, 0])).toBeCloseTo(0);
  });

  it("side: looks at the play area from the side, ignoring the player's facing", () => {
    const s = parse("camera.side");
    const a = settle(s, [3, 0, 0], 0).pose;
    const b = settle(s, [3, 0, 0], 180).pose;
    expect(a.position).toEqual(b.position);
    expect(a.position[2]).toBeCloseTo(-12);
    expect(distance(a.lookAt, [3, 1, 0])).toBeCloseTo(0);
  });
});
