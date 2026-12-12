/** Scenes for the renderer's tests: roads made by hand and the game library's racing fixture. */
import { createRacingRuntime } from "../../../../../game-lib/src/racing/runtime.ts";
import { fixtureContext } from "../../../../../game-lib/src/racing/fixture.ts";
import type { Environment, LevelScene3D, RenderFrame3D, RoadScene } from "../lib.ts";

export interface RoadSpec {
  readonly n?: number;
  readonly closed?: boolean;
  readonly radius?: number;
  readonly width?: number;
  /** Peak height of a gentle wave along the road. */
  readonly rise?: number;
  readonly surf?: number;
  readonly edge?: number;
  readonly flags?: (i: number) => number;
  /** A ring (default) or a straight line along +z. */
  readonly shape?: "ring" | "line";
}

/** A road sampled every 2 m, as the library sends them. */
export function makeRoad(spec: RoadSpec = {}): RoadScene {
  const n = spec.n ?? 120;
  const r = spec.radius ?? 40;
  const closed = spec.closed ?? spec.shape !== "line";
  const pos: number[] = [];
  const up: number[] = [];
  const side: number[] = [];
  const width: number[] = [];
  const surf: number[] = [];
  const edgeL: number[] = [];
  const edgeR: number[] = [];
  const flags: number[] = [];
  for (let i = 0; i < n; i++) {
    let x: number;
    let z: number;
    let fx: number;
    let fz: number;
    if (spec.shape === "line") {
      x = 0;
      z = i * 2;
      fx = 0;
      fz = 1;
    } else {
      const a = (i / n) * Math.PI * 2;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      fx = -Math.sin(a);
      fz = Math.cos(a);
    }
    const y = (spec.rise ?? 0) * Math.sin((i / n) * Math.PI * 2);
    pos.push(x, y, z);
    up.push(0, 1, 0);
    // side = up x forward: the road's right-hand side
    side.push(fz, 0, -fx);
    width.push(spec.width ?? 14);
    surf.push(spec.surf ?? 0);
    edgeL.push(spec.edge ?? 1);
    edgeR.push(spec.edge ?? 1);
    flags.push(spec.flags?.(i) ?? 0);
  }
  return { id: "main", closed, n, pos, up, side, width, surf, edgeL, edgeR, flags };
}

export const TEST_ENV: Environment = {
  sky: ["#5db7ff", "#e8f6ff"],
  sun: { dir: [0.45, -0.8, 0.4], color: "#fff4d6", intensity: 1.1 },
  ambient: "#9fb4d4",
  fog: { color: "#d4ecff", near: 140, far: 620 },
  ground: { color: "#6cc45c", color2: "#58b04e", hills: { height: 12, scale: 200, seed: 3 } },
  weather: "none",
  clouds: 6,
  scatter: {},
};

/** The racing fixture's level for track `a`, `b` or `c`, and the first frames after it. */
export function fixtureScenes(
  track: "a" | "b" | "c",
  steps = 30,
): { level: LevelScene3D; frames: RenderFrame3D[] } {
  const runtime = createRacingRuntime(fixtureContext());
  runtime.test.start(track, { seed: 1 });
  let level: LevelScene3D | null = null;
  const frames: RenderFrame3D[] = [];
  for (let i = 0; i < steps; i++) {
    const out = runtime.step(runtime.test.pilot());
    for (const scene of out.scenes) {
      if (scene.type === "level3d") level = scene;
      else if (scene.type === "frame3d") {
        const texts = scene.texts.map((t) => ({
          ...t,
          text: [t.key, ...(t.args ?? [])].join(" "),
        }));
        frames.push({ ...scene, texts } as unknown as RenderFrame3D);
      }
    }
  }
  if (!level) throw new Error("the fixture sent no level");
  return { level, frames };
}
