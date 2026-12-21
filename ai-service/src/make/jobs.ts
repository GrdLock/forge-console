/**
 * Background builds inside the AI service (session 14). A job runs the pipeline and keeps its
 * events, its latest checkpoint and, at the end, its result, for the shell to collect with a poll:
 * the remote protocol stays one message in and one answer out. A job belongs to the mode that
 * started it and only that mode can see it. Pictures for the look check are asked of the shell
 * the same way: the poll says what to shoot, and the shell answers with `shots`.
 */
import { type Levels, lowest, STRICT } from "@forge/game-lib/content";
import type { Audience } from "../prompts/make.ts";
import { createHash } from "node:crypto";
import type { Bundle } from "@forge/game-lib";
import { AiError, type Cost, type Mode, NO_COST } from "../types.ts";
import type { ArtStamp, StampArt } from "./artcheck/index.ts";
import type { Design } from "./design.ts";
import type { MakeEvent } from "./events.ts";
import type { Hero } from "./hero.ts";
import type { Shot, Snapshotter } from "./look.ts";
import type { Maker } from "./maker.ts";
import type { BuildCheckpoint, BuildResult, Preview } from "./pipeline.ts";
import type { Fingerprint } from "./variety.ts";

export interface JobStart {
  readonly design: Design;
  readonly request?: string;
  readonly profile?: string;
  /** The most the build may spend, in dollars (checked between steps, like the time cap). */
  readonly maxUsd?: number;
  readonly checkpoint?: BuildCheckpoint;
  readonly others?: readonly Fingerprint[];
  readonly hero?: Hero;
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
  /** Files the art check passed, when nobody here could tell the guard. Every poll repeats them. */
  readonly stamps?: readonly ArtStamp[];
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
  /** Kid mode: the child's levels this build is held to (only ever lowered). */
  audience?: { levels: Levels; band: string };
  /** Files the art check passed that the shell has to hand to the guard. */
  readonly stamps: ArtStamp[];
  /** Pictures a poll has named, by hash. */
  readonly pieces: Map<string, string>;
  finishedAt?: number;
}

/** How long a finished job is kept for a poll that comes late. */
const KEEP_MS = 30 * 60 * 1000;
const SHOTS_TIMEOUT_MS = 5 * 60 * 1000;

/** The longest part of a picture in one answer, in characters. */
export const PIECE_CHARS = 1024 * 1024;

/** A bundle as it is sent: its pictures stay here, named by hash, to be asked for in pieces. */
export type LightBundle = Bundle & {
  readonly pieces: Readonly<Record<string, { readonly hash: string; readonly size: number }>>;
};
function light(j: Job, bundle: Bundle): LightBundle {
  const pieces: Record<string, { hash: string; size: number }> = {};
  for (const [id, data] of Object.entries(bundle.assets)) {
    const hash = createHash("sha256").update(data).digest("hex");
    j.pieces.set(hash, data);
    pieces[id] = { hash, size: data.length };
  }
  return { ...bundle, assets: {}, pieces };
}

export interface Jobs {
  /** `stamp` tells the guard what the art check passed; left out, the polls carry it. */
  start(maker: Maker, mode: Mode, start: JobStart, stamp?: StampArt, audience?: Audience): string;
  /** `audience` is the child's levels now: a running job can only be lowered to them. */
  poll(id: string, mode: Mode, after: number, audience?: Audience): JobPoll;
  /** Part of a picture a poll named, from a place in it. */
  piece(id: string, mode: Mode, hash: string, from: number): { data: string };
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
    start(maker, mode, start, stamp, audience) {
      sweep();
      const id = newId();
      const job: Job = {
        id,
        mode,
        state: "running",
        events: [],
        checkpointSent: true,
        abort: new AbortController(),
        ...(mode === "kid"
          ? { audience: { levels: audience?.levels ?? STRICT, band: audience?.band ?? "a child" } }
          : {}),
        pieces: new Map(),
        stamps: [],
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
          ...(start.maxUsd ? { maxUsd: start.maxUsd } : {}),
          ...(start.checkpoint ? { checkpoint: start.checkpoint } : {}),
          ...(start.others ? { others: start.others } : {}),
          ...(start.request ? { request: start.request } : {}),
          ...(start.hero ? { hero: start.hero } : {}),
          ...(job.audience ? { audience: job.audience } : {}),
          signal: job.abort.signal,
          snapshotter,
          onEvent: (e) => job.events.push(e),
          onChecked: stamp ?? (async (s) => void job.stamps.push(s)),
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

    poll(id, mode, after, audience) {
      const j = own(id, mode);
      // the child's levels can only go down under a running job (the pipeline reads them afresh)
      if (j.audience && audience && j.state === "running")
        j.audience.levels = lowest(j.audience.levels, audience.levels);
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
                bundle: light(j, j.shotsWanted.bundle),
                shots: j.shotsWanted.shots,
              },
            }
          : {}),
        ...(j.preview ? { preview: { ...j.preview, bundle: light(j, j.preview.bundle) } } : {}),
        ...(j.stamps.length ? { stamps: j.stamps } : {}),
        ...(j.result ? { result: { ...j.result, bundle: light(j, j.result.bundle) } } : {}),
        ...(j.error ? { error: j.error } : {}),
      };
      j.checkpointSent = true;
      j.preview = undefined;
      return out;
    },

    piece(id, mode, hash, from) {
      const all = own(id, mode).pieces.get(hash);
      if (all === undefined || !Number.isInteger(from) || from < 0 || from >= all.length)
        throw new AiError("invalid-after-retries", "No such picture.");
      return { data: all.slice(from, from + PIECE_CHARS) };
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
