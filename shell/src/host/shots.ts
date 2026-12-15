/**
 * The look check's pictures on the simulator and the device (session 14): a made game runs in a
 * hidden game window, sandboxed like any play, and its page drives the game's own pilot to each
 * place the AI service asked for (the bot's interface, inside the worker); shell main captures the
 * window there. Nothing of the game runs in shell main. This file has the bookkeeping; each host's
 * main opens the window and wires its two calls (`forge-shots:list`, `forge-shots:capture`).
 */

/** One picture to take: a level and how far through it (0 to 1). */
export interface ShotPlace {
  readonly level: string;
  readonly at: number;
}

export interface ShotsWindow {
  /** What the window shows now, as a PNG (base64), at most 640 x 360. */
  capture(): Promise<string>;
  close(): void;
}

export interface ShotsHost {
  /** Opens a hidden game window for this package play, with the shots preload. */
  open(playId: string): ShotsWindow;
  /** Makes a package play only the shots window can open; `forget` ends it. */
  addPlay(bundle: unknown, gentle: boolean): string;
  forget(playId: string): void;
  /** How long a whole set of pictures may take before the look check goes without. */
  readonly timeoutMs?: number;
}

export interface WindowSnapshotter {
  /** The pictures, in order, or null when they couldn't all be taken. */
  snapshot(bundle: unknown, shots: readonly unknown[], gentle: boolean): Promise<string[] | null>;
  /** For the page of a shots window: where to take its pictures. Undefined for any other play. */
  placesFor(playId: string): ShotPlace[] | undefined;
  /** The page of a shots window has its pilot in place: take the next picture. */
  capture(playId: string): Promise<boolean>;
  /** The page has finished, or stopped (an error, a crash): resolve with what there is. */
  end(playId: string): void;
}

const MAX_SHOTS = 8;

/** Places from the AI service's shot list, cleaned: a level id and a fraction, at most eight. */
export function cleanPlaces(shots: readonly unknown[]): ShotPlace[] {
  const out: ShotPlace[] = [];
  for (const s of shots.slice(0, MAX_SHOTS)) {
    if (!s || typeof s !== "object") continue;
    const { level, at } = s as { level?: unknown; at?: unknown };
    if (typeof level !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(level)) continue;
    const n = typeof at === "number" && Number.isFinite(at) ? Math.min(1, Math.max(0, at)) : 0.5;
    out.push({ level, at: n });
  }
  return out;
}

export function createWindowSnapshotter(host: ShotsHost): WindowSnapshotter {
  const runs = new Map<
    string,
    {
      places: ShotPlace[];
      pictures: string[];
      win: ShotsWindow;
      done: (p: string[] | null) => void;
    }
  >();
  let queue: Promise<unknown> = Promise.resolve();

  const one = (bundle: unknown, places: ShotPlace[], gentle: boolean) =>
    new Promise<string[] | null>((resolve) => {
      const playId = host.addPlay(bundle, gentle);
      const timer: { id?: ReturnType<typeof setTimeout> } = {};
      const done = (pictures: string[] | null) => {
        if (!runs.has(playId)) return;
        const run = runs.get(playId)!;
        runs.delete(playId);
        clearTimeout(timer.id);
        run.win.close();
        host.forget(playId);
        resolve(pictures && pictures.length === places.length ? pictures : null);
      };
      try {
        const win = host.open(playId);
        runs.set(playId, { places, pictures: [], win, done });
      } catch {
        host.forget(playId);
        return resolve(null);
      }
      timer.id = setTimeout(() => done(null), host.timeoutMs ?? 5 * 60_000);
    });

  return {
    snapshot(bundle, shots, gentle) {
      const places = cleanPlaces(shots);
      if (places.length === 0) return Promise.resolve(null);
      // one window at a time: the device has one GPU and a game playing besides
      const next = queue.then(() => one(bundle, places, gentle));
      queue = next.catch(() => undefined);
      return next;
    },
    placesFor: (playId) => runs.get(playId)?.places,
    async capture(playId) {
      const run = runs.get(playId);
      if (!run || run.pictures.length >= run.places.length) return false;
      try {
        run.pictures.push(await run.win.capture());
      } catch {
        run.done(null);
        return false;
      }
      if (run.pictures.length === run.places.length) run.done(run.pictures);
      return true;
    },
    end(playId) {
      const run = runs.get(playId);
      run?.done(run.pictures);
    },
  };
}
