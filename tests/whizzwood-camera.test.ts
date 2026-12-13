/**
 * The chase camera in Whizzwood Rally is never inside a model, the land, the water or another
 * kart: the game's own pilot drives each track and the camera is sampled along the lap. The raw
 * camera (the simulation's) is only reported; what the renderer shows (the camera after the
 * guard in `game-lib/src/racing/camera-clear.ts`) must be clear everywhere.
 */
import { resolve } from "node:path";
import {
  type Ball,
  type Bundle,
  type CameraPose,
  type LevelScene3D,
  type ModelsFile,
  cameraProblems,
  createRacingRuntime,
  defineRacing,
  environmentsFileSchema,
  obstaclesFor,
} from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { beforeAll, describe, expect, it } from "vitest";
import { RoadIndex } from "../adapters/babylon/src/scene3d/road-index.ts";
import { buildTerrain } from "../adapters/babylon/src/scene3d/terrain.ts";
import { readGameFolder } from "../scripts/game-folder.ts";

let bundle: Bundle;
beforeAll(async () => {
  const r = await buildBundle(readGameFolder(resolve("games/whizzwood")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  bundle = r.bundle;
});

const TRACKS = [
  "meadow",
  "farm",
  "hills",
  "beach",
  "caves",
  "cliffs",
  "snow",
  "town",
  "summit",
] as const;

describe("the chase camera is clear of things", () => {
  for (const track of TRACKS) {
    it(`${track}: along the pilot's lap the camera is never inside anything`, () => {
      const inst = createRacingRuntime({
        definition: defineRacing({ intro: "intro", ending: "ending" }),
        data: bundle.data,
        schemas: Object.fromEntries(
          Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
        ),
        textKeys: new Set(Object.keys(bundle.text)),
        save: null,
        seed: 1,
        assist: { invulnerable: false },
        maxSaveBytes: 4096,
      });
      const game = inst.test;
      let level: LevelScene3D | null = null;
      const poses: { pose: CameraPose; balls: Ball[] }[] = [];
      game.start(track, { seed: 1 });
      for (let n = 0; n < 60 * 150; n++) {
        const out = inst.step(game.pilot());
        for (const s of out.scenes) {
          if (s.type === "level3d") level = s;
          if (s.type !== "frame3d" || !level || n % 6) continue;
          const c = s.camera;
          // the kart nearest what the camera looks at is the player's; the rest are in the way
          const karts = s.objects.filter((o) => o.parts?.length);
          karts.sort(
            (a, b) => Math.hypot(a.x - c.tx, a.z - c.tz) - Math.hypot(b.x - c.tx, b.z - c.tz),
          );
          poses.push({
            pose: { x: c.x, y: c.y, z: c.z, tx: c.tx, ty: c.ty, tz: c.tz },
            balls: karts.slice(1).map((o) => ({ x: o.x, y: o.y + 0.6, z: o.z, r: 2.1 })),
          });
        }
        if (game.status().outcome === "won") break;
      }
      const scene = level as LevelScene3D | null;
      expect(scene).not.toBeNull();
      expect(poses.length).toBeGreaterThan(50);
      const envs = environmentsFileSchema.parse(bundle.data["data/environments.json"]);
      const env = envs[scene!.environment]!;
      const terrain = buildTerrain(scene!.roads, env);
      const index = new RoadIndex(scene!.roads);
      const world = {
        obstacles: obstaclesFor(scene!.scenery, bundle.data["data/models.json"] as ModelsFile),
        groundAt: (x: number, z: number) => terrain.heightAt(x, z),
        waterY: terrain.waterY,
        roadGap: (x: number, y: number, z: number) => {
          const hit = index.nearest(x, y, z, 14);
          return hit && Math.abs(hit.lat) < hit.half + 0.6 && hit.height > -0.8 ? hit.height : null;
        },
      };
      const raw = cameraProblems(world, poses, false);
      const guarded = cameraProblems(world, poses, true);
      console.log(
        `${track}: ${poses.length} samples, raw problems ${raw.length}, guarded ${guarded.length}`,
      );
      expect(guarded, JSON.stringify([...new Set(guarded)])).toEqual([]);
    }, 300000);
  }
});

describe("the menu cameras are clear of the stage's ground", () => {
  it("title, home, cups and garage cameras sit above a flat stage and see it", () => {
    const envs = environmentsFileSchema.parse(bundle.data["data/environments.json"]);
    for (const [id, env] of Object.entries(envs)) {
      const terrain = buildTerrain([], env);
      // the racer stands at the origin, and the ground there is the origin's height
      expect(Math.abs(terrain.heightAt(0, 0)), id).toBeLessThan(0.5);
      const poses: { pose: CameraPose; balls: Ball[] }[] = [];
      for (let t = 0; t < 120; t += 0.5) {
        for (const [centre, radius, height, speed] of [
          [0, 7, 2.2, 0.12],
          [2.2, 7, 2.2, 0.12],
        ] as const) {
          const a = t * speed;
          poses.push({
            pose: {
              x: centre + Math.sin(a) * radius,
              y: height,
              z: Math.cos(a) * radius,
              tx: centre,
              ty: 0.9,
              tz: 0,
            },
            balls: [],
          });
        }
      }
      poses.push({ pose: { x: 2.9, y: 1.8, z: 4.3, tx: 0, ty: 0.9, tz: 0 }, balls: [] });
      const world = {
        obstacles: [],
        groundAt: (x: number, z: number) => terrain.heightAt(x, z),
        waterY: terrain.waterY,
      };
      expect(cameraProblems(world, poses, false), id).toEqual([]);
    }
  });
});
