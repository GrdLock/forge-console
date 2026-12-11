/**
 * Parallax backgrounds drawn from a few numbers (`backgrounds.json`): a sky gradient and layers
 * of hills, mountains, clouds, trees, waves and so on, each scrolling at its own speed.
 */
import { Container, FillGradient, Graphics } from "pixi.js";
import type { BackgroundsFile } from "@forge/game-lib";

const W = 1280;
const H = 720;
/** One repeat of a layer: wider than the screen so it can tile. */
const PERIOD = 1920;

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

function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, "0")).join("")}`;
}

function drawLayer(g: Graphics, layer: Layer): void {
  const r = rand((layer.seed ?? 1) + 7);
  const base = (layer.y ?? 0.9) * H;
  const color = layer.color;
  switch (layer.kind) {
    case "hills": {
      const a = 40 + r() * 30;
      const p = 0.004 + r() * 0.003;
      g.moveTo(0, H);
      for (let x = 0; x <= PERIOD; x += 24) {
        const y =
          base -
          70 -
          a * Math.sin(x * p * 2 * Math.PI * (PERIOD / 2000) + 1) -
          28 * Math.sin(x * 0.017 + a);
        g.lineTo(x, y);
      }
      g.lineTo(PERIOD, H).closePath().fill(color);
      break;
    }
    case "mountains": {
      let x = -60;
      while (x < PERIOD + 60) {
        const w = 220 + r() * 220;
        const h = 170 + r() * 190;
        g.poly([x, H, x + w / 2, base - h, x + w, H]).fill(color);
        g.poly([
          x + w / 2 - w * 0.12,
          base - h + h * 0.22,
          x + w / 2,
          base - h,
          x + w / 2 + w * 0.12,
          base - h + h * 0.22,
          x + w / 2,
          base - h + h * 0.16,
        ]).fill({ color: "#ffffff", alpha: 0.85 });
        x += w * 0.6;
      }
      break;
    }
    case "trees": {
      for (let x = 20; x < PERIOD; x += 70 + r() * 90) {
        const h = 90 + r() * 120;
        g.rect(x - 6, base - h * 0.4, 12, h * 0.4 + 4).fill(color);
        g.circle(x, base - h * 0.6, 34 + r() * 22).fill(color);
        g.circle(x - 24, base - h * 0.42, 24).fill(color);
        g.circle(x + 24, base - h * 0.42, 24).fill(color);
      }
      g.rect(0, base - 2, PERIOD, H).fill(color);
      break;
    }
    case "waves": {
      g.moveTo(0, H);
      for (let x = 0; x <= PERIOD; x += 16)
        g.lineTo(
          x,
          base - 30 + Math.sin(x * 0.02 + (layer.seed ?? 0)) * 14 + Math.sin(x * 0.05) * 5,
        );
      g.lineTo(PERIOD, H)
        .closePath()
        .fill({ color, alpha: layer.alpha ?? 0.85 });
      g.moveTo(0, base - 30);
      for (let x = 0; x <= PERIOD; x += 16)
        g.lineTo(
          x,
          base - 30 + Math.sin(x * 0.02 + (layer.seed ?? 0)) * 14 + Math.sin(x * 0.05) * 5,
        );
      g.stroke({ color: "#ffffff", width: 3, alpha: 0.6 });
      break;
    }
    case "clouds": {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const cx = (i / n) * PERIOD + r() * 120;
        const cy = base * (0.4 + r() * 1.3) + 20;
        const s = 0.8 + r() * 0.9;
        const a = layer.alpha ?? 1;
        for (const [dx, dy, rr] of [
          [-50, 8, 30],
          [0, -6, 42],
          [52, 6, 32],
          [18, 14, 34],
          [-22, 16, 30],
        ] as const) {
          g.circle(cx + dx * s, cy + dy * s, rr * s).fill({ color, alpha: a });
        }
        g.ellipse(cx, cy + 22 * s, 82 * s, 20 * s).fill({ color, alpha: a });
      }
      break;
    }
    case "stars": {
      for (let i = 0; i < 90; i++) {
        const sz = 1 + r() * 2.2;
        g.circle(r() * PERIOD, r() * H * (layer.y ?? 0.5) * 1.6, sz).fill({
          color,
          alpha: (layer.alpha ?? 1) * (0.4 + r() * 0.6),
        });
      }
      break;
    }
    case "crystals": {
      for (let x = 0; x < PERIOD; x += 60 + r() * 90) {
        const h = 110 + r() * 200;
        const w = 40 + r() * 50;
        g.poly([x, H, x + w * 0.2, base - h, x + w * 0.5, base - h * 0.6, x + w, H]).fill(color);
        g.poly([x + w * 0.2, base - h, x + w * 0.5, base - h * 0.6, x + w * 0.4, H]).fill({
          color: lighten(color, 0.3),
          alpha: 0.6,
        });
      }
      break;
    }
    case "cloudbank": {
      for (let x = -40; x < PERIOD + 80; x += 90) {
        g.circle(x, base + 10 + Math.sin(x * 0.03) * 12, 70 + r() * 40).fill({
          color,
          alpha: layer.alpha ?? 1,
        });
      }
      g.rect(0, base + 20, PERIOD, H).fill({ color, alpha: layer.alpha ?? 1 });
      break;
    }
    case "lighthouse": {
      const x = 560;
      g.poly([x - 26, base, x - 16, base - 230, x + 16, base - 230, x + 26, base]).fill(color);
      g.rect(x - 14, base - 150, 28, 22).fill("#e04c4c");
      g.rect(x - 12, base - 90, 24, 18).fill("#e04c4c");
      g.rect(x - 20, base - 255, 40, 28).fill("#ffe27a");
      g.poly([x - 26, base - 255, x, base - 290, x + 26, base - 255]).fill("#e04c4c");
      break;
    }
    default:
      break;
  }
}

interface LayerView {
  readonly def: Layer;
  readonly node: Container;
  readonly copies: Graphics[];
}

export class Backdrop {
  readonly root = new Container();
  private readonly sky = new Graphics();
  private readonly layers: LayerView[] = [];
  private readonly overlay = new Graphics();
  private overlayKind: "rain" | "snow" | "sun" | null = null;
  private weather: { x: number; y: number; v: number; s: number }[] = [];

  constructor() {
    this.root.addChild(this.sky);
  }

  set(def: BackgroundsFile[string] | undefined): void {
    for (const l of this.layers) l.node.destroy({ children: true });
    this.layers.length = 0;
    this.overlay.clear();
    this.overlayKind = null;
    this.weather = [];
    this.sky.clear();
    const [top, bottom] = def?.sky ?? ["#7fd0ff", "#e6f8ff"];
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
    this.root.removeChildren();
    this.root.addChild(this.sky);
    for (const layer of def?.layers ?? []) {
      if (layer.kind === "rain" || layer.kind === "snow") {
        this.overlayKind = layer.kind;
        const r = rand((layer.seed ?? 1) + 3);
        this.weather = Array.from({ length: layer.kind === "rain" ? 90 : 70 }, () => ({
          x: r() * W,
          y: r() * H,
          v: 0.6 + r() * 0.8,
          s: 1 + r() * 2,
        }));
        this.layers.push({ def: layer, node: new Container(), copies: [] });
        continue;
      }
      if (layer.kind === "sun") {
        const g = new Graphics();
        const cx = W * 0.82;
        const cy = (layer.y ?? 0.2) * H;
        for (const [rad, a] of [
          [120, 0.1],
          [90, 0.16],
          [64, 0.3],
        ] as const)
          g.circle(cx, cy, rad).fill({ color: layer.color, alpha: a * (layer.alpha ?? 1) });
        g.circle(cx, cy, 44).fill({ color: layer.color, alpha: layer.alpha ?? 1 });
        const node = new Container();
        node.addChild(g);
        this.root.addChild(node);
        this.layers.push({ def: layer, node, copies: [] });
        continue;
      }
      const node = new Container();
      const copies = [new Graphics(), new Graphics()];
      for (const c of copies) {
        drawLayer(c, layer);
        node.addChild(c);
      }
      copies[1]!.x = PERIOD;
      this.root.addChild(node);
      this.layers.push({ def: layer, node, copies });
    }
    this.root.addChild(this.overlay);
  }

  update(camXTiles: number, camYTiles: number, t: number): void {
    for (const l of this.layers) {
      const f = l.def.factor;
      if (l.copies.length === 0) continue;
      const drift = (l.def.speed ?? 0) * t * 12;
      const x = -(camXTiles * 40 * f + drift);
      const wrapped = ((x % PERIOD) + PERIOD) % PERIOD;
      l.node.x = wrapped - PERIOD;
      l.node.y =
        -camYTiles * 40 * f * 0.35 +
        (l.def.kind === "waves" ? Math.sin(t * 1.3 + (l.def.seed ?? 0)) * 5 : 0);
      l.copies[0]!.x = 0;
      l.copies[1]!.x = PERIOD;
      // a third copy isn't needed: PERIOD > screen width
    }
    if (this.overlayKind) {
      const g = this.overlay.clear();
      const layer = this.layers.find((l) => l.def.kind === this.overlayKind)!.def;
      for (const p of this.weather) {
        const speed = (layer.speed ?? 8) * 22;
        p.y += p.v * speed * (1 / 60);
        p.x +=
          (this.overlayKind === "rain" ? -p.v * 4 : Math.sin(t + p.s) * 0.6) * (1 / 60) * 60 * 0.3;
        if (p.y > H) {
          p.y = -10;
          p.x = (p.x + 531) % W;
        }
        if (this.overlayKind === "rain") {
          g.moveTo(p.x, p.y)
            .lineTo(p.x - 4, p.y + 16 * p.v)
            .stroke({ color: layer.color, width: 2, alpha: layer.alpha ?? 0.7 });
        } else g.circle(p.x, p.y, p.s).fill({ color: layer.color, alpha: layer.alpha ?? 0.85 });
      }
    }
  }
}
