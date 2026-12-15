/** The 2D scene builder: what lies over what. */
import { describe, expect, it } from "vitest";
import { coveredPart } from "./bot.ts";
import { builder2d } from "./draw.ts";

describe("panels stack in the order they are drawn", () => {
  it("a panel drawn before the first sprite lies under the sprites, at the same place", () => {
    const b = builder2d([]);
    b.d.panel(400, 40, 480, 640, "#101018", { border: "#ffcc00", radius: 8 });
    b.d.camera(5, 9, 0.5);
    b.d.sprite("block", 5, 9);
    b.d.panel(0, 0, 1280, 40, "#000000");
    const [well, hud] = b.finish(0, 0).panels!;
    // 40 px a tile at zoom 1, so 20 px a tile here, and (640, 360) is the camera's place
    expect(well).toMatchObject({ space: "world", x: -7, y: -7, w: 24, h: 32, radius: 0.4 });
    expect(well!.borderWidth).toBe(4);
    expect(hud).toMatchObject({ space: "screen", x: 0, y: 0, w: 1280, h: 40 });
  });

  it("with no sprites every panel stays on the screen", () => {
    const b = builder2d([]);
    b.d.panel(10, 10, 100, 100, "#101018");
    b.d.sprite("card", 3, 3, { screen: true });
    expect(b.finish(0, 0).panels![0]!.space).toBe("screen");
  });

  it("says how much of the game solid panels hide", () => {
    const draw = (late: boolean, alpha = 1) => {
      const b = builder2d([]);
      if (!late) b.d.panel(400, 0, 480, 720, "#101018", { alpha });
      for (let i = 0; i < 4; i++) b.d.sprite("block", 14 + i, 10);
      if (late) b.d.panel(400, 0, 480, 720, "#101018", { alpha });
      return coveredPart(b.finish(0, 0));
    };
    expect(draw(false)).toBe(0);
    expect(draw(true)).toBe(1);
    expect(draw(true, 0.4)).toBe(0);
    expect(coveredPart({ objects: [] })).toBeNull();
  });
});
