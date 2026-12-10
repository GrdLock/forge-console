import { describe, expect, it } from "vitest";
import { MODULE_NAME } from "./index.ts";

describe("@forge/adapter-babylon", () => {
  it("loads", () => {
    expect(MODULE_NAME).toBe("@forge/adapter-babylon");
  });
});
