/**
 * The player's collision, owned by the adapter (runtime contract). A Havok character
 * controller moves the player with exactly the velocity the kit asks for (the kit has
 * already added gravity and jumps, so the controller gets none), stops it at solid things,
 * and reports where its feet ended up. The level tells it how far a moving platform under it
 * moved, so it rides lifts exactly.
 */
import { PLAYER_HEIGHT, PLAYER_RADIUS, type PlayerObservation, type Vec3 } from "@forge/game-kit";
import {
  CharacterSupportedState,
  PhysicsCharacterController,
  type Scene,
  Vector3,
} from "../babylon.ts";

export interface PlayerBody {
  /** Check what the player stands on and report it; call once at the start of each tick. */
  observe(dt: number): PlayerObservation;
  /** The velocity to move with this tick (m/s). */
  setVelocity(velocity: Vec3): void;
  /** Put the feet here, standing still. */
  teleport(feet: Vec3): void;
  /**
   * Move for one tick; call before the physics world steps. `carry` is how far the platform
   * under the player moved this tick, if it stands on one.
   */
  step(dt: number, carry?: Vec3 | null): void;
  /** Feet position, for drawing. */
  readonly feet: Vec3;
  dispose(): void;
}

/** Speed the player is pressed into the ground while standing, so it follows slopes and lifts. */
const GROUND_STICK = 1;
const DOWN = new Vector3(0, -1, 0);

export function createPlayerBody(scene: Scene, feet: Vec3): PlayerBody {
  const half = PLAYER_HEIGHT / 2;
  const cc = new PhysicsCharacterController(
    new Vector3(feet[0], feet[1] + half, feet[2]),
    { capsuleHeight: PLAYER_HEIGHT, capsuleRadius: PLAYER_RADIUS },
    scene,
  );
  cc.keepDistance = 0.02;
  cc.keepContactTolerance = 0.05;
  cc.maxStepHeight = 0.3;

  let support = cc.checkSupport(1 / 60, DOWN);
  let wanted: Vec3 = [0, 0, 0];
  let measured: Vec3 = [0, 0, 0];
  let grounded = false;

  const feetNow = (): Vec3 => {
    const p = cc.getPosition();
    return [p.x, p.y - half - cc.keepDistance, p.z];
  };

  return {
    get feet() {
      return feetNow();
    },
    observe(dt) {
      support = cc.checkSupport(dt, DOWN);
      grounded = support.supportedState === CharacterSupportedState.SUPPORTED;
      const v = measured;
      return {
        position: feetNow(),
        velocity: grounded && v[1] < 0 ? [v[0], 0, v[2]] : v,
        grounded,
      };
    },
    setVelocity(velocity) {
      wanted = velocity;
    },
    teleport(at) {
      cc.setPosition(new Vector3(at[0], at[1] + half + cc.keepDistance, at[2]));
      cc.setVelocity(Vector3.Zero());
      wanted = [0, 0, 0];
      measured = [0, 0, 0];
    },
    step(dt, carry) {
      if (carry && grounded) {
        const p = cc.getPosition();
        cc.setPosition(new Vector3(p.x + carry[0], p.y + carry[1], p.z + carry[2]));
      }
      const vy = grounded && wanted[1] <= 0 ? -GROUND_STICK : wanted[1];
      cc.setVelocity(new Vector3(wanted[0], vy, wanted[2]));
      cc.integrate(dt, support, Vector3.Zero());
      const after = cc.getVelocity();
      // The kit's own velocity, as far as the controller let it move.
      measured = [after.x, grounded ? wanted[1] : after.y, after.z];
    },
    dispose() {
      cc.dispose();
    },
  };
}
