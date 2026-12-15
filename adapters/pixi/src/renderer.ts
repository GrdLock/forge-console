/**
 * Draws game-package scenes with PixiJS 8: the only place that touches the engine for 2D games.
 * It implements the library's `SceneRenderer` (a level once, then a frame per step) and knows
 * nothing of any game: looks, tile themes, backgrounds, text and sound are all by name.
 */
import "pixi.js/unsafe-eval"; // Pixi without eval, so the page can forbid it
import { Application, Container, Graphics, RenderTexture, Sprite, Text, Texture } from "pixi.js";
import type {
  Bundle,
  Look,
  LooksFile,
  BackgroundsFile,
  LevelScene,
  RenderFrame,
  SceneSprite,
  TilesFile,
} from "@forge/game-lib";
import { type Style2d, style2dSchema } from "@forge/game-lib";
import { type AudioSource, type GameAudio, createAudio } from "./audio.ts";
import { AerialSky } from "./aerial-backdrop.ts";
import { AerialTileLayer } from "./aerial.ts";
import { Backdrop } from "./background.ts";
import { BulletLayer } from "./bullets.ts";
import { Effects } from "./effects.ts";
import { LookView, TILE_PX, buildLook, type LookTemplate } from "./looks.ts";
import { TileLayer } from "./tiles.ts";
import { FlatTileLayer } from "./flat.ts";
import { fontsOf, loadFonts } from "./fonts.ts";
import { type ImageBank, loadImages } from "./images.ts";
import { textStyle } from "./text-style.ts";
import { DecalLayer } from "./decals.ts";
import { TopTileLayer } from "./topdown.ts";
import { TopBackdrop } from "./top-backdrop.ts";

export const WIDTH = 1280;
export const HEIGHT = 720;

export interface PixiRenderer {
  showLevel(scene: LevelScene): void;
  showFrame(frame: RenderFrame): void;
  readonly canvas: HTMLCanvasElement;
  readonly audio: GameAudio;
  /** Draw-time numbers for the dev overlay. */
  readonly stats: {
    sprites: number;
    drawn: number;
    bullets: number;
    /** The most bullets drawn in one frame so far. */
    mostBullets: number;
    /** Bullet looks that drew as nothing. */
    emptyBullets: readonly string[];
    /** Screen texts that didn't fit their panel even at 60% (the walk fails on any). */
    textSpill: readonly string[];
    /** Texts shrunk to fit, with how far (for tuning a game's words and panels). */
    textFitted: readonly string[];
  };
  /** The package's decoded pictures. */
  readonly images: ImageBank;
  /** Why something couldn't be drawn (a picture that failed to decode): faults for the host. */
  readonly problems: readonly string[];
  destroy(): void;
}

export interface PixiRendererOptions {
  readonly host: HTMLElement;
  readonly bundle: Bundle;
  readonly audio: AudioSource;
  /** Where the built-in library is served, for the style's fonts. */
  readonly libraryUrl?: string;
}

const hasStyle = (bundle: Bundle) =>
  Object.values(bundle.manifest.data).some((d) => d.schema === "style2d");

/** One data file by its schema name (a package may name its files freely). */
export function dataBySchema<T>(bundle: Bundle, schema: string): T {
  const entry = Object.entries(bundle.manifest.data).find(([, d]) => d.schema === schema);
  return (entry ? bundle.data[entry[0]] : {}) as T;
}

interface Live {
  view: LookView;
  look: string;
  tint: string;
  seen: number;
  shadow?: Graphics;
  /** An aerial sprite's shadow on the ground (by `lift`). */
  ground?: LookView;
  /** A white silhouette over the sprite for a hit flash. */
  flash?: LookView;
  /** Drawn in screen space (session 14b). */
  screen?: boolean;
}

/** A look with every shape in one colour and no eyes: a shadow or a flash. */
function silhouette(look: Look, color: string): Look {
  return {
    ...look,
    shadow: false,
    parts: look.parts.map((part) => ({
      ...part,
      shapes: part.shapes.map((sh) => {
        if (sh.t === "eye") return { t: "circle" as const, x: sh.x, y: sh.y, r: sh.r, fill: color };
        if (sh.t === "line") return { ...sh, color };
        // an image stays; the look is built as a silhouette, which draws it in one colour
        if (sh.t === "image") return sh;
        return {
          ...sh,
          ...(sh.fill ? { fill: color } : {}),
          ...(sh.stroke ? { stroke: { ...sh.stroke, color } } : {}),
        };
      }),
    })),
  };
}

export async function createPixiRenderer(options: PixiRendererOptions): Promise<PixiRenderer> {
  const { host, bundle } = options;
  const looks = dataBySchema<LooksFile>(bundle, "looks");
  const themes = dataBySchema<TilesFile>(bundle, "tiles");
  const backgrounds = dataBySchema<BackgroundsFile>(bundle, "backgrounds");
  const audio = createAudio(options.audio);
  const images = await loadImages(bundle);
  // no style file: exactly the old look (and the check has proved a file that is there)
  const styleRead = hasStyle(bundle)
    ? style2dSchema.safeParse(dataBySchema<unknown>(bundle, "style2d"))
    : null;
  const style: Style2d | null = styleRead?.success ? styleRead.data : null;
  const problems = [...images.failures];
  // the style's fonts load before the first text is measured
  if (options.libraryUrl) problems.push(...(await loadFonts(fontsOf(style), options.libraryUrl)));
  const lookOptions = { bank: images, eye: style?.eye ?? "cartoon" } as const;

  const app = new Application();
  await app.init({
    width: WIDTH,
    height: HEIGHT,
    background: 0x7fd0ff,
    antialias: true,
    preference: "webgl",
    autoStart: true,
    resolution: 1,
  });
  host.appendChild(app.canvas);

  const backdrop = new Backdrop(images);
  const aerialSky = new AerialSky(app.renderer, images);
  aerialSky.under.visible = aerialSky.high.visible = false;
  // high clouds never hide the action completely
  aerialSky.high.alpha = 0.8;
  const bullets = new BulletLayer(app.renderer, looks, lookOptions);
  bullets.root.zIndex = 6;
  /** Aerial levels: shadows of things in the air, on the ground under the low layers. */
  const groundShadows = new Container();
  groundShadows.zIndex = -0.7;
  groundShadows.alpha = 0.26;
  /** Aerial levels: the low layers (mist, cloud shadows) between the ground and the planes. */
  const lowHolder = new Container();
  lowHolder.zIndex = -0.5;
  const topBackdrop = new TopBackdrop(app.renderer);
  topBackdrop.root.visible = false;
  const world = new Container();
  const spriteLayer = new Container();
  spriteLayer.sortableChildren = true;
  const effects = new Effects(style?.fx ?? "cartoon", app.renderer);
  // a period hit is a short warm flash, not a white silhouette
  const flash =
    style?.fx === "period" ? { color: "#ffc890", alpha: 0.45 } : { color: "#ffffff", alpha: 1 };
  const worldText = new Container();
  const dark = new Graphics();
  const hudLayer = new Container();
  const hudIcons = new Container();
  const textLayer = new Container();
  const shade = new Graphics();
  let tiles: TileLayer | TopTileLayer | AerialTileLayer | FlatTileLayer | null = null;
  let flatView = false;
  let aerial = false;
  const glow = new Graphics();
  let topView = false;
  glow.blendMode = "add";
  // Top-down darkness: a half-size texture the dark is drawn on and soft light sprites erase from,
  // so no polygon is rebuilt each frame and the light edges are smooth.
  const DARK_W = WIDTH / 2;
  const DARK_H = HEIGHT / 2;
  const darkTexture = RenderTexture.create({ width: DARK_W, height: DARK_H });
  const darkSprite = new Sprite(darkTexture);
  darkSprite.scale.set(2);
  darkSprite.visible = false;
  const darkScene = new Container();
  const darkBase = new Graphics().rect(0, 0, DARK_W, DARK_H).fill({ color: "#080614" });
  darkScene.addChild(darkBase);
  const lightTexture = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const g = canvas.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.75, "rgba(255,255,255,0.4)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return Texture.from(canvas);
  })();
  const lightSprites: Sprite[] = [];
  const scenery = [
    backdrop.root,
    topBackdrop.root,
    aerialSky.under,
    world,
    aerialSky.high,
    backdrop.front,
    dark,
    darkSprite,
    glow,
  ];
  // Pixel art (the style file's `pixel`): the world is drawn at 1/size and scaled up with
  // nearest-neighbour, so even vector shapes come out as true pixels. The HUD stays sharp.
  const pixelSize = style?.pixel?.size ?? 0;
  const pixelRoot = new Container();
  const pixelTexture = pixelSize
    ? RenderTexture.create({
        width: Math.ceil(WIDTH / pixelSize),
        height: Math.ceil(HEIGHT / pixelSize),
        scaleMode: "nearest",
      })
    : null;
  if (pixelTexture) {
    pixelRoot.addChild(...scenery);
    pixelRoot.scale.set(1 / pixelSize);
    const shown = new Sprite(pixelTexture);
    shown.scale.set(pixelSize);
    app.stage.addChild(shown, hudLayer, shade);
  } else app.stage.addChild(...scenery, hudLayer, shade);
  // session 14b: screen panels and bars, then screen sprites, under the HUD icons and text;
  // world panels lie over the tiles, under the sprites
  const screenPanels = new Graphics();
  const screenSprites = new Container();
  const worldPanels = new Graphics();
  hudLayer.addChild(screenPanels, screenSprites, hudIcons, textLayer);
  const decals = new DecalLayer();
  world.addChild(decals.ground, worldPanels, spriteLayer, decals.over, effects.root, worldText);
  spriteLayer.addChild(groundShadows, lowHolder, bullets.root);
  lowHolder.addChild(aerialSky.low);

  const stats = {
    sprites: 0,
    drawn: 0,
    bullets: 0,
    mostBullets: 0,
    emptyBullets: [] as string[],
    textSpill: [] as string[],
    textFitted: [] as string[],
  };
  const templates = new Map<string, LookTemplate>();
  const silhouettes = new Map<string, LookTemplate>();
  function silhouetteFor(name: string, color: string): LookTemplate | null {
    const look: Look | undefined = looks[name];
    if (!look) return null;
    const key = `${name}|${color}`;
    let t = silhouettes.get(key);
    if (!t) {
      t = buildLook(silhouette(look, color), color, { ...lookOptions, silhouette: color });
      silhouettes.set(key, t);
    }
    return t;
  }
  const live = new Map<string, Live>();
  let frameNo = 0;
  let seconds = 0;
  let lastNow = performance.now();

  function templateFor(name: string, tint: string | undefined): LookTemplate | null {
    const look: Look | undefined = looks[name];
    if (!look) return null;
    const color = tint ?? look.tint ?? "#ffffff";
    const key = `${name}|${color}`;
    let t = templates.get(key);
    if (!t) {
      t = buildLook(look, color, lookOptions);
      templates.set(key, t);
    }
    return t;
  }

  // ---- level ---------------------------------------------------------------------------------
  function showLevel(scene: LevelScene): void {
    for (const l of live.values()) {
      l.view.destroy();
      l.ground?.destroy();
    }
    live.clear();
    bullets.clear();
    effects.clear();
    tiles?.solid.destroy({ children: true });
    tiles?.water.destroy({ children: true });
    const theme = themes[scene.theme] ?? Object.values(themes)[0];
    topView = scene.view === "top";
    aerial = scene.view === "aerial";
    flatView = scene.view === "flat";
    const plainFlat = flatView && !backgrounds[scene.background];
    backdrop.root.visible = !topView && !aerial && !plainFlat;
    backdrop.front.visible = !topView && !aerial && !plainFlat;
    topBackdrop.root.visible = topView;
    aerialSky.under.visible = aerialSky.high.visible = aerial;
    lowHolder.visible = groundShadows.visible = aerial;
    if (topView) topBackdrop.set(backgrounds[scene.background]);
    if (aerial) {
      aerialSky.set(backgrounds[scene.background]);
      tiles = new AerialTileLayer(scene.width, scene.height, scene.tiles, theme?.styles ?? {}, {
        bank: images,
        edges: style?.tiles?.edges ?? "cartoon",
      });
      world.addChildAt(tiles.solid, 0);
      world.addChildAt(tiles.water, 1);
      app.renderer.background.color = backgrounds[scene.background]?.sky[1] ?? "#0e0b18";
    } else if (flatView) {
      tiles = new FlatTileLayer(
        scene.width,
        scene.height,
        scene.tiles,
        theme?.styles ?? {},
        6,
        images,
      );
      world.addChildAt(tiles.solid, 0);
      world.addChild(tiles.water);
    } else if (topView) {
      tiles = new TopTileLayer(scene.width, scene.height, scene.tiles, theme?.styles ?? {}, images);
      // water's shimmer sits under the sprites in a top view: swimming is wading
      world.addChildAt(tiles.solid, 0);
      world.addChildAt(tiles.water, 1);
      app.renderer.background.color = theme?.styles["0"]?.fill ?? "#0e0b18";
    } else {
      tiles = new TileLayer(scene.width, scene.height, scene.tiles, theme?.styles ?? {}, {
        bank: images,
        ...(style?.tiles?.outline !== undefined ? { outline: style.tiles.outline } : {}),
        ...(style?.tiles?.highlight !== undefined ? { highlight: style.tiles.highlight } : {}),
      });
      world.addChildAt(tiles.solid, 0);
      world.addChild(tiles.water);
    }
    world.addChild(worldText);
    // decals lie on the tiles, under the sprites; `over` decals sit just above the sprites
    world.addChildAt(decals.ground, world.getChildIndex(spriteLayer));
    decals.set(scene.decals, templateFor);
    if (plainFlat) app.renderer.background.color = theme?.styles["0"]?.fill ?? "#14161f";
    else if (!topView && !aerial) app.renderer.background.color = 0x7fd0ff;
    if (!aerial && !plainFlat) backdrop.set(backgrounds[scene.background]);
    audio.music(scene.music);
    darkLevel = scene.dark;
    levelHeight = scene.height;
  }
  let darkLevel = false;
  let levelHeight = 18;

  // ---- text ----------------------------------------------------------------------------------
  interface TextSlot {
    node: Text;
    sig: string;
  }
  const screenTexts: TextSlot[] = [];
  const worldTexts: TextSlot[] = [];
  function textSlot(pool: TextSlot[], layer: Container, i: number): TextSlot {
    let s = pool[i];
    if (!s) {
      const node = new Text({
        text: "",
        style: { fontFamily: "system-ui, sans-serif", fontSize: 24, fill: 0xffffff },
      });
      layer.addChild(node);
      s = { node, sig: "" };
      pool[i] = s;
    }
    return s;
  }
  function drawTexts(texts: RenderFrame["texts"], zoom: number): void {
    let si = 0;
    let wi = 0;
    for (const t of texts) {
      const world = t.space === "world";
      const slot = world
        ? textSlot(worldTexts, worldText, wi++)
        : textSlot(screenTexts, textLayer, si++);
      const size = Math.round(t.size);
      const color = t.color ?? "#ffffff";
      const shown = t.chars !== undefined ? t.text.slice(0, t.chars) : t.text;
      const wrap = t.wrap ?? 1100;
      const sig = `${shown}|${size}|${color}|${t.anchor}|${wrap}|${t.role ?? ""}`;
      const node = slot.node;
      if (slot.sig !== sig) {
        slot.sig = sig;
        const look = textStyle(t, size, wrap, style);
        node.text = look.caps ? shown.toUpperCase() : shown;
        node.style = look.style;
      }
      node.anchor.set(t.anchor === "l" ? 0 : t.anchor === "r" ? 1 : 0.5, 0.5);
      node.scale.set(1);
      node.alpha = t.alpha ?? 1;
      node.visible = true;
      if (world) node.position.set(t.x * TILE_PX, t.y * TILE_PX);
      else node.position.set(t.x, t.y);
      void zoom;
    }
    shownScreen = si;
    for (let i = si; i < screenTexts.length; i++) screenTexts[i]!.node.visible = false;
    for (let i = wi; i < worldTexts.length; i++) worldTexts[i]!.node.visible = false;
  }

  let shownScreen = 0;

  // ---- text fits its panel ---------------------------------------------------------------------
  /**
   * Every screen text is measured with the font it is drawn in and must stay inside the panel
   * under it (the smallest HUD look that holds its anchor and is big enough to be a panel), or
   * inside the screen when it is on none. One that doesn't fit is shrunk to fit, down to 60%;
   * past that it is noted in `stats.textSpill`, which the walk fails on.
   */
  const panelBounds = new Map<string, { x: number; y: number; w: number; h: number }>();
  const spills = new Set<string>();
  const fitted = new Set<string>();
  const PAD = 3;
  function fitTexts(): void {
    const panels: { l: number; t: number; r: number; b: number; area: number; look: string }[] = [];
    for (const v of hudViews) {
      const root = v.view.root;
      if (!root.visible || root.alpha < 0.3) continue;
      let lb = panelBounds.get(v.look);
      if (!lb) {
        const b = root.getLocalBounds();
        lb = { x: b.x, y: b.y, w: b.width, h: b.height };
        panelBounds.set(v.look, lb);
      }
      const k = root.scale.x;
      const w = lb.w * k;
      const h = lb.h * k;
      // a box text sits in: not a highlight bar under one line, a plane or a marker
      if (w < 120 || h < 48) continue;
      const l = root.position.x + lb.x * k;
      const t = root.position.y + lb.y * k;
      panels.push({ l, t, r: l + w, b: t + h, area: w * h, look: v.look });
    }
    for (let i = 0; i < shownScreen; i++) {
      const node = screenTexts[i]!.node;
      if (!node.visible || node.alpha < 0.05 || !node.text) continue;
      const x = node.position.x;
      const y = node.position.y;
      // a text scrolling in or out (the credits) is not fitted while it is off the screen
      if (y < 0 || y > HEIGHT) continue;
      let box = { l: 0, t: 0, r: WIDTH, b: HEIGHT, look: "" };
      let best = Infinity;
      for (const p of panels)
        if (
          x > p.l + PAD * 2 &&
          x < p.r - PAD * 2 &&
          y > p.t + PAD &&
          y < p.b - PAD &&
          p.area < best
        ) {
          best = p.area;
          box = p;
        }
      const w = node.width;
      const h = node.height;
      if (w <= 0 || h <= 0) continue;
      const ax = node.anchor.x;
      // room each side of the anchor, inside the box less a small margin
      const left = x - box.l - PAD;
      const right = box.r - x - PAD;
      const roomW = ax === 0 ? right : ax === 1 ? left : 2 * Math.min(left, right);
      // on the open screen only the width counts: a line may pass the top or the bottom edge
      const roomH =
        best === Infinity ? Infinity : 2 * Math.min(y - box.t - PAD / 2, box.b - y - PAD / 2);
      const k = Math.max(0, Math.min(1, roomW / w, roomH / h));
      if (k >= 1) continue;
      node.scale.set(Math.max(0.6, k));
      if (fitted.size < 80) {
        fitted.add(`${Math.round(k * 100)}% "${node.text.slice(0, 40)}"`);
        stats.textFitted = [...fitted];
      }
      if (k < 0.6 && spills.size < 40) {
        const where = best === Infinity ? "the screen" : `its panel (${box.look})`;
        spills.add(`"${node.text.slice(0, 40)}" overruns ${where} (needs ${Math.round(100 / k)}%)`);
        stats.textSpill = [...spills];
      }
    }
  }

  // ---- hud -----------------------------------------------------------------------------------
  const hudViews: { view: LookView; look: string }[] = [];
  function drawHud(icons: RenderFrame["hud"]): void {
    let n = 0;
    for (const icon of icons) {
      const tpl = templateFor(icon.look, undefined);
      if (!tpl) continue;
      let v = hudViews[n];
      if (!v || v.look !== icon.look) {
        // a new look takes the old one's place in the drawing order, so icons later in the list
        // (a cursor over a panel) stay on top
        const at = v ? hudIcons.getChildIndex(v.view.root) : hudIcons.children.length;
        v?.view.destroy();
        v = { view: new LookView(tpl), look: icon.look };
        hudViews[n] = v;
        hudIcons.addChildAt(v.view.root, Math.min(at, hudIcons.children.length));
      }
      const s = icon.scale ?? 1;
      v.view.root.visible = true;
      v.view.root.scale.set(s);
      // icons are placed by their centre; looks stand on their feet
      v.view.root.position.set(icon.x, icon.y + (tpl.look.size[1] * TILE_PX * s) / 2);
      v.view.root.alpha = icon.alpha ?? 1;
      v.view.update("idle", seconds);
      n++;
    }
    for (let i = n; i < hudViews.length; i++) hudViews[i]!.view.root.visible = false;
  }

  // ---- sprites -------------------------------------------------------------------------------
  function drawSprites(sprites: readonly SceneSprite[]): void {
    frameNo++;
    let drawn = 0;
    for (const s of sprites) {
      const tpl = templateFor(s.look, s.tint);
      if (!tpl) continue;
      let l = live.get(s.id);
      if (!l || l.look !== s.look || l.tint !== (s.tint ?? "")) {
        l?.view.destroy();
        const view = new LookView(tpl);
        (s.screen ? screenSprites : spriteLayer).addChild(view.root);
        l = { view, look: s.look, tint: s.tint ?? "", seen: frameNo, screen: s.screen === true };
        if (tpl.look.shadow) {
          const w = tpl.look.size[0] * TILE_PX;
          const sh = new Graphics()
            .ellipse(0, 0, w * 0.9, 5)
            .fill({ color: "#000000", alpha: 0.18 });
          view.root.addChildAt(sh, 0);
          l.shadow = sh;
        }
        live.set(s.id, l);
      }
      l.seen = frameNo;
      const r = l.view.root;
      if ((s.screen === true) !== (l.screen === true)) {
        (s.screen ? screenSprites : spriteLayer).addChild(r);
        l.screen = s.screen === true;
      }
      if (s.screen) r.position.set(s.x, s.y);
      else r.position.set(s.x * TILE_PX, s.y * TILE_PX);
      r.rotation = s.rot ?? 0;
      r.scale.set((s.sx ?? 1) * (s.flip ? -1 : 1), s.sy ?? 1);
      r.alpha = s.alpha ?? 1;
      r.zIndex = s.z ?? 0;
      r.visible = true;
      const state = s.state ?? "idle";
      const at = s.t ?? seconds;
      l.view.update(state, at);
      // a hit flash: a white silhouette over the sprite
      if (s.flash && s.flash > 0.01) {
        if (!l.flash) {
          const t = silhouetteFor(s.look, flash.color);
          if (t) {
            l.flash = new LookView(t);
            r.addChild(l.flash.root);
          }
        }
        if (l.flash) {
          l.flash.root.visible = true;
          l.flash.root.alpha = s.flash * flash.alpha;
          l.flash.update(state, at);
        }
      } else if (l.flash) l.flash.root.visible = false;
      // a shadow on the ground, further off the higher it flies
      if (aerial && s.lift && s.lift > 0) {
        if (!l.ground) {
          const t = silhouetteFor(s.look, "#120a24");
          if (t) {
            l.ground = new LookView(t);
            groundShadows.addChild(l.ground.root);
          }
        }
        if (l.ground) {
          const g = l.ground.root;
          g.visible = true;
          g.position.set((s.x + s.lift * 0.32) * TILE_PX, (s.y + s.lift * 0.55) * TILE_PX);
          g.rotation = r.rotation;
          g.scale.set(r.scale.x * 0.9, r.scale.y * 0.9);
          g.alpha = s.alpha ?? 1;
          l.ground.update(state, at);
        }
      } else if (l.ground) l.ground.root.visible = false;
      drawn++;
    }
    for (const [id, l] of live) {
      if (l.seen !== frameNo) {
        l.view.destroy();
        l.ground?.destroy();
        live.delete(id);
      }
    }
    stats.sprites = sprites.length;
    stats.drawn = drawn;
  }

  // ---- overlay -------------------------------------------------------------------------------
  function drawOverlay(o: RenderFrame["overlay"]): void {
    shade.clear();
    if (o.fade > 0.001)
      shade.rect(0, 0, WIDTH, HEIGHT).fill({ color: "#1a1030", alpha: Math.min(1, o.fade) });
    else if (o.dim > 0.001)
      shade.rect(0, 0, WIDTH, HEIGHT).fill({ color: "#1a1030", alpha: Math.min(0.9, o.dim) });
    dark.clear();
    glow.clear();
    darkSprite.visible = darkLevel && topView;
    if (darkLevel && topView) {
      const lights = o.lights ?? (o.light ? [o.light] : []);
      const cam = world.position;
      const sc = world.scale.x;
      darkBase.alpha = 0.88;
      while (lightSprites.length < lights.length) {
        const sp = new Sprite(lightTexture);
        sp.anchor.set(0.5);
        sp.blendMode = "erase";
        lightSprites.push(sp);
        darkScene.addChild(sp);
      }
      lightSprites.forEach((sp, i) => {
        const l = lights[i];
        sp.visible = !!l;
        if (!l) return;
        const flick =
          "flicker" in l && l.flicker
            ? 1 - l.flicker * 0.18 * (0.5 + 0.5 * Math.sin(seconds * 19 + l.x * 3.1 + l.y))
            : 1;
        const rr = l.r * TILE_PX * sc * flick;
        sp.position.set((l.x * TILE_PX * sc + cam.x) / 2, (l.y * TILE_PX * sc + cam.y) / 2);
        sp.width = sp.height = rr * 1.1;
        const sx = l.x * TILE_PX * sc + cam.x;
        const sy = l.y * TILE_PX * sc + cam.y;
        glow.circle(sx, sy, rr * 0.75).fill({ color: "#ffb24d", alpha: 0.07 });
        glow.circle(sx, sy, rr * 0.4).fill({ color: "#ffd9a0", alpha: 0.06 });
      });
      app.renderer.render({ container: darkScene, target: darkTexture, clear: true });
    } else if (darkLevel) {
      const lights = o.lights ?? (o.light ? [o.light] : []);
      const cam = world.position;
      const sc = world.scale.x;
      dark
        .rect(-80, -80, WIDTH + 160, HEIGHT + 160)
        .fill({ color: "#080614", alpha: topView ? 0.88 : 0.9 });
      for (const l of lights) {
        const flick =
          "flicker" in l && l.flicker
            ? 1 - l.flicker * 0.18 * (0.5 + 0.5 * Math.sin(seconds * 19 + l.x * 3.1 + l.y))
            : 1;
        const sx = l.x * TILE_PX * sc + cam.x;
        const sy = l.y * TILE_PX * sc + cam.y;
        const rr = l.r * TILE_PX * sc * flick;
        dark.circle(sx, sy, rr * 0.8).cut();
        glow.circle(sx, sy, rr * 0.75).fill({ color: "#ffb24d", alpha: 0.07 });
        glow.circle(sx, sy, rr * 0.4).fill({ color: "#ffd9a0", alpha: 0.06 });
      }
    }
  }

  // ---- frame ---------------------------------------------------------------------------------
  function showFrame(frame: RenderFrame): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;
    seconds += dt;
    const zoom = frame.camera.zoom || 1;
    const shake = frame.camera.shake;
    const jx = shake ? (Math.random() - 0.5) * shake * TILE_PX * 0.6 : 0;
    const jy = shake ? (Math.random() - 0.5) * shake * TILE_PX * 0.6 : 0;
    world.scale.set(zoom);
    world.position.set(
      -frame.camera.x * TILE_PX * zoom + jx,
      -frame.camera.y * TILE_PX * zoom + jy,
    );
    backdrop.update(
      frame.camera.x,
      frame.camera.y,
      seconds,
      zoom,
      Math.max(0, levelHeight - 18 / zoom),
    );
    if (topView) topBackdrop.update(frame.camera.x, frame.camera.y, seconds, zoom);
    if (aerial) {
      aerialSky.update(frame.camera.x, frame.camera.y, seconds, zoom);
      // the low layers live in screen space inside the world's sprite layer
      lowHolder.scale.set(1 / zoom);
      lowHolder.position.set(-world.position.x / zoom, -world.position.y / zoom);
    }
    if (tiles) {
      for (const e of frame.tileEdits) tiles.setTile(e.x, e.y, e.code);
      tiles.update(frame.camera.x, frame.camera.y, seconds);
    }
    decals.update(
      frame.camera.x,
      frame.camera.y,
      frame.camera.x + WIDTH / TILE_PX / zoom,
      frame.camera.y + HEIGHT / TILE_PX / zoom,
    );
    drawPanels(frame);
    drawSprites(frame.sprites);
    bullets.draw(frame.bullets);
    stats.bullets = bullets.drawn;
    stats.mostBullets = Math.max(stats.mostBullets, bullets.drawn);
    if (bullets.empty.size !== stats.emptyBullets.length) stats.emptyBullets = [...bullets.empty];
    for (const e of frame.effects) effects.spawn(e);
    effects.update(dt);
    drawTexts(frame.texts, zoom);
    drawHud(frame.hud);
    fitTexts();
    drawOverlay(frame.overlay);
    if (pixelTexture) app.renderer.render({ container: pixelRoot, target: pixelTexture });
    for (const s of frame.sounds) audio.play(s);
    if (frame.music !== undefined) audio.music(frame.music);
    if (frame.musicTime !== undefined) audio.sync?.(frame.musicTime);
  }

  // ---- panels and bars (session 14b) ---------------------------------------------------------
  function drawPanels(frame: RenderFrame): void {
    screenPanels.clear();
    worldPanels.clear();
    for (const p of frame.panels ?? []) {
      const world = p.space === "world";
      const g = world ? worldPanels : screenPanels;
      const k = world ? TILE_PX : 1;
      const x = p.x * k;
      const y = p.y * k;
      const w = p.w * k;
      const h = p.h * k;
      const r = (p.radius ?? 0) * k;
      if (r > 0) g.roundRect(x, y, w, h, r);
      else g.rect(x, y, w, h);
      g.fill({ color: p.color, alpha: p.alpha ?? 1 });
      if (p.border && (p.borderWidth ?? 2) > 0) {
        if (r > 0) g.roundRect(x, y, w, h, r);
        else g.rect(x, y, w, h);
        g.stroke({ color: p.border, width: p.borderWidth ?? 2, alpha: p.alpha ?? 1 });
      }
    }
    for (const b of frame.bars ?? []) {
      const world = b.space === "world";
      const g = world ? worldPanels : screenPanels;
      const k = world ? TILE_PX : 1;
      const x = b.x * k;
      const y = b.y * k;
      const w = b.w * k;
      const h = b.h * k;
      const r = Math.min(h / 2, 6);
      g.roundRect(x, y, w, h, r).fill({ color: b.back ?? "#000000", alpha: b.back ? 1 : 0.45 });
      const fw = Math.max(0, Math.min(1, b.value)) * w;
      if (fw > 0.5) g.roundRect(x, y, fw, h, Math.min(r, fw / 2)).fill({ color: b.color });
    }
  }

  return {
    showLevel,
    showFrame,
    canvas: app.canvas,
    audio,
    stats,
    images,
    problems,
    destroy() {
      audio.stop();
      bullets.destroy();
      app.destroy(true, { children: true });
    },
  };
}
