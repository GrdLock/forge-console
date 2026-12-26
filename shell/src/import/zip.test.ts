import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ZipFile, makeZip, nes } from "./testing.ts";
import { ZIP_LIMITS, ZipError, extractEntry, readZip } from "./zip.ts";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "forge-zip-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const file = async (bytes: Buffer) => {
  const path = join(dir, "a.zip");
  await writeFile(path, bytes);
  return path;
};
const read = async (files: ZipFile[]) => readZip(await file(makeZip(files)));

describe("zips", () => {
  it("unpacks a stored and a deflated entry", async () => {
    const path = await file(
      makeZip([
        { name: "a/one.nes", body: nes() },
        { name: "two.nes", body: nes(2), store: true },
      ]),
    );
    const entries = await readZip(path);
    expect(entries.map((e) => [e.name, e.size])).toEqual([
      ["one.nes", nes().length],
      ["two.nes", nes().length],
    ]);
    for (const [i, e] of entries.entries()) {
      await extractEntry(path, e, join(dir, `out${i}`));
      expect(await readFile(join(dir, `out${i}`))).toEqual(nes(i + 1));
    }
  });

  it.each([
    ["a path that climbs out", { name: "../evil.nes" }],
    ["a climb in the middle", { name: "a/../../evil.nes" }],
    ["an absolute path", { name: "/etc/passwd" }],
    ["a drive path", { name: "C:/evil.nes" }],
    ["a backslash", { name: "..\\evil.nes" }],
    ["a control character", { name: "a\u0000.nes" }],
    ["a link", { name: "a.nes", unixMode: 0o120777, body: Buffer.from("/etc/passwd") }],
    ["a password", { name: "a.nes", flags: 1 }],
    ["a bomb", { name: "a.nes", body: Buffer.alloc(3 * 1024 * 1024) }],
    ["sizes that lie", { name: "a.nes", body: nes(), store: true, size: 5 }],
  ] satisfies [string, ZipFile][])("refuses the whole zip for %s", async (_what, bad) => {
    await expect(read([{ name: "good.nes", body: nes() }, bad])).rejects.toThrow(ZipError);
  });

  it("refuses too many entries, and something that isn't a zip", async () => {
    const many = Array.from({ length: ZIP_LIMITS.entries + 1 }, (_, i) => ({ name: `${i}.nes` }));
    await expect(read(many)).rejects.toThrow(ZipError);
    await expect(readZip(await file(nes()))).rejects.toThrow(ZipError);
    await expect(readZip(await file(makeZip([{ name: "a" }]).subarray(0, 40)))).rejects.toThrow(
      ZipError,
    );
  });

  it("stops unpacking an entry that holds more than it declared, or has a wrong CRC", async () => {
    for (const lie of [{ size: 100 }, { crc: 1 }]) {
      const path = await file(makeZip([{ name: "a.nes", body: nes(), ...lie }]));
      const [entry] = await readZip(path);
      await expect(
        extractEntry(path, entry!, join(dir, `x${Object.keys(lie)[0]}`)),
      ).rejects.toThrow(ZipError);
    }
  });
});
