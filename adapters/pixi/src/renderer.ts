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
import { type AudioSource, type GameAudio, createAudio } from "./audio.ts";
import { Backdrop } from "./background.ts";
import { Effects } from "./effects.ts";
import { LookView, TILE_PX, buildLook, type LookTemplate } from "./looks.ts";
import { TileLayer } from "./tiles.ts";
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
  readonly stats: { sprites: number; drawn: number };
  destroy(): void;
}

export interface PixiRendererOptions {
  readonly host: HTMLElement;
  readonly bundle: Bundle;
  readonly audio: AudioSource;
}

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
}

export async function createPixiRenderer(options: PixiRendererOptions): Promise<PixiRenderer> {
  const { host, bundle } = options;
  const looks = dataBySchema<LooksFile>(bundle, "looks");
  const themes = dataBySchema<TilesFile>(bundle, "tiles");
  const backgrounds = dataBySchema<BackgroundsFile>(bundle, "backgrounds");
  const audio = createAudio(options.audio);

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

  const backdrop = new Backdrop();
  const topBackdrop = new TopBackdrop(app.renderer);
  topBackdrop.root.visible = false;
  const world = new Container();
  const spriteLayer = new Container();
  spriteLayer.sortableChildren = true;
  const effects = new Effects();
  const worldText = new Container();
  const dark = new Graphics();
  const hudLayer = new Container();
  const hudIcons = new Container();
  const textLayer = new Container();
  const shade = new Graphics();
  let tiles: TileLayer | TopTileLayer | null = null;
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
  app.stage.addChild(
    backdrop.root,
    topBackdrop.root,
    world,
    backdrop.front,
    dark,
    darkSprite,
    glow,
    hudLayer,
    shade,
  );
  hudLayer.addChild(hudIcons, textLayer);
  world.addChild(spriteLayer, effects.root, worldText);

  const stats = { sprites: 0, drawn: 0 };
  const templates = new Map<string, LookTemplate>();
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
      t = buildLook(look, color);
      templates.set(key, t);
    }
    return t;
  }

  // ---- level ---------------------------------------------------------------------------------
  function showLevel(scene: LevelScene): void {
    for (const l of live.values()) l.view.destroy();
    live.clear();
    effects.clear();
    tiles?.solid.destroy({ children: true });
    tiles?.water.destroy({ children: true });
    const theme = themes[scene.theme] ?? Object.values(themes)[0];
    topView = scene.view === "top";
    backdrop.root.visible = !topView;
    backdrop.front.visible = !topView;
    topBackdrop.root.visible = topView;
    if (topView) topBackdrop.set(backgrounds[scene.background]);
    if (topView) {
      tiles = new TopTileLayer(scene.width, scene.height, scene.tiles, theme?.styles ?? {});
      // water's shimmer sits under the sprites in a top view: swimming is wading
      world.addChildAt(tiles.solid, 0);
      world.addChildAt(tiles.water, 1);
      app.renderer.background.color = theme?.styles["0"]?.fill ?? "#0e0b18";
    } else {
      tiles = new TileLayer(scene.width, scene.height, scene.tiles, theme?.styles ?? {});
      world.addChildAt(tiles.solid, 0);
      world.addChild(tiles.water);
    }
    world.addChild(worldText);
    if (!topView) app.renderer.background.color = 0x7fd0ff;
    backdrop.set(backgrounds[scene.background]);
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
      const sig = `${shown}|${size}|${color}|${t.anchor}|${wrap}`;
      const node = slot.node;
      if (slot.sig !== sig) {
        slot.sig = sig;
        node.text = shown;
        node.style = {
          fontFamily: "system-ui, 'Segoe UI', sans-serif",
          fontSize: size,
          fontWeight: "800",
          fill: color,
          align: t.anchor === "l" ? "left" : t.anchor === "r" ? "right" : "center",
          stroke: { color: "#2b2140", width: Math.max(3, size / 7), join: "round" },
          lineHeight: size * 1.2,
          wordWrap: true,
          wordWrapWidth: wrap,
        };
      }
      node.anchor.set(t.anchor === "l" ? 0 : t.anchor === "r" ? 1 : 0.5, 0.5);
      node.alpha = t.alpha ?? 1;
      node.visible = true;
      if (world) node.position.set(t.x * TILE_PX, t.y * TILE_PX);
      else node.position.set(t.x, t.y);
      void zoom;
    }
    for (let i = si; i < screenTexts.length; i++) screenTexts[i]!.node.visible = false;
    for (let i = wi; i < worldTexts.length; i++) worldTexts[i]!.node.visible = false;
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
        v?.view.destroy();
        v = { view: new LookView(tpl), look: icon.look };
        hudViews[n] = v;
        hudIcons.addChild(v.view.root);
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
        spriteLayer.addChild(view.root);
        l = { view, look: s.look, tint: s.tint ?? "", seen: frameNo };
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
      r.position.set(s.x * TILE_PX, s.y * TILE_PX);
      r.rotation = s.rot ?? 0;
      r.scale.set((s.sx ?? 1) * (s.flip ? -1 : 1), s.sy ?? 1);
      r.alpha = s.alpha ?? 1;
      r.zIndex = s.z ?? 0;
      r.visible = true;
      l.view.update(s.state ?? "idle", s.t ?? seconds);
      drawn++;
    }
    for (const [id, l] of live) {
      if (l.seen !== frameNo) {
        l.view.destroy();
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
    if (tiles) {
      for (const e of frame.tileEdits) tiles.setTile(e.x, e.y, e.code);
      tiles.update(frame.camera.x, frame.camera.y, seconds);
    }
    drawSprites(frame.sprites);
    for (const e of frame.effects) effects.spawn(e);
    effects.update(dt);
    drawTexts(frame.texts, zoom);
    drawHud(frame.hud);
    drawOverlay(frame.overlay);
    for (const s of frame.sounds) audio.play(s);
  }

  return {
    showLevel,
    showFrame,
    canvas: app.canvas,
    audio,
    stats,
    destroy() {
      audio.stop();
      app.destroy(true, { children: true });
    },
  };
}
