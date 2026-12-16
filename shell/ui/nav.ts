/**
 * Button and D-pad navigation for the launcher: arrow keys, a gamepad's D-pad and A/B buttons
 * move focus, press and go back. The device's own buttons arrive the same way (as key events).
 */
const FOCUSABLE = "button:not(:disabled), select, input";

type Capture = (button: string, pressed: boolean) => void;
let captured: Capture | undefined;
/** Hands every button to one listener (drawing with the D-pad) until it is released. */
export function captureButtons(listener: Capture): () => void {
  captured = listener;
  return () => {
    if (captured === listener) captured = undefined;
  };
}
const KEYS: Readonly<Record<string, string>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Enter: "a",
  " ": "a",
  Escape: "b",
};
const PAD_BUTTONS = ["a", "b", ...Array<string>(10).fill(""), "up", "down", "left", "right"];

function focusables(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null,
  );
}

/** Move focus to the nearest control in a direction (dx, dy are -1, 0 or 1). */
export function moveFocus(dx: number, dy: number): void {
  const items = focusables();
  const current = document.activeElement as HTMLElement | null;
  if (!current || !items.includes(current)) {
    items[0]?.focus();
    return;
  }
  const from = current.getBoundingClientRect();
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2 - cx;
    const ey = r.top + r.height / 2 - cy;
    const along = ex * dx + ey * dy;
    if (along <= 1) continue;
    const across = Math.abs(dx ? ey : ex);
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  best?.focus();
}

export function startNavigation(
  onBack: () => void,
  /** The host's own buttons (on-screen or a gamepad it reads), when there is a host. */
  subscribeButtons?: (listener: (button: string, pressed: boolean) => void) => void,
): void {
  subscribeButtons?.((button, pressed) => {
    if (captured) return captured(button, pressed);
    if (!pressed) return;
    const dirs: Record<string, [number, number]> = {
      left: [-1, 0],
      right: [1, 0],
      up: [0, -1],
      down: [0, 1],
    };
    const d = dirs[button];
    if (d) moveFocus(d[0], d[1]);
    else if (button === "a") (document.activeElement as HTMLElement | null)?.click();
    else if (button === "b" || button === "select") onBack();
  });
  document.addEventListener("keyup", (e) => {
    const b = KEYS[e.key];
    if (captured && b) {
      e.preventDefault();
      captured(b, false);
    }
  });
  document.addEventListener("keydown", (e) => {
    const b = KEYS[e.key];
    if (captured && b) {
      e.preventDefault();
      if (!e.repeat) captured(b, true);
      return;
    }
    const target = e.target as HTMLElement;
    const typing = target instanceof HTMLInputElement && target.type !== "button";
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const d = dir[e.key];
    if (d && !(typing && d[1] === 0)) {
      e.preventDefault();
      moveFocus(d[0], d[1]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onBack();
    }
  });

  // Gamepad: standard mapping. D-pad is buttons 12-15, A is 0, B is 1.
  const held = new Set<number>();
  const poll = () => {
    const pad = navigator.getGamepads?.().find((p) => p);
    if (pad) {
      const press = (i: number, fn: () => void) => {
        const down = pad.buttons[i]?.pressed ?? false;
        if (captured && down !== held.has(i)) captured(PAD_BUTTONS[i]!, down);
        else if (down && !held.has(i)) fn();
        if (down) held.add(i);
        else held.delete(i);
      };
      press(12, () => moveFocus(0, -1));
      press(13, () => moveFocus(0, 1));
      press(14, () => moveFocus(-1, 0));
      press(15, () => moveFocus(1, 0));
      press(0, () => (document.activeElement as HTMLElement | null)?.click());
      press(1, onBack);
    }
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);

  const fit = () => {
    const screen = document.getElementById("screen")!;
    const scale = Math.min(innerWidth / 1280, innerHeight / 720);
    screen.style.transform = `scale(${scale})`;
  };
  addEventListener("resize", fit);
  fit();
}
