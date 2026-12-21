import { describe, expect, it } from "vitest";
import { padRows } from "./tools.ts";

describe("padding a small model's ragged level rows (session 19, local profile)", () => {
  it("pads short rows with open air to the widest, and says how many", () => {
    const out = padRows({ theme: "t", rows: ["####", "#P", "#  #", "##"] });
    expect(out.padded).toBe(2);
    expect(out.value).toEqual({ theme: "t", rows: ["####", "#P  ", "#  #", "##  "] });
  });

  it("leaves a level whose rows already agree, and anything that isn't a level, alone", () => {
    const even = { rows: ["##", "P#"] };
    expect(padRows(even)).toEqual({ value: even, padded: 0 });
    expect(padRows({ layout: {} })).toEqual({ value: { layout: {} }, padded: 0 });
    expect(padRows([1, 2])).toEqual({ value: [1, 2], padded: 0 });
    expect(padRows({ rows: ["#", 3] })).toEqual({ value: { rows: ["#", 3] }, padded: 0 });
  });
});
