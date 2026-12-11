/** The recipe's sky presets: background colour, light and fog. */
import type { ExpandedRecipe } from "@forge/game-kit";
import { Color3, Color4, DirectionalLight, HemisphericLight, Scene, Vector3 } from "../babylon.ts";

type Sky = ExpandedRecipe["world"]["sky"];

const SKIES: Record<Sky, { clear: string; ground: string; light: number; sun: number }> = {
  day: { clear: "#8fd3ff", ground: "#6b8f5a", light: 0.8, sun: 0.6 },
  sunset: { clear: "#ffb27a", ground: "#7a4f6b", light: 0.7, sun: 0.7 },
  night: { clear: "#0d1633", ground: "#1a2238", light: 0.35, sun: 0.25 },
  space: { clear: "#05040f", ground: "#202040", light: 0.45, sun: 0.6 },
  underwater: { clear: "#0e5a7a", ground: "#0a3040", light: 0.55, sun: 0.3 },
};

export function applySky(scene: Scene, sky: Sky): void {
  const s = SKIES[sky] ?? SKIES.day;
  const clear = Color3.FromHexString(s.clear);
  scene.clearColor = new Color4(clear.r, clear.g, clear.b, 1);
  scene.ambientColor = clear.scale(0.3);
  const hemi = new HemisphericLight("sky", new Vector3(0, 1, 0), scene);
  hemi.intensity = s.light;
  hemi.groundColor = Color3.FromHexString(s.ground);
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.3), scene);
  sun.intensity = s.sun;
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = clear;
  scene.fogStart = 60;
  scene.fogEnd = 180;
}
