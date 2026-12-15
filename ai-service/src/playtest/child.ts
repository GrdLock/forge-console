/**
 * The playtest child process (session 14). AI-written game code runs here, never in the AI
 * service itself: the process is locked down with SES first, the game's code runs in a
 * compartment whose only global is the library, and the parent kills the process if it takes too
 * long. On the console it also runs with no network (bubblewrap), since the AI service has one.
 *
 * Protocol: one message in (`PlaytestRequest`), one message out (`{ ok, report }` or
 * `{ ok: false, error }`), then the process exits.
 */
import "ses";
import { Worker } from "node:worker_threads";
import * as lib from "@forge/game-lib/api";
import { RUNTIMES } from "@forge/game-lib/host";
import { type PlaytestRequest, playtestGame } from "./core.ts";
import { instanceMaker } from "./instance.ts";

/**
 * Stops this process once it has worked for `ms`: its own processor time, so a busy or paused
 * machine never counts against a game. A thread of its own, since a game stuck in a loop never
 * lets the main one look at the time.
 */
const LIMIT = `
const { workerData } = require("node:worker_threads");
setInterval(() => {
  const { user, system } = process.cpuUsage();
  if ((user + system) / 1000 > workerData) process.kill(process.pid, "SIGKILL");
}, 250);
`;
const limitWork = (ms: number): void => {
  new Worker(LIMIT, { eval: true, workerData: ms }).unref();
};

lockdown({ errorTaming: "unsafe", consoleTaming: "safe", overrideTaming: "severe" });

const send = (message: unknown): Promise<void> =>
  new Promise((done) => {
    if (!process.send) return done();
    process.send(message, () => done());
  });

process.once("message", (raw: unknown) => {
  void (async () => {
    try {
      const { cpuMs, ...request } = raw as PlaytestRequest & { cpuMs?: number };
      if (cpuMs) limitWork(cpuMs);
      const make = instanceMaker(
        request.bundle,
        {
          makeCompartment: (globals) => new Compartment(globals),
          harden,
          api: { ...lib } as Record<string, unknown>,
          runtimes: RUNTIMES,
        },
        { seed: request.seed ?? 1, gentle: request.gentle === true },
      );
      await send({ ok: true, report: playtestGame(make, request) });
    } catch (e) {
      await send({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
    process.exit(0);
  })();
});
