import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileSecret, fileStore, fileStoreReader, localDate } from "./node.ts";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "forge-store-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("file store", () => {
  it("keeps each profile in its own file and reads it back", async () => {
    const dir = join(tempDir(), "data");
    const adult = fileStore(dir, "adult");
    const kid = fileStore(dir, "kid");
    await adult.set("settings", "a");
    await kid.set("games/x", "k");
    await kid.set("games/y", "k2");
    await kid.delete("games/y");

    expect(await fileStore(dir, "adult").get("settings")).toBe("a");
    expect(await fileStore(dir, "kid").keys("games/")).toEqual(["games/x"]);
    expect(await fileStore(dir, "kid").get("settings")).toBeUndefined();
    expect(JSON.parse(readFileSync(join(dir, "kid.json"), "utf8"))).toEqual({ "games/x": "k" });
  });

  it("starts empty from a damaged file, so the shell falls back to its strict defaults", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "adult.json"), '{"pin": "half a fi');
    expect(await fileStore(dir, "adult").keys()).toEqual([]);
  });

  it("leaves no temporary file behind after a write", async () => {
    const dir = tempDir();
    await fileStore(dir, "system").set("mode", "kid");
    expect(readdirSync(dir)).toEqual(["system.json"]);
  });

  it.skipIf(process.platform === "win32")(
    "keeps the folder and files private to their user",
    async () => {
      const dir = join(tempDir(), "data");
      await fileStore(dir, "adult").set("k", "v");
      fileSecret(dir);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
      expect(statSync(join(dir, "adult.json")).mode & 0o777).toBe(0o600);
      expect(statSync(join(dir, "secret.hex")).mode & 0o777).toBe(0o600);
    },
  );
});

describe("a store two users share", () => {
  it.skipIf(process.platform === "win32")(
    "is open to the folder's group and to nobody else, whatever the umask",
    async () => {
      const dir = join(tempDir(), "kid");
      const before = process.umask(0o077);
      try {
        await fileStore(dir, "kid", { shared: true }).set("games/x", "{}");
      } finally {
        process.umask(before);
      }
      expect(statSync(join(dir, "kid.json")).mode & 0o777).toBe(0o660);
    },
  );
});

describe("reading another process's store", () => {
  it("sees what was written since the last look, and has no way to write", async () => {
    const dir = tempDir();
    const reader = fileStoreReader(dir, "adult");
    expect(await reader.get("games/a")).toBeUndefined();
    const owner = fileStore(dir, "adult");
    await owner.set("games/a", "one");
    await owner.set("settings", "s");
    expect(await reader.get("games/a")).toBe("one");
    expect(await reader.keys("games/")).toEqual(["games/a"]);
    await owner.delete("games/a");
    expect(await reader.get("games/a")).toBeUndefined();
    expect(Object.keys(reader).sort()).toEqual(["get", "keys"]);
  });

  it("reads a damaged or odd file as empty", async () => {
    const dir = tempDir();
    const reader = fileStoreReader(dir, "adult");
    for (const text of ["{not json", "[1,2]", "null", '"text"']) {
      writeFileSync(join(dir, "adult.json"), text);
      expect(await reader.get("games/a")).toBeUndefined();
      expect(await reader.keys()).toEqual([]);
    }
    writeFileSync(join(dir, "adult.json"), '{"games/a":{"not":"a string"},"games/b":"ok"}');
    expect(await reader.keys()).toEqual(["games/b"]);
  });
});

describe("file secret", () => {
  it("makes 32 random bytes once and returns the same ones afterwards", () => {
    const dir = tempDir();
    const first = fileSecret(dir);
    expect(first).toHaveLength(32);
    expect(fileSecret(dir)).toEqual(first);
    expect(fileSecret(tempDir())).not.toEqual(first);
  });

  it("replaces a damaged secret instead of using it", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "secret.hex"), "abcd");
    expect(fileSecret(dir)).toHaveLength(32);
  });
});

describe("localDate", () => {
  it("is the local calendar day", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
