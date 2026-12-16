/** What the player can read and see (session 15, M7): a bad and a good case of each. */
import { describe, expect, it } from "vitest";
import type { SceneText } from "../scene/protocol.ts";
import { textBox, textProblems } from "../scene/text-boxes.ts";
import type { Solid } from "./body3d.ts";
import { chase, firstPerson, topDown } from "./camera.ts";
import { ViewWatch, clearView } from "./clear-view.ts";
import { builder2d, builder3d } from "./draw.ts";

const words = { score: "Score {0}", goal: "Find every lantern in the old mill", hint: "Jump!" };
const at = (key: string, x: number, y: number, o: Partial<SceneText> = {}): SceneText => ({
  key,
  x,
  y,
  space: "screen",
  anchor: "l",
  size: 28,
  ...o,
});
const problems = (texts: SceneText[]) =>
  textProblems({ texts, camera: { x: 0, y: 0, zoom: 1, shake: 0 } }, words);

describe("words on the screen", () => {
  it("finds lines over each other, and leaves neighbours alone", () => {
    expect(problems([at("score", 24, 32, { args: [10] }), at("goal", 60, 40)])).toHaveLength(1);
    expect(problems([at("score", 24, 32, { args: [10] }), at("goal", 24, 68)])).toEqual([]);
    expect(problems([at("score", 24, 32), at("goal", 1256, 32, { anchor: "r" })])).toEqual([]);
  });

  it("finds words cut off at the edge, unless they wrap", () => {
    expect(problems([at("goal", 1000, 40)])[0]).toContain("off the screen");
    expect(problems([at("goal", 1000, 60, { wrap: 260 })])).toEqual([]);
  });

  it("finds a floating word over the HUD, not a shadow or a faded one", () => {
    const hud = at("score", 600, 40, { args: [5] });
    const float = at("hint", 16, 1, { space: "world", anchor: "c" });
    expect(problems([hud, float])[0]).toContain("floating");
    expect(problems([hud, { ...float, alpha: 0.2 }])).toEqual([]);
    expect(problems([hud, { ...hud, x: 602, y: 42 }])).toEqual([]);
  });

  it("counts a style's bigger capitals", () => {
    const plain = textBox(at("goal", 0, 40), words)!;
    const loud = textBox(at("goal", 0, 40), words, undefined, {
      text: { body: { caps: true, size: 1.5, font: "plain" } },
    })!;
    expect(loud.w).toBeGreaterThan(plain.w * 1.7);
  });

  it("keeps HUD places apart by itself", () => {
    const b = builder2d([]);
    for (const where of ["top-left", "top", "top-right", "bottom-left", "bottom"] as const)
      for (const key of ["score", "goal", "hint"]) b.d.slot(where, key);
    expect(textProblems(b.finish(0, 0), words)).toEqual([]);
  });
});

const wall: Solid = { x: 0, y: 2, z: -4, w: 10, h: 4, d: 1 };
const watch = (camera: ReturnType<typeof chase>, hero: readonly [number, number, number]) => {
  const w = new ViewWatch([wall], 10);
  for (let i = 0; i < 30; i++) {
    const b = builder3d([]);
    b.d.camera(camera);
    b.d.object("hero", ...hero, { id: "hero" });
    w.look(b.finish(i, 0));
  }
  return w.problems();
};

describe("a camera that sees its hero", () => {
  it("comes in front of the wall behind the hero", () => {
    const c = clearView(chase(0, 0, 0, 0), [wall]);
    expect(c.z).toBeGreaterThan(-3.5);
    expect(c.z).toBeLessThan(-1);
    expect(clearView(chase(0, 0, 20, 0), [wall])).toMatchObject({ z: 14 });
  });

  it("leaves a view from the eyes or from high above as it is", () => {
    const eyes = firstPerson(0, 0, -3, 0);
    expect(clearView(eyes, [wall])).toBe(eyes);
    const high = topDown(0, 0);
    expect(clearView(high, [wall])).toBe(high);
  });

  it("is reported when it is inside a block or the hero stays hidden", () => {
    const { on: _on, ...own } = chase(0, 0, 0, 0, 4, 1);
    void _on;
    const inside = watch(own, [0, 0, 0]);
    expect(inside.some((p) => p.blocks && p.detail.includes("inside a block"))).toBe(true);
    const behind = watch({ ...own, z: -8 }, [0, 0, 0]);
    expect(behind.some((p) => p.blocks && p.detail.includes("behind a block"))).toBe(true);
    expect(watch({ ...own, z: -2.5 }, [0, 0, 0])).toEqual([]);
  });
});
