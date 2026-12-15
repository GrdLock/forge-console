/**
 * Parallax backgrounds drawn from a few numbers (`backgrounds.json`): a sky gradient and layers
 * of hills, mountains, clouds, trees, waves and so on, each scrolling at its own speed.
 */
import { Container, FillGradient, Graphics, TilingSprite } from "pixi.js";
import type { BackgroundsFile } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";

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

function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c * (1 - amount));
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
    case "haze": {
      // a soft band: thin strips fading in towards its middle and out again
      const a = layer.alpha ?? 0.35;
      const half = 110;
      for (let k = -half; k < half; k += 10) {
        const f = 1 - Math.abs(k + 5) / half;
        g.rect(0, base + k, PERIOD, 10).fill({ color, alpha: a * f * f });
      }
      g.rect(0, base + half, PERIOD, H).fill({ color, alpha: (layer.alpha ?? 0.35) * 0.08 });
      break;
    }
    case "far-hills": {
      const a = 18 + r() * 14;
      g.moveTo(0, H);
      for (let x = 0; x <= PERIOD; x += 32) {
        const y =
          base -
          40 -
          a * Math.sin((x / PERIOD) * Math.PI * 6 + r() * 0.2) -
          10 * Math.sin(x * 0.011);
        g.lineTo(x, y);
      }
      g.lineTo(PERIOD, H)
        .closePath()
        .fill({ color, alpha: layer.alpha ?? 1 });
      break;
    }
    case "far-trees": {
      // small pines on a low ridge
      const alpha = layer.alpha ?? 1;
      for (let x = 10; x < PERIOD; x += 26 + r() * 34) {
        const h = 40 + r() * 46;
        const w = h * 0.42;
        g.poly([x - w / 2, base, x, base - h, x + w / 2, base]).fill({ color, alpha });
        g.poly([
          x - w * 0.38,
          base - h * 0.35,
          x,
          base - h * 1.08,
          x + w * 0.38,
          base - h * 0.35,
        ]).fill({
          color,
          alpha,
        });
      }
      g.rect(0, base - 1, PERIOD, H).fill({ color, alpha });
      break;
    }
    case "foreground":
      drawForeground(g, layer, r);
      break;
    case "wall":
    case "girders":
    case "pipes":
    case "machines":
    case "pillars":
    case "cave":
    case "city":
      drawIndoor(g, layer, r, base);
      break;
    default:
      break;
  }
}

/**
 * Indoor, industrial and town layers (session 14), so a foundry, a castle hall, a cave or a city
 * doesn't have to stand in front of hills. Flat shapes in the layer's colour with a lighter edge,
 * like the other layers; the game's palette does the rest.
 */
function drawIndoor(g: Graphics, layer: Layer, r: () => number, base: number): void {
  const color = layer.color;
  const alpha = layer.alpha ?? 1;
  const edge = lighten(color, 0.18);
  const dark = darken(color, 0.3);
  switch (layer.kind) {
    case "wall": {
      // big blocks in offset rows, each with a lit top edge
      g.rect(0, 0, PERIOD, base).fill({ color, alpha });
      const bh = 60 + Math.round(r() * 40);
      const bw = bh * 2;
      for (let y = base - bh, row = 0; y > -bh; y -= bh, row++) {
        for (let x = row % 2 ? -bw / 2 : 0; x < PERIOD; x += bw) {
          g.rect(x + 2, y + 2, bw - 4, 3).fill({ color: edge, alpha: alpha * 0.6 });
          g.rect(x, y, 2, bh).fill({ color: dark, alpha: alpha * 0.5 });
        }
        g.rect(0, y, PERIOD, 2).fill({ color: dark, alpha: alpha * 0.5 });
      }
      break;
    }
    case "girders": {
      const h = 34;
      const top = base - h;
      g.rect(0, top, PERIOD, 6).fill({ color, alpha });
      g.rect(0, base - 6, PERIOD, 6).fill({ color, alpha });
      for (let x = 0; x < PERIOD; x += 48) {
        g.poly([x, base - 6, x + 6, base - 6, x + 30, top + 6, x + 24, top + 6]).fill({
          color,
          alpha,
        });
      }
      for (let x = 80 + r() * 100; x < PERIOD; x += 380 + r() * 260) {
        g.rect(x, base, 22, H - base).fill({ color, alpha });
        g.rect(x, top - 4, 22, 4).fill({ color: edge, alpha });
      }
      g.rect(0, top, PERIOD, 2).fill({ color: edge, alpha });
      break;
    }
    case "pipes": {
      for (let k = 0; k < 3; k++) {
        const y = base - k * (46 + r() * 30);
        const w = 14 + r() * 12;
        g.rect(0, y - w / 2, PERIOD, w).fill({ color, alpha });
        g.rect(0, y - w / 2, PERIOD, 3).fill({ color: edge, alpha });
        for (let x = r() * 200; x < PERIOD; x += 160 + r() * 200)
          g.rect(x, y - w / 2 - 4, 10, w + 8).fill({ color: dark, alpha });
      }
      for (let x = 120 + r() * 200; x < PERIOD; x += 420 + r() * 300) {
        const w = 16 + r() * 10;
        g.rect(x, 0, w, base).fill({ color, alpha });
        g.rect(x, 0, 3, base).fill({ color: edge, alpha });
        g.circle(x + w / 2, base - 120 - r() * 200, w).fill({ color: dark, alpha });
      }
      break;
    }
    case "machines": {
      let x = -40;
      while (x < PERIOD + 40) {
        const kind = r();
        const w = 90 + r() * 140;
        const h = 90 + r() * 200;
        if (kind < 0.35) {
          // a tank: a round-topped cylinder
          g.rect(x, base - h, w, h).fill({ color, alpha });
          g.ellipse(x + w / 2, base - h, w / 2, 16).fill({ color, alpha });
          g.rect(x + w * 0.15, base - h, 4, h).fill({ color: edge, alpha: alpha * 0.7 });
        } else if (kind < 0.65) {
          // a chimney on a low housing
          g.rect(x, base - h * 0.4, w, h * 0.4).fill({ color, alpha });
          g.rect(x + w * 0.6, base - h - 60, 26, h + 60).fill({ color, alpha });
          g.rect(x + w * 0.6 - 4, base - h - 64, 34, 8).fill({ color: edge, alpha });
        } else {
          // a housing with a stepped roof and a row of vents
          g.rect(x, base - h, w, h).fill({ color, alpha });
          g.rect(x + w * 0.2, base - h - 30, w * 0.5, 30).fill({ color, alpha });
          for (let v = x + 12; v < x + w - 16; v += 18)
            g.rect(v, base - h + 20, 8, 22).fill({ color: dark, alpha });
        }
        x += w + 10 + r() * 50;
      }
      g.rect(0, base, PERIOD, H - base).fill({ color, alpha });
      break;
    }
    case "pillars": {
      const gap = 260 + r() * 120;
      const top = Math.max(40, base - 420);
      g.rect(0, top - 40, PERIOD, 40).fill({ color, alpha });
      g.rect(0, top - 4, PERIOD, 4).fill({ color: edge, alpha });
      for (let x = 30; x < PERIOD; x += gap) {
        const w = 46;
        g.rect(x, top, w, base - top).fill({ color, alpha });
        g.rect(x - 8, base - 18, w + 16, 18).fill({ color, alpha });
        g.rect(x - 8, top, w + 16, 16).fill({ color, alpha });
        g.rect(x + 6, top + 16, 4, base - top - 34).fill({ color: edge, alpha: alpha * 0.6 });
        // an arch to the next pillar
        const ax = x + w;
        const aw = gap - w;
        g.moveTo(ax, top + 16);
        for (let t = 0; t <= 1.0001; t += 0.1)
          g.lineTo(ax + aw * t, top + 16 + (1 - Math.sin(t * Math.PI)) * 60);
        g.lineTo(ax + aw, top)
          .lineTo(ax, top)
          .closePath()
          .fill({ color, alpha });
      }
      g.rect(0, base, PERIOD, H - base).fill({ color, alpha });
      break;
    }
    case "cave": {
      // the roof: stalactites from the top
      g.rect(0, 0, PERIOD, 40).fill({ color, alpha });
      for (let x = 0; x < PERIOD; x += 30 + r() * 60) {
        const w = 24 + r() * 50;
        const h = 40 + r() * 150;
        g.poly([x, 40, x + w / 2, 40 + h, x + w, 40]).fill({ color, alpha });
      }
      // the ridge: a broken rocky line with stalagmites
      g.moveTo(0, H);
      for (let x = 0; x <= PERIOD; x += 40) g.lineTo(x, base - 30 - r() * 50);
      g.lineTo(PERIOD, H).closePath().fill({ color, alpha });
      for (let x = r() * 100; x < PERIOD; x += 140 + r() * 200) {
        const h = 40 + r() * 80;
        g.poly([x, base - 30, x + 14, base - 30 - h, x + 28, base - 30]).fill({ color, alpha });
      }
      break;
    }
    case "city": {
      let x = -20;
      while (x < PERIOD + 20) {
        const w = 70 + r() * 110;
        const h = 120 + r() * 280;
        g.rect(x, base - h, w, h).fill({ color, alpha });
        if (r() < 0.3) g.rect(x + w / 2 - 3, base - h - 40, 6, 40).fill({ color, alpha });
        for (let wy = base - h + 16; wy < base - 20; wy += 26)
          for (let wx = x + 10; wx < x + w - 14; wx += 20)
            if (r() < 0.35)
              g.rect(wx, wy, 8, 12).fill({ color: lighten(color, 0.55), alpha: alpha * 0.7 });
        x += w + 6 + r() * 20;
      }
      g.rect(0, base, PERIOD, H - base).fill({ color, alpha });
      break;
    }
    default:
      break;
  }
}

/**
 * Something close to the camera along the bottom of the screen (never higher than 110 pixels),
 * partly see-through, so it gives depth without hiding anything the player needs.
 */
function drawForeground(g: Graphics, layer: Layer, r: () => number): void {
  const color = layer.color;
  const alpha = layer.alpha ?? 0.55;
  const light = lighten(color, 0.25);
  switch (layer.shape ?? "grass") {
    case "grass":
      for (let x = 0; x < PERIOD; x += 7 + r() * 9) {
        const h = 26 + r() * 54;
        const lean = (r() - 0.5) * 26;
        g.poly([x - 5, H, x + lean, H - h, x + 5, H]).fill({
          color: r() < 0.3 ? light : color,
          alpha,
        });
      }
      break;
    case "reeds":
      for (let x = 0; x < PERIOD; x += 16 + r() * 30) {
        const h = 60 + r() * 50;
        const lean = (r() - 0.5) * 14;
        g.moveTo(x, H)
          .lineTo(x + lean, H - h)
          .stroke({ color, width: 4, alpha });
        if (r() < 0.6) g.ellipse(x + lean, H - h, 5, 14).fill({ color: light, alpha });
      }
      break;
    case "icicles":
      for (let x = 0; x < PERIOD; x += 18 + r() * 40) {
        const h = 30 + r() * 70;
        const w = 12 + r() * 14;
        g.poly([x - w / 2, H, x, H - h, x + w / 2, H]).fill({ color, alpha });
        g.poly([x - w / 6, H - h * 0.2, x, H - h, x + w / 10, H - h * 0.25]).fill({
          color: "#ffffff",
          alpha: alpha * 0.8,
        });
      }
      break;
    case "cloudfront":
      for (let x = -40; x < PERIOD + 40; x += 60 + r() * 50) {
        const rr = 40 + r() * 34;
        g.circle(x, H + rr * 0.35, rr).fill({ color, alpha });
        g.circle(x - rr * 0.3, H + rr * 0.1, rr * 0.4).fill({ color: light, alpha: alpha * 0.7 });
      }
      break;
    case "leaves":
      for (let x = 0; x < PERIOD; x += 50 + r() * 80) {
        const s = 0.7 + r() * 0.6;
        for (const [dx, dy, rx, ry] of [
          [-30, 10, 34, 22],
          [0, -14, 38, 28],
          [32, 6, 34, 24],
        ] as const)
          g.ellipse(x + dx * s, H - 30 * s + dy * s, rx * s, ry * s).fill({ color, alpha });
        g.ellipse(x - 6 * s, H - 48 * s, 14 * s, 9 * s).fill({ color: light, alpha });
      }
      break;
  }
}

interface LayerView {
  readonly def: Layer;
  readonly node: Container;
  readonly copies: Graphics[];
  /** An `image` layer: one tiling sprite, repeating sideways. */
  readonly tiles?: TilingSprite;
}

export class Backdrop {
  readonly root = new Container();
  /** Foreground layers: the renderer puts this in front of the play area. */
  readonly front = new Container();
  private readonly sky = new Graphics();
  private readonly layers: LayerView[] = [];
  private readonly overlay = new Graphics();
  private overlayKind: "rain" | "snow" | "sun" | null = null;
  private weather: { x: number; y: number; v: number; s: number }[] = [];

  constructor(private readonly bank: ImageBank | null = null) {
    this.root.addChild(this.sky);
  }

  set(def: BackgroundsFile[string] | undefined): void {
    for (const l of this.layers) l.node.destroy({ children: true });
    this.front.removeChildren();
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
      if (layer.kind === "image") {
        const tex = layer.image ? this.bank?.whole(layer.image) : undefined;
        const node = new Container();
        if (tex) {
          const h = (layer.height ?? 1) * H;
          const tiles = new TilingSprite({ texture: tex, width: W, height: h });
          const k = h / tex.height;
          tiles.tileScale.set(k);
          tiles.y = (layer.y ?? 1) * H - h;
          if ((layer.height ?? 1) < 1) {
            // a band's last row must not bleed round into the clear row at its top
            tiles.tilePosition.y = -k;
            tiles.y += k;
            tiles.height = h - 2 * k;
          }
          tiles.alpha = layer.alpha ?? 1;
          node.addChild(tiles);
          (layer.factor > 1 ? this.front : this.root).addChild(node);
          this.layers.push({ def: layer, node, copies: [], tiles });
        } else this.layers.push({ def: layer, node, copies: [] });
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
      if (layer.kind === "foreground") this.front.addChild(node);
      else this.root.addChild(node);
      this.layers.push({ def: layer, node, copies });
    }
    this.root.addChild(this.overlay);
  }

  /**
   * `camBottom` is the camera's y at the bottom of the level: layers sit where they were drawn
   * there, and sink as the camera climbs (by `yFactor` of their speed).
   */
  update(camXTiles: number, camYTiles: number, t: number, zoom = 1, camBottom = camYTiles): void {
    const px = 40 * zoom;
    for (const l of this.layers) {
      const f = l.def.factor;
      if (l.copies.length === 0 && !l.tiles) continue;
      const drift = (l.def.speed ?? 0) * t * 12;
      const x = -(camXTiles * px * f + drift);
      if (l.tiles) {
        l.tiles.tilePosition.x = x;
        l.node.y = Math.max(0, camBottom - camYTiles) * px * f * (l.def.yFactor ?? 0.35);
        continue;
      }
      const wrapped = ((x % PERIOD) + PERIOD) % PERIOD;
      l.node.x = wrapped - PERIOD;
      const yf = l.def.yFactor ?? (l.def.kind === "foreground" ? 1 : 0.35);
      l.node.y =
        Math.max(0, camBottom - camYTiles) * px * f * yf +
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
