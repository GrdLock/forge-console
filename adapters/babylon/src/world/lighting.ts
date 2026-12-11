/**
 * The look of a scene: the recipe's sky preset (background, sky and sun light, fog) plus soft
 * shadows from the sun. `quality: "low"` turns shadows off, for slow GPUs.
 */
import type { ExpandedRecipe } from "@forge/game-kit";
import {
  AbstractMesh,
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  Scene,
  ShadowGenerator,
  type TransformNode,
  Vector3,
} from "../babylon.ts";

export type Quality = "high" | "low";

type Sky = ExpandedRecipe["world"]["sky"];

interface SkyLook {
  readonly clear: string;
  readonly ground: string;
  /** Sky light from above. */
  readonly light: number;
  readonly sun: number;
  readonly sunColour: string;
  /** How dark shadows are: 0 black … 1 invisible. */
  readonly shade: number;
}

const SKIES: Record<Sky, SkyLook> = {
  day: {
    clear: "#8fd3ff",
    ground: "#6b8f5a",
    light: 0.65,
    sun: 0.9,
    sunColour: "#fff4e0",
    shade: 0.55,
  },
  sunset: {
    clear: "#ffb27a",
    ground: "#7a4f6b",
    light: 0.55,
    sun: 0.95,
    sunColour: "#ffc48a",
    shade: 0.5,
  },
  night: {
    clear: "#0d1633",
    ground: "#1a2238",
    light: 0.35,
    sun: 0.35,
    sunColour: "#a8b8ff",
    shade: 0.7,
  },
  space: {
    clear: "#05040f",
    ground: "#202040",
    light: 0.4,
    sun: 0.8,
    sunColour: "#ffffff",
    shade: 0.45,
  },
  underwater: {
    clear: "#0e5a7a",
    ground: "#0a3040",
    light: 0.55,
    sun: 0.45,
    sunColour: "#bff3ff",
    shade: 0.65,
  },
};

const SHADOW_MAP = 1024;

export interface Lighting {
  /** Let a mesh or a model's meshes cast shadows. */
  castFrom(node: TransformNode): void;
  /** Let a mesh show shadows falling on it. */
  receiveOn(mesh: AbstractMesh): void;
  dispose(): void;
}

export const NO_LIGHTING_EXTRAS: Lighting = {
  castFrom: () => {},
  receiveOn: () => {},
  dispose: () => {},
};

/** Colour the scene and its sky and sun lights for a sky preset (a level with its own sky). */
export function setSkyLook(scene: Scene, sky: Sky): void {
  const s = SKIES[sky] ?? SKIES.day;
  const clear = Color3.FromHexString(s.clear);
  scene.clearColor = new Color4(clear.r, clear.g, clear.b, 1);
  scene.ambientColor = clear.scale(0.3);
  scene.fogColor = clear;
  const hemi = scene.getLightByName("sky");
  if (hemi instanceof HemisphericLight) {
    hemi.intensity = s.light;
    hemi.diffuse = Color3.White().scale(0.9).add(clear.scale(0.1));
    hemi.groundColor = Color3.FromHexString(s.ground);
  }
  const sun = scene.getLightByName("sun");
  if (sun instanceof DirectionalLight) {
    sun.intensity = s.sun;
    sun.diffuse = Color3.FromHexString(s.sunColour);
    sun.specular = Color3.FromHexString(s.sunColour).scale(0.4);
  }
}

export function applySky(scene: Scene, sky: Sky, quality: Quality = "high"): Lighting {
  const s = SKIES[sky] ?? SKIES.day;
  const hemi = new HemisphericLight("sky", new Vector3(0, 1, 0), scene);
  hemi.specular = Color3.Black();
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.3).normalize(), scene);
  sun.position = new Vector3(40, 100, -30);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 60;
  scene.fogEnd = 180;
  setSkyLook(scene, sky);

  if (quality === "low") return NO_LIGHTING_EXTRAS;

  sun.autoUpdateExtends = true;
  sun.autoCalcShadowZBounds = true;
  const shadows = new ShadowGenerator(SHADOW_MAP, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.002;
  shadows.normalBias = 0.02;
  shadows.darkness = 1 - s.shade;

  return {
    castFrom(node) {
      if (node instanceof AbstractMesh) shadows.addShadowCaster(node, true);
      else for (const m of node.getChildMeshes(false)) shadows.addShadowCaster(m, false);
    },
    receiveOn(mesh) {
      mesh.receiveShadows = true;
    },
    dispose() {
      shadows.dispose();
    },
  };
}
