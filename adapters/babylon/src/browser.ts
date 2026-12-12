/// <reference types="vite/client" />
/**
 * Browser-only pieces for hosting a game page (the simulator's game renderer, the dev page): the
 * engine and scene, and the URL of the Havok physics file as the bundler serves it. Kept apart
 * from the main entry so Node tests of the adapter never load a bundler-only import.
 */
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { Scene } from "@babylonjs/core/scene.js";
import havokWasm from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";

export const havokWasmUrl: string = havokWasm;

/** A fixed-size engine on a canvas, so a game always renders at the device's resolution. */
export function createEngine(canvas: HTMLCanvasElement, width: number, height: number): Engine {
  const engine = new Engine(canvas, true, { adaptToDeviceRatio: false });
  engine.setSize(width, height);
  return engine;
}

export function createScene(engine: Engine): Scene {
  return new Scene(engine);
}

/** Runs a 3D game package on a page (the device's game page imports this for `dimension: "3d"`). */
export { type PackagePage3d, type PackagePage3dOptions, runPackagePage3d } from "./scene3d/page.ts";
