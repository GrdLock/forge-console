/**
 * Runs the AI service as a child process of the app and talks to it by messages. The child is
 * started on the first call and started again if it dies; a call that was waiting on a child
 * that died fails as "provider down", like any other outage. No Electron or Node import here:
 * the host passes in how to start the child (Electron's `utilityProcess.fork`).
 */
import type { AiSend } from "./protocol.ts";

/** The part of a child process this needs (Electron's `UtilityProcess` fits). */
export interface AiChild {
  postMessage(message: unknown): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: () => void): unknown;
  kill(): boolean;
}

export interface AiProcess {
  readonly send: AiSend;
  /** Stops the child. A later call starts a new one. */
  stop(): void;
}

/** `onEvent` gets what the child says on its own (a refreshed or ended Claude sign-in). */
export function aiProcess(
  start: () => AiChild,
  onEvent?: (event: Record<string, unknown>) => void,
): AiProcess {
  let child: AiChild | undefined;
  let nextId = 1;
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();

  const failAll = () => {
    for (const w of waiting.values()) w.reject(new Error("The AI service stopped."));
    waiting.clear();
  };

  function running(): AiChild {
    if (child) return child;
    const started = start();
    child = started;
    started.on("message", (message) => {
      if (typeof message !== "object" || message === null) return;
      const { id, response, event } = message as {
        id?: unknown;
        response?: unknown;
        event?: unknown;
      };
      if (typeof event === "string") return onEvent?.(message as Record<string, unknown>);
      const w = typeof id === "number" ? waiting.get(id) : undefined;
      if (!w) return;
      waiting.delete(id as number);
      w.resolve(response);
    });
    started.on("exit", () => {
      if (child === started) child = undefined;
      failAll();
    });
    return started;
  }

  return {
    send: (message) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve, reject });
        try {
          running().postMessage({ id, message });
        } catch (e) {
          waiting.delete(id);
          reject(e instanceof Error ? e : new Error("The AI service could not be started."));
        }
      }),
    stop() {
      const current = child;
      child = undefined;
      failAll();
      try {
        current?.kill();
      } catch {
        // Already gone.
      }
    },
  };
}
