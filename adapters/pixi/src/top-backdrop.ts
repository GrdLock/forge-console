/**
 * The backdrop of a top-down level, seen through open sky (a cloud island's edges and holes):
 * the sky's colour, then layers that tile in both directions and slide with the camera by their
 * `factor` (less is further away), so the land far below and the clouds between move at their own
 * pace. Kinds drawn here: `valley` (fields, a river, woods and villages from far above), `clouds`
 * (puffs that drift by `speed`) and `cloudbank` (a soft sea of cloud). Others are ignored.
 */
import {
  Container,
  FillGradient,
  Graphics,
  Rectangle,
  type Renderer,
  Sprite,
  type Texture,
} from "pixi.js";
import type { BackgroundsFile } from "@forge/game-lib";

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

/** Draws one repeat (P x P) of a layer; things near an edge are drawn again across it. */
export function drawLayer(g: Graphics, layer: Layer): void {
  const r = rand((layer.seed ?? 1) + 11);
  const c = layer.color;
  const alpha = layer.alpha ?? 1;
  const wrap = (fn: (ox: number, oy: number) => void) => {
    for (const ox of [-P, 0, P]) for (const oy of [-P, 0, P]) fn(ox, oy);
  };
  if (layer.kind === "valley") {
    // fields in a patchwork, hedgerows between them
    const n = 8;
    const s = P / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const t = r() * 0.5 - 0.25;
        const tint = r() > 0.82 ? shade("#d8c25a", t * 0.5) : shade(c, t);
        g.rect(i * s, j * s, s, s).fill({ color: tint, alpha });
        g.rect(i * s, j * s, s, 2).fill({ color: shade(c, -0.35), alpha: alpha * 0.6 });
        g.rect(i * s, j * s, 2, s).fill({ color: shade(c, -0.35), alpha: alpha * 0.6 });
        if (r() > 0.6)
          for (let k = 0; k < 4; k++)
            g.rect(i * s + 6, j * s + 8 + k * (s / 4), s - 12, 2).fill({
              color: shade(c, -0.15),
              alpha: alpha * 0.5,
            });
      }
    // woods: clumps of tiny trees
    for (let k = 0; k < 7; k++) {
      const wx = r() * P;
      const wy = r() * P;
      for (let i = 0; i < 14; i++) {
        const tx = wx + (r() - 0.5) * 90;
        const ty = wy + (r() - 0.5) * 70;
        wrap((ox, oy) =>
          g.circle(tx + ox, ty + oy, 5 + r() * 3).fill({ color: shade(c, -0.4), alpha }),
        );
      }
    }
    // a river winding through, top to bottom so it tiles
    const x0 = r() * P;
    const pts: number[] = [];
    for (let y = 0; y <= P; y += 32) pts.push(x0 + Math.sin((y / P) * Math.PI * 2) * 120, y);
    for (const ox of [-P, 0, P]) {
      g.moveTo(pts[0]! + ox, pts[1]!);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]! + ox, pts[i + 1]!);
      g.stroke({ color: "#5aa6d8", width: 14, alpha });
      g.moveTo(pts[0]! + ox, pts[1]!);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]! + ox, pts[i + 1]!);
      g.stroke({ color: "#9ad2f0", width: 4, alpha: alpha * 0.7 });
    }
    // villages: a few roofs
    for (let k = 0; k < 4; k++) {
      const vx = r() * P;
      const vy = r() * P;
      for (let i = 0; i < 5; i++)
        g.rect(vx + (r() - 0.5) * 50, vy + (r() - 0.5) * 40, 7, 5).fill({
          color: "#c0603e",
          alpha,
        });
    }
    return;
  }
  if (layer.kind === "clouds" || layer.kind === "cloudbank") {
    const bank = layer.kind === "cloudbank";
    const count = bank ? 26 : 9;
    for (let k = 0; k < count; k++) {
      const cx = r() * P;
      const cy = r() * P;
      const size = bank ? 70 + r() * 60 : 40 + r() * 50;
      const puffs = bank ? 5 : 6;
      const parts: [number, number, number][] = [];
      for (let i = 0; i < puffs; i++)
        parts.push([
          cx + (i - puffs / 2) * size * 0.5,
          cy + (r() - 0.5) * size * 0.4,
          size * (0.5 + r() * 0.35),
        ]);
      wrap((ox, oy) => {
        for (const [px, py, pr] of parts)
          g.circle(px + ox, py + oy + pr * 0.25, pr).fill({
            color: shade(c, -0.12),
            alpha: alpha * 0.6,
          });
        for (const [px, py, pr] of parts) g.circle(px + ox, py + oy, pr).fill({ color: c, alpha });
        for (const [px, py, pr] of parts)
          g.circle(px + ox - pr * 0.25, py + oy - pr * 0.3, pr * 0.45).fill({
            color: "#ffffff",
            alpha: alpha * 0.5,
          });
      });
    }
  }
}

interface View {
  readonly def: Layer;
  readonly node: Container;
}

export class TopBackdrop {
  readonly root = new Container();
  private readonly sky = new Graphics();
  private views: View[] = [];
  private textures: Texture[] = [];

  constructor(private readonly renderer: Renderer) {}

  set(def: BackgroundsFile[string] | undefined): void {
    for (const v of this.views) v.node.destroy({ children: true });
    this.views = [];
    for (const t of this.textures) t.destroy(true);
    this.textures = [];
    this.root.removeChildren();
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
    this.root.addChild(this.sky);
    for (const layer of def?.layers ?? []) {
      if (layer.kind !== "valley" && layer.kind !== "clouds" && layer.kind !== "cloudbank")
        continue;
      const node = new Container();
      // drawn once into a texture, then three across and two down cover the screen however the
      // repeat falls (thousands of soft shapes a frame would be far too slow on a small GPU)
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
      this.root.addChild(node);
      this.views.push({ def: layer, node });
    }
  }

  update(camXTiles: number, camYTiles: number, t: number, zoom: number): void {
    const px = 40 * zoom;
    for (const v of this.views) {
      const f = v.def.factor;
      const drift = (v.def.speed ?? 0) * t * 12;
      const x = -(camXTiles * px * f + drift);
      const y = -(camYTiles * px * f + drift * 0.3);
      v.node.x = (((x % P) + P) % P) - P;
      v.node.y = (((y % P) + P) % P) - P;
    }
  }
}
