/**
 * The page's check on scene messages from the worker (safety layer 4). Text only as a key from
 * the screened text table, with number or key arguments; looks, sounds, music, themes and
 * backgrounds only from the package or the built-in library; numbers finite and in bounds.
 * Anything else is dropped and counted, so even code that got past every other layer can't
 * show the player an unscreened word or picture.
 */
import { isFiniteNumber } from "../core/math.ts";
import { isHintButton } from "../core/buttons.ts";
import { STATES } from "../looks/schema.ts";
import { TEXT_ROLES } from "../looks/style.ts";
import { type TextTable, isTextKey } from "../text/table.ts";
import {
  EFFECT_NAMES,
  type FrameScene,
  type LevelScene,
  SCENE_CAPS,
  type BulletGroup,
  type Decal,
  type SceneEffect,
  type ScenePanel,
  type SceneBar,
  type SceneSprite,
  type SceneText,
  TEXT_ANCHORS,
} from "./protocol.ts";

/** What a package may show: its own names plus the built-in library's. */
export interface SceneVocabulary {
  readonly text: TextTable;
  readonly looks: ReadonlySet<string>;
  readonly sounds: ReadonlySet<string>;
  readonly music: ReadonlySet<string>;
  readonly themes: ReadonlySet<string>;
  readonly backgrounds: ReadonlySet<string>;
  /** 3D games: model ids (the package's `models.json` plus `lib:` names) and environments. */
  readonly models?: ReadonlySet<string>;
  readonly environments?: ReadonlySet<string>;
}

export interface Checked<T> {
  readonly scene: T | null;
  readonly faults: readonly string[];
}

/** The highest tile code a top-down level may use (the adventure's tile table). */
export const TOP_TILE_MAX = 63;
/** The highest tile code an aerial level may use (the shooter's tile table). */
export const AERIAL_TILE_MAX = 47;

const HEX = /^#[0-9a-fA-F]{6}$/;
const BOUND = 5000;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const num = (v: unknown, lo = -BOUND, hi = BOUND): v is number =>
  isFiniteNumber(v) && v >= lo && v <= hi;
export const opt = (v: unknown, test: (x: unknown) => boolean): boolean =>
  v === undefined || test(v);
export const isHex = (v: unknown): boolean => typeof v === "string" && HEX.test(v);

export function checkLevelScene(raw: unknown, vocab: SceneVocabulary): Checked<LevelScene> {
  if (!isRecord(raw) || raw.type !== "level") return { scene: null, faults: ["not a level scene"] };
  const { width, height, tiles, theme, background, music, dark, view } = raw;
  const faults: string[] = [];
  const dimOk = (v: unknown) =>
    isFiniteNumber(v) && Number.isInteger(v) && v >= 1 && v <= SCENE_CAPS.levelSide;
  if (!dimOk(width) || !dimOk(height)) return { scene: null, faults: ["bad level size"] };
  const w = width as number;
  const h = height as number;
  if (
    !Array.isArray(tiles) ||
    tiles.length !== w * h ||
    tiles.length > SCENE_CAPS.levelTiles ||
    !tiles.every((t) => Number.isInteger(t) && t >= 0 && t < 256)
  ) {
    return { scene: null, faults: ["bad tiles"] };
  }
  // a flat view (session 14b) may have no tile theme or background: "" is a plain colour
  const none = (v: unknown) => view === "flat" && v === "";
  if (typeof theme !== "string" || !(vocab.themes.has(theme) || none(theme)))
    faults.push("unknown theme");
  if (typeof background !== "string" || !(vocab.backgrounds.has(background) || none(background))) {
    faults.push("unknown background");
  }
  if (music !== null && !(typeof music === "string" && vocab.music.has(music))) {
    faults.push("unknown music");
  }
  if (
    view !== undefined &&
    view !== "side" &&
    view !== "top" &&
    view !== "aerial" &&
    view !== "flat"
  )
    faults.push("unknown view");
  // a top view has its own, smaller set of tile codes
  if (view === "top" && !(tiles as number[]).every((t) => t <= TOP_TILE_MAX))
    faults.push("tile code over the top-down maximum");
  if (view === "aerial" && !(tiles as number[]).every((t) => t <= AERIAL_TILE_MAX))
    faults.push("tile code over the aerial maximum");
  if (faults.length) return { scene: null, faults };
  // decals: looks laid on the level once, inside it and under the cap
  const decals: Decal[] = [];
  if (raw.decals !== undefined) {
    for (const d of cappedList<unknown>(
      "decals",
      raw.decals,
      (why) => faults.push(why),
      SCENE_CAPS.decals,
    )) {
      const ok =
        isRecord(d) &&
        typeof d.look === "string" &&
        vocab.looks.has(d.look) &&
        num(d.x, -4, w + 4) &&
        num(d.y, -4, h + 4) &&
        opt(d.rot, (v) => num(v, -50, 50)) &&
        opt(d.sx, (v) => num(v, -20, 20)) &&
        opt(d.sy, (v) => num(v, -20, 20)) &&
        opt(d.tint, isHex) &&
        opt(d.layer, (v) => v === "ground" || v === "over");
      if (!ok) {
        faults.push("decal with an unknown look or bad values");
        continue;
      }
      // only the fields a decal has, so nothing else rides along to the adapter
      decals.push({
        look: d.look as string,
        x: d.x as number,
        y: d.y as number,
        ...(d.rot !== undefined ? { rot: d.rot as number } : {}),
        ...(d.sx !== undefined ? { sx: d.sx as number } : {}),
        ...(d.sy !== undefined ? { sy: d.sy as number } : {}),
        ...(d.tint !== undefined ? { tint: d.tint as string } : {}),
        ...(d.layer !== undefined ? { layer: d.layer as "ground" | "over" } : {}),
      });
    }
  }
  return {
    scene: {
      type: "level",
      ...(view === "top" || view === "aerial" || view === "flat"
        ? { view: view as "top" | "aerial" | "flat" }
        : {}),
      width: w,
      height: h,
      tiles: tiles as number[],
      theme: theme as string,
      background: background as string,
      music: music as string | null,
      dark: dark === true,
      ...(decals.length ? { decals } : {}),
    },
    faults,
  };
}

/** The pieces a 2D and a 3D frame share: text by key, HUD icons, sounds and the overlay. */
export interface CommonParts {
  readonly texts: SceneText[];
  readonly hud: FrameScene["hud"][number][];
  readonly sounds: string[];
  readonly overlay: FrameScene["overlay"];
}

/** A list capped at its limit, with the over-cap noted as a fault. */
export function cappedList<T>(
  name: string,
  value: unknown,
  fault: (why: string) => void,
  cap: number,
): T[] {
  if (!Array.isArray(value)) return [];
  if (value.length > cap) fault(`too many ${name}`);
  return value.slice(0, cap) as T[];
}

export function checkCommonParts(
  raw: Record<string, unknown>,
  vocab: SceneVocabulary,
  fault: (why: string) => void,
): CommonParts {
  const capped = <T>(name: keyof typeof SCENE_CAPS, value: unknown): T[] =>
    cappedList<T>(name, value, fault, SCENE_CAPS[name]);

  const argOk = (a: unknown): boolean =>
    isRecord(a)
      ? Object.keys(a).length === 1 &&
        ("button" in a ? isHintButton(a.button) : isTextKey(vocab.text, a.key))
      : num(a, -1e9, 1e9);
  const texts = capped<SceneText>("texts", raw.texts)
    .filter((t) => {
      const ok =
        isRecord(t) &&
        isTextKey(vocab.text, t.key) &&
        opt(t.args, (a) => Array.isArray(a) && a.length <= 8 && a.every(argOk)) &&
        num(t.x) &&
        num(t.y) &&
        (t.space === "screen" || t.space === "world") &&
        (TEXT_ANCHORS as readonly unknown[]).includes(t.anchor) &&
        num(t.size, 6, 160) &&
        opt(t.color, isHex) &&
        opt(t.alpha, (v) => num(v, 0, 1)) &&
        opt(t.chars, (v) => num(v, 0, 2000) && Number.isInteger(v)) &&
        opt(t.wrap, (v) => num(v, 120, 1200) && Number.isInteger(v));
      if (!ok) fault("text that is not a known key with number or key arguments");
      return ok;
    })
    .map((t) => {
      // an unknown role is dropped (the text shows as body), and counted
      if (t.role === undefined || (TEXT_ROLES as readonly unknown[]).includes(t.role)) return t;
      fault("text with an unknown role");
      const { role: _role, ...rest } = t;
      void _role;
      return rest;
    });

  const hud = capped<FrameScene["hud"][number]>("hud", raw.hud).filter((h) => {
    const ok =
      isRecord(h) &&
      typeof h.look === "string" &&
      vocab.looks.has(h.look) &&
      num(h.x) &&
      num(h.y) &&
      opt(h.scale, (v) => num(v, 0.05, 20)) &&
      opt(h.alpha, (v) => num(v, 0, 1));
    if (!ok) fault("bad hud icon");
    return ok;
  });

  const sounds = capped<string>("sounds", raw.sounds).filter((s) => {
    const ok = typeof s === "string" && vocab.sounds.has(s);
    if (!ok) fault("unknown sound");
    return ok;
  });

  const ov = isRecord(raw.overlay) ? raw.overlay : {};
  const light = ov.light;
  const lightOk = isRecord(light) && num(light.x) && num(light.y) && num(light.r, 0, 100);
  const lights = cappedList<unknown>("lights", ov.lights, fault, SCENE_CAPS.lights).filter((l) => {
    const ok =
      isRecord(l) && num(l.x) && num(l.y) && num(l.r, 0, 20) && opt(l.flicker, (v) => num(v, 0, 1));
    if (!ok) fault("bad light");
    return ok;
  }) as { x: number; y: number; r: number; flicker?: number }[];
  const overlay =
    num(ov.fade, 0, 1) && num(ov.dim, 0, 1)
      ? {
          fade: ov.fade as number,
          dim: ov.dim as number,
          ...(lightOk
            ? { light: { x: light.x as number, y: light.y as number, r: light.r as number } }
            : {}),
          ...(lights.length ? { lights } : {}),
        }
      : (fault("bad overlay"), { fade: 0, dim: 0 });
  return { texts, hud, sounds, overlay };
}

/** Filled rectangles and meters (session 14b), shared by 2D and 3D frames. */
export function checkPanels(
  raw: Record<string, unknown>,
  fault: (why: string) => void,
): { panels: ScenePanel[]; bars: SceneBar[] } {
  const panels = cappedList<unknown>("panels", raw.panels, fault, SCENE_CAPS.panels).flatMap(
    (p): ScenePanel[] => {
      const ok =
        isRecord(p) &&
        num(p.x, -2000, 3000) &&
        num(p.y, -2000, 3000) &&
        num(p.w, 0, 3000) &&
        num(p.h, 0, 3000) &&
        isHex(p.color) &&
        opt(p.alpha, (v) => num(v, 0, 1)) &&
        opt(p.radius, (v) => num(v, 0, 200)) &&
        opt(p.border, isHex) &&
        opt(p.borderWidth, (v) => num(v, 0, 20)) &&
        (p.space === "screen" || p.space === "world");
      if (!ok) {
        fault("bad panel");
        return [];
      }
      return [
        {
          x: p.x as number,
          y: p.y as number,
          w: p.w as number,
          h: p.h as number,
          color: p.color as string,
          space: p.space as "screen" | "world",
          ...(p.alpha !== undefined ? { alpha: p.alpha as number } : {}),
          ...(p.radius !== undefined ? { radius: p.radius as number } : {}),
          ...(p.border !== undefined ? { border: p.border as string } : {}),
          ...(p.borderWidth !== undefined ? { borderWidth: p.borderWidth as number } : {}),
        },
      ];
    },
  );

  const bars = cappedList<unknown>("bars", raw.bars, fault, SCENE_CAPS.bars).flatMap(
    (b): SceneBar[] => {
      const ok =
        isRecord(b) &&
        num(b.x, -2000, 3000) &&
        num(b.y, -2000, 3000) &&
        num(b.w, 0, 3000) &&
        num(b.h, 0, 3000) &&
        num(b.value, 0, 1) &&
        isHex(b.color) &&
        opt(b.back, isHex) &&
        (b.space === "screen" || b.space === "world");
      if (!ok) {
        fault("bad bar");
        return [];
      }
      return [
        {
          x: b.x as number,
          y: b.y as number,
          w: b.w as number,
          h: b.h as number,
          value: b.value as number,
          color: b.color as string,
          space: b.space as "screen" | "world",
          ...(b.back !== undefined ? { back: b.back as string } : {}),
        },
      ];
    },
  );
  return { panels, bars };
}

export function checkFrameScene(raw: unknown, vocab: SceneVocabulary): Checked<FrameScene> {
  if (!isRecord(raw) || raw.type !== "frame") return { scene: null, faults: ["not a frame scene"] };
  const faults: string[] = [];
  const fault = (why: string) => faults.push(why);

  const cam = isRecord(raw.camera) ? raw.camera : {};
  const camera =
    num(cam.x) && num(cam.y) && num(cam.zoom, 0.1, 10) && num(cam.shake, 0, 5)
      ? { x: cam.x, y: cam.y, zoom: cam.zoom, shake: cam.shake }
      : (fault("bad camera"), { x: 0, y: 0, zoom: 1, shake: 0 });

  const capped = <T>(name: keyof typeof SCENE_CAPS, value: unknown): T[] =>
    cappedList<T>(name, value, fault, SCENE_CAPS[name]);

  const sprites = capped<SceneSprite>("sprites", raw.sprites).filter((s) => {
    const ok =
      isRecord(s) &&
      typeof s.id === "string" &&
      /^[a-z0-9._:-]{1,48}$/.test(s.id) &&
      typeof s.look === "string" &&
      vocab.looks.has(s.look) &&
      num(s.x) &&
      num(s.y) &&
      opt(s.flip, (v) => typeof v === "boolean") &&
      opt(s.rot, (v) => num(v, -50, 50)) &&
      opt(s.sx, (v) => num(v, -100, 100)) &&
      opt(s.sy, (v) => num(v, -100, 100)) &&
      opt(s.state, (v) => (STATES as readonly unknown[]).includes(v)) &&
      opt(s.alpha, (v) => num(v, 0, 1)) &&
      opt(s.z, (v) => num(v, -10, 10)) &&
      opt(s.tint, isHex) &&
      opt(s.t, (v) => num(v, 0, 1e6)) &&
      opt(s.flash, (v) => num(v, 0, 1)) &&
      opt(s.lift, (v) => num(v, 0, 6)) &&
      opt(s.screen, (v) => typeof v === "boolean");
    if (!ok) fault("sprite with an unknown look or bad values");
    return ok;
  });

  const { panels, bars } = checkPanels(raw, fault);
  const musicTime = raw.musicTime;
  if (musicTime !== undefined && !num(musicTime, 0, 3600)) fault("bad music time");
  const music = raw.music;
  const musicOk =
    music === undefined || music === null || (typeof music === "string" && vocab.music.has(music));
  if (!musicOk) fault("unknown music");

  // bullets: a few groups of one look each, positions inside the world and under the cap in all
  let bulletBudget = SCENE_CAPS.bullets;
  const bullets: BulletGroup[] = [];
  if (raw.bullets !== undefined) {
    for (const g of capped<unknown>("bulletGroups", raw.bullets)) {
      const ok =
        isRecord(g) &&
        typeof g.look === "string" &&
        vocab.looks.has(g.look) &&
        Array.isArray(g.xy) &&
        g.xy.length % 2 === 0 &&
        (g.xy as unknown[]).every((v) => num(v, -4, SCENE_CAPS.levelSide + 4)) &&
        opt(
          g.ang,
          (a) =>
            Array.isArray(a) &&
            a.length * 2 === (g.xy as unknown[]).length &&
            a.every((v) => num(v, -50, 50)),
        );
      if (!ok) {
        fault("bullet group with an unknown look or bad positions");
        continue;
      }
      const xy = g.xy as number[];
      const n = xy.length / 2;
      if (n > bulletBudget) fault("too many bullets");
      const keep = Math.min(n, bulletBudget);
      bulletBudget -= keep;
      const ang = g.ang as number[] | undefined;
      if (keep > 0)
        bullets.push({
          look: g.look as string,
          xy: keep === n ? xy : xy.slice(0, keep * 2),
          ...(ang ? { ang: keep === n ? ang : ang.slice(0, keep) } : {}),
        });
    }
  }

  const effects = capped<SceneEffect>("effects", raw.effects).filter((e) => {
    const ok =
      isRecord(e) &&
      (EFFECT_NAMES as readonly unknown[]).includes(e.name) &&
      num(e.x) &&
      num(e.y) &&
      opt(e.color, isHex);
    if (!ok) fault("unknown effect");
    return ok;
  });

  const tileEdits = capped<FrameScene["tileEdits"][number]>("tileEdits", raw.tileEdits).filter(
    (e) => {
      const ok =
        isRecord(e) &&
        Number.isInteger(e.x) &&
        Number.isInteger(e.y) &&
        num(e.x, 0, 400) &&
        num(e.y, 0, 400) &&
        Number.isInteger(e.code) &&
        num(e.code, 0, 255);
      if (!ok) fault("bad tile edit");
      return ok;
    },
  );

  const common = checkCommonParts(raw, vocab, fault);

  return {
    scene: {
      type: "frame",
      tick: num(raw.tick, 0, 1e9) ? (raw.tick as number) : 0,
      camera,
      sprites,
      ...(bullets.length ? { bullets } : {}),
      tileEdits,
      texts: common.texts,
      hud: common.hud,
      effects,
      sounds: common.sounds,
      ...(panels.length ? { panels } : {}),
      ...(bars.length ? { bars } : {}),
      ...(num(musicTime, 0, 3600) ? { musicTime: musicTime as number } : {}),
      ...(music !== undefined && musicOk ? { music: music as string | null } : {}),
      overlay: common.overlay,
    },
    faults,
  };
}
