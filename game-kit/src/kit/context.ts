/**
 * What the game session hands to kit parts and rule actions. Parts never reach into the
 * session directly: they read the frame and ask for changes through these interfaces, so a
 * new part needs no change to the session.
 */
import type { Vec3 } from "../math/vec3.ts";
import type { ExpandedEntity, ExpandedLevelObject, ExpandedRecipe } from "../recipe/expand.ts";
import type { GameEvent, KitCommand, Outcome, PlayerObservation } from "../runtime/commands.ts";
import type { BoostKind } from "../schema-helpers.ts";

/** What a player controller gets each frame besides the input. */
export interface MoveContext {
  /** Velocity the adapter measured after last frame's move. */
  readonly velocity: Vec3;
  readonly grounded: boolean;
  /** World gravity, m/s² (positive number). */
  readonly gravity: number;
  /** Camera yaw in degrees: the stick is read relative to it. */
  readonly cameraYaw: number;
  /** Active boost multipliers (1 = none). */
  readonly speedMultiplier: number;
  readonly jumpMultiplier: number;
}

export interface MoveResult<S> {
  readonly state: S;
  readonly velocity: Vec3;
  readonly facingYaw: number;
  readonly jumped: boolean;
}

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

/** Something in a running game that rules and parts can act on: a level object or an entity. */
export interface Thing {
  readonly id: string;
  readonly tag: string;
  visible: boolean;
  removed: boolean;
}

/** A running entity: its recipe settings and its part's own state. */
export interface EntityThing<E = ExpandedEntity, State = unknown> extends Thing {
  readonly entity: E;
  state: State;
}

/** The running game, as parts and rule actions see it during one frame. */
export interface PlayContext {
  readonly game: ExpandedRecipe;
  /** Seconds since the game started. */
  readonly elapsed: number;
  /** Length of this frame, seconds. */
  readonly dt: number;
  /** Where the adapter says the player is this frame. */
  readonly player: PlayerObservation;
  command(command: KitCommand): void;
  /** Report an event: rules see it at the end of the frame, the goal at once. */
  emit(event: GameEvent): void;
  addScore(amount: number): void;
  /** Restore health, up to the player's maximum. */
  heal(amount: number): void;
  /** Take health away directly (rules), ignoring the moment of safety after a hit. */
  damage(amount: number): void;
  /** A hit: costs health, emits `player.hurt`, then the player is safe for a moment. */
  hurt(amount: number, push: Vec3 | null): void;
  addLives(amount: number): void;
  boost(kind: BoostKind, multiplier: number, seconds: number): void;
  /** Set the player's velocity for this frame (a bounce), overriding the controller. */
  bounce(velocity: Vec3): void;
  /** Record a collected pickup and emit `pickup.collected`. */
  collected(thing: Thing): void;
  /** Record a defeated enemy, emit `enemy.defeated` and remove it. */
  defeated(thing: Thing): void;
  setVisible(thing: Thing, visible: boolean): void;
  /** Remove for good. */
  remove(thing: Thing): void;
  /** Level objects, then entities, whose id or tag is `target` and that aren't removed. */
  find(target: string): Thing[];
  /** End the game. The first ending in a frame wins. */
  end(outcome: Exclude<Outcome, "running">, reason: string): void;
}

/** Where a running level object is now (moving platforms move). */
export interface LevelPlace {
  readonly obj: ExpandedLevelObject;
  readonly position: Vec3;
}

/** A read-only view of the running level, for goals. */
export interface LevelView {
  readonly game: ExpandedRecipe;
  level(id: string): LevelPlace | undefined;
}

/** A goal while the game runs. */
export interface GoalRuntime {
  /** Sees every event as it happens; may emit events of its own. */
  onEvent?(event: GameEvent, emit: (event: GameEvent) => void): void;
  evaluate(elapsed: number): Outcome;
  /** Seconds left before a time limit runs out, or null when there is none. */
  timeLeft(elapsed: number): number | null;
  /** Where the player comes back after losing a life; null means the spawn point. */
  respawnPoint?(view: LevelView): { position: Vec3; yaw: number } | null;
  /** Laps for the HUD, for goals that have them. */
  laps?(): { done: number; total: number };
}

/** A whole recipe after `repeat`, with lookups for semantic checks and goals. */
export interface RecipeView {
  readonly game: ExpandedRecipe;
  /** The level object with this id and role `zone`. */
  zone(id: string): ExpandedLevelObject | undefined;
  /** Whether any level object or entity has this id or tag. */
  known(target: string): boolean;
  /** Entities whose part is collectable, matching `target` when given. */
  collectables(target?: string): ExpandedEntity[];
  /** Entities that can be defeated, matching `target` when given. */
  defeatables(target?: string): ExpandedEntity[];
}

/** Reports a semantic error: `path` like `goal.target`, a short `code` and a plain message. */
export type ReportError = (path: string, code: string, message: string) => void;
