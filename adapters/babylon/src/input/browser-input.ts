/**
 * Browser input to the kit's `GameInput`: any standard-mapping gamepad (Xbox, PlayStation,
 * most USB pads) merged with the keyboard. On the device the shell maps the real buttons
 * instead; this is for the browser dev page and the PC.
 *
 * Gamepad: left stick or D-pad moves, A/B/X/Y are the bottom/right/left/top face buttons,
 * L/R are the shoulder buttons, Start pauses.
 * Keyboard: WASD or arrows move, Space = A, J = B, K = X, L = Y, Q/E = L/R, Enter = Start.
 */
import { type GameInput, NO_INPUT } from "@forge/game-kit";

export interface InputSource {
  /** The input now. */
  read(): GameInput;
  /** True while Start (pause) is held. */
  readonly start: boolean;
  dispose(): void;
}

/** Stick values smaller than this count as centred. */
export const DEAD_ZONE = 0.2;

/** The parts of the browser this needs, so tests can pass fakes. */
export interface BrowserLike {
  addEventListener(type: "keydown" | "keyup" | "blur", fn: (e: KeyboardEvent) => void): void;
  removeEventListener(type: "keydown" | "keyup" | "blur", fn: (e: KeyboardEvent) => void): void;
  readonly navigator: { getGamepads?(): ArrayLike<Gamepad | null> };
}

const KEYS: Record<
  string,
  keyof Omit<GameInput, "stick"> | "start" | "up" | "down" | "left" | "right"
> = {
  Space: "a",
  KeyJ: "b",
  KeyK: "x",
  KeyL: "y",
  KeyQ: "l",
  KeyE: "r",
  Enter: "start",
  KeyW: "up",
  ArrowUp: "up",
  KeyS: "down",
  ArrowDown: "down",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
};

export function createBrowserInput(browser: BrowserLike): InputSource {
  const held = new Set<string>();
  const down = (e: KeyboardEvent) => {
    const k = KEYS[e.code];
    if (!k) return;
    held.add(k);
    e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    const k = KEYS[e.code];
    if (k) held.delete(k);
  };
  const blur = () => held.clear();
  browser.addEventListener("keydown", down);
  browser.addEventListener("keyup", up);
  browser.addEventListener("blur", blur);

  const pad = (): Gamepad | null => {
    const pads = browser.navigator.getGamepads?.() ?? [];
    for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) return pads[i]!;
    return null;
  };

  return {
    read() {
      const p = pad();
      const button = (i: number) => p?.buttons[i]?.pressed ?? false;
      let x = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
      let y = (held.has("up") ? 1 : 0) - (held.has("down") ? 1 : 0);
      if (p) {
        x += (button(15) ? 1 : 0) - (button(14) ? 1 : 0);
        y += (button(12) ? 1 : 0) - (button(13) ? 1 : 0);
        const ax = p.axes[0] ?? 0;
        const ay = -(p.axes[1] ?? 0); // gamepad up is -1; the kit's forward is +1
        if (Math.hypot(ax, ay) > DEAD_ZONE) {
          x += ax;
          y += ay;
        }
      }
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      return {
        ...NO_INPUT,
        stick: { x: clamp(x), y: clamp(y) },
        a: held.has("a") || button(0),
        b: held.has("b") || button(1),
        x: held.has("x") || button(2),
        y: held.has("y") || button(3),
        l: held.has("l") || button(4),
        r: held.has("r") || button(5),
      };
    },
    get start() {
      return held.has("start") || (pad()?.buttons[9]?.pressed ?? false);
    },
    dispose() {
      browser.removeEventListener("keydown", down);
      browser.removeEventListener("keyup", up);
      browser.removeEventListener("blur", blur);
    },
  };
}
