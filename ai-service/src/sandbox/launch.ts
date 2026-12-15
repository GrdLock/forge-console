/**
 * Starts a process for code the AI wrote: a game being playtested, a painter drawing a picture.
 * It gets no keys, a memory cap and one message channel, locks itself down with SES before it
 * looks at any code, and stops itself when its processor time is used up (`child.ts`). Every such
 * process starts here, so the console has one place to wrap them in bubblewrap with no network
 * (docs/os-image.md): that wrap is required before AI-written code runs on a device.
 */
import { fork } from "node:child_process";

/** The part of a child process a runner needs (Node's `ChildProcess` fits). */
export interface SandboxChild {
  send(message: unknown): unknown;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  kill(): unknown;
}

export function startSandbox(entry: string, memoryMb: number): SandboxChild {
  return fork(entry, [], {
    execArgv: [`--max-old-space-size=${memoryMb}`],
    env: { ...minimalEnv(), ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    serialization: "advanced",
  });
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
