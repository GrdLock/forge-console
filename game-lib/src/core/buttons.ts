/**
 * What each device button is called on the input the player is using, so a hint can say "Press
 * J" on a keyboard (testing on a PC) and "Press B" on a pad or the device. A game never names a button in its text: it passes
 * `{ button: "b" }` as a text argument and the page fills in the name (docs/plans/session-11b.md).
 * The keyboard keys here are the one table the 2D page reads keys from.
 */
import { BUTTONS } from "./input.ts";

/**
 * The pad's buttons, plus Select (the page, not the game, uses it to leave a game) and Back:
 * the B button in its job of going back. Hints say `{btn:back}` for "go back" and `{btn:b}` for
 * B's other jobs (run); both name the B button.
 */
export const HINT_BUTTONS = [...BUTTONS, "select", "back"] as const;
export type HintButton = (typeof HINT_BUTTONS)[number];
export const isHintButton = (v: unknown): v is HintButton =>
  typeof v === "string" && (HINT_BUTTONS as readonly string[]).includes(v);

export const INPUT_KINDS = ["keyboard", "gamepad", "device"] as const;
export type InputKind = (typeof INPUT_KINDS)[number];

/**
 * Keyboard keys (`KeyboardEvent.code`) for each button on a 2D game page, the same as the
 * simulator's (a test checks). The keyboard is for testing on a PC. Back is B, so it has no keys
 * of its own.
 */
export const KEYBOARD_KEYS: Readonly<Record<HintButton, readonly string[]>> = {
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  a: ["Space"],
  b: ["KeyJ"],
  x: ["KeyK"],
  y: ["KeyL"],
  l: ["KeyQ"],
  r: ["KeyE"],
  start: ["Enter"],
  select: ["ShiftRight"],
  back: [],
};

const PAD_NAMES: Readonly<Record<HintButton, string>> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  a: "A",
  b: "B",
  x: "X",
  y: "Y",
  l: "L",
  r: "R",
  start: "Start",
  select: "Select",
  back: "B",
};

/** The name a hint shows, per input. A gamepad's buttons are named by position, like the device's. */
export const BUTTON_NAMES: Readonly<Record<InputKind, Readonly<Record<HintButton, string>>>> = {
  keyboard: {
    up: "Up",
    down: "Down",
    left: "Left",
    right: "Right",
    a: "Space",
    b: "J",
    x: "K",
    y: "L",
    l: "Q",
    r: "E",
    start: "Enter",
    select: "Right Shift",
    back: "J",
  },
  gamepad: PAD_NAMES,
  device: PAD_NAMES,
};
