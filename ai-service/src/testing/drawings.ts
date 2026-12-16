/** Drawings as a child might make them, for tests. */
import { DRAWING_SIDE as N, type Drawing, packDrawing } from "@forge/game-lib";

const COLOURS = ["#222222", "#e23b3b", "#37a84a", "#f2c230"];

function pen() {
  const px = new Uint8Array(N * N);
  const dot = (x: number, y: number, r: number, c: number) => {
    for (let j = Math.floor(y - r); j <= y + r; j++)
      for (let i = Math.floor(x - r); i <= x + r; i++)
        if ((i - x) ** 2 + (j - y) ** 2 <= r * r) px[j * N + i] = c;
  };
  const line = (pts: readonly number[], r = 5, c = 1) => {
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const [a, b, x, y] = pts.slice(k, k + 4) as [number, number, number, number];
      const n = Math.ceil(Math.hypot(x - a, y - b));
      for (let t = 0; t <= n; t++) dot(a + ((x - a) * t) / n, b + ((y - b) * t) / n, r, c);
    }
  };
  const ring = (x: number, y: number, rx: number, ry: number, to = 6.4) => {
    const pts: number[] = [];
    for (let t = 0; t <= to; t += 0.12) pts.push(x + Math.cos(t) * rx, y + Math.sin(t) * ry);
    line(pts);
  };
  return { dot, line, ring, done: (): Drawing => packDrawing(px, COLOURS) };
}

/** A round creature with a head, arms, legs and a slip of the pen in the corner. */
export function dragonDrawing(): Drawing {
  const p = pen();
  p.ring(250, 290, 80, 95);
  p.ring(250, 130, 62, 55);
  p.line([225, 375, 215, 460, 190, 462]);
  p.line([285, 378, 292, 462, 320, 465]);
  p.line([176, 260, 110, 220, 95, 235]);
  p.line([325, 260, 395, 215, 410, 232]);
  p.dot(235, 120, 9, 2);
  p.dot(275, 120, 9, 2);
  p.dot(480, 30, 2, 1);
  return p.done();
}
export const DRAGON_JOINTS = {
  limbs: {
    head: [26, 0, 76, 31],
    legL: [26, 78, 48, 100],
    legR: [56, 78, 76, 100],
    armL: [0, 36, 24, 52],
    armR: [74, 36, 100, 52],
  },
  facing: "front",
} as const;

/** A shape with no limbs at all. */
export function ghostDrawing(): Drawing {
  const p = pen();
  p.line([150, 430, 150, 220, 256, 105, 362, 220, 362, 430, 256, 390, 150, 430], 6);
  return p.done();
}
