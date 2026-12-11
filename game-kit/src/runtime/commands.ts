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
 * - Physics objects (`physics.spawn`) are owned by the adapter's physics: the kit spawns and
 *   pushes them, and reads back where they are and what they hit (`observations.physics`).
 * - Levels are built from `levelContent` (levels.ts); `level.load` / `level.unload` swap them.
 *
 * - Menus (`menu`, `menu.close`) are drawn by the adapter but run by the kit: while one is
 *   open the session pauses play and reads the stick and A itself.
 * - Save data (`save`) is handed to whoever started the game, to keep for the next play.
 *
 * No format sends the physics commands yet; they are here so later ones can, without
 * changing the adapter contract's shape. Format 1 games never send level, menu or save
 * commands.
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

/** A physics object's state after last frame's physics step. */
export interface PhysicsBodyObservation {
  readonly id: string;
  /** Centre of the object. */
  readonly position: Vec3;
  /** Rotation [x, y, z], degrees. */
  readonly rotation: Vec3;
  readonly velocity: Vec3;
}

/** A physics object touched something since the last frame. */
export interface PhysicsContact {
  /** The physics object. */
  readonly id: string;
  /** The level object, entity or other physics object it hit, or null (the player or nothing known). */
  readonly with: string | null;
  readonly withPlayer: boolean;
  /** How hard, in newton-seconds (0 for a resting touch). */
  readonly impulse: number;
}

export interface PhysicsObservations {
  readonly bodies: readonly PhysicsBodyObservation[];
  readonly contacts: readonly PhysicsContact[];
}

export interface KitFrameObservations {
  readonly player: PlayerObservation;
  /** Physics objects and their contacts; missing means there are none. */
  readonly physics?: PhysicsObservations;
}

export type PhysicsShape = "box" | "cylinder" | "sphere";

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
  /** Play a named animation (walk, jump, attack…) on the player's model; unknown names are ignored. */
  | {
      readonly type: "player.animation";
      readonly name: string;
      readonly loop: boolean;
    }
  /** Play a named animation on a thing's model; unknown names are ignored. */
  | {
      readonly type: "animation";
      readonly id: string;
      readonly name: string;
      readonly loop: boolean;
    }
  /** Create a physics object the adapter's physics moves (crates, thrown things). */
  | {
      readonly type: "physics.spawn";
      readonly id: string;
      readonly shape: PhysicsShape;
      /** Size [x, y, z], metres. */
      readonly size: Vec3;
      /** Centre [x, y, z], metres. */
      readonly position: Vec3;
      /** Rotation [x, y, z], degrees. */
      readonly rotation: Vec3;
      /** Kilograms. */
      readonly mass: number;
      /** A built-in material name or a colour like #ff8800. */
      readonly material: string;
      readonly model?: string;
    }
  /** Push a physics object: an impulse in newton-seconds, at its centre unless `point` is given. */
  | {
      readonly type: "physics.push";
      readonly id: string;
      readonly impulse: Vec3;
      readonly point?: Vec3;
    }
  /** Build a level (see levelContent); the player is placed at its spawn. */
  | { readonly type: "level.load"; readonly id: string }
  /** Take a level's objects, entities and physics objects out of the scene. */
  | { readonly type: "level.unload"; readonly id: string }
  | { readonly type: "message"; readonly text: string; readonly seconds: number }
  /** Show a menu (or update it: a new selection, options greyed out or not). Play is paused. */
  | {
      readonly type: "menu";
      readonly id: string;
      readonly title: string;
      readonly text: string | null;
      readonly options: readonly MenuOption[];
      /** Index of the highlighted option, or -1 when none can be picked. */
      readonly selected: number;
    }
  /** Take the menu away; play goes on. */
  | { readonly type: "menu.close" }
  /** Keep this for the next play of the same game (see createSession's `saved`). */
  | { readonly type: "save"; readonly data: SaveData }
  | { readonly type: "hud"; readonly hud: HudState }
  | { readonly type: "outcome"; readonly outcome: "won" | "lost"; readonly reason: string };

export interface MenuOption {
  readonly label: string;
  /** False when its condition doesn't hold: shown greyed out, can't be picked. */
  readonly enabled: boolean;
}

/** What a game remembers between plays: a few named numbers. */
export type SaveData = Readonly<Record<string, number>>;

export interface HudState {
  readonly score: number | null;
  readonly health: { readonly current: number; readonly max: number } | null;
  readonly lives: number | null;
  readonly timeLeft: number | null;
  readonly counter: { readonly label: string; readonly value: number } | null;
  readonly laps: { readonly done: number; readonly total: number } | null;
  /** Variables shown on screen (format 2); missing when the recipe shows none. */
  readonly variables?: readonly { readonly label: string; readonly value: number }[];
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
