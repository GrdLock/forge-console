import { describe, expect, it } from "vitest";
import { chunkScenery, instanceMatrix, snapScenery } from "./scatter.ts";

describe("instanceMatrix", () => {
  it("is a yaw turn scaled by k with the position in the last row", () => {
    const m = new Float32Array(16);
    instanceMatrix(m, 0, 3, 4, 5, 90, 2);
    expect(m[0]).toBeCloseTo(0);
    expect(m[2]).toBeCloseTo(-2);
    expect(m[5]).toBeCloseTo(2);
    expect(m[8]).toBeCloseTo(2);
    expect(Array.from(m.slice(12))).toEqual([3, 4, 5, 1]);
  });
});

describe("chunkScenery", () => {
  it("cuts a batch into square chunks and keeps every instance exactly once", () => {
    const t: number[] = [];
    for (let i = 0; i < 1000; i++)
      t.push((i % 37) * 20 - 300, i % 5, Math.floor(i / 37) * 20 - 200, i, 1);
    const chunks = chunkScenery(t, 160);
    expect(chunks.reduce((a, c) => a + c.count, 0)).toBe(1000);
    expect(chunks.length).toBeGreaterThan(4);
    for (const c of chunks) {
      expect(c.matrices.length).toBe(c.count * 16);
      // every instance of a chunk is inside its cell
      expect(c.bounds[3] - c.bounds[0]).toBeLessThan(160);
      expect(c.bounds[5] - c.bounds[2]).toBeLessThan(160);
    }
  });

  it("handles an empty batch and a ragged tail", () => {
    expect(chunkScenery([])).toEqual([]);
    expect(chunkScenery([1, 2, 3, 4, 5, 9, 9])).toHaveLength(1);
  });
});

describe("snapScenery", () => {
  const ground = (x: number) => x * 0.1;
  it("stands instances on the ground except those on the road", () => {
    const t = [10, 0, 0, 0, 1, 50, 0, 0, 0, 1];
    const out = snapScenery(t, ground, (x) => x === 10);
    expect(out[1]).toBe(0);
    expect(out[6]).toBeCloseTo(5);
    // a copy: the input is untouched
    expect(t[6]).toBe(0);
  });
});
