/**
 * The device pad from a keyboard and a gamepad, by position (A is the south button). A copy of
 * the 2D adapter's reader: each adapter keeps to its own folder, and this one has no engine in
 * it. The device app feeds its on-screen and hardware buttons in as synthetic key presses, so
 * this is the one input path for a game page. Keys come from the library's table
 * (`KEYBOARD_KEYS`), the same as the simulator's. It also knows which input the player used
 * last, so hints can name the right key or button.
 */
import { BUTTONS, type InputKind, KEYBOARD_KEYS, NO_BUTTONS, type PadState } from "@forge/game-lib";

export interface PadReader {
  read(): PadState;
  /** The input used last: a real key press, a synthetic one (the device's buttons) or a gamepad. */
  readonly kind: InputKind;
  /** Any key, button or touch: the browser wants one before it plays sound. */
  onGesture(fn: () => void): void;
}

const GAME_KEYS = new Set(BUTTONS.flatMap((b) => KEYBOARD_KEYS[b]));

/**
 * `start` is the input hints name before anything is pressed: "device" on the handheld (whose
 * buttons arrive as synthetic presses), "keyboard" on a PC page.
 */
export function createPadReader(target: Window = window, start: InputKind = "keyboard"): PadReader {
  const keys = new Set<string>();
  // A key pressed and released between two frames (a quick tap, or a synthetic press that goes
  // down and up in one go) is still a press: it is held for the next read.
  const tapped = new Set<string>();
  const gestures: (() => void)[] = [];
  let kind: InputKind = start;
  let padWas = "";
  const gesture = () => gestures.forEach((fn) => fn());
  target.addEventListener("keydown", (e) => {
    keys.add(e.code);
    tapped.add(e.code);
    kind = e.isTrusted ? "keyboard" : "device";
    gesture();
    if (GAME_KEYS.has(e.code)) e.preventDefault();
  });
  target.addEventListener("keyup", (e) => keys.delete(e.code));
  target.addEventListener("pointerdown", gesture);
  target.addEventListener("blur", () => {
    keys.clear();
    tapped.clear();
  });
  return {
    onGesture: (fn) => void gestures.push(fn),
    get kind() {
      return kind;
    },
    read() {
      const k = (button: (typeof BUTTONS)[number]) =>
        KEYBOARD_KEYS[button].some((c) => keys.has(c) || tapped.has(c));
      const gp = navigator.getGamepads?.().find((p) => p);
      const b = (i: number) => gp?.buttons[i]?.pressed ?? false;
      const ax = gp?.axes[0] ?? 0;
      const ay = gp?.axes[1] ?? 0;
      if (gp) {
        const now =
          gp.buttons.map((x) => (x.pressed ? 1 : 0)).join("") +
          (Math.abs(ax) > 0.5 || Math.abs(ay) > 0.5 ? "s" : "");
        if (now !== padWas && now.includes("1")) kind = "gamepad";
        else if (now !== padWas && now.endsWith("s")) kind = "gamepad";
        padWas = now;
      }
      const pad: PadState = {
        ...NO_BUTTONS,
        up: k("up") || b(12) || ay < -0.5,
        down: k("down") || b(13) || ay > 0.5,
        left: k("left") || b(14) || ax < -0.4,
        right: k("right") || b(15) || ax > 0.4,
        a: k("a") || b(0),
        b: k("b") || b(1),
        x: k("x") || b(2),
        y: k("y") || b(3),
        l: k("l") || b(4),
        r: k("r") || b(5),
        start: k("start") || b(9),
      };
      tapped.clear();
      return pad;
    },
  };
}
