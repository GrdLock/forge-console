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

/**
 * A panel over the screen (the on-screen keyboard): while one is open, focus stays inside it and
 * the buttons that do more than move and press go to it.
 */
export interface Layer {
  readonly root: HTMLElement;
  back(): void;
  extra(which: Extra): void;
}
let layer: Layer | undefined;
export function openLayer(opened: Layer): () => void {
  layer = opened;
  return () => {
    if (layer === opened) layer = undefined;
  };
}

function focusables(): HTMLElement[] {
  const within: ParentNode = layer?.root ?? document;
  return [...within.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null,
  );
}

/** Move focus to the nearest control in a direction (dx, dy are -1, 0 or 1). */
export function moveFocus(dx: number, dy: number): void {
  const items = focusables();
  const current = document.activeElement as HTMLElement | null;
  // a widget (the home's carousel) can take a direction itself: it cancels "forge-move"
  if (current) {
    const taken = !current.dispatchEvent(
      new CustomEvent("forge-move", { bubbles: true, cancelable: true, detail: { dx, dy } }),
    );
    if (taken) return;
  }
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

/**
 * X, Y and Start are the launcher's extra buttons: X and Y go to the control that has focus (a
 * game card answers "forge-x" and "forge-y"), Start to the launcher (the menu). The keyboard,
 * for testing: x, y and m.
 */
export type Extra = "x" | "y" | "start" | "l" | "r";
const EXTRA_KEYS: Readonly<Record<string, Extra>> = {
  x: "x",
  y: "y",
  m: "start",
  q: "l",
  e: "r",
};

/** L and R switch the home's shelf tabs (the home listens for this on its own element). */
function shoulder(by: 1 | -1): void {
  document
    .querySelector(".home3d")
    ?.dispatchEvent(new CustomEvent("forge-tab", { detail: { by } }));
}

export function startNavigation(
  onBack: () => void,
  /** The host's own buttons (on-screen or a gamepad it reads), when there is a host. */
  subscribeButtons?: (listener: (button: string, pressed: boolean) => void) => void,
  onStart: () => void = () => undefined,
): void {
  const goBack = () => (layer ? layer.back() : onBack());
  const extra = (which: Extra) => {
    if (layer) return layer.extra(which);
    if (which === "start") return onStart();
    if (which === "l") return shoulder(-1);
    if (which === "r") return shoulder(1);
    document.activeElement?.dispatchEvent(new CustomEvent(`forge-${which}`, { bubbles: true }));
  };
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
    else if (button === "b" || button === "select") goBack();
    else if (["x", "y", "start", "l", "r"].includes(button)) extra(button as Extra);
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
    const more = EXTRA_KEYS[e.key];
    if (more && !typing && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      extra(more);
    } else if (d && !(typing && d[1] === 0)) {
      e.preventDefault();
      moveFocus(d[0], d[1]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      goBack();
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
      press(1, goBack);
      press(2, () => extra("x"));
      press(3, () => extra("y"));
      press(9, () => extra("start"));
      press(4, () => extra("l"));
      press(5, () => extra("r"));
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
