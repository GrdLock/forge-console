import { describe, expect, it } from "vitest";
import { designSchema } from "./design.ts";
import { designTools } from "./design-tools.ts";
import { mendDesign } from "./mend-design.ts";
import { testDesign } from "../testing/design.ts";

const good = () => structuredClone(testDesign()) as unknown as Record<string, unknown>;

describe("a small model's design slips", () => {
  it("are mended to the shape, and a good design is left as it is", () => {
    expect(mendDesign(good())).toEqual({ value: good(), mended: [] });
    const slip = good();
    const style = slip.style as Record<string, unknown>;
    style.look3d = { mood: "bright" };
    style.look2d = { ...(style.look2d as object), pixel: { size: 3 } };
    style.levels = slip.levels;
    delete slip.levels;
    const { value, mended } = mendDesign(slip);
    expect(mended).toHaveLength(3);
    expect(designSchema.safeParse(value).success).toBe(true);
    expect((value.style as { look2d: { pixel: number } }).look2d.pixel).toBe(3);
  });

  it("are mended only for a small model", () => {
    const slip = good();
    (slip.style as Record<string, unknown>).look3d = { mood: "bright" };
    const propose = (smallModel: boolean) => {
      const tool = designTools(
        {},
        {
          mode: "adult",
          families: ["platformer"],
          signatures: () => [],
          levelRange: [3, 4],
          ...(smallModel ? { smallModel } : {}),
        },
      ).find((t) => t.name === "propose_design")!;
      return tool.run({ design: slip }) as { content: string };
    };
    expect(propose(false).content).toMatch(/doesn't fit its shape/);
    expect(propose(true).content).not.toMatch(/doesn't fit its shape/);
  });
});
