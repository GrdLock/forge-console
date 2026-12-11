/**
 * The two app sessions of the OS image, one per mode, each its own Linux user
 * (`forge-shell@adult.service`, `forge-shell@kid.service`). Only one runs at a time and only the
 * root helper starts and stops them, through systemd: a mode change stops the running session
 * and starts the other one. Nothing but the two fixed unit names is ever passed to `systemctl`.
 */
export type SessionMode = "adult" | "kid";

export const sessionUnit = (mode: SessionMode): string => `forge-shell@${mode}.service`;

/** Runs `systemctl` with these arguments and resolves when it has finished. */
export type Systemctl = (args: readonly string[]) => Promise<void>;

export interface Sessions {
  /** Makes `mode`'s session the one that is running. Calls are done one after another. */
  show(mode: SessionMode): Promise<void>;
  /** The same, a moment from now: time for the old session to tell its user what is happening. */
  showSoon(mode: SessionMode): void;
}

export function createSessions(
  systemctl: Systemctl,
  options: { delayMs?: number; onError?: (message: string) => void } = {},
): Sessions {
  let queue: Promise<void> = Promise.resolve();

  const show = (mode: SessionMode): Promise<void> => {
    // Anything that is not clearly "adult" is the kid session.
    const wanted: SessionMode = mode === "adult" ? "adult" : "kid";
    const other: SessionMode = wanted === "adult" ? "kid" : "adult";
    queue = queue.then(async () => {
      try {
        // The old session has to be gone first: both use the one screen, and the kid's must
        // never be left running beside the adult's.
        await systemctl(["stop", sessionUnit(other)]);
        await systemctl(["start", "--no-block", sessionUnit(wanted)]);
      } catch (e) {
        options.onError?.(e instanceof Error ? e.message : "systemctl failed");
      }
    });
    return queue;
  };

  return {
    show,
    showSoon(mode) {
      setTimeout(() => void show(mode), options.delayMs ?? 400);
    },
  };
}
