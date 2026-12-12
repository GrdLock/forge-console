/**
 * The 2D layer over the 3D view, drawn on a canvas at 1280 x 720: dimming, text, HUD icons (the
 * game's own `looks` through the library's painter), the minimap and fades. It is redrawn only
 * when what it shows has changed (a hash of the texts, icons and racers), and the canvas context
 * is a small interface so it also runs against a recorder in tests.
 */
import { type Look, type LooksFile, type PaintContext, type RoadScene, paintLook } from "./lib.ts";
import {
  type Minimap,
  type OverlayContent,
  MINIMAP,
  OVERLAY_H,
  OVERLAY_W,
  buildMinimap,
  overlayHash,
  wrapLines,
} from "./overlay-layout.ts";

/** The part of a canvas 2D context the overlay uses (the painter's, plus text and rectangles). */
export interface OverlayContext extends PaintContext {
  font: string;
  textAlign: string;
  textBaseline: string;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}

/** Pixels per look unit in the HUD: the 2D games' tile size. */
export const HUD_UNIT = 40;
const TEXT_WIDTH = 1100;
const OUTLINE = "#2b2140";
const FONT = "system-ui, 'Segoe UI', sans-serif";

export class Overlay {
  private looks: LooksFile = {};
  private minimap: Minimap = { roads: [], place: () => null };
  private hash = -1;
  /** Redraws so far (the tests and the dev overlay count them). */
  draws = 0;

  constructor(private readonly ctx: OverlayContext) {}

  setLooks(looks: LooksFile): void {
    this.looks = looks;
    this.hash = -1;
  }

  setRoads(roads: readonly RoadScene[]): void {
    this.minimap = buildMinimap(roads);
    this.hash = -1;
  }

  /** Draws the content if it differs from what is on the canvas. Returns true if it did. */
  draw(content: OverlayContent, seconds: number): boolean {
    // icons that animate (blinking eyes) are redrawn a few times a second
    const animate = content.hud.length > 0 ? Math.floor(seconds * 4) : 0;
    const h = overlayHash(content, animate);
    if (h === this.hash) return false;
    this.hash = h;
    this.draws++;
    const { ctx } = this;
    ctx.clearRect(0, 0, OVERLAY_W, OVERLAY_H);
    // the world is dimmed behind the menu, not the menu itself
    if (content.dim > 0.001 && content.fade <= 0.001) {
      ctx.globalAlpha = Math.min(0.9, content.dim);
      ctx.fillStyle = "#1a1030";
      ctx.fillRect(0, 0, OVERLAY_W, OVERLAY_H);
      ctx.globalAlpha = 1;
    }
    for (const icon of content.hud) this.icon(icon, seconds);
    if (content.minimap) this.drawMinimap(content);
    for (const t of content.texts) if (t.space !== "world") this.text(t);
    if (content.fade > 0.001) {
      ctx.globalAlpha = Math.min(1, content.fade);
      ctx.fillStyle = "#1a1030";
      ctx.fillRect(0, 0, OVERLAY_W, OVERLAY_H);
      ctx.globalAlpha = 1;
    }
    return true;
  }

  private icon(icon: OverlayContent["hud"][number], seconds: number): void {
    const look: Look | undefined = this.looks[icon.look];
    if (!look) return;
    const s = icon.scale ?? 1;
    const { ctx } = this;
    ctx.save();
    // icons are placed by their centre; a look stands on its feet
    ctx.translate(icon.x, icon.y + (look.size[1] * HUD_UNIT * s) / 2);
    paintLook(ctx, look, {
      unit: HUD_UNIT * s,
      state: "idle",
      t: seconds,
      alpha: icon.alpha ?? 1,
    });
    ctx.restore();
  }

  private text(t: OverlayContent["texts"][number]): void {
    const { ctx } = this;
    const size = Math.round(t.size);
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = t.anchor === "l" ? "left" : t.anchor === "r" ? "right" : "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, size / 7);
    ctx.strokeStyle = OUTLINE;
    ctx.fillStyle = t.color ?? "#ffffff";
    ctx.globalAlpha = t.alpha ?? 1;
    const lines = wrapLines(t.text, TEXT_WIDTH, (s) => ctx.measureText(s).width);
    const lh = size * 1.2;
    const top = t.y - ((lines.length - 1) * lh) / 2;
    lines.forEach((line, i) => {
      ctx.strokeText(line, t.x, top + i * lh);
      ctx.fillText(line, t.x, top + i * lh);
    });
    ctx.globalAlpha = 1;
  }

  private drawMinimap(content: OverlayContent): void {
    const { ctx } = this;
    const b = MINIMAP;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#14102a";
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const stroke = (
      points: number[],
      gap: boolean[],
      closed: boolean,
      color: string,
      width: number,
    ) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      const n = points.length / 2;
      let drawing = false;
      ctx.beginPath();
      const count = closed ? n + 1 : n;
      for (let i = 0; i < count; i++) {
        const k = i % n;
        if (gap[k]) {
          drawing = false;
          continue;
        }
        const x = points[k * 2]!;
        const y = points[k * 2 + 1]!;
        if (!drawing) {
          ctx.moveTo(x, y);
          drawing = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    for (const road of this.minimap.roads) {
      stroke(road.points, road.gap, road.closed, "#14102a", road.main ? 9 : 6);
    }
    for (const road of this.minimap.roads) {
      stroke(
        road.points,
        road.gap,
        road.closed,
        road.main ? "#e9eefb" : "#9fb4d8",
        road.main ? 5 : 3,
      );
    }
    const dot = (x: number, y: number, r: number, fill: string, ring: string) => {
      ctx.beginPath();
      ctx.arc(x, y, r + 2, 0, Math.PI * 2);
      ctx.fillStyle = ring;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const mine = content.markers.filter((m) => m.player);
    for (const m of content.markers) {
      if (m.player) continue;
      const p = this.minimap.place(m.road, m.s, m.lat);
      if (p) dot(p[0], p[1], 4.5, m.color, "#14102a");
    }
    for (const m of mine) {
      const p = this.minimap.place(m.road, m.s, m.lat);
      if (p) dot(p[0], p[1], 6.5, m.color, "#14102a");
    }
    ctx.restore();
  }
}
