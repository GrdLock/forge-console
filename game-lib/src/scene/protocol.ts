/**
 * The scene messages: everything the simulation (in the worker) asks the page to draw. Plain
 * data, so they cross with postMessage and are checked on arrival (scene/check.ts), which is
 * the line that must hold in kid mode (docs/plans/session-10.md, decision 5).
 */
import type { LookState, TextRole } from "../looks/names.ts";
import type { TextArg } from "../text/table.ts";

/** A level's tiles and surroundings, sent once when a level (or the map, or a menu) starts. */
export interface LevelScene {
  readonly type: "level";
  readonly width: number;
  readonly height: number;
  /** Row-major tile codes, `width * height` of them. */
  readonly tiles: readonly number[];
  /** A theme id in the package's `tiles.json`. */
  readonly theme: string;
  /** A background id in the package's `backgrounds.json`. */
  readonly background: string;
  /** A built-in or package music name, or null for silence. */
  readonly music: string | null;
  /** A dark level: the page dims everything except a light around `overlay.light`. */
  readonly dark: boolean;
  /**
   * How the tiles are seen: from the side (the default; a platformer), from above (an adventure)
   * or from high in the sky (a shooter's aerial view, with its own tile codes). `flat` (session
   * 14b, general games) draws every tile code as a plain cell in its theme's colours, with none of
   * the other views' habits: for boards, pitches and grids.
   */
  readonly view?: "side" | "top" | "aerial" | "flat";
  /**
   * Looks laid on the level once (houses, trees, craters, road marks): the page bakes them into
   * the tiles' cache, so they cost nothing a frame. `over` ones are drawn above the sprites.
   */
  readonly decals?: readonly Decal[];
}

export interface Decal {
  readonly look: string;
  /** World tiles. */
  readonly x: number;
  readonly y: number;
  readonly rot?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly tint?: string;
  readonly layer?: "ground" | "over";
}

export interface SceneSprite {
  readonly id: string;
  readonly look: string;
  readonly x: number;
  readonly y: number;
  readonly flip?: boolean;
  readonly rot?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly state?: LookState;
  readonly alpha?: number;
  readonly z?: number;
  readonly tint?: string;
  /** Seconds into the animation, so every sprite wiggles on its own beat. */
  readonly t?: number;
  /** A white hit flash over the sprite, 0 (none) to 1. */
  readonly flash?: number;
  /** Height above the ground in tiles (0 to 6): the page draws its shadow on the ground, offset by it. */
  readonly lift?: number;
  /**
   * Session 14b: drawn on the screen, not in the world (a hand of cards, a menu's icons): x and y
   * are pixels at 1280x720, over the screen panels and under the HUD icons and text.
   */
  readonly screen?: boolean;
}

/**
 * A filled rectangle (session 14b): a HUD backing, a board cell, a card face. `x`, `y` are its
 * top-left corner, in screen pixels (1280x720) or world tiles. Screen panels sit under the HUD
 * icons and text; world panels lie over the tiles, under the sprites.
 */
export interface ScenePanel {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
  readonly alpha?: number;
  /** Corner rounding, in pixels (screen) or tiles (world). */
  readonly radius?: number;
  readonly border?: string;
  readonly borderWidth?: number;
  readonly space: "screen" | "world";
}

/** A meter (session 14b): health, power, time left. `value` 0 to 1 of the width is filled. */
export interface SceneBar {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly value: number;
  readonly color: string;
  /** The empty part's colour (none: a dark see-through grey). */
  readonly back?: string;
  readonly space: "screen" | "world";
}

/** Many small things of one look (bullets, shots, sparks): positions as a flat `[x, y, x, y, …]` list in world tiles. */
export interface BulletGroup {
  readonly look: string;
  readonly xy: readonly number[];
  /** Optional turn of each one in radians (one per position), for things that point the way they fly. */
  readonly ang?: readonly number[];
}

export const TEXT_ANCHORS = ["l", "c", "r"] as const;
export interface SceneText {
  readonly key: string;
  readonly args?: readonly TextArg[];
  /** Screen pixels at 1280x720, or world tiles. */
  readonly x: number;
  readonly y: number;
  readonly space: "screen" | "world";
  readonly anchor: (typeof TEXT_ANCHORS)[number];
  /** Pixels at 1280x720 (also scaled with the world zoom for world text). */
  readonly size: number;
  readonly color?: string;
  readonly alpha?: number;
  /** Show only this many characters of the line (a line typing in). Cuts the text, adds nothing. */
  readonly chars?: number;
  /** Wrap the line at this width in pixels (at 1280x720). */
  readonly wrap?: number;
  /** What the text is for; the game's `style.json` says how each role looks (none: `body`). */
  readonly role?: TextRole;
}

export interface HudIcon {
  readonly look: string;
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
  readonly alpha?: number;
}

export const EFFECT_NAMES = [
  "dust",
  "sparkle",
  "pop",
  "confetti",
  "splash",
  "flash",
  "puff",
  "rain",
  "snow",
  "drip",
  "leaves",
  "ripple",
  "gust",
  "boom",
  "boom-big",
  "spark",
  "shock",
  "gears",
  "smoke",
  "streak",
  /** A dark burst of anti-aircraft fire. */
  "flak",
  /** Bits of metal and wood flung out and falling. */
  "debris",
  /** A short trail of grey smoke from something hit. */
  "smoke-trail",
  /** A tall column of water thrown up from the sea. */
  "water-column",
  /** A small parachute drifting down. */
  "chute",
] as const;
export type EffectName = (typeof EFFECT_NAMES)[number];
export interface SceneEffect {
  readonly name: EffectName;
  readonly x: number;
  readonly y: number;
  readonly color?: string;
}

export interface FrameScene {
  readonly type: "frame";
  readonly tick: number;
  readonly camera: {
    readonly x: number;
    readonly y: number;
    readonly zoom: number;
    readonly shake: number;
  };
  readonly sprites: readonly SceneSprite[];
  /** Bullets and other small things drawn in bulk, above the sprites. */
  readonly bullets?: readonly BulletGroup[];
  readonly tileEdits: readonly { readonly x: number; readonly y: number; readonly code: number }[];
  readonly texts: readonly SceneText[];
  readonly hud: readonly HudIcon[];
  readonly effects: readonly SceneEffect[];
  readonly sounds: readonly string[];
  /** Session 14b: filled rectangles and meters. */
  readonly panels?: readonly ScenePanel[];
  readonly bars?: readonly SceneBar[];
  /**
   * Session 14b: where the game's song clock is (seconds since the music started), so the page
   * keeps the song in step with the game (a rhythm game). Absent: the music plays freely.
   */
  readonly musicTime?: number;
  /** Session 14b: change the music now (a name, or null for silence); absent leaves it as it is. */
  readonly music?: string | null;
  readonly overlay: {
    readonly fade: number;
    readonly dim: number;
    /** For dark levels: where the light is (world tiles) and how big. */
    readonly light?: { readonly x: number; readonly y: number; readonly r: number };
    /** Several lights for a dark area (the hero, torches, glowing things), world tiles. */
    readonly lights?: readonly {
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly flicker?: number;
    }[];
  };
}

export type Scene = LevelScene | FrameScene;

/** A text with its words filled in by the page from the screened text table. */
export interface ResolvedText extends SceneText {
  readonly text: string;
}
/** What the adapter draws: a checked frame whose texts have been turned into words. */
export type RenderFrame = Omit<FrameScene, "texts"> & { readonly texts: readonly ResolvedText[] };

/** The screen the game is drawn on: 32 x 18 tiles at 40 px. */
export const VIEW = { width: 1280, height: 720, tilesX: 32, tilesY: 18, tile: 40 } as const;

/** Caps per frame; over a cap is dropped and counted. */
export const SCENE_CAPS = {
  sprites: 1000,
  texts: 64,
  effects: 32,
  sounds: 16,
  hud: 32,
  lights: 16,
  bulletGroups: 16,
  /** Bullet positions in all groups together. */
  bullets: 1600,
  tileEdits: 256,
  levelTiles: 200 * 100,
  /** The widest (or tallest) level. */
  levelSide: 400,
  /** Looks laid on a level once. */
  decals: 4000,
  /** Session 14b. */
  panels: 96,
  bars: 32,
} as const;
