/**
 * The layers of an aerial level (a shooter) at three depths, so the screen has real depth even
 * over open sea. *Under* layers are seen only through open sky (the sea far below, a valley, a
 * cloud bank, stars); *low* layers slide over the ground below the planes (mist banks, cloud
 * shadows); *high* layers pass above everything, faster than the ground (wisps of cloud). Each
 * layer is painted once into a texture that repeats both ways and moves with the camera by its
 * `factor` and drifts by its `speed`. A layer's `place` says its depth (default under).
 */
import {
  Container,
  FillGradient,
  Graphics,
  Rectangle,
  type Renderer,
  Sprite,
  type Texture,
  TilingSprite,
} from "pixi.js";
import type { BackgroundsFile } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";
import { drawLayer as drawTopLayer } from "./top-backdrop.ts";

const W = 1280;
const H = 720;
/** One repeat of a layer, in screen pixels, both ways. */
const P = 1024;

type Layer = BackgroundsFile[string]["layers"][number];

function rand(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const to = t > 0 ? 255 : 0;
  const a = Math.abs(t);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (to - ((n >> s) & 255)) * a);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Draws one repeat (P x P) of an aerial layer; things near an edge are drawn again across it. */
function drawLayer(g: Graphics, layer: Layer): void {
  const r = rand((layer.seed ?? 1) + 31);
  const c = layer.color;
  const alpha = layer.alpha ?? 1;
  const wrap = (fn: (ox: number, oy: number) => void) => {
    for (const ox of [-P, 0, P]) for (const oy of [-P, 0, P]) fn(ox, oy);
  };
  switch (layer.kind) {
    case "valley":
    case "clouds":
    case "cloudbank":
      drawTopLayer(g, layer);
      return;
    case "sea-far": {
      // the sea far below: a deep colour with slow swell bands and tiny islands
      g.rect(0, 0, P, P).fill({ color: c, alpha });
      for (let k = 0; k < 18; k++) {
        const y = (k / 18) * P + r() * 20;
        g.rect(0, y, P, 6 + r() * 10).fill({ color: shade(c, 0.12), alpha: alpha * 0.35 });
      }
      for (let k = 0; k < 60; k++) {
        const x = r() * P;
        const y = r() * P;
        g.ellipse(x, y, 4 + r() * 6, 1.2).fill({ color: "#ffffff", alpha: alpha * 0.3 });
      }
      for (let k = 0; k < 5; k++) {
        const x = r() * P;
        const y = r() * P;
        const s = 14 + r() * 26;
        wrap((ox, oy) => {
          g.ellipse(x + ox, y + oy, s + 5, s * 0.7 + 5).fill({ color: shade(c, 0.35), alpha });
          g.ellipse(x + ox, y + oy, s, s * 0.7).fill({ color: "#e8d9a0", alpha });
          g.ellipse(x + ox - s * 0.15, y + oy - s * 0.1, s * 0.6, s * 0.45).fill({
            color: "#6aa85a",
            alpha,
          });
        });
      }
      return;
    }
    case "stars": {
      g.rect(0, 0, P, P).fill({ color: c, alpha: 0 });
      for (let k = 0; k < 220; k++) {
        const x = r() * P;
        const y = r() * P;
        const big = r() > 0.92;
        g.circle(x, y, big ? 2.2 : 1 + r()).fill({
          color: r() > 0.8 ? "#ffe9a8" : "#ffffff",
          alpha: alpha * (0.4 + r() * 0.6),
        });
        if (big)
          g.poly([x - 6, y, x, y - 1, x + 6, y, x, y + 1]).fill({ color: "#ffffff", alpha: 0.6 });
      }
      return;
    }
    case "mist": {
      // long soft banks of mist, made of overlapping ellipses at low alpha
      for (let k = 0; k < 7; k++) {
        const x = r() * P;
        const y = r() * P;
        const len = 220 + r() * 260;
        wrap((ox, oy) => {
          for (let i = 0; i < 9; i++)
            g.ellipse(
              x + ox + (i - 4) * len * 0.11,
              y + oy + Math.sin(i) * 12,
              len * 0.16,
              34 + r() * 20,
            ).fill({
              color: c,
              alpha: alpha * 0.18,
            });
        });
      }
      return;
    }
    case "cloud-shadows": {
      for (let k = 0; k < 6; k++) {
        const x = r() * P;
        const y = r() * P;
        const s = 80 + r() * 90;
        wrap((ox, oy) => {
          for (let i = 0; i < 5; i++)
            g.ellipse(
              x + ox + (i - 2) * s * 0.45,
              y + oy + (r() - 0.5) * s * 0.3,
              s * 0.5,
              s * 0.36,
            ).fill({
              color: c,
              alpha: alpha * 0.16,
            });
        });
      }
      return;
    }
    case "high-clouds": {
      // a few big soft clouds, shaded underneath; drawn solid, the whole layer is see-through
      for (let k = 0; k < 4; k++) {
        const x = r() * P;
        const y = r() * P;
        const s = 60 + r() * 70;
        const puffs: [number, number, number][] = [];
        for (let i = 0; i < 6; i++)
          puffs.push([x + (i - 3) * s * 0.42, y + (r() - 0.5) * s * 0.35, s * (0.45 + r() * 0.35)]);
        wrap((ox, oy) => {
          for (const [px, py, pr] of puffs)
            g.circle(px + ox, py + oy + pr * 0.2, pr).fill(shade(c, -0.15));
          for (const [px, py, pr] of puffs) g.circle(px + ox, py + oy, pr).fill(c);
          for (const [px, py, pr] of puffs)
            g.circle(px + ox - pr * 0.25, py + oy - pr * 0.3, pr * 0.45).fill({
              color: "#ffffff",
              alpha: 0.6,
            });
        });
      }
      return;
    }
    default:
      return;
  }
}

interface View {
  readonly def: Layer;
  readonly node: Container;
  /** An `image` layer: one tiling sprite over the screen, repeating both ways. */
  readonly tiles?: TilingSprite;
  readonly scale?: number;
}

export class AerialSky {
  /** Behind the ground; shows only where the level is open sky. */
  readonly under = new Container();
  /** Over the ground, under the planes. */
  readonly low = new Container();
  /** Over everything in the world. */
  readonly high = new Container();
  private readonly sky = new Graphics();
  private views: View[] = [];
  private textures: Texture[] = [];

  constructor(
    private readonly renderer: Renderer,
    private readonly bank: ImageBank | null = null,
  ) {}

  set(def: BackgroundsFile[string] | undefined): void {
    for (const v of this.views) v.node.destroy({ children: true });
    this.views = [];
    for (const t of this.textures) t.destroy(true);
    this.textures = [];
    this.under.removeChildren();
    this.low.removeChildren();
    this.high.removeChildren();
    this.sky.clear();
    const [top, bottom] = def?.sky ?? ["#0e0b18", "#0e0b18"];
    const grad = new FillGradient({
      type: "linear",
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: top },
        { offset: 1, color: bottom },
      ],
      textureSpace: "local",
    });
    this.sky.rect(0, 0, W, H).fill(grad);
    this.under.addChild(this.sky);
    for (const layer of def?.layers ?? []) {
      if (layer.kind === "image") {
        const tex = layer.image ? this.bank?.whole(layer.image) : undefined;
        const entry = layer.image ? this.bank?.entry(layer.image) : undefined;
        if (!tex || !entry) continue;
        const node = new Container();
        const tiles = new TilingSprite({ texture: tex, width: W, height: H });
        tiles.alpha = layer.alpha ?? 1;
        node.addChild(tiles);
        const place = layer.place ?? "under";
        (place === "high" ? this.high : place === "low" ? this.low : this.under).addChild(node);
        this.views.push({ def: layer, node, tiles, scale: 40 / entry.scale });
        continue;
      }
      const known = [
        "valley",
        "clouds",
        "cloudbank",
        "sea-far",
        "stars",
        "mist",
        "cloud-shadows",
        "high-clouds",
      ];
      if (!known.includes(layer.kind)) continue;
      const node = new Container();
      const g = new Graphics();
      drawLayer(g, layer);
      const texture = this.renderer.generateTexture({
        target: g,
        frame: new Rectangle(0, 0, P, P),
        resolution: 0.5,
      });
      g.destroy();
      this.textures.push(texture);
      for (let i = 0; i < 6; i++) {
        const sp = new Sprite(texture);
        sp.width = P;
        sp.height = P;
        sp.x = (i % 3) * P;
        sp.y = Math.floor(i / 3) * P;
        node.addChild(sp);
      }
      const place =
        layer.place ??
        (layer.kind === "high-clouds"
          ? "high"
          : layer.kind === "mist" || layer.kind === "cloud-shadows"
            ? "low"
            : "under");
      // clouds above the craft never hide it: the layer as a whole stays mostly see-through
      if (layer.kind === "high-clouds") node.alpha = Math.min(0.42, layer.alpha ?? 1);
      (place === "high" ? this.high : place === "low" ? this.low : this.under).addChild(node);
      this.views.push({ def: layer, node });
    }
  }

  update(camXTiles: number, camYTiles: number, t: number, zoom: number): void {
    const px = 40 * zoom;
    for (const v of this.views) {
      const f = v.def.factor;
      const sp = v.def.speed ?? 0;
      // drift runs down the screen by default (the craft flies up), sideways a little
      const x = -(camXTiles * px * f + sp * t * 4);
      const y = -(camYTiles * px * f) + sp * t * 12;
      if (v.tiles) {
        // the image keeps its own pixels per tile, zoomed with the world
        v.tiles.tileScale.set((v.scale ?? 1) * zoom);
        v.tiles.tilePosition.set(x, y);
        continue;
      }
      v.node.x = (((x % P) + P) % P) - P;
      v.node.y = (((y % P) + P) % P) - P;
    }
  }
}
