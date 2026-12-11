import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { markReady } from "./health.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "forge-ready-"));
  dirs.push(d);
  return d;
};

describe("ready file", () => {
  it("is written, with its folder, when the OS asked for one", () => {
    const file = join(tempDir(), "run", "forge", "ready");
    expect(markReady(file, Date.UTC(2026, 11, 11))).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("2026-12-11T00:00:00.000Z\n");
  });

  it("does nothing on a PC, where no file is asked for", () => {
    expect(markReady(undefined)).toBe(false);
    expect(markReady("")).toBe(false);
  });

  it("reports a file it can't write instead of throwing", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "blocker"), "");
    expect(markReady(join(dir, "blocker", "ready"))).toBe(false);
  });
});
