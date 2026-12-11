/**
 * Draws dog-race scenes with PixiJS 8: the only file in the spike that touches the engine (its
 * own lint area). It knows looks ("dog", "car", "bone") and text slots, never the race rules.
 * Shapes only, no art: session 15 brings generated sprites.
 */
import "pixi.js/unsafe-eval"; // Pixi without eval, so the page can forbid it (decision 2)
import { Application, Container, Graphics, Text } from "pixi.js";
import type { Scene, SceneSprite, TextSlot, TrackShape } from "../src/scene.ts";
import { type TextTable, formatText } from "../src/text.ts";

export const WIDTH = 1280;
export const HEIGHT = 720;
/** Shapes are drawn at 10 units a metre so small circles stay round when zoomed. */
const K = 10;

export interface Renderer {
  setTrack(shape: TrackShape): void;
  draw(scene: Scene): void;
  readonly canvas: HTMLCanvasElement;
}

export async function createRenderer(host: HTMLElement, table: TextTable): Promise<Renderer> {
  const app = new Application();
  await app.init({
    width: WIDTH,
    height: HEIGHT,
    background: 0x5d9b45,
    antialias: true,
    preference: "webgl",
  });
  host.appendChild(app.canvas);

  const world = new Container();
  const ground = new Container();
  const bonesLayer = new Container();
  const racersLayer = new Container();
  world.addChild(ground, bonesLayer, racersLayer);
  const hud = new Container();
  app.stage.addChild(world, hud);

  const sprites = new Map<string, Container>();
  const minimap = new Container();
  const minimapDots = new Map<string, Graphics>();
  let mapScale = 1;
  let mapOrigin = { x: 0, y: 0 };

  const style = (size: number, align: "left" | "right" | "center" = "left") => ({
    fontFamily: "system-ui, sans-serif",
    fontSize: size,
    fontWeight: "bold" as const,
    fill: 0xffffff,
    align,
    stroke: { color: 0x1b2a14, width: Math.max(3, size / 8) },
  });
  const slots: Record<TextSlot, Text> = {
    "top-left": new Text({ text: "", style: style(30) }),
    "top-right": new Text({ text: "", style: style(30, "right") }),
    centre: new Text({ text: "", style: style(88, "center") }),
    results: new Text({ text: "", style: { ...style(34, "left"), lineHeight: 48 } }),
    bottom: new Text({ text: "", style: style(26, "center") }),
  };
  const resultsPanel = new Graphics()
    .roundRect(0, 0, 560, 360, 24)
    .fill({ color: 0x1b2a14, alpha: 0.8 });
  resultsPanel.position.set((WIDTH - 560) / 2, 150);
  slots["top-left"].position.set(24, 18);
  slots["top-right"].anchor.set(1, 0);
  slots["top-right"].position.set(WIDTH - 24, 18);
  slots.centre.anchor.set(0.5);
  slots.centre.position.set(WIDTH / 2, HEIGHT / 2 - 80);
  slots.results.position.set(resultsPanel.x + 40, resultsPanel.y + 28);
  slots.bottom.anchor.set(0.5, 1);
  slots.bottom.position.set(WIDTH / 2, HEIGHT - 20);
  hud.addChild(minimap, resultsPanel, ...Object.values(slots));

  function setTrack(shape: TrackShape): void {
    ground.removeChildren().forEach((c) => c.destroy());
    ground.addChild(drawTrack(shape));
    for (const s of sprites.values()) s.destroy();
    sprites.clear();
    bonesLayer.removeChildren();
    racersLayer.removeChildren();

    // Minimap in the bottom-left corner.
    minimap.removeChildren().forEach((c) => c.destroy());
    minimapDots.clear();
    const xs = shape.points.map((p) => p[0]);
    const ys = shape.points.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    mapScale = Math.min(220 / w, 130 / h);
    mapOrigin = { x: Math.min(...xs), y: Math.min(...ys) };
    const flat = shape.points.flatMap(([x, y]) => [
      (x - mapOrigin.x) * mapScale,
      (y - mapOrigin.y) * mapScale,
    ]);
    const back = new Graphics()
      .roundRect(-14, -14, w * mapScale + 28, h * mapScale + 28, 12)
      .fill({ color: 0x1b2a14, alpha: 0.5 });
    const line = new Graphics()
      .poly(flat, true)
      .stroke({ width: 5, color: 0xd8d8d8, join: "round" });
    minimap.addChild(back, line);
    minimap.position.set(30, HEIGHT - h * mapScale - 30);
  }

  function draw(scene: Scene): void {
    const { camera } = scene;
    world.scale.set(camera.zoom / K);
    world.position.set(WIDTH / 2 - camera.x * camera.zoom, HEIGHT / 2 - camera.y * camera.zoom);

    const seen = new Set<string>();
    for (const s of scene.sprites) {
      seen.add(s.id);
      let view = sprites.get(s.id);
      if (!view) {
        view = makeLook(s);
        sprites.set(s.id, view);
        (s.look === "bone" ? bonesLayer : racersLayer).addChild(view);
      }
      view.visible = true;
      view.position.set(s.x * K, s.y * K);
      view.rotation = s.angle;
      const glow = view.getChildByLabel("glow");
      if (glow) glow.alpha = (s.boost ?? 0) * 0.8;

      if (s.look !== "bone") {
        let dot = minimapDots.get(s.id);
        if (!dot) {
          dot = new Graphics()
            .circle(0, 0, s.player ? 7 : 5)
            .fill(s.tint)
            .stroke({ width: 2, color: s.player ? 0xffe14d : 0x000000 });
          minimapDots.set(s.id, dot);
          minimap.addChild(dot);
        }
        dot.position.set((s.x - mapOrigin.x) * mapScale, (s.y - mapOrigin.y) * mapScale);
      }
    }
    for (const [id, view] of sprites) if (!seen.has(id)) view.visible = false;

    // Text by slot: keys and numbers only, already checked by checkScene.
    const lines: Record<TextSlot, string[]> = {
      "top-left": [],
      "top-right": [],
      centre: [],
      results: [],
      bottom: [],
    };
    for (const t of scene.texts) lines[t.slot].push(formatText(table, t.key, t.args));
    for (const slot of Object.keys(slots) as TextSlot[]) {
      const text = lines[slot].join("\n");
      if (slots[slot].text !== text) slots[slot].text = text;
    }
    resultsPanel.visible = lines.results.length > 0;
  }

  return { setTrack, draw, canvas: app.canvas };
}

/** Grass, trees, kerbs, road, centre line and a chequered start line. */
function drawTrack(shape: TrackShape): Container {
  const c = new Container();
  const pts = shape.points.map(([x, y]) => [x * K, y * K] as const);
  const flat = pts.flatMap(([x, y]) => [x, y]);
  const W = shape.width * K;
  const g = new Graphics();

  // Trees, kept well off the road.
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const x = minX - 400 + rand() * (maxX - minX + 800);
    const y = minY - 400 + rand() * (maxY - minY + 800);
    let near = Infinity;
    for (let j = 0; j < pts.length; j += 3)
      near = Math.min(near, Math.hypot(pts[j]![0] - x, pts[j]![1] - y));
    if (near < W / 2 + 70) continue;
    const r = 25 + rand() * 30;
    g.circle(x + 8, y + 8, r).fill({ color: 0x000000, alpha: 0.2 });
    g.circle(x, y, r).fill(0x2f6b2a);
    g.circle(x - r * 0.3, y - r * 0.3, r * 0.5).fill(0x3f8a36);
  }

  // Kerbs: alternating red and white under the road's edge.
  const n = pts.length;
  for (let i = 0; i < n; i += 4) {
    const a = pts[i]!;
    const b = pts[(i + 4) % n]!;
    g.moveTo(a[0], a[1])
      .lineTo(b[0], b[1])
      .stroke({ width: W + 26, color: (i / 4) % 2 ? 0xffffff : 0xd8312f, cap: "round" });
  }
  g.poly(flat, true).stroke({ width: W, color: 0x666b73, join: "round" });
  for (let i = 0; i < n; i += 10) {
    const a = pts[i]!;
    const b = pts[(i + 5) % n]!;
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width: 4, color: 0xffffff, alpha: 0.6 });
  }
  c.addChild(g);

  const start = new Graphics();
  const sq = 13;
  const across = Math.ceil(W / sq);
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < across; k++) {
      start.rect(-row * sq, -W / 2 + k * sq, sq, sq).fill((row + k) % 2 ? 0x111111 : 0xffffff);
    }
  }
  start.position.set(shape.start.x * K, shape.start.y * K);
  start.rotation = shape.start.angle;
  c.addChild(start);
  return c;
}

/** One look, facing +x, in tenths of a metre. */
function makeLook(s: SceneSprite): Container {
  const c = new Container();
  const shadow = new Graphics()
    .ellipse(3, 4, s.look === "car" ? 22 : 13, s.look === "car" ? 12 : 8)
    .fill({ color: 0x000000, alpha: 0.25 });
  c.addChild(shadow);
  if (s.look === "bone") {
    const b = new Graphics();
    for (const [x, y] of [
      [-6, -2.5],
      [-6, 2.5],
      [6, -2.5],
      [6, 2.5],
    ] as const)
      b.circle(x, y, 2.6);
    b.rect(-6, -1.6, 12, 3.2);
    b.fill(s.tint).stroke({ width: 0.8, color: 0x8a7a55 });
    c.addChild(b);
    c.scale.set(1.3);
    return c;
  }
  const glow = new Graphics().ellipse(-8, 0, 20, 10).fill({ color: 0xffe14d, alpha: 0.7 });
  glow.label = "glow";
  glow.alpha = 0;
  c.addChild(glow);
  if (s.player) c.addChild(new Graphics().circle(0, 0, 17).stroke({ width: 2.5, color: 0xffe14d }));
  const dark = darken(s.tint);
  const g = new Graphics();
  if (s.look === "dog") {
    g.moveTo(-9, 0).lineTo(-15, 3).stroke({ width: 2.4, color: s.tint, cap: "round" }); // tail
    g.ellipse(-1, 0, 10, 5.5).fill(s.tint).stroke({ width: 0.8, color: dark }); // body
    g.ellipse(6, -4, 2.5, 1.5).fill(dark); // legs, a little
    g.ellipse(6, 4, 2.5, 1.5).fill(dark);
    g.ellipse(-6, -4, 2.5, 1.5).fill(dark);
    g.ellipse(-6, 4, 2.5, 1.5).fill(dark);
    g.circle(9.5, 0, 4.6).fill(s.tint).stroke({ width: 0.8, color: dark }); // head
    g.ellipse(8, -4, 2.8, 1.6).fill(dark); // ears
    g.ellipse(8, 4, 2.8, 1.6).fill(dark);
    g.circle(14, 0, 1.6).fill(0x222222); // nose
  } else {
    g.roundRect(-20, -9.5, 40, 19, 5).fill(s.tint).stroke({ width: 1, color: dark });
    for (const [x, y] of [
      [-12, -10.5],
      [-12, 10.5],
      [12, -10.5],
      [12, 10.5],
    ] as const) {
      g.roundRect(x - 4, y - 2, 8, 4, 1.5).fill(0x1a1a1a);
    }
    g.roundRect(2, -7, 8, 14, 2).fill(0x9fd3ff); // windscreen
    g.roundRect(-12, -7, 6, 14, 2).fill(0x7fb3df); // back window
    g.rect(17, -7, 3, 3).fill(0xfff4b0); // lights
    g.rect(17, 4, 3, 3).fill(0xfff4b0);
  }
  c.addChild(g);
  return c;
}

const darken = (rgb: number): number => {
  const f = (v: number) => Math.round(v * 0.55);
  return (f((rgb >> 16) & 255) << 16) | (f((rgb >> 8) & 255) << 8) | f(rgb & 255);
};
