/** Runs painter jobs in the sandboxed child and checks what comes back. */
import { resolve } from "node:path";
import { checkGlb, readPng } from "@forge/game-lib";
import { type SandboxChild, startSandbox } from "../sandbox/launch.ts";
import type { Painted, Job } from "./core.ts";

export interface PainterPool {
  paint(jobs: readonly Job[]): Promise<Painted[]>;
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
  const batch = async (jobs: readonly Job[]): Promise<Painted[]> => {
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
          done.find((d) => d.id === j.id) ?? {
            id: j.id,
            w: 0,
            h: 0,
            parts: [],
            error: "it wasn't painted",
          },
      );
    },
  };
}

function runChild(child: SandboxChild, jobs: readonly Job[], jobMs: number): Promise<Painted[]> {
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
        if (!out.some((p) => p.id === j.id))
          out.push({ id: j.id, w: 0, h: 0, parts: [], error: why });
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

/** A result is taken only if it really is a PNG of the size it says, with its parts inside it. */
function sound(p: Painted): Painted {
  const bad = (error: string): Painted => ({ id: p.id, w: 0, h: 0, parts: [], error });
  if (p.error) return bad(String(p.error).slice(0, 400));
  const info = p.png ? readPng(p.png) : "missing";
  if (typeof info === "string" || info.width !== p.w || info.height !== p.h || !p.parts.length)
    return bad("the picture is damaged");
  for (const { cell } of p.parts)
    if (cell[0] + cell[2] > p.w || cell[1] + cell[3] > p.h || cell.some((v) => !(v >= 0)))
      return bad("the picture is damaged");
  if (p.model) {
    const m = p.model.glb instanceof Uint8Array ? checkGlb(p.model.glb) : "missing";
    if (typeof m === "string") return bad(`the model is damaged: ${m}`);
  }
  return p;
}
