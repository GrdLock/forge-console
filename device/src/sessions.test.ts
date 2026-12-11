import { describe, expect, it, vi } from "vitest";
import { createSessions, sessionUnit } from "./sessions.ts";

function setup(fail?: (args: readonly string[]) => boolean) {
  const calls: string[] = [];
  const errors: string[] = [];
  const sessions = createSessions(
    async (args) => {
      calls.push(args.join(" "));
      await new Promise((r) => setTimeout(r, 2));
      if (fail?.(args)) throw new Error("systemctl failed");
    },
    { delayMs: 5, onError: (m) => errors.push(m) },
  );
  return { sessions, calls, errors };
}

describe("the two app sessions", () => {
  it("stops the other session before it starts the wanted one", async () => {
    const { sessions, calls } = setup();
    await sessions.show("kid");
    expect(calls).toEqual([
      "stop forge-shell@adult.service",
      "start --no-block forge-shell@kid.service",
    ]);
    calls.length = 0;
    await sessions.show("adult");
    expect(calls).toEqual([
      "stop forge-shell@kid.service",
      "start --no-block forge-shell@adult.service",
    ]);
  });

  it("does switches one after another, never interleaved", async () => {
    const { sessions, calls } = setup();
    void sessions.show("kid");
    await sessions.show("adult");
    expect(calls).toEqual([
      "stop forge-shell@adult.service",
      "start --no-block forge-shell@kid.service",
      "stop forge-shell@kid.service",
      "start --no-block forge-shell@adult.service",
    ]);
  });

  it("treats anything that is not clearly adult as kid", async () => {
    const { sessions, calls } = setup();
    await sessions.show("root; reboot" as never);
    expect(calls).toEqual([
      "stop forge-shell@adult.service",
      "start --no-block forge-shell@kid.service",
    ]);
    expect(sessionUnit("kid")).toBe("forge-shell@kid.service");
  });

  it("does not start the wanted session when the other could not be stopped", async () => {
    const { sessions, calls, errors } = setup((args) => args[0] === "stop");
    await sessions.show("adult");
    expect(calls).toEqual(["stop forge-shell@kid.service"]);
    expect(errors).toEqual(["systemctl failed"]);
    // And it is still usable afterwards.
    await sessions.show("kid");
    expect(calls.length).toBe(2);
  });

  it("can switch a moment later, so the old session gets to say so first", async () => {
    vi.useFakeTimers();
    try {
      const { sessions, calls } = setup();
      sessions.showSoon("kid");
      expect(calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(20);
      expect(calls[0]).toBe("stop forge-shell@adult.service");
    } finally {
      vi.useRealTimers();
    }
  });
});
