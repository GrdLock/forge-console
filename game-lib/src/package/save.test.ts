import { describe, expect, it } from "vitest";
import { cleanPackageSave } from "./save.ts";

describe("package save data", () => {
  it("keeps numbers, booleans, short ids and small nests", () => {
    const save = { v: 1, lv: { "1-1": 11 }, own: ["a", "b"], helper: true, col: "" };
    expect(cleanPackageSave(save)).toEqual(save);
  });
  it("refuses over the size limit", () => {
    const big = {
      own: Array.from({ length: 200 }, () => "abcdefghijklmnopqrstuvwxyzabcdefghijklmn"),
    };
    expect(cleanPackageSave(big)).toBeNull();
    expect(cleanPackageSave({ a: 1 }, 4)).toBeNull();
  });
  it("refuses wrong value types", () => {
    expect(cleanPackageSave({ a: "Hello there" })).toBeNull();
    expect(cleanPackageSave({ a: Number.NaN })).toBeNull();
    expect(cleanPackageSave({ a: Infinity })).toBeNull();
    expect(cleanPackageSave({ a: null })).toBeNull();
    expect(cleanPackageSave({ "Bad Key": 1 })).toBeNull();
    expect(cleanPackageSave({ a: { b: { c: { d: 1 } } } })).toBeNull();
    expect(cleanPackageSave([1])).toBeNull();
    expect(cleanPackageSave("x")).toBeNull();
    expect(cleanPackageSave(null)).toBeNull();
  });
  it("refuses a nest that is too deep", () => {
    expect(cleanPackageSave({ a: { b: { c: 1 } } })).toEqual({ a: { b: { c: 1 } } });
  });
});
