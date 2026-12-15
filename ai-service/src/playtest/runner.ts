/**
 * Runs a playtest in its own process (`child.ts`, under SES) with a limit on its work (processor
 * time, and a longer one on the clock) and a memory cap, and turns whatever happens (a report, an error, a hang, a crash) into a report. The way to
 * start the child is a parameter: plain Node forks it; in Electron's utility process the same
 * `fork` works because `ELECTRON_RUN_AS_NODE` is set; on the console the AI service's host wraps
 * it in bubblewrap with no network.
 */
import { fork } from "node:child_process";
import { resolve } from "node:path";
import type { PlaytestReport, PlaytestRequest } from "./core.ts";

export interface Playtester {
  run(request: PlaytestRequest): Promise<PlaytestReport>;
}

/** The part of a child process the runner needs (Node's `ChildProcess` fits). */
export interface PlaytestChild {
  send(message: unknown): unknown;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  kill(): unknown;
}

export interface ChildPlaytesterOptions {
  /** Starts the child; the default forks `child.ts` with Node. */
  readonly start?: () => PlaytestChild;
  /**
   * How long the whole run may work, in milliseconds of processor time. The clock allows
   * `CLOCK_ROOM` times as much, for a machine busy with other things.
   */
  readonly timeoutMs?: (request: PlaytestRequest) => number;
  /** Heap cap for the child, in MB. */
  readonly maxMemoryMb?: number;
}

/** How much longer than its work a playtest may take on the clock. */
const CLOCK_ROOM = 4;

export const CHILD_ENTRY = resolve(import.meta.dirname, "child.ts");

export function childPlaytester(options: ChildPlaytesterOptions = {}): Playtester {
  const memory = options.maxMemoryMb ?? 1024;
  const start =
    options.start ??
    (() =>
      fork(CHILD_ENTRY, [], {
        execArgv: [`--max-old-space-size=${memory}`],
        env: { ...minimalEnv(), ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        serialization: "advanced",
      }));
  const timeoutOf =
    options.timeoutMs ??
    // two bot runs a level (with and without the assist), each up to `maxSeconds` of game time;
    // allow for the simulation running at only 4x real time on a busy machine
    ((r: PlaytestRequest) =>
      20_000 + Math.max(30_000, (r.maxSeconds ?? 240) * 500) * Math.max(1, r.levels?.length ?? 12));
  return {
    run(request) {
      return new Promise((done) => {
        const child = start();
        let finished = false;
        const finish = (report: PlaytestReport) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          child.kill();
          done(report);
        };
        const fail = (error: string) => finish({ levels: [], reports: [], error });
        const ms = timeoutOf(request);
        const began = Date.now();
        const tooLong = () =>
          fail(`the playtest took longer than ${Math.round(ms / 1000)} s and was stopped`);
        const timer = setTimeout(tooLong, ms * CLOCK_ROOM);
        child.on("message", (raw) => {
          const m = raw as { ok?: boolean; report?: PlaytestReport; error?: string };
          if (m.ok && m.report) finish(m.report);
          else fail(m.error ?? "the playtest failed");
        });
        child.on("exit", (code) => {
          // the child stops itself when its work is used up; it can't have been before then
          if (code !== 0 && Date.now() - began >= ms * 0.9) tooLong();
          else fail(`the playtest stopped (exit code ${String(code)})`);
        });
        child.on("error", (e) => fail(`the playtest could not start: ${e.message}`));
        child.send({ ...request, cpuMs: ms });
      });
    },
  };
}

/** The child gets no keys: only what Node needs to run. */
function minimalEnv(): Record<string, string> {
  const keep = ["PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE", "NODE_OPTIONS"];
  const env: Record<string, string> = {};
  for (const k of keep) {
    const v = process.env[k];
    if (v !== undefined) env[k] = v;
  }
  return env;
}
