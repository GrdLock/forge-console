/** Timers and tweens that count simulation time, so they are deterministic. */
export interface Timers {
  /** Run `fn` after `seconds`. Returns a cancel function. */
  after(seconds: number, fn: () => void): () => void;
  /** Run `fn` every `seconds` until cancelled. */
  every(seconds: number, fn: () => void): () => void;
  update(dt: number): void;
  clear(): void;
  readonly count: number;
}

export const MAX_TIMERS = 500;

export function createTimers(): Timers {
  interface T {
    left: number;
    period: number;
    fn: () => void;
    dead: boolean;
  }
  let list: T[] = [];
  const add = (seconds: number, period: number, fn: () => void): (() => void) => {
    if (list.length >= MAX_TIMERS) throw new Error("too many timers");
    const t: T = { left: seconds, period, fn, dead: false };
    list.push(t);
    return () => {
      t.dead = true;
    };
  };
  return {
    after: (s, fn) => add(s, 0, fn),
    every: (s, fn) => add(s, Math.max(s, 1 / 60), fn),
    update(dt) {
      for (const t of [...list]) {
        if (t.dead) continue;
        t.left -= dt;
        if (t.left > 0) continue;
        t.fn();
        if (t.period > 0) t.left += t.period;
        else t.dead = true;
      }
      list = list.filter((t) => !t.dead);
    },
    clear() {
      list = [];
    },
    get count() {
      return list.length;
    },
  };
}

export type Easing = (t: number) => number;
export const EASE = {
  linear: (t: number) => t,
  out: (t: number) => 1 - (1 - t) * (1 - t),
  in: (t: number) => t * t,
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
  /** Overshoots then settles: good for a pop-in. */
  back: (t: number) => {
    const c = 1.70158;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  },
} satisfies Record<string, Easing>;
