/** The guard trusts exactly the art check the AI service runs; the two can't import each other. */
import { ART_CHECK } from "@forge/ai-service";
import { expect, it } from "vitest";
import { ART_CHECK_VERSION } from "./art.ts";

it("the art check and the guard are the same version", () => {
  expect(ART_CHECK).toBe(ART_CHECK_VERSION);
});
