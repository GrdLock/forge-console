import { describe, expect, it } from "vitest";
import { MODULE_NAME } from "./index.ts";

describe("@forge/benchmark", () => {
  it("loads", () => {
    expect(MODULE_NAME).toBe("@forge/benchmark");
  });
});
