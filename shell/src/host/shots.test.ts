import { describe, expect, it } from "vitest";
import { cleanPlaces, createWindowSnapshotter } from "./shots.ts";

function host(opts: { failOpen?: boolean; timeoutMs?: number } = {}) {
  const log: string[] = [];
  let n = 0;
  return {
    log,
    host: {
      timeoutMs: opts.timeoutMs ?? 10_000,
      addPlay: (_b: unknown, gentle: boolean) => (log.push(`add:${gentle}`), `snap-${++n}`),
      forget: (id: string) => void log.push(`forget:${id}`),
      open(id: string) {
        if (opts.failOpen) throw new Error("no window");
        log.push(`open:${id}`);
        let k = 0;
        return {
          capture: async () => `png-${id}-${++k}`,
          close: () => void log.push(`close:${id}`),
        };
      },
    },
  };
}

describe("the window snapshotter", () => {
  it("takes each picture when the page says its pilot is there, then closes and forgets", async () => {
    const h = host();
    const s = createWindowSnapshotter(h.host);
    const out = s.snapshot(
      {},
      [
        { level: "01-a", at: 0.3 },
        { level: "02-b", at: 0.8 },
      ],
      false,
    );
    await Promise.resolve();
    expect(s.placesFor("snap-1")).toEqual([
      { level: "01-a", at: 0.3 },
      { level: "02-b", at: 0.8 },
    ]);
    expect(s.placesFor("someone-else")).toBeUndefined();
    expect(await s.capture("snap-1")).toBe(true);
    expect(await s.capture("snap-1")).toBe(true);
    expect(await out).toEqual(["png-snap-1-1", "png-snap-1-2"]);
    expect(h.log).toEqual(["add:false", "open:snap-1", "close:snap-1", "forget:snap-1"]);
    expect(await s.capture("snap-1")).toBe(false);
  });

  it("gives null when the page stops short, the window won't open, or it takes too long", async () => {
    const s = createWindowSnapshotter(host().host);
    const out = s.snapshot(
      {},
      [
        { level: "a", at: 0.5 },
        { level: "b", at: 0.5 },
      ],
      true,
    );
    await Promise.resolve();
    await s.capture("snap-1");
    s.end("snap-1");
    expect(await out).toBeNull();
    expect(
      await createWindowSnapshotter(host({ failOpen: true }).host).snapshot(
        {},
        [{ level: "a", at: 1 }],
        true,
      ),
    ).toBeNull();
    expect(
      await createWindowSnapshotter(host({ timeoutMs: 5 }).host).snapshot(
        {},
        [{ level: "a", at: 1 }],
        true,
      ),
    ).toBeNull();
  });

  it("cleans the places it is given", () => {
    expect(
      cleanPlaces([{ level: "01-a", at: 2 }, { level: "../x", at: 0.5 }, "junk", { level: "b" }]),
    ).toEqual([
      { level: "01-a", at: 1 },
      { level: "b", at: 0.5 },
    ]);
    expect(cleanPlaces(Array.from({ length: 20 }, () => ({ level: "a", at: 0 })))).toHaveLength(8);
  });
});
