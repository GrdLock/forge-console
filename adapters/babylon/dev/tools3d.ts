/**
 * Dev tools for looking at a 3D scene from the console: a free camera override, screenshots
 * saved to .forge/shots/scene3d/ (through the dev server) and frame-time measurement. Used by the
 * game page and by the scene harness. Not part of the adapter.
 */
import type { SceneRenderer3d } from "../src/scene3d/index.ts";

export interface Tools3dOptions {
  readonly renderer: SceneRenderer3d;
  /** The WebGL canvas and the overlay canvas drawn over it (both 1280x720). */
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
}

export interface Quantiles {
  readonly n: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

export function quantiles(values: readonly number[]): Quantiles {
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    +(s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0).toFixed(2);
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: +(s[s.length - 1] ?? 0).toFixed(2) };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function createTools3d({ renderer, canvas, overlay }: Tools3dOptions) {
  let override: { pos: number[]; tgt: number[]; fov: number } | null = null;
  const camera = renderer.camera;
  renderer.scene.onBeforeRenderObservable.add(() => {
    if (!override) return;
    const M = camera.getViewMatrix().constructor as unknown as {
      LookAtLH(a: unknown, b: unknown, c: unknown): { invert(): { getRotationMatrix(): unknown } };
    };
    const V = camera.position.constructor as unknown as new (
      x: number,
      y: number,
      z: number,
    ) => never;
    const Q = camera.rotationQuaternion!.constructor as unknown as {
      FromRotationMatrix(m: unknown): { x: number; y: number; z: number; w: number };
    };
    const [px, py, pz] = override.pos as [number, number, number];
    const [tx, ty, tz] = override.tgt as [number, number, number];
    const look = M.LookAtLH(new V(px, py, pz), new V(tx, ty, tz), new V(0, 1, 0));
    const q = Q.FromRotationMatrix(look.invert().getRotationMatrix());
    camera.position.set(px, py, pz);
    const rq = camera.rotationQuaternion!;
    rq.x = q.x;
    rq.y = q.y;
    rq.z = q.z;
    rq.w = q.w;
    camera.fov = override.fov;
  });

  const tools = {
    /** Puts the camera at `pos` looking at `tgt` (fov in radians); `view(null)` gives it back. */
    view(pos: number[] | null, tgt: number[] = [0, 0, 0], fov = 0.9): void {
      override = pos ? { pos, tgt, fov } : null;
    },
    /** Saves the next image (3D and overlay together) as .forge/shots/scene3d/<name>.png. */
    shot(name: string): Promise<string> {
      return new Promise((done) => {
        renderer.scene.onAfterRenderObservable.addOnce(() => {
          const out = document.createElement("canvas");
          out.width = 1280;
          out.height = 720;
          const g = out.getContext("2d")!;
          g.drawImage(canvas, 0, 0);
          g.drawImage(overlay, 0, 0);
          out.toBlob((blob) => {
            void fetch(`/api/shot?name=${encodeURIComponent(name)}`, { method: "POST", body: blob })
              .then((r) => r.text())
              .then(done);
          }, "image/png");
        });
      });
    },
    /** Looks at the first scenery instance of `model` from a few metres away and saves a shot. */
    async spot(model: string, name: string, away = 9): Promise<string> {
      const world = renderer.world;
      const batch = world?.level.scenery.find((b) => b.model === model);
      if (!world || !batch) return "no such model in this level";
      const [x, z] = [batch.t[0]!, batch.t[2]!];
      const y = world.terrain.heightAt(x, z);
      override = {
        pos: [x + away * 0.6, y + away * 0.45, z - away],
        tgt: [x, y + 1.2, z],
        fov: 0.9,
      };
      await sleep(700);
      const file = await tools.shot(name);
      override = null;
      return file;
    },
    /** A high view of the whole track (fog off), saved as <name>-over.png. */
    async overview(name: string): Promise<string> {
      const world = renderer.world;
      if (!world) return "no level";
      let x0 = 1e9;
      let x1 = -1e9;
      let z0 = 1e9;
      let z1 = -1e9;
      let y1 = -1e9;
      for (const road of world.level.roads) {
        for (let i = 0; i < road.n; i++) {
          x0 = Math.min(x0, road.pos[i * 3]!);
          x1 = Math.max(x1, road.pos[i * 3]!);
          z0 = Math.min(z0, road.pos[i * 3 + 2]!);
          z1 = Math.max(z1, road.pos[i * 3 + 2]!);
          y1 = Math.max(y1, road.pos[i * 3 + 1]!);
        }
      }
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const ext = Math.max(x1 - x0, z1 - z0, 20);
      const fog = renderer.scene.fogMode;
      const far = camera.maxZ;
      renderer.scene.fogMode = 0;
      camera.maxZ = 6000;
      override = { pos: [cx, ext * 0.95 + y1, cz - ext * 0.35], tgt: [cx, 0, cz], fov: 0.9 };
      await sleep(400);
      const file = await tools.shot(name);
      override = null;
      renderer.scene.fogMode = fog;
      camera.maxZ = far;
      return file;
    },
    /** Samples the renderer's CPU time per frame for `seconds`. */
    async measureRender(seconds: number): Promise<Quantiles> {
      const values: number[] = [];
      const timer = setInterval(() => values.push(renderer.stats.renderMs), 16);
      await sleep(seconds * 1000);
      clearInterval(timer);
      return quantiles(values);
    },
  };
  return tools;
}
