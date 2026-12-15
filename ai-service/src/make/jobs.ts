/**
 * Background builds inside the AI service (session 14). A job runs the pipeline and keeps its
 * events, its latest checkpoint and, at the end, its result, for the shell to collect with a poll:
 * the remote protocol stays one message in and one answer out. A job belongs to the mode that
 * started it and only that mode can see it. Pictures for the look check are asked of the shell
 * the same way: the poll says what to shoot, and the shell answers with `shots`.
 */
import type { Bundle } from "@forge/game-lib";
import { AiError, type Cost, type Mode, NO_COST } from "../types.ts";
import type { Design } from "./design.ts";
import type { MakeEvent } from "./events.ts";
import type { Shot, Snapshotter } from "./look.ts";
import type { Maker } from "./maker.ts";
import type { BuildCheckpoint, BuildResult, Preview } from "./pipeline.ts";
import type { Fingerprint } from "./variety.ts";

export interface JobStart {
  readonly design: Design;
  readonly request?: string;
  readonly profile?: string;
  readonly checkpoint?: BuildCheckpoint;
  readonly others?: readonly Fingerprint[];
}

export type JobState = "running" | "ready" | "failed" | "cancelled";

export interface JobPoll {
  readonly id: string;
  readonly state: JobState;
  /** Events after the index asked for, and the index to ask for next. */
  readonly events: readonly MakeEvent[];
  readonly next: number;
  /** The latest checkpoint, when it changed since the last poll (the shell stores it). */
  readonly checkpoint?: BuildCheckpoint;
  /** Pictures the job is waiting for (the shell shoots them and answers with `shots`). */
  readonly needShots?: {
    readonly ticket: number;
    readonly bundle: Bundle;
    readonly shots: readonly Shot[];
  };
  /** The game so far, when there is a newer one since the last poll (the shell stores it). */
  readonly preview?: Preview;
  readonly result?: BuildResult;
  readonly error?: { readonly kind: string; readonly message: string; readonly cost: Cost };
}

interface Job {
  readonly id: string;
  readonly mode: Mode;
  state: JobState;
  readonly events: MakeEvent[];
  checkpoint?: BuildCheckpoint;
  checkpointSent: boolean;
  /** The newest preview nobody has collected yet. */
  preview?: Preview | undefined;
  shotsWanted?:
    | {
        ticket: number;
        bundle: Bundle;
        shots: readonly Shot[];
        resolve(p: string[]): void;
        reject(e: Error): void;
      }
    | undefined;
  result?: BuildResult;
  error?: { kind: string; message: string; cost: Cost };
  readonly abort: AbortController;
  finishedAt?: number;
}

/** How long a finished job is kept for a poll that comes late. */
const KEEP_MS = 30 * 60 * 1000;
const SHOTS_TIMEOUT_MS = 5 * 60 * 1000;

export interface Jobs {
  start(maker: Maker, mode: Mode, start: JobStart): string;
  poll(id: string, mode: Mode, after: number): JobPoll;
  cancel(id: string, mode: Mode): void;
  shots(id: string, mode: Mode, ticket: number, pictures: readonly string[] | null): void;
  /** Jobs of a mode (ids and states). */
  list(mode: Mode): { id: string; state: JobState }[];
}

export function createJobs(options: { now?: () => number; newId?: () => string } = {}): Jobs {
  const now = options.now ?? Date.now;
  let counter = 0;
  const newId = options.newId ?? (() => `job-${now().toString(36)}-${(++counter).toString(36)}`);
  const jobs = new Map<string, Job>();
  let tickets = 0;

  const sweep = () => {
    for (const [id, j] of jobs)
      if (j.finishedAt !== undefined && now() - j.finishedAt > KEEP_MS) jobs.delete(id);
  };
  /** The job, only for its own mode: another mode's job is as good as not there. */
  const own = (id: string, mode: Mode): Job => {
    const j = jobs.get(id);
    if (!j || j.mode !== mode) throw new AiError("invalid-after-retries", "No such build.");
    return j;
  };

  return {
    start(maker, mode, start) {
      sweep();
      const id = newId();
      const job: Job = {
        id,
        mode,
        state: "running",
        events: [],
        checkpointSent: true,
        abort: new AbortController(),
      };
      jobs.set(id, job);
      const snapshotter: Snapshotter = {
        shoot: (bundle, shots) =>
          new Promise<string[]>((resolve, reject) => {
            const timer = setTimeout(() => {
              job.shotsWanted = undefined;
              reject(new Error("no pictures came"));
            }, SHOTS_TIMEOUT_MS);
            job.shotsWanted = {
              ticket: ++tickets,
              bundle,
              shots,
              resolve: (p) => (clearTimeout(timer), resolve(p)),
              reject: (e) => (clearTimeout(timer), reject(e)),
            };
          }),
      };
      void maker
        .build(start.design, mode, {
          ...(start.profile ? { profile: start.profile } : {}),
          ...(start.checkpoint ? { checkpoint: start.checkpoint } : {}),
          ...(start.others ? { others: start.others } : {}),
          ...(start.request ? { request: start.request } : {}),
          signal: job.abort.signal,
          snapshotter,
          onEvent: (e) => job.events.push(e),
          onPreview: (p) => {
            job.preview = p;
          },
          onCheckpoint: (cp) => {
            job.checkpoint = cp;
            job.checkpointSent = false;
          },
        })
        .then(
          (result) => {
            job.result = result;
            job.state = "ready";
          },
          (e: unknown) => {
            const err = e instanceof AiError ? e : null;
            job.state = job.abort.signal.aborted ? "cancelled" : "failed";
            job.error = {
              kind: err?.kind ?? "invalid-after-retries",
              message: err?.message ?? "The build had a problem.",
              cost: err?.cost ?? job.checkpoint?.cost ?? NO_COST,
            };
          },
        )
        .finally(() => {
          job.finishedAt = now();
          job.shotsWanted = undefined;
        });
      return id;
    },

    poll(id, mode, after) {
      const j = own(id, mode);
      const from = Math.max(0, Math.min(after, j.events.length));
      const out: JobPoll = {
        id,
        state: j.state,
        events: j.events.slice(from),
        next: j.events.length,
        ...(j.checkpoint && !j.checkpointSent ? { checkpoint: j.checkpoint } : {}),
        ...(j.shotsWanted
          ? {
              needShots: {
                ticket: j.shotsWanted.ticket,
                bundle: j.shotsWanted.bundle,
                shots: j.shotsWanted.shots,
              },
            }
          : {}),
        ...(j.preview ? { preview: j.preview } : {}),
        ...(j.result ? { result: j.result } : {}),
        ...(j.error ? { error: j.error } : {}),
      };
      j.checkpointSent = true;
      j.preview = undefined;
      return out;
    },

    cancel(id, mode) {
      const j = own(id, mode);
      j.abort.abort();
      j.shotsWanted?.reject(new Error("cancelled"));
    },

    shots(id, mode, ticket, pictures) {
      const j = own(id, mode);
      const want = j.shotsWanted;
      if (!want || want.ticket !== ticket) return;
      j.shotsWanted = undefined;
      if (pictures) want.resolve([...pictures]);
      else want.reject(new Error("the shell could not take pictures"));
    },

    list(mode) {
      sweep();
      return [...jobs.values()]
        .filter((j) => j.mode === mode)
        .map((j) => ({ id: j.id, state: j.state }));
    },
  };
}
