/**
 * Spawning on a schedule (session 14b): waves for a tower defence, obstacles for a runner,
 * events for a sim, all from data. A schedule is a list of entries at a time (or a distance);
 * `due` hands back the ones that have come up since the last call.
 */
import { rand } from "./state.ts";

export interface ScheduleEntry {
  /** Seconds (or metres) from the start of the wave. */
  readonly at: number;
  /** What to spawn (an id the game knows). */
  readonly what: string;
  /** How many, one every `gap` seconds. */
  readonly count?: number;
  readonly gap?: number;
  /** Where (a lane, a path, a spawn point index). */
  readonly lane?: number;
}

export interface Schedule {
  /** How far through the wave (seconds or metres). */
  t: number;
  /** Spawns still to come: [at, what, lane]. */
  pending: [number, string, number][];
}

/** A schedule from entries, with each entry's `count` spread out by its `gap`. */
export function schedule(entries: readonly ScheduleEntry[]): Schedule {
  const pending: [number, string, number][] = [];
  for (const e of entries) {
    const n = Math.max(1, Math.floor(e.count ?? 1));
    for (let i = 0; i < n; i++) pending.push([e.at + i * (e.gap ?? 0.8), e.what, e.lane ?? 0]);
  }
  pending.sort((a, b) => a[0] - b[0]);
  return { t: 0, pending };
}

/** Moves the schedule on by `dt` and returns what is due now, as `{ what, lane }`. */
export function dueSpawns(s: Schedule, dt: number): { what: string; lane: number }[] {
  s.t += dt;
  const out: { what: string; lane: number }[] = [];
  while (s.pending.length && s.pending[0]![0] <= s.t) {
    const [, what, lane] = s.pending.shift()!;
    out.push({ what, lane });
  }
  return out;
}

export const scheduleDone = (s: Schedule): boolean => s.pending.length === 0;

/** A difficulty that rises with time: `start` at 0, `end` at `seconds` and after. */
export function ramp(start: number, end: number, seconds: number, t: number): number {
  if (seconds <= 0) return end;
  const k = Math.max(0, Math.min(1, t / seconds));
  return start + (end - start) * k;
}

/**
 * A fair random sequence: each id once in a shuffled bag, then a new bag (no long droughts of
 * one piece). Kept as plain data.
 */
export interface Bag {
  ids: string[];
  left: string[];
}

export const bag = (ids: readonly string[]): Bag => ({ ids: [...ids], left: [] });

export function nextFromBag(state: object, b: Bag): string {
  if (!b.left.length) {
    b.left = [...b.ids];
    for (let i = b.left.length - 1; i > 0; i--) {
      const j = Math.floor(rand(state) * (i + 1));
      const t = b.left[i]!;
      b.left[i] = b.left[j]!;
      b.left[j] = t;
    }
  }
  return b.left.pop() ?? b.ids[0] ?? "";
}

/** Looks at the next `n` ids of a bag without taking them (a preview). */
export function peekBag(state: object, b: Bag, n: number): string[] {
  while (b.left.length < n) {
    const more = [...b.ids];
    for (let i = more.length - 1; i > 0; i--) {
      const j = Math.floor(rand(state) * (i + 1));
      const t = more[i]!;
      more[i] = more[j]!;
      more[j] = t;
    }
    b.left = [...more, ...b.left];
  }
  return b.left.slice(-n).reverse();
}
