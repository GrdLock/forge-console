/**
 * The painter child process (session 15). AI-written painter code runs here: locked down with SES,
 * in a compartment with no globals but the language's own, no network keys, a work limit and a
 * memory cap. Pictures come out of the kit, not out of the code.
 *
 * Protocol: one message in (`{ jobs, cpuMs }`), one message out per job (`Painted`), then `{ end }`.
 */
import "ses";
import { deflateSync } from "node:zlib";
import { limitWork, send } from "../sandbox/child.ts";
import { paintOne, type Job } from "./core.ts";

lockdown({ errorTaming: "unsafe", consoleTaming: "safe", overrideTaming: "severe" });

process.once("message", (raw: unknown) => {
  void (async () => {
    const { jobs, cpuMs } = raw as { jobs: Job[]; cpuMs: number };
    limitWork(cpuMs);
    for (const job of jobs) {
      const painted = paintOne(
        job,
        (source) => {
          const name = job.kind === "sculpt" ? "sculpt" : "paint";
          const run = new Compartment({}).evaluate(`(() => {\n${source}\n;return ${name};})()`);
          if (typeof run !== "function") throw new Error(`there is no function ${name}(art)`);
          return run as (art: unknown) => unknown;
        },
        (data) => deflateSync(data, { level: 9 }),
        harden,
      );
      await send(painted);
    }
    await send({ end: true });
    process.exit(0);
  })();
});
