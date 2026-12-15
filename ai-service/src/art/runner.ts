/** Runs painter jobs in the sandboxed child and checks what comes back. */
import { resolve } from "node:path";
import { readPng } from "@forge/game-lib";
import { type SandboxChild, startSandbox } from "../sandbox/launch.ts";
import type { Painted, PaintJob } from "./core.ts";

export interface PainterPool {
  paint(jobs: readonly PaintJob[]): Promise<Painted[]>;
}
export interface PainterPoolOptions {
  readonly start?: () => SandboxChild;
  /** Processor time for one picture, milliseconds. */
  readonly jobMs?: number;
  /** Children at once. */
  readonly workers?: number;
}

export const PAINTER_ENTRY = resolve(import.meta.dirname, "child.ts");
const CLOCK_ROOM = 5;

export function painterPool(options: PainterPoolOptions = {}): PainterPool {
  const start = options.start ?? (() => startSandbox(PAINTER_ENTRY, 1024));
  const jobMs = options.jobMs ?? 25_000;
  const workers = options.workers ?? 3;
  let busy = 0;
  const waiting: (() => void)[] = [];
  const turn = async (): Promise<void> => {
    if (busy >= workers) await new Promise<void>((go) => waiting.push(go));
    busy++;
  };
  const batch = async (jobs: readonly PaintJob[]): Promise<Painted[]> => {
    await turn();
    try {
      return await runChild(start(), jobs, jobMs);
    } finally {
      busy--;
      waiting.shift()?.();
    }
  };
  return {
    async paint(jobs) {
      const lanes = Math.min(workers, jobs.length);
      const groups = Array.from({ length: lanes }, (_, i) =>
        jobs.filter((_, j) => j % lanes === i),
      );
      const done = (await Promise.all(groups.map(batch))).flat();
      return jobs.map(
        (j) =>
          done.find((d) => d.id === j.id) ?? { id: j.id, parts: [], error: "it wasn't painted" },
      );
    },
  };
}

function runChild(
  child: SandboxChild,
  jobs: readonly PaintJob[],
  jobMs: number,
): Promise<Painted[]> {
  return new Promise((done) => {
    const out: Painted[] = [];
    let over = false;
    const ms = jobMs * jobs.length + 2000;
    const finish = (why: string) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      child.kill();
      for (const j of jobs)
        if (!out.some((p) => p.id === j.id)) out.push({ id: j.id, parts: [], error: why });
      done(out);
    };
    const timer = setTimeout(() => finish("the painting took too long"), ms * CLOCK_ROOM);
    child.on("message", (raw) => {
      const m = raw as Painted & { end?: boolean };
      if (m.end) return finish("it wasn't painted");
      if (jobs.some((j) => j.id === m.id) && !out.some((p) => p.id === m.id)) out.push(sound(m));
    });
    child.on("exit", () => finish("the painting took too long or too much memory"));
    child.on("error", (e) => finish(`the painter could not start: ${e.message}`));
    child.send({ jobs, cpuMs: ms });
  });
}

/** A result is taken only if every picture in it really is a PNG of the size it says. */
function sound(p: Painted): Painted {
  if (p.error) return { id: p.id, parts: [], error: String(p.error).slice(0, 400) };
  for (const part of p.parts) {
    const info = readPng(part.png);
    if (typeof info === "string" || info.width !== part.w || info.height !== part.h)
      return { id: p.id, parts: [], error: "the picture is damaged" };
  }
  return p;
}
