/**
 * The real worker entry (bundled by the game page). Order matters: scrub what a game has no
 * use for, harden the built-ins with SES, then listen. The game's own code runs only in a
 * compartment whose sole globals are `forge` and a stub `console` (worker-core.ts), so what is
 * scrubbed here is a second wall, not the first.
 */
import "ses";
import * as lib from "../api.ts";
import { RUNTIMES } from "./runtimes.ts";
import { createWorkerCore } from "./worker-core.ts";

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  performance: { now(): number };
  [name: string]: unknown;
}
const scope = globalThis as unknown as WorkerScope;
const post = scope.postMessage.bind(scope);
const now = scope.performance.now.bind(scope.performance);

const NOT_FOR_GAMES = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "indexedDB",
  "caches",
  "Worker",
  "SharedWorker",
  "OffscreenCanvas",
  "BroadcastChannel",
  "navigator",
  "Request",
  "Response",
  "Headers",
];
for (const name of NOT_FOR_GAMES) {
  try {
    delete scope[name];
  } catch {
    /* not configurable: the compartment can't reach it anyway */
  }
  if (name in scope) {
    try {
      Object.defineProperty(scope, name, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      /* same */
    }
  }
}

lockdown({ errorTaming: "safe", consoleTaming: "safe", overrideTaming: "severe" });

const core = createWorkerCore({
  post,
  now,
  makeCompartment: (globals) => new Compartment(globals),
  harden,
  api: { ...lib },
  runtimes: RUNTIMES,
});
scope.onmessage = (event) => core.onMessage(event.data);
