/** What every sandboxed child does the same way: limit its own work and answer once. */
import { Worker } from "node:worker_threads";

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
export const limitWork = (ms: number): void => {
  new Worker(LIMIT, { eval: true, workerData: ms }).unref();
};

export const send = (message: unknown): Promise<void> =>
  new Promise((done) => {
    if (!process.send) return done();
    process.send(message, () => done());
  });
