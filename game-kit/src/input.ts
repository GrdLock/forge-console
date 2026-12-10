/**
 * Engine-neutral game input: what the kit parts read each frame. The shell maps device
 * buttons (or a PC controller in the simulator) onto this. Buttons are held states; parts
 * compare with the previous frame to see presses.
 *
 * Meaning by convention: A = jump / accelerate, B = attack / brake, X = dash,
 * L and R = turn the camera. Y is free for later parts.
 */
export interface GameInput {
  /** D-pad or stick. x: -1 left … 1 right; y: -1 back … 1 forward. */
  readonly stick: { readonly x: number; readonly y: number };
  readonly a: boolean;
  readonly b: boolean;
  readonly x: boolean;
  readonly y: boolean;
  readonly l: boolean;
  readonly r: boolean;
}

export type Button = "a" | "b" | "x" | "y" | "l" | "r";

export const NO_INPUT: GameInput = {
  stick: { x: 0, y: 0 },
  a: false,
  b: false,
  x: false,
  y: false,
  l: false,
  r: false,
};

/** Build an input from a partial description (handy in tests and the auto-test bot). */
export const makeInput = (partial: Partial<GameInput> = {}): GameInput => ({
  ...NO_INPUT,
  ...partial,
});

/** True on the frame a button goes down. */
export const pressed = (now: GameInput, prev: GameInput, button: Button): boolean =>
  now[button] && !prev[button];

/** The stick clamped to the unit circle, so diagonals are never faster than straight lines. */
export function stickVector(input: GameInput): { x: number; y: number } {
  const { x, y } = input.stick;
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}
