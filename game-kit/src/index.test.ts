import { describe, expect, it } from "vitest";
import { MODULE_NAME } from "./index.ts";

describe("@forge/game-kit", () => {
  it("loads", () => {
    expect(MODULE_NAME).toBe("@forge/game-kit");
  });
});
