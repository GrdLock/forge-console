import { describe, expect, it } from "vitest";
import { type PaintContext, paintLook, posePart } from "./paint.ts";
import { type Look, STATES, shapeSchema } from "./schema.ts";

function recorder(): { ctx: PaintContext; calls: string[] } {
  const calls: string[] = [];
  const handler: ProxyHandler<object> = {
    get:
      (_t, name: string) =>
      (...args: unknown[]) => {
        calls.push(name);
        void args;
      },
    set: () => true,
  };
  return { ctx: new Proxy({}, handler) as unknown as PaintContext, calls };
}

const everyShape: Look = {
  size: [1, 1],
  float: 0.1,
  parts: [
    {
      pivot: [0, -0.5],
      anim: { run: { rot: [0.2, 5], x: [0.1, 2], sx: [0.1, 3], hold: 0.1 } },
      shapes: [
        { t: "ellipse", x: 0, y: 0, rx: 1, ry: 1, fill: "#ff0000" },
        { t: "circle", x: 0, y: 0, r: 1, fill: "$tint", stroke: { color: "#000000", width: 0.1 } },
        { t: "rect", x: 0, y: 0, w: 1, h: 1, r: 0.2, fill: "#00ff00" },
        { t: "rect", x: 0, y: 0, w: 1, h: 1 },
        { t: "poly", pts: [0, 0, 1, 0, 1, 1], fill: "#0000ff" },
        { t: "line", pts: [0, 0, 1, 1], color: "#000000", width: 0.1 },
        { t: "eye", x: 0, y: 0, r: 0.2 },
        { t: "image", img: "ship", x: -0.5, y: -1, w: 1, h: 1, tint: true },
      ],
    },
  ],
};

describe("the look painter", () => {
  it("handles every shape kind in the looks schema in every state", () => {
    const kinds = new Set(everyShape.parts.flatMap((p) => p.shapes.map((s) => s.t)));
    const schemaKinds = shapeSchema.options.map((o) => o.shape.t.value);
    expect([...kinds].sort()).toEqual([...schemaKinds].sort());
    for (const state of STATES) {
      const { ctx, calls } = recorder();
      paintLook(ctx, everyShape, {
        unit: 40,
        state,
        t: 1.3,
        tint: "#123456",
        flip: true,
        alpha: 0.5,
        image: () => calls.push("image"),
      });
      expect(calls.length).toBeGreaterThan(10);
      expect(calls).toContain("image");
      expect(calls.filter((c) => c === "save").length).toBe(
        calls.filter((c) => c === "restore").length,
      );
    }
  });

  it("poses a part the way the 2D adapter does", () => {
    const part = everyShape.parts[0]!;
    expect(posePart(part, "idle", 1)).toEqual({ rot: 0, ox: 0, oy: 0, sx: 1, sy: 1 });
    const p = posePart(part, "run", 0.1);
    expect(p.rot).toBeCloseTo(0.2 * Math.sin(0.5) + 0.1);
  });
});
