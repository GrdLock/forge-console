/**
 * The device pad from a keyboard and a gamepad, by position (A is the south button). The device
 * app feeds its on-screen and hardware buttons in as synthetic key presses, so this is the one
 * input path for a 2D game page.
 */
import { NO_BUTTONS, type PadState } from "@forge/game-lib";

export interface PadReader {
  read(): PadState;
  /** Any key, button or touch: the browser wants one before it plays sound. */
  onGesture(fn: () => void): void;
}

export function createPadReader(target: Window = window): PadReader {
  const keys = new Set<string>();
  const gestures: (() => void)[] = [];
  const gesture = () => gestures.forEach((fn) => fn());
  target.addEventListener("keydown", (e) => {
    keys.add(e.code);
    gesture();
    if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
  });
  target.addEventListener("keyup", (e) => keys.delete(e.code));
  target.addEventListener("pointerdown", gesture);
  target.addEventListener("blur", () => keys.clear());
  return {
    onGesture: (fn) => void gestures.push(fn),
    read() {
      const k = (...codes: string[]) => codes.some((c) => keys.has(c));
      const gp = navigator.getGamepads?.().find((p) => p);
      const b = (i: number) => gp?.buttons[i]?.pressed ?? false;
      const ax = gp?.axes[0] ?? 0;
      const ay = gp?.axes[1] ?? 0;
      return {
        ...NO_BUTTONS,
        up: k("ArrowUp", "KeyW") || b(12) || ay < -0.5,
        down: k("ArrowDown", "KeyS") || b(13) || ay > 0.5,
        left: k("ArrowLeft", "KeyA") || b(14) || ax < -0.4,
        right: k("ArrowRight", "KeyD") || b(15) || ax > 0.4,
        a: k("Space") || b(0),
        b: k("KeyJ") || b(1),
        x: k("KeyK") || b(2),
        y: k("KeyL") || b(3),
        l: k("KeyQ") || b(4),
        r: k("KeyE") || b(5),
        start: k("Enter") || b(9),
      };
    },
  };
}
