/**
 * Havok physics: loading the WebAssembly module and attaching it to a scene. The caller
 * loads Havok (in the browser from a URL, in tests from a file), so the shell decides where
 * the wasm comes from (later, an approved asset on `forge-game://`).
 */
import HavokPhysics from "@babylonjs/havok";
import { HavokPlugin, type Scene, Vector3 } from "../babylon.ts";

/** A loaded Havok module, ready to be given to any number of games. */
export type Havok = Awaited<ReturnType<typeof HavokPhysics>>;

export interface HavokSource {
  /** Where the wasm file is (browser). */
  readonly wasmUrl?: string;
  /** The wasm bytes themselves (tests, or a shell that reads them for the game). */
  readonly wasmBinary?: ArrayBuffer | Uint8Array;
}

export async function loadHavok(source: HavokSource = {}): Promise<Havok> {
  const { wasmUrl, wasmBinary } = source;
  return HavokPhysics({
    ...(wasmBinary ? { wasmBinary } : {}),
    ...(wasmUrl ? { locateFile: () => wasmUrl } : {}),
  } as Parameters<typeof HavokPhysics>[0]);
}

/**
 * Attach Havok to a scene with the game's gravity. The scene doesn't step physics on render:
 * the game loop steps it once per fixed tick (`stepPhysics`), so frames, tests and the bot
 * all advance the world the same way.
 */
export function attachPhysics(scene: Scene, havok: Havok, gravity: number): void {
  scene.enablePhysics(new Vector3(0, -gravity, 0), new HavokPlugin(false, havok));
  scene.physicsEnabled = false;
}

export function stepPhysics(scene: Scene, dt: number): void {
  scene.getPhysicsEngine()?._step(dt);
}
