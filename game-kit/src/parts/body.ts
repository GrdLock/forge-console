/**
 * Fixed sizes the kit uses for touch tests. Positions of the player and enemies are their
 * feet (bottom centre). Adapters should size the player's collider to match.
 */
export const PLAYER_HEIGHT = 1.6;
export const PLAYER_RADIUS = 0.4;
/** How far a B-button attack reaches, metres from the player's centre. */
export const ATTACK_RANGE = 1.6;
/** Height of the bounce after stomping an enemy, metres. */
export const STOMP_BOUNCE_HEIGHT = 1.5;
/** Seconds the player can't be hurt again after a hit. */
export const INVULNERABLE_TIME = 1;

/** Upward speed needed to reach `height` under `gravity`. */
export const jumpSpeed = (height: number, gravity: number): number =>
  Math.sqrt(2 * gravity * height);
