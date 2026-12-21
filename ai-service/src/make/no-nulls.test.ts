import { describe, expect, it } from "vitest";
import { z } from "zod";
import { hasNulls, withoutNulls } from "./no-nulls.ts";

describe("fields a small model wrote as null (session 19)", () => {
  it("are left out, at any depth, and arrays keep their places", () => {
    expect(withoutNulls({ a: 1, b: null, c: [{ d: null, e: 2 }, null], f: { g: null } })).toEqual({
      a: 1,
      c: [{ e: 2 }, null],
      f: {},
    });
    expect(hasNulls({ a: [1, { b: null }] })).toBe(true);
    expect(hasNulls({ a: "null-ish id" })).toBe(true); // only a hint to try; the schema decides
    expect(hasNulls({ a: 1 })).toBe(false);
  });

  it("turn an optional field that was null into one that is missing, so the schema takes it", () => {
    const s = z.object({ w: z.number(), d: z.number().optional() }).strict();
    expect(s.safeParse({ w: 1, d: null }).success).toBe(false);
    expect(s.safeParse(withoutNulls({ w: 1, d: null })).success).toBe(true);
    expect(s.safeParse(withoutNulls({ w: null })).success).toBe(false);
  });
});
