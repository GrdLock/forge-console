/**
 * Timers, tweens and state machines kept in a game's plain-data state (session 14b), so they
 * copy, hash and save with it. Every time is in seconds of game time.
 */
import { EASE, type Easing } from "../core/timers.ts";

export const STEP_SECONDS = 1 / 60;

/** Timers by name: seconds left (and the period of a repeating one). */
export interface TimerTable {
  [id: string]: { left: number; every: number; fired: boolean } | undefined;
}

interface HasTimers {
  $timers?: TimerTable;
}

function table(state: object): TimerTable {
  const s = state as HasTimers;
  if (!s.$timers) s.$timers = {};
  return s.$timers;
}

/** Starts (or restarts) a timer: `due(state, id)` is true once, `seconds` from now. */
export function after(state: object, id: string, seconds: number): void {
  table(state)[id] = { left: Math.max(0, seconds), every: 0, fired: false };
}

/** A timer that is due every `seconds` until stopped. */
export function every(state: object, id: string, seconds: number): void {
  const t = table(state);
  if (t[id]?.every === seconds) return;
  t[id] = { left: seconds, every: Math.max(STEP_SECONDS, seconds), fired: false };
}

export function stopTimer(state: object, id: string): void {
  delete table(state)[id];
}

/** True once when the timer runs out (then it is gone, or starts again if it repeats). */
export function due(state: object, id: string): boolean {
  const t = table(state)[id];
  if (!t || !t.fired) return false;
  t.fired = false;
  if (!t.every) delete table(state)[id];
  return true;
}

/** Seconds left on a timer, or 0 when it isn't running. */
export function left(state: object, id: string): number {
  return Math.max(0, table(state)[id]?.left ?? 0);
}

export function running(state: object, id: string): boolean {
  const t = table(state)[id];
  return t !== undefined && (t.left > 0 || t.every > 0);
}

/** Moves every timer on by one step (the runtime calls this before `update`). */
export function tickTimers(state: object, dt = STEP_SECONDS): void {
  const t = (state as HasTimers).$timers;
  if (!t) return;
  for (const id of Object.keys(t)) {
    const timer = t[id];
    if (!timer) continue;
    if (timer.left <= 0 && !timer.every) continue;
    timer.left -= dt;
    if (timer.left <= 1e-9) {
      timer.fired = true;
      if (timer.every) timer.left += timer.every;
      else timer.left = 0;
    }
  }
}

/** A tween as data: from, to, how long and how far along. */
export interface Tween {
  from: number;
  to: number;
  seconds: number;
  t: number;
  ease: keyof typeof EASE;
}

export const EASINGS = Object.keys(EASE) as (keyof typeof EASE)[];

export function tween(
  from: number,
  to: number,
  seconds: number,
  ease: keyof typeof EASE = "out",
): Tween {
  return { from, to, seconds: Math.max(STEP_SECONDS, seconds), t: 0, ease };
}

/** Moves a tween on one step and returns its value now. */
export function stepTween(tw: Tween, dt = STEP_SECONDS): number {
  tw.t = Math.min(tw.seconds, tw.t + dt);
  return tweenValue(tw);
}

export function tweenValue(tw: Tween): number {
  const f: Easing = EASE[tw.ease] ?? EASE.linear;
  return tw.from + (tw.to - tw.from) * f(tw.t / tw.seconds);
}

export const tweenDone = (tw: Tween): boolean => tw.t >= tw.seconds;

/** A state machine as data: what it is doing and for how long. */
export interface Machine {
  state: string;
  t: number;
  /** The state before the last change. */
  was: string;
  /** True for the first step after a change. */
  fresh: boolean;
}

export function machine(state: string): Machine {
  return { state, t: 0, was: state, fresh: true };
}

/** Changes state (a change to the same state starts it over). */
export function go(m: Machine, state: string): void {
  m.was = m.state;
  m.state = state;
  m.t = 0;
  m.fresh = true;
}

/** Moves a machine's clock on one step; call it once per update, before reading `entered`. */
export function stepMachine(m: Machine, dt = STEP_SECONDS): void {
  if (m.fresh && m.t === 0) {
    m.t = dt;
    return;
  }
  m.fresh = false;
  m.t += dt;
}

export const is = (m: Machine, state: string): boolean => m.state === state;
/** True on the first step in this state. */
export const entered = (m: Machine, state: string): boolean => m.state === state && m.fresh;
/** True once the machine has been in its state at least `seconds`. */
export const elapsed = (m: Machine, seconds: number): boolean => m.t >= seconds;
