/**
 * The scene builders a general game draws with (session 14b). `draw(state, d, g)` calls these;
 * the runtime turns what was drawn into one frame of the scene protocol, which the page checks
 * like every frame. Over a cap is dropped and noted, so the bot can say "too many sprites".
 */
import type { Solid } from "./body3d.ts";
import type { Camera3D } from "./camera.ts";
import { clearView } from "./clear-view.ts";
import {
  type BulletGroup,
  type EffectName,
  type FrameScene,
  type HudIcon,
  SCENE_CAPS,
  type SceneBar,
  type ScenePanel,
  type SceneSprite,
  type SceneText,
  VIEW,
} from "../scene/protocol.ts";
import {
  type Effect3DName,
  type FrameScene3D,
  type Object3D,
  type ObjectState,
  SCENE3D_CAPS,
  type SceneEffect3D,
} from "../scene/protocol3d.ts";
import type { LookState, TextRole } from "../looks/names.ts";
import type { TextArg } from "../text/table.ts";

export interface SpriteOptions {
  /** A stable id (letters, digits, `.`, `-`, `_`, `:`) keeps the sprite's animation smooth. */
  readonly id?: string;
  readonly flip?: boolean;
  readonly rot?: number;
  readonly scale?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly alpha?: number;
  readonly z?: number;
  readonly tint?: string;
  readonly state?: LookState;
  /** Seconds into its animation. */
  readonly t?: number;
  readonly flash?: number;
  readonly lift?: number;
  /** x and y are screen pixels (1280 x 720), not world tiles. */
  readonly screen?: boolean;
}

export interface TextOptions {
  readonly args?: readonly TextArg[];
  readonly size?: number;
  readonly anchor?: "l" | "c" | "r";
  readonly color?: string;
  readonly alpha?: number;
  /** x and y are world tiles (a label over a thing), not screen pixels. */
  readonly world?: boolean;
  readonly role?: TextRole;
  readonly wrap?: number;
  readonly chars?: number;
}

export interface PanelOptions {
  readonly alpha?: number;
  readonly radius?: number;
  readonly border?: string;
  readonly borderWidth?: number;
  readonly world?: boolean;
}

export interface BarOptions {
  readonly back?: string;
  readonly world?: boolean;
}

/**
 * Places kept for the HUD. Lines put in one go under each other, so two never meet; the bottom
 * ones build upwards.
 */
export const HUD_SLOTS = [
  "top-left",
  "top",
  "top-right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;
export type HudSlot = (typeof HUD_SLOTS)[number];
export type SlotOptions = Omit<TextOptions, "anchor" | "world" | "wrap">;

/** What drawing on any frame offers (2D and 3D). */
interface DrawCommon {
  /** Text by key from `text.json`, at screen pixels (1280 x 720) unless `world`. */
  text(key: string, x: number, y: number, o?: TextOptions): void;
  /** A HUD line in a kept place: the next one in the same place goes under it. */
  slot(where: HudSlot, key: string, o?: SlotOptions): void;
  /** A look as a HUD icon at screen pixels. */
  hud(look: string, x: number, y: number, scale?: number, alpha?: number): void;
  /** A filled rectangle: x, y its top-left corner. */
  panel(x: number, y: number, w: number, h: number, color: string, o?: PanelOptions): void;
  /** A meter filled `value` (0 to 1) of its width. */
  bar(
    x: number,
    y: number,
    w: number,
    h: number,
    value: number,
    color: string,
    o?: BarOptions,
  ): void;
  sound(name: string): void;
  /** 0 (clear) to 1 (black). */
  fade(v: number): void;
  dim(v: number): void;
}

export interface Draw2D extends DrawCommon {
  /** Where the camera looks (the centre of the screen, in world tiles) and how close. */
  camera(x: number, y: number, zoom?: number): void;
  sprite(look: string, x: number, y: number, o?: SpriteOptions): void;
  /** Many small things of one look: `[x, y, x, y, ...]` in world tiles. */
  bullets(look: string, xy: readonly number[], ang?: readonly number[]): void;
  effect(name: EffectName, x: number, y: number, color?: string): void;
  /** Changes one tile of the level (it stays changed). */
  edit(x: number, y: number, code: number): void;
  /** A light in a dark level, in world tiles. */
  light(x: number, y: number, r: number, flicker?: number): void;
}

export interface ObjectOptions {
  readonly id?: string;
  /** Turn about the up axis, radians; 0 faces +z. */
  readonly yaw?: number;
  /** Lean back (radians), for a thing that tips over. */
  readonly pitch?: number;
  readonly scale?: number;
  readonly tint?: string;
  readonly state?: ObjectState;
  readonly t?: number;
  /** Only these parts of the model are drawn. */
  readonly parts?: readonly string[];
  readonly speed?: number;
  /** Which way it faces and which way is up, instead of `yaw` and `pitch` (a rolling ball's `f` and `u`). */
  readonly f?: readonly [number, number, number];
  readonly u?: readonly [number, number, number];
}

export interface Draw3D extends DrawCommon {
  camera(c: Camera3D): void;
  object(model: string, x: number, y: number, z: number, o?: ObjectOptions): void;
  effect(name: Effect3DName, x: number, y: number, z: number, color?: string): void;
}

/** What a builder collected: the frame's parts and anything over a cap. */
export interface Drawn2D {
  readonly scene: FrameScene;
  readonly problems: readonly string[];
}

const ID = /^[a-z0-9._:-]{1,48}$/;

function common(problems: string[]) {
  const texts: SceneText[] = [];
  const hud: HudIcon[] = [];
  const panels: ScenePanel[] = [];
  const bars: SceneBar[] = [];
  const sounds: string[] = [];
  const overlay = { fade: 0, dim: 0 };
  /** While a menu screen is up, the game's own screen-space drawing (its HUD) is left out. */
  const quiet = { on: false };
  const over = (what: string) => {
    if (!problems.includes(`too many ${what}`)) problems.push(`too many ${what}`);
  };
  const used = new Map<HudSlot, number>();
  const api: DrawCommon = {
    slot(where, key, o = {}) {
      if (quiet.on) return;
      const size = o.size ?? 28;
      const at = used.get(where) ?? 18;
      used.set(where, at + size * 1.3);
      const mid = at + size * 0.65;
      const side = where.endsWith("left") ? "l" : where.endsWith("right") ? "r" : "c";
      api.text(
        key,
        side === "l" ? 24 : side === "r" ? 1256 : 640,
        where.startsWith("top") ? mid : 720 - mid,
        {
          role: "hud",
          ...o,
          anchor: side,
          wrap: 400,
        },
      );
    },
    text(key, x, y, o = {}) {
      if (quiet.on && !o.world) return;
      if (texts.length >= SCENE_CAPS.texts) return over("texts");
      texts.push({
        key,
        x,
        y,
        space: o.world ? "world" : "screen",
        anchor: o.anchor ?? "c",
        size: o.size ?? 28,
        ...(o.args ? { args: o.args } : {}),
        ...(o.color ? { color: o.color } : {}),
        ...(o.alpha !== undefined ? { alpha: o.alpha } : {}),
        ...(o.role ? { role: o.role } : {}),
        ...(o.wrap !== undefined ? { wrap: o.wrap } : {}),
        ...(o.chars !== undefined ? { chars: o.chars } : {}),
      });
    },
    hud(look, x, y, scale, alpha) {
      if (quiet.on) return;
      if (hud.length >= SCENE_CAPS.hud) return over("hud icons");
      hud.push({
        look,
        x,
        y,
        ...(scale !== undefined ? { scale } : {}),
        ...(alpha !== undefined ? { alpha } : {}),
      });
    },
    panel(x, y, w, h, color, o = {}) {
      if (quiet.on && !o.world) return;
      if (panels.length >= SCENE_CAPS.panels) return over("panels");
      panels.push({
        x,
        y,
        w: Math.max(0, w),
        h: Math.max(0, h),
        color,
        space: o.world ? "world" : "screen",
        ...(o.alpha !== undefined ? { alpha: o.alpha } : {}),
        ...(o.radius !== undefined ? { radius: o.radius } : {}),
        ...(o.border ? { border: o.border } : {}),
        ...(o.borderWidth !== undefined ? { borderWidth: o.borderWidth } : {}),
      });
    },
    bar(x, y, w, h, value, color, o = {}) {
      if (quiet.on && !o.world) return;
      if (bars.length >= SCENE_CAPS.bars) return over("bars");
      bars.push({
        x,
        y,
        w: Math.max(0, w),
        h: Math.max(0, h),
        value: Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)),
        color,
        space: o.world ? "world" : "screen",
        ...(o.back ? { back: o.back } : {}),
      });
    },
    sound(name) {
      if (sounds.length >= SCENE_CAPS.sounds) return over("sounds");
      if (!sounds.includes(name)) sounds.push(name);
    },
    fade(v) {
      overlay.fade = Math.max(overlay.fade, Math.max(0, Math.min(1, v)));
    },
    dim(v) {
      overlay.dim = Math.max(overlay.dim, Math.max(0, Math.min(1, v)));
    },
  };
  return { api, texts, hud, panels, bars, sounds, overlay, over, quiet };
}

export interface Builder2D {
  readonly d: Draw2D;
  /** Leaves out screen-space drawing (texts, HUD icons, panels, bars, screen sprites) until turned off. */
  quiet(on: boolean): void;
  /** The frame, with the camera's shake and the tick filled in. */
  finish(tick: number, shake: number, extra?: Partial<FrameScene>): FrameScene;
}

export function builder2d(problems: string[]): Builder2D {
  const c = common(problems);
  const sprites: SceneSprite[] = [];
  const bullets: BulletGroup[] = [];
  let bulletCount = 0;
  const effects: FrameScene["effects"][number][] = [];
  const tileEdits: { x: number; y: number; code: number }[] = [];
  const lights: { x: number; y: number; r: number; flicker?: number }[] = [];
  let camera = { x: VIEW.tilesX / 2, y: VIEW.tilesY / 2, zoom: 1 };
  /** How many panels were there when the first thing of the world was drawn (-1: none yet). */
  let under = -1;
  const worldStarts = () => {
    if (under < 0) under = c.panels.length;
  };
  /**
   * Panels drawn before the first sprite lie under the sprites (a well, a table, a pitch), as
   * anyone who draws in order expects: they are put into the world at the place they were given.
   */
  const panels = (): ScenePanel[] =>
    c.panels.map((p, i) => {
      if (i >= under || p.space === "world") return p;
      const k = VIEW.tilesX / 1280 / camera.zoom;
      return {
        ...p,
        space: "world",
        x: camera.x + (p.x - 640) * k,
        y: camera.y + (p.y - 360) * k,
        w: p.w * k,
        h: p.h * k,
        ...(p.radius !== undefined ? { radius: p.radius * k } : {}),
        ...(p.border ? { borderWidth: (p.borderWidth ?? 2) / camera.zoom } : {}),
      };
    });
  const d: Draw2D = {
    ...c.api,
    camera(x, y, zoom = 1) {
      camera = { x, y, zoom: Math.max(0.1, Math.min(10, zoom)) };
    },
    sprite(look, x, y, o = {}) {
      if (c.quiet.on && o.screen) return;
      if (sprites.length >= SCENE_CAPS.sprites) return c.over("sprites");
      if (!o.screen) worldStarts();
      const id = o.id !== undefined && ID.test(o.id) ? o.id : `s${sprites.length}`;
      const sx = (o.sx ?? 1) * (o.scale ?? 1);
      const sy = (o.sy ?? 1) * (o.scale ?? 1);
      sprites.push({
        id,
        look,
        x,
        y,
        ...(o.flip ? { flip: true } : {}),
        ...(o.rot ? { rot: o.rot } : {}),
        ...(sx !== 1 ? { sx } : {}),
        ...(sy !== 1 ? { sy } : {}),
        ...(o.alpha !== undefined ? { alpha: o.alpha } : {}),
        ...(o.z !== undefined ? { z: o.z } : {}),
        ...(o.tint ? { tint: o.tint } : {}),
        ...(o.state ? { state: o.state } : {}),
        ...(o.t !== undefined ? { t: o.t } : {}),
        ...(o.flash ? { flash: o.flash } : {}),
        ...(o.lift ? { lift: o.lift } : {}),
        ...(o.screen ? { screen: true } : {}),
      });
    },
    bullets(look, xy, ang) {
      if (bullets.length >= SCENE_CAPS.bulletGroups) return c.over("bullet groups");
      const n = Math.floor(xy.length / 2);
      const keep = Math.min(n, SCENE_CAPS.bullets - bulletCount);
      if (keep < n) c.over("bullets");
      if (keep <= 0) return;
      worldStarts();
      bulletCount += keep;
      bullets.push({
        look,
        xy: xy.slice(0, keep * 2),
        ...(ang ? { ang: ang.slice(0, keep) } : {}),
      });
    },
    effect(name, x, y, color) {
      if (effects.length >= SCENE_CAPS.effects) return c.over("effects");
      effects.push({ name, x, y, ...(color ? { color } : {}) });
    },
    edit(x, y, code) {
      if (tileEdits.length >= SCENE_CAPS.tileEdits) return c.over("tile edits");
      tileEdits.push({ x: Math.floor(x), y: Math.floor(y), code: Math.floor(code) });
    },
    light(x, y, r, flicker) {
      if (lights.length >= SCENE_CAPS.lights) return c.over("lights");
      lights.push({ x, y, r, ...(flicker ? { flicker } : {}) });
    },
  };
  return {
    d,
    quiet: (on) => {
      c.quiet.on = on;
    },
    finish(tick, shake, extra = {}) {
      const halfW = VIEW.tilesX / 2 / camera.zoom;
      const halfH = VIEW.tilesY / 2 / camera.zoom;
      return {
        type: "frame",
        tick,
        camera: {
          x: camera.x - halfW,
          y: camera.y - halfH,
          zoom: camera.zoom,
          shake: Math.max(0, Math.min(5, shake)),
        },
        sprites,
        ...(bullets.length ? { bullets } : {}),
        tileEdits,
        texts: c.texts,
        hud: c.hud,
        effects,
        sounds: c.sounds,
        ...(c.panels.length ? { panels: panels() } : {}),
        ...(c.bars.length ? { bars: c.bars } : {}),
        overlay: { ...c.overlay, ...(lights.length ? { lights } : {}) },
        ...extra,
      };
    },
  };
}

export interface Builder3D {
  readonly d: Draw3D;
  quiet(on: boolean): void;
  finish(tick: number, shake: number, extra?: Partial<FrameScene3D>): FrameScene3D;
}

export function builder3d(problems: string[], solids: readonly Solid[] = []): Builder3D {
  const c = common(problems);
  const objects: Object3D[] = [];
  const effects: SceneEffect3D[] = [];
  let camera: Camera3D = { x: 0, y: 8, z: -12, tx: 0, ty: 0, tz: 0, fov: 60, roll: 0 };
  const d: Draw3D = {
    ...c.api,
    camera(cam) {
      const { on: _on, ...seen } = clearView(cam, solids);
      void _on;
      camera = seen;
    },
    object(model, x, y, z, o = {}) {
      if (objects.length >= SCENE3D_CAPS.objects) return c.over("objects");
      const yaw = o.yaw ?? 0;
      const pitch = o.pitch ?? 0;
      const cp = Math.cos(pitch);
      const f: [number, number, number] = [
        Math.sin(yaw) * cp,
        -Math.sin(pitch),
        Math.cos(yaw) * cp,
      ];
      const u: [number, number, number] = [
        Math.sin(yaw) * Math.sin(pitch),
        Math.cos(pitch),
        Math.cos(yaw) * Math.sin(pitch),
      ];
      objects.push({
        id: o.id !== undefined && ID.test(o.id) ? o.id : `o${objects.length}`,
        model,
        x,
        y,
        z,
        f: o.f ? [o.f[0], o.f[1], o.f[2]] : f,
        u: o.u ? [o.u[0], o.u[1], o.u[2]] : u,
        ...(o.scale !== undefined ? { scale: o.scale } : {}),
        ...(o.tint ? { tint: o.tint } : {}),
        ...(o.state ? { state: o.state } : {}),
        ...(o.t !== undefined ? { t: o.t } : {}),
        ...(o.parts ? { parts: o.parts } : {}),
        ...(o.speed !== undefined ? { speed: o.speed } : {}),
      });
    },
    effect(name, x, y, z, color) {
      if (effects.length >= SCENE3D_CAPS.effects) return c.over("effects");
      effects.push({ name, x, y, z, ...(color ? { color } : {}) });
    },
  };
  return {
    d,
    quiet: (on) => {
      c.quiet.on = on;
    },
    finish(tick, shake, extra = {}) {
      return {
        type: "frame3d",
        tick,
        camera: { ...camera, shake: Math.max(0, Math.min(5, shake)) },
        objects,
        effects,
        markers: [],
        engine: { pitch: 1, volume: 0 },
        texts: c.texts,
        hud: c.hud,
        sounds: c.sounds,
        overlay: c.overlay,
        minimap: false,
        ...(c.panels.length ? { panels: c.panels } : {}),
        ...(c.bars.length ? { bars: c.bars } : {}),
        ...extra,
      };
    },
  };
}
