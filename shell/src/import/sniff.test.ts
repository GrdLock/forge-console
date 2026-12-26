import { describe, expect, it } from "vitest";
import { sniff } from "./sniff.ts";
import { gameBoy, gba, genesis, makeZip, masterSystem, nes, snes } from "./testing.ts";

const of = (name: string, b: Buffer, size = b.length) =>
  sniff(name, size, async (at, n) => b.subarray(at, at + n));

const withBytes = (size: number, at: number, bytes: number[] | string): Buffer => {
  const b = Buffer.alloc(size, 7);
  Buffer.from(typeof bytes === "string" ? Buffer.from(bytes, "latin1") : bytes).copy(b, at);
  return b;
};

describe("what a file is, by what is in it", () => {
  it("knows each console by its own mark, whatever the file is called", async () => {
    const rom = (system: string, ext: string) => ({ kind: "rom", system, ext });
    expect(await of("x.gba", nes())).toEqual(rom("nes", "nes"));
    expect(await of("x.nes", gameBoy())).toEqual(rom("gb", "gb"));
    expect(await of("x.gb", gameBoy(0xc0))).toEqual(rom("gbc", "gbc"));
    expect(await of("x", gba())).toEqual(rom("gba", "gba"));
    expect(await of("x.txt", genesis())).toEqual(rom("genesis", "md"));
    expect(await of("x.bin", snes())).toEqual(rom("snes", "sfc"));
    expect(await of("x.gg", masterSystem(4))).toEqual(rom("mastersystem", "sms"));
    expect(await of("x.sms", masterSystem(7))).toEqual(rom("gamegear", "gg"));
    expect(await of("x", withBytes(4096, 0, [0x80, 0x37, 0x12, 0x40]))).toEqual(rom("n64", "z64"));
    expect(await of("x.iso", withBytes(0x9000, 0x8001, "CD001"))).toEqual(rom("psp", "iso"));
    expect(await of("x.nes", makeZip([{ name: "a" }]))).toEqual({ kind: "zip" });
    expect(await of("x.sfc", Buffer.from('  {"format":"forge-bundle/1"}'))).toEqual({
      kind: "bundle",
    });
  });

  it("asks for a console when the content settles nothing", async () => {
    expect(await of("x.pce", Buffer.alloc(8192, 9))).toEqual({
      kind: "ambiguous",
      systems: ["pce"],
      ext: "pce",
    });
    expect(await of("x.chd", withBytes(4096, 0, "MComprHD"))).toEqual({
      kind: "ambiguous",
      systems: ["psx", "dreamcast"],
      ext: "chd",
    });
  });

  it("does not take a name's word for it", async () => {
    for (const name of ["x.nes", "x.gb", "x.gba", "x.md", "x.z64"])
      expect(await of(name, Buffer.from("MZ this is a program".repeat(100)))).toEqual({
        kind: "unknown",
      });
    expect(await of("x.nes", Buffer.alloc(0))).toEqual({ kind: "unknown" });
  });
});
