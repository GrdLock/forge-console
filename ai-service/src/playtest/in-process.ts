/**
 * A playtester that runs in this process, without SES: for unit tests of the pipeline and of
 * code that only needs reports. Never used on code a model wrote outside tests.
 */
import * as lib from "@forge/game-lib/api";
import { RUNTIMES } from "@forge/game-lib/host";
import { playtestGame } from "./core.ts";
import { instanceMaker } from "./instance.ts";
import type { Playtester } from "./runner.ts";

export function inProcessPlaytester(): Playtester {
  return {
    run(request) {
      try {
        const make = instanceMaker(
          request.bundle,
          {
            makeCompartment: (globals) => ({
              evaluate: (code: string) =>
                new Function(...Object.keys(globals), `return (${code});`)(
                  ...Object.values(globals),
                ) as unknown,
            }),
            harden: (v) => v,
            api: { ...lib } as Record<string, unknown>,
            runtimes: RUNTIMES,
          },
          { seed: request.seed ?? 1, gentle: request.gentle === true },
        );
        return Promise.resolve(playtestGame(make, request));
      } catch (e) {
        return Promise.resolve({
          levels: [],
          reports: [],
          error: e instanceof Error ? e.message : String(e),
        });
      }
    },
  };
}
