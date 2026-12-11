/** The device pad, by position (A is the south button). The page builds one per frame. */
export interface PadState {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly a: boolean;
  readonly b: boolean;
  readonly x: boolean;
  readonly y: boolean;
  readonly l: boolean;
  readonly r: boolean;
  readonly start: boolean;
}

export const NO_BUTTONS: PadState = {
  up: false,
  down: false,
  left: false,
  right: false,
  a: false,
  b: false,
  x: false,
  y: false,
  l: false,
  r: false,
  start: false,
};

export const BUTTONS = [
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
] as const;
export type Button = (typeof BUTTONS)[number];

/** A pad from whatever arrived (a message from the page): anything not `true` is not pressed. */
export function cleanPad(raw: unknown): PadState {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Record<string, boolean> = {};
  for (const b of BUTTONS) out[b] = o[b] === true;
  return out as unknown as PadState;
}

/** Reads a pad over time: what is held, and what was pressed or released this step. */
export interface PadReader {
  update(pad: PadState): void;
  held(b: Button): boolean;
  pressed(b: Button): boolean;
  released(b: Button): boolean;
  /** -1, 0 or 1 from left and right. */
  readonly axisX: number;
  readonly axisY: number;
}

export function createPadReader(): PadReader {
  let now: PadState = NO_BUTTONS;
  let before: PadState = NO_BUTTONS;
  return {
    update(pad) {
      before = now;
      now = pad;
    },
    held: (b) => now[b],
    pressed: (b) => now[b] && !before[b],
    released: (b) => !now[b] && before[b],
    get axisX() {
      return (now.right ? 1 : 0) - (now.left ? 1 : 0);
    },
    get axisY() {
      return (now.down ? 1 : 0) - (now.up ? 1 : 0);
    },
  };
}
