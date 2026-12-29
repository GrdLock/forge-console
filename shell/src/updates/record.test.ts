import { describe, expect, it } from "vitest";
import { type UpdateRecord, cleanNotes, isNewer, parseRecord, statusOf } from "./record.ts";

const record: UpdateRecord = {
  id: "a",
  phase: "installing",
  from: "0.9.0",
  to: "0.9.1",
  boot: "one",
};

describe("versions", () => {
  it("is newer only for a higher MAJOR.MINOR.PATCH", () => {
    expect(isNewer("0.9.1", "0.9.0")).toBe(true);
    expect(isNewer("0.10.0", "0.9.9")).toBe(true);
    expect(isNewer("1.0.0", "0.99.99")).toBe(true);
    for (const [a, b] of [
      ["0.9.0", "0.9.0"],
      ["0.8.9", "0.9.0"],
      ["0.9.1-test", "0.9.0"],
      ["1", "0.9.0"],
      ["9.9.9", "unknown"],
    ])
      expect(isNewer(a!, b!), `${a} over ${b}`).toBe(false);
  });
});

describe("what the last record means now", () => {
  it("calls an install a restart cut off what it is", () => {
    expect(statusOf(record, "0.9.0", "one").phase).toBe("installing");
    expect(statusOf(record, "0.9.0", "two")).toMatchObject({
      phase: "refused",
      reason: "interrupted",
    });
  });

  it("waits for Restart however often the console was switched off", () => {
    const installed = { ...record, phase: "installed" as const };
    expect(statusOf(installed, "0.9.0", "nine").phase).toBe("ready");
    expect(statusOf(installed, "0.9.1", "nine").phase).toBe("updated");
  });

  it("tells a restart that worked from one that came back", () => {
    const restarting = { ...record, phase: "restarting" as const };
    expect(statusOf(restarting, "0.9.0", "one").phase).toBe("restarting");
    expect(statusOf(restarting, "0.9.1", "two").phase).toBe("updated");
    expect(statusOf(restarting, "0.9.0", "two").phase).toBe("rolled-back");
  });

  it("takes nothing from a damaged record", () => {
    for (const raw of [null, 3, {}, { id: "a", phase: "done", from: "1", boot: "b" }])
      expect(parseRecord(raw)).toBeUndefined();
    expect(parseRecord({ ...record, reason: "made-up" })?.reason).toBeUndefined();
    expect(cleanNotes("Faster.\u0007\u001b[2J\nMore")).toBe("Faster. [2J More");
  });
});
