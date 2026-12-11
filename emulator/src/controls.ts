/**
 * Controller mapping: Forge's buttons to RetroArch's "RetroPad". One table, so the keyboard
 * binds and the device's gamepad profile can't drift apart.
 *
 * The mapping is by position, which is how RetroPad works. The Forge A button is the one under
 * the right thumb (south, as on an Xbox pad and the simulator's pad map), so it becomes RetroPad
 * B; Forge B (east) becomes RetroPad A, and so on. A Super NES game's jump button then falls
 * under the same thumb it was designed for.
 */
import type { DeviceButton } from "@forge/platform";

export const RETROPAD_BUTTONS = [
  "up",
  "down",
  "left",
  "right",
  "a",
  "b",
  "x",
  "y",
  "l",
  "r",
  "start",
  "select",
] as const;
export type RetroPadButton = (typeof RETROPAD_BUTTONS)[number];

/** Every device button except the talk button, which belongs to Forge and never reaches a game. */
export type PlayButton = Exclude<DeviceButton, "talk">;

export const FORGE_TO_RETROPAD: Readonly<Record<PlayButton, RetroPadButton>> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  a: "b",
  b: "a",
  x: "y",
  y: "x",
  l: "l",
  r: "r",
  start: "start",
  select: "select",
};

/**
 * RetroArch key names for the simulator's keyboard, matching its KEY_MAP (arrows, Space=A, J=B,
 * K=X, L=Y, Q/E=L/R, Enter=Start, Right Shift=Select). One key per button, so WASD isn't bound.
 */
export const KEYBOARD_BINDS: Readonly<Record<PlayButton, string>> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  a: "space",
  b: "j",
  x: "k",
  y: "l",
  l: "q",
  r: "e",
  start: "enter",
  select: "rshift",
};

/**
 * Linux evdev button codes (decimal) the device's own gamepad should report for each Forge
 * button, laid out by position like the table above. The firmware's input node has to use these;
 * check them on the dev board (Phase 1).
 */
export const DEVICE_EVDEV: Readonly<
  Record<Exclude<PlayButton, "up" | "down" | "left" | "right">, number>
> = {
  a: 304, // BTN_SOUTH
  b: 305, // BTN_EAST
  x: 308, // BTN_WEST
  y: 307, // BTN_NORTH
  l: 310, // BTN_TL
  r: 311, // BTN_TR
  select: 314, // BTN_SELECT
  start: 315, // BTN_START
};
