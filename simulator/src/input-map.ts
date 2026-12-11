/**
 * Turns what a PC offers (keys, a gamepad's buttons, on-screen buttons) into the device's buttons.
 * Pure functions, so they are tested without a window.
 */
import { DEVICE_BUTTONS, type DeviceButton, type InputEvent, type Stick } from "@forge/platform";

/** Keyboard layout, by KeyboardEvent.code. */
export const KEY_MAP: Readonly<Record<string, DeviceButton>> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  Space: "a",
  KeyJ: "b",
  KeyK: "x",
  KeyL: "y",
  KeyQ: "l",
  KeyE: "r",
  Enter: "start",
  ShiftRight: "select",
  Backquote: "talk",
  Tab: "talk",
};

/** Standard-mapping gamepad: button index to device button. */
export const PAD_MAP: Readonly<Record<number, DeviceButton>> = {
  0: "a",
  1: "b",
  2: "x",
  3: "y",
  4: "l",
  5: "r",
  8: "select",
  9: "start",
  12: "up",
  13: "down",
  14: "left",
  15: "right",
  // The Xbox "view"/guide-adjacent button is the talk button; the right trigger works too.
  7: "talk",
};

export const STICK_DEAD_ZONE = 0.2;

export function keyToButton(code: string): DeviceButton | undefined {
  return KEY_MAP[code];
}

export interface PadSnapshot {
  readonly buttons: ArrayLike<{ readonly pressed: boolean }>;
  readonly axes: ArrayLike<number>;
}

/** Which device buttons a gamepad holds, and its left stick (zeroed inside the dead zone). */
export function readPad(pad: PadSnapshot): { buttons: Set<DeviceButton>; stick: Stick } {
  const buttons = new Set<DeviceButton>();
  for (const [index, button] of Object.entries(PAD_MAP)) {
    if (pad.buttons[Number(index)]?.pressed) buttons.add(button);
  }
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  const stick = Math.hypot(x, y) < STICK_DEAD_ZONE ? { x: 0, y: 0 } : { x, y };
  return { buttons, stick };
}

/**
 * Merges several sources (keyboard, pad, on-screen buttons) into one held state and reports only
 * the changes, so the same button held on two devices is pressed once and released once.
 */
export function createInputMerger(emit: (event: InputEvent) => void) {
  const sources = new Map<string, Set<DeviceButton>>();
  const sticks = new Map<string, Stick>();
  let held = new Set<DeviceButton>();
  let stick: Stick = { x: 0, y: 0 };

  const refresh = () => {
    const now = new Set<DeviceButton>();
    for (const set of sources.values()) set.forEach((b) => now.add(b));
    for (const b of DEVICE_BUTTONS) {
      if (now.has(b) !== held.has(b)) emit({ type: "button", button: b, pressed: now.has(b) });
    }
    held = now;
    let best: Stick = { x: 0, y: 0 };
    for (const s of sticks.values())
      if (Math.hypot(s.x, s.y) > Math.hypot(best.x, best.y)) best = s;
    if (best.x !== stick.x || best.y !== stick.y) {
      stick = best;
      emit({ type: "stick", stick });
    }
  };

  return {
    /** Replace everything one source holds. */
    set(source: string, buttons: Iterable<DeviceButton>, s?: Stick) {
      sources.set(source, new Set(buttons));
      if (s) sticks.set(source, s);
      refresh();
    },
    /** Let go of everything (window lost focus, game closed). */
    releaseAll() {
      sources.clear();
      sticks.clear();
      refresh();
    },
    held: () => new Set(held),
  };
}
