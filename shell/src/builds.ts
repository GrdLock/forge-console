/**
 * The shell's build queue (session 14): game packages are made in the background by the AI
 * service as jobs, one at a time, and the shell polls them. Each build lives in the store of the
 * mode that asked for it, with its design, its stage line and the job's latest checkpoint, so a
 * build that was cut off (the app closed, the mode changed) carries on from where it got to.
 *
 * Kid mode: a kid needs play time left to start a build, but building doesn't use it up. A kid's
 * finished game joins the kid's library only once its look was checked; a game nobody could look
 * at waits for an adult's approval (`approve`). A kid sees and cancels only kid builds.
 */
import type { RemoteMaker } from "@forge/ai-service/remote";
import type { KeyValueStore } from "@forge/platform";
import { ShellError, isRecord } from "./errors.ts";
import type { Mode } from "./protocol.ts";

export type BuildState = "queued" | "running" | "needs-approval" | "ready" | "failed" | "cancelled";

/** What the launcher shows for a build. */
export interface BuildView {
  readonly id: string;
  readonly title: string;
  readonly state: BuildState;
  /** The stage line: "Building level 3 of 6: The Flooded Hall", "Checking the game"… */
  readonly stage: string;
  readonly startedAt: number;
  /** The finished game, when there is one. */
  readonly gameId?: string;
  readonly error?: string;
}

interface StoredBuild {
  readonly id: string;
  readonly mode: Mode;
  readonly title: string;
  readonly request: string;
  readonly design: unknown;
  readonly profile?: string;
  state: BuildState;
  stage: string;
  readonly startedAt: number;
  job?: string;
  next: number;
  checkpoint?: unknown;
  /** Kept while an adult has to approve a kid's game. */
  bundle?: unknown;
  gameId?: string;
  error?: string;
}

export interface BuildsDeps {
  readonly maker: () => Promise<RemoteMaker>;
  readonly stores: Readonly<Record<Mode, KeyValueStore>>;
  readonly now: () => number;
  /** Stores a finished package in the library of the mode; returns the game's id. */
  readonly keep: (mode: Mode, bundle: unknown, title: string) => Promise<string>;
  /** Pictures of a game for the look check, or null when this host can't take any. */
  readonly snapshot?: (
    mode: Mode,
    bundle: unknown,
    shots: readonly unknown[],
  ) => Promise<string[] | null>;
  readonly record?: (mode: Mode, text: string, ok: boolean, gameId?: string) => Promise<void>;
  /** Waits between polls (tests pass a fast one). */
  readonly wait?: () => Promise<void>;
  /**
   * Why builds should hold off now (a low battery that isn't charging), or null. A held build
   * stops its job and carries on from its last checkpoint once this says null again.
   */
  readonly pausedBy?: () => string | null;
}

/** A low battery pauses builds: below this percentage and not charging. */
export const BUILD_BATTERY_PERCENT = 15;

const PREFIX = "build:";
const PRINTS = "make:prints";
const MAX_PRINTS = 50;
const MODES: Mode[] = ["adult", "kid"];

/** The stage line for one event (plain words for the launcher). */
export function stageOf(e: Record<string, unknown>): string | undefined {
  switch (e.kind) {
    case "foundation":
      return "Laying the foundations";
    case "level":
      return `Building level ${String(e.n)} of ${String(e.of)}: ${String(e.name)}`;
    case "level-ready":
      return `Level ${String(e.n)} of ${String(e.of)} works`;
    case "level-dropped":
      return `Level ${String(e.n)} didn't work out and was left out`;
    case "checking":
      return "Checking the whole game";
    case "looking":
      return "Looking at the game";
    case "fixing":
      return `Fixing problems (round ${String(e.round)})`;
    case "ready":
      return "Ready to play";
    default:
      return undefined;
  }
}

export interface Builds {
  start(
    mode: Mode,
    build: { title: string; request: string; design: unknown; profile?: string },
  ): Promise<BuildView>;
  list(mode: Mode): Promise<BuildView[]>;
  cancel(mode: Mode, id: string): Promise<void>;
  /** An adult lets a kid's game in that had no look check. */
  approve(id: string): Promise<BuildView>;
  /** Carries on with any build that was cut off. Safe to call more than once. */
  resume(): Promise<void>;
  /** Resolves when the queue has nothing left to run (tests). */
  idle(): Promise<void>;
}

export function createBuilds(deps: BuildsDeps): Builds {
  const wait = deps.wait ?? (() => new Promise<void>((r) => setTimeout(r, 2000)));
  let pumping: Promise<void> | undefined;

  const key = (id: string) => PREFIX + id;
  async function load(mode: Mode, id: string): Promise<StoredBuild | undefined> {
    const raw = await deps.stores[mode].get(key(id));
    if (!raw) return undefined;
    try {
      const b = JSON.parse(raw) as unknown;
      // a build is only trusted in the store of the mode that asked for it
      return isRecord(b) && b.mode === mode && b.id === id
        ? (b as unknown as StoredBuild)
        : undefined;
    } catch {
      return undefined;
    }
  }
  const save = (b: StoredBuild) => deps.stores[b.mode].set(key(b.id), JSON.stringify(b));
  async function all(mode: Mode): Promise<StoredBuild[]> {
    const out: StoredBuild[] = [];
    for (const k of await deps.stores[mode].keys(PREFIX)) {
      const b = await load(mode, k.slice(PREFIX.length));
      if (b) out.push(b);
    }
    return out.sort((a, b) => a.startedAt - b.startedAt);
  }
  const view = (b: StoredBuild): BuildView => ({
    id: b.id,
    title: b.title,
    state: b.state,
    stage: b.stage,
    startedAt: b.startedAt,
    ...(b.gameId ? { gameId: b.gameId } : {}),
    ...(b.error ? { error: b.error } : {}),
  });

  async function prints(mode: Mode): Promise<unknown[]> {
    try {
      const p = JSON.parse((await deps.stores[mode].get(PRINTS)) ?? "[]") as unknown;
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }

  async function finish(b: StoredBuild, bundle: unknown, report: Record<string, unknown>) {
    const kept = [...(await prints(b.mode)), report.fingerprint].filter(Boolean).slice(-MAX_PRINTS);
    await deps.stores[b.mode].set(PRINTS, JSON.stringify(kept));
    if (b.mode === "kid" && !report.look) {
      b.state = "needs-approval";
      b.stage = "Waiting for a grown-up to look at it";
      b.bundle = bundle;
    } else {
      b.gameId = await deps.keep(b.mode, bundle, b.title);
      b.state = "ready";
      b.stage = "Ready to play";
      await deps.record?.(b.mode, b.title, true, b.gameId);
    }
    delete b.checkpoint;
  }

  /** Saves a running build, unless it was cancelled meanwhile (then the run stops). */
  async function commit(b: StoredBuild): Promise<boolean> {
    const current = await load(b.mode, b.id);
    if (!current || current.state === "cancelled") return false;
    await save(b);
    return true;
  }

  /** Holds a build while the host says to (its job stopped, its checkpoint kept). */
  async function hold(b: StoredBuild, maker: RemoteMaker): Promise<boolean> {
    let reason = deps.pausedBy?.() ?? null;
    if (!reason) return true;
    if (b.job) await maker.cancel(b.mode, b.job).catch(() => undefined);
    delete b.job;
    const before = b.stage;
    while (reason) {
      b.stage = `Paused: ${reason}`;
      if (!(await commit(b))) return false;
      await wait();
      reason = deps.pausedBy?.() ?? null;
    }
    b.stage = before.startsWith("Paused") ? "Carrying on" : before;
    return commit(b);
  }

  /** Runs one build until it ends or the shell stops polling it. */
  async function run(b: StoredBuild): Promise<void> {
    const maker = await deps.maker();
    if (!(await hold(b, maker))) return;
    if (!b.job) {
      const { id } = await maker.start(b.mode, {
        design: b.design,
        request: b.request,
        ...(b.profile ? { profile: b.profile } : {}),
        ...(b.checkpoint ? { checkpoint: b.checkpoint } : {}),
        others: await prints(b.mode),
      });
      b.job = id;
      b.next = 0;
      b.state = "running";
      if (!(await commit(b))) {
        await maker.cancel(b.mode, id).catch(() => undefined);
        return;
      }
    }
    for (;;) {
      const current = await load(b.mode, b.id);
      if (!current || current.state === "cancelled") {
        await maker.cancel(b.mode, b.job).catch(() => undefined);
        return;
      }
      let poll;
      try {
        poll = await maker.poll(b.mode, b.job, b.next);
      } catch {
        // the job is gone (the service restarted, or it ended long ago): start again from the
        // last checkpoint
        delete b.job;
        if (!(await commit(b))) return;
        return run(b);
      }
      b.next = poll.next;
      for (const e of poll.events) b.stage = stageOf(e) ?? b.stage;
      if (poll.checkpoint) b.checkpoint = poll.checkpoint;
      if (poll.needShots) {
        const pictures = deps.snapshot
          ? await deps
              .snapshot(b.mode, poll.needShots.bundle, poll.needShots.shots)
              .catch(() => null)
          : null;
        await maker.shots(b.mode, b.job, poll.needShots.ticket, pictures);
      }
      if (poll.state === "ready" && poll.result) {
        if ((await load(b.mode, b.id))?.state === "cancelled") return;
        await finish(b, poll.result.bundle, poll.result.report);
        await save(b);
        return;
      }
      if (poll.state !== "running") {
        b.state = poll.state === "cancelled" ? "cancelled" : "failed";
        b.error = poll.error?.message ?? "The build stopped.";
        b.stage = b.state === "failed" ? "It didn't work out" : "Stopped";
        await deps.record?.(b.mode, b.title, false);
        if (b.state === "failed") await commit(b);
        return;
      }
      if (!(await commit(b))) continue; // the top of the loop cancels the job
      await wait();
      if (deps.pausedBy?.()) return run(b); // held there, then started again from the checkpoint
    }
  }

  /** One build at a time, oldest first, across both modes. */
  function pump(): Promise<void> {
    pumping ??= (async () => {
      try {
        for (;;) {
          const waiting = (await Promise.all(MODES.map(all)))
            .flat()
            .filter((b) => b.state === "queued" || b.state === "running")
            .sort((a, b) => a.startedAt - b.startedAt);
          const next = waiting[0];
          if (!next) return;
          try {
            await run(next);
          } catch (e) {
            next.state = "failed";
            next.error =
              e instanceof Error && e.name === "AiError" ? e.message : "The build had a problem.";
            next.stage = "It didn't work out";
            await save(next);
          }
        }
      } finally {
        pumping = undefined;
      }
    })();
    return pumping;
  }

  return {
    async start(mode, build) {
      const b: StoredBuild = {
        id: `b${deps.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        mode,
        title: build.title.slice(0, 60),
        request: build.request,
        design: build.design,
        ...(build.profile ? { profile: build.profile } : {}),
        state: "queued",
        stage: "Waiting to start",
        startedAt: deps.now(),
        next: 0,
      };
      await save(b);
      void pump();
      return view(b);
    },
    async list(mode) {
      return (await all(mode)).map(view);
    },
    async cancel(mode, id) {
      const b = await load(mode, id);
      if (!b) throw new ShellError("not-found", "No such build.");
      if (b.state === "queued" || b.state === "running") {
        b.state = "cancelled";
        b.stage = "Stopped";
        await save(b);
        if (b.job) await (await deps.maker()).cancel(mode, b.job).catch(() => undefined);
      } else await deps.stores[mode].delete(key(id));
    },
    async approve(id) {
      const b = await load("kid", id);
      if (!b || b.state !== "needs-approval" || !b.bundle)
        throw new ShellError("not-found", "No game is waiting for approval.");
      b.gameId = await deps.keep("kid", b.bundle, b.title);
      b.state = "ready";
      b.stage = "Ready to play";
      delete b.bundle;
      await save(b);
      return view(b);
    },
    async resume() {
      await pump();
    },
    async idle() {
      while (pumping) await pumping;
    },
  };
}
