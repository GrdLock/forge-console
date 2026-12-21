/**
 * Kid daily time limit. Usage is kept per local day in the kid store. Playing and making a game
 * both count. Damaged usage data counts as the whole limit used (fail strict).
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { isRecord, parseJson } from "./errors.ts";
import type { TimeStatus } from "./protocol.ts";

const DEFAULT_KEY = "usage";
export const MAX_TICK_MS = 2 * 60_000;

interface Usage {
  date: string;
  /** Milliseconds used on `date`. */
  ms: number;
  /** When the running session was last counted up to, if one is running. */
  since?: number;
}

export interface TimeTracker {
  status(limitMinutes: number): Promise<TimeStatus>;
  /** Start counting, or keep counting. Returns the status after catching up. */
  tick(limitMinutes: number): Promise<TimeStatus>;
  /** Stop counting after adding the time since the last tick. */
  pause(limitMinutes: number): Promise<TimeStatus>;
}

export function createTimeTracker(
  store: KeyValueStore,
  clock: Clock,
  KEY = DEFAULT_KEY,
): TimeTracker {
  /** `broken` means the stored data is damaged: treat the limit as used. */
  async function load(): Promise<{ usage: Usage; broken: boolean }> {
    const today = clock.localDate();
    const raw = parseJson(await store.get(KEY));
    if (raw === undefined) return { usage: { date: today, ms: 0 }, broken: false };
    if (!isRecord(raw) || typeof raw.date !== "string" || typeof raw.ms !== "number" || raw.ms < 0)
      return { usage: { date: today, ms: 0 }, broken: true };
    const since = typeof raw.since === "number" ? raw.since : undefined;
    if (raw.date !== today) return { usage: { date: today, ms: 0 }, broken: false };
    return {
      usage: { date: raw.date, ms: raw.ms, ...(since === undefined ? {} : { since }) },
      broken: false,
    };
  }

  const view = (usage: Usage, broken: boolean, limitMinutes: number): TimeStatus => {
    const usedMinutes = broken ? limitMinutes : Math.floor(usage.ms / 60_000);
    return {
      limitMinutes,
      usedMinutes,
      remainingMinutes: Math.max(
        0,
        limitMinutes - Math.ceil(broken ? limitMinutes : usage.ms / 60_000),
      ),
    };
  };

  /**
   * Add the time since the last tick. One tick counts at most MAX_TICK_MS, so a device that was
   * off or asleep between ticks doesn't bill the kid for the gap (the launcher ticks every few seconds).
   */
  const catchUp = (usage: Usage): Usage => {
    const now = clock.now();
    const delta =
      usage.since === undefined ? 0 : Math.min(Math.max(0, now - usage.since), MAX_TICK_MS);
    return { date: usage.date, ms: usage.ms + delta, since: now };
  };

  return {
    async status(limitMinutes) {
      const { usage, broken } = await load();
      // Show the running session's time too, without saving it.
      const live = usage.since === undefined ? usage : catchUp(usage);
      return view(live, broken, limitMinutes);
    },
    async tick(limitMinutes) {
      const { usage, broken } = await load();
      const next = catchUp({ ...usage, since: usage.since ?? clock.now() });
      if (!broken) await store.set(KEY, JSON.stringify(next));
      return view(next, broken, limitMinutes);
    },
    async pause(limitMinutes) {
      const { usage, broken } = await load();
      const next = usage.since === undefined ? usage : catchUp(usage);
      const saved: Usage = { date: next.date, ms: next.ms };
      if (!broken) await store.set(KEY, JSON.stringify(saved));
      return view(saved, broken, limitMinutes);
    },
  };
}
