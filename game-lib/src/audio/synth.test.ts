import { describe, expect, it } from "vitest";
import { sfxFileSchema, songSeconds, songsFileSchema, type Song } from "./data.ts";
import { SYNTH_RATE, renderSfx, renderSong } from "./synth.ts";

const bar = (f: (i: number) => number): number[] => Array.from({ length: 16 }, (_, i) => f(i));
const song: Song = {
  tempo: 120,
  patterns: {
    a: {
      lead: bar((i) => (i % 4 === 0 ? 60 + i : i % 4 === 1 ? -1 : 0)),
      kick: bar((i) => (i % 4 === 0 ? 1 : 0)),
      hat: bar((i) => i % 2),
    },
    b: { bass: bar((i) => (i % 8 === 0 ? 36 : 0)), snare: bar((i) => (i % 8 === 4 ? 1 : 0)) },
  },
  order: ["a", "a", "b", "a"],
};

describe("sound as data", () => {
  it("takes good files and refuses bad ones", () => {
    expect(
      sfxFileSchema.safeParse({ zip: { wave: "square", from: 300, to: 900, seconds: 0.2 } })
        .success,
    ).toBe(true);
    for (const bad of [
      { zip: { wave: "organ", from: 300, seconds: 0.2 } },
      { zip: { wave: "square", from: 300, seconds: 9 } },
      { "Not An Id": { wave: "square", from: 300, seconds: 0.2 } },
      { zip: { wave: "square", from: 300, seconds: 0.2, words: "hello" } },
      Object.fromEntries(
        Array.from({ length: 65 }, (_, i) => [`s${i}`, { wave: "sine", from: 300, seconds: 0.1 }]),
      ),
    ])
      expect(sfxFileSchema.safeParse(bad).success).toBe(false);
    expect(songsFileSchema.safeParse({ theme: song }).success).toBe(true);
    for (const bad of [
      { ...song, order: ["a", "zz"] },
      { ...song, tempo: 900 },
      { ...song, patterns: { a: { lead: [1, 2, 3] } }, order: ["a"] },
      { ...song, patterns: { a: { trumpet: bar(() => 60) } }, order: ["a"] },
      { ...song, tempo: 40, order: new Array(96).fill("a") },
    ])
      expect(songsFileSchema.safeParse({ theme: bad }).success).toBe(false);
  });

  it("makes a sound that is heard, fades out and is the same every time", () => {
    const s = { wave: "noise", from: 900, to: 100, seconds: 0.3, muffle: 0.4 } as const;
    const a = renderSfx(s);
    expect(a.length).toBe(Math.round(0.3 * SYNTH_RATE));
    expect(Math.max(...a)).toBeGreaterThan(0.1);
    expect(a.every((v) => Math.abs(v) <= 1)).toBe(true);
    expect(Math.abs(a.at(-1)!)).toBeLessThan(0.01);
    expect(renderSfx(s)).toEqual(a);
  });

  it("makes a song exactly as long as its beats, never too loud", () => {
    const out = renderSong(song);
    expect(songSeconds(song)).toBe(8);
    expect(out.length).toBe(8 * SYNTH_RATE);
    let top = 0;
    for (const v of out) top = Math.max(top, Math.abs(v));
    expect(top).toBeGreaterThan(0.2);
    expect(top).toBeLessThanOrEqual(0.8);
  });

  it("makes everything a full game could carry within its time", () => {
    const long: Song = {
      ...song,
      tempo: 130,
      order: Array.from({ length: 90 }, (_, i) => (i % 2 ? "a" : "b")),
    };
    const t0 = performance.now();
    for (let i = 0; i < 64; i++)
      renderSfx({ wave: "square", from: 300, to: 90, seconds: 0.4, noise: 0.2 });
    renderSong(long);
    // the plan's budget is a second at a quarter of this PC's speed; a loaded test run is slow too
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
