/**
 * The kit runtime contract between a game session and an engine adapter: frame in,
 * commands out. Each frame the adapter reports what its physics did to the player
 * (`KitFrameObservations`), calls `session.step`, and carries out the returned commands.
 *
 * Who owns what:
 * - The adapter owns rendering, audio and the player's collision. It moves the player with
 *   the velocity it is given, stops it at solid things, and reports where it ended up.
 * - The kit owns everything else: how the player moves (velocity, jumps), the camera,
 *   enemies and moving platforms (kinematic: the kit says where they are), pickups, touches,
 *   rules, score, health, lives and winning or losing.
 * - Hidden things are invisible and don't collide; removed things are gone for good.
 */
import type { Vec3 } from "../math/vec3.ts";

export type Outcome = "running" | "won" | "lost";

export interface PlayerObservation {
  /** Feet (bottom centre), after last frame's move. */
  readonly position: Vec3;
  readonly velocity: Vec3;
  /** Standing on something solid. */
  readonly grounded: boolean;
}

export interface KitFrameObservations {
  readonly player: PlayerObservation;
}

export type KitCommand =
  /** Move the player with this velocity this frame (m/s). */
  | { readonly type: "player.velocity"; readonly velocity: Vec3 }
  /** Turn the player's model to face this yaw (degrees). */
  | { readonly type: "player.facing"; readonly yaw: number }
  /** Put the player here, standing still (respawn). */
  | { readonly type: "player.teleport"; readonly position: Vec3; readonly yaw: number }
  /** Place a kinematic thing (enemy, moving platform). */
  | { readonly type: "move"; readonly id: string; readonly position: Vec3; readonly yaw: number }
  | { readonly type: "visible"; readonly id: string; readonly visible: boolean }
  | { readonly type: "remove"; readonly id: string }
  | {
      readonly type: "camera";
      readonly position: Vec3;
      readonly lookAt: Vec3;
      readonly fov: number;
    }
  | { readonly type: "sound"; readonly sound: string }
  | { readonly type: "message"; readonly text: string; readonly seconds: number }
  | { readonly type: "hud"; readonly hud: HudState }
  | { readonly type: "outcome"; readonly outcome: "won" | "lost"; readonly reason: string };

export interface HudState {
  readonly score: number | null;
  readonly health: { readonly current: number; readonly max: number } | null;
  readonly lives: number | null;
  readonly timeLeft: number | null;
  readonly counter: { readonly label: string; readonly value: number } | null;
  readonly laps: { readonly done: number; readonly total: number } | null;
}

export interface GameEvent {
  /** A registered event name, e.g. `pickup.collected`. */
  readonly type: string;
  /** The thing the event is about (a pickup, enemy or zone), when there is one. */
  readonly id?: string;
  readonly tag?: string;
}

export interface FrameResult {
  readonly commands: KitCommand[];
  /** What happened this frame (for the auto-test bot, logs and tests). */
  readonly events: GameEvent[];
  readonly outcome: Outcome;
}
