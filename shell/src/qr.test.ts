/** The QR code for the sign-in address (session 23). Checked against OpenCV's reader when written. */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { errorBytes, qrMatrix } from "../ui/qr.ts";

describe("the QR code", () => {
  it("computes the standard's own error bytes", () => {
    // ISO 18004's worked example, version 1-M
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(errorBytes(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it("draws the finder, timing and dark squares where they belong", () => {
    const m = qrMatrix("https://claude.ai/oauth/authorize?x=1");
    const size = m.length;
    expect((size - 17) % 4).toBe(0);
    for (const [x, y] of [
      [3, 3],
      [size - 4, 3],
      [3, size - 4],
    ] as const) {
      expect(m[y]![x]).toBe(true);
      expect(m[y]![x + 2]).toBe(false);
      expect(m[y]![x + 3]).toBe(true);
    }
    for (let i = 8; i < size - 8; i++) expect(m[6]![i]).toBe(i % 2 === 0);
    expect(m[size - 8]![8]).toBe(true);
  });

  it("stays as the reader accepted it", () => {
    const rows = qrMatrix(`https://claude.ai/oauth/authorize?${"a1B2c3".repeat(70)}`);
    const text = rows.map((r) => r.map((d) => (d ? "1" : "0")).join("")).join("\n");
    expect(rows.length).toBe(73);
    expect(createHash("sha256").update(text).digest("hex")).toMatchSnapshot();
  });

  it("refuses more than it can hold", () => {
    expect(() => qrMatrix("x".repeat(3000))).toThrow();
  });
});
