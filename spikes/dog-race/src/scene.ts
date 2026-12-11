/**
 * The scene message: everything the simulation asks the renderer to draw for one frame. A
 * small first cut of the scene protocol in docs/plans/session-10.md (decision 1). Plain data,
 * so it crosses from the worker to the page with postMessage and can be checked on arrival.
 */
import type { TextArg, TextKey, TextTable } from "./text.ts";
import { isTextKey } from "./text.ts";

/** What a sprite looks like. In a real package: an asset listed in the manifest. */
export const LOOKS = ["dog", "car", "bone"] as const;
export type Look = (typeof LOOKS)[number];

export interface SceneSprite {
  readonly id: string;
  readonly look: Look;
  readonly x: number;
  readonly y: number;
  /** Radians, 0 faces +x. */
  readonly angle: number;
  /** 0xRRGGBB. */
  readonly tint: number;
  readonly player?: boolean;
  /** 0 to 1: how much speed burst is left, for a trail. */
  readonly boost?: number;
}

export const TEXT_SLOTS = ["top-left", "top-right", "centre", "results", "bottom"] as const;
export type TextSlot = (typeof TEXT_SLOTS)[number];

export interface SceneText {
  readonly slot: TextSlot;
  readonly key: TextKey;
  readonly args?: readonly TextArg[];
}

export interface Scene {
  readonly frame: number;
  readonly camera: { readonly x: number; readonly y: number; readonly zoom: number };
  readonly sprites: readonly SceneSprite[];
  readonly texts: readonly SceneText[];
}

/** The track's shape, sent once when a race starts. */
export interface TrackShape {
  readonly points: readonly (readonly [number, number])[];
  readonly width: number;
  readonly start: { readonly x: number; readonly y: number; readonly angle: number };
}

export interface SceneCheck {
  readonly scene: Scene;
  /** What was dropped, and why. A real host counts these as faults. */
  readonly faults: readonly string[];
}

/**
 * The page's check on a scene from the worker (safety layer 4): text only by key with numbers
 * or keys as arguments, sprites only with a known look. Anything else is dropped and counted,
 * so even code that got past every other layer can't show an unscreened word.
 */
export function checkScene(raw: unknown, table: TextTable): SceneCheck {
  const faults: string[] = [];
  const scene = (raw ?? {}) as Partial<Scene>;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const sprites = (Array.isArray(scene.sprites) ? scene.sprites : []).filter((s: SceneSprite) => {
    const ok =
      s !== null &&
      typeof s === "object" &&
      (LOOKS as readonly unknown[]).includes(s.look) &&
      num(s.x) &&
      num(s.y) &&
      num(s.angle) &&
      num(s.tint);
    if (!ok) faults.push("sprite with an unknown look or bad numbers");
    return ok;
  });
  const texts = (Array.isArray(scene.texts) ? scene.texts : []).filter((t: SceneText) => {
    const argsOk = (t?.args ?? []).every((a) =>
      typeof a === "object" && a !== null ? isTextKey(table, a.key) : num(a),
    );
    const ok =
      t !== null &&
      typeof t === "object" &&
      (TEXT_SLOTS as readonly unknown[]).includes(t.slot) &&
      isTextKey(table, t.key) &&
      argsOk;
    if (!ok) faults.push("text that is not a known key with number or key arguments");
    return ok;
  });
  const cam = scene.camera;
  const camera = cam && num(cam.x) && num(cam.y) && num(cam.zoom) ? cam : { x: 0, y: 0, zoom: 1 };
  if (camera !== cam) faults.push("bad camera");
  return {
    scene: { frame: num(scene.frame) ? scene.frame : 0, camera, sprites, texts },
    faults,
  };
}
