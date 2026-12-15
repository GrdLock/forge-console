/**
 * The 2D layer over the 3D view, drawn on a canvas at 1280 x 720: dimming, text, HUD icons (the
 * game's own `looks` through the library's painter), the minimap and fades. It is redrawn only
 * when what it shows has changed (a hash of the texts, icons and racers), and the canvas context
 * is a small interface so it also runs against a recorder in tests.
 */
import {
  type InteriorScene,
  type Look,
  type LooksFile,
  type PaintContext,
  type RoadScene,
  paintLook,
} from "./lib.ts";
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
  strokeRect(x: number, y: number, w: number, h: number): void;
  measureText(text: string): { width: number };
  roundRect(x: number, y: number, w: number, h: number, r: number): void;
  clip(): void;
}

/** Pixels per look unit in the HUD: the 2D games' tile size. */
export const HUD_UNIT = 40;
const TEXT_WIDTH = 1100;
const OUTLINE = "#2b2140";
const FONT = "system-ui, 'Segoe UI', sans-serif";
const SERIF = "Georgia, 'Palatino Linotype', 'Book Antiqua', 'Times New Roman', serif";
/** A face per text role; a text with no role keeps the rounded heavy face the racing HUD uses. */
const ROLE_FONT: Readonly<Record<string, (size: number) => string>> = {
  title: (s) => `400 ${s}px ${SERIF}`,
  heading: (s) => `600 ${s}px ${SERIF}`,
  story: (s) => `italic 400 ${s}px ${SERIF}`,
  body: (s) => `400 ${s}px ${SERIF}`,
  menu: (s) => `400 ${s}px ${SERIF}`,
  hud: (s) => `600 ${s}px ${FONT}`,
  small: (s) => `500 ${s}px ${FONT}`,
};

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

  /** An interior level's floor plan, for the map screen (null for any other level). */
  setInterior(interior: InteriorScene | null): void {
    this.interior = interior;
    this.hash = -1;
  }
  private interior: InteriorScene | null = null;

  setRoads(roads: readonly RoadScene[]): void {
    this.minimap = buildMinimap(roads);
    this.hash = -1;
  }

  /** Draws the content if it differs from what is on the canvas. Returns true if it did. */
  draw(content: OverlayContent, seconds: number): boolean {
    // icons that animate (blinking eyes) are redrawn a few times a second; a camera's static
    // a dozen times a second
    const cctv = content.room?.view === "cctv";
    const animate = cctv
      ? Math.floor(seconds * 12)
      : content.hud.length > 0
        ? Math.floor(seconds * 4)
        : 0;
    const h = overlayHash(content, animate);
    if (h === this.hash) return false;
    this.hash = h;
    this.draws++;
    const { ctx } = this;
    ctx.clearRect(0, 0, OVERLAY_W, OVERLAY_H);
    // the world is dimmed behind the menu, not the menu itself
    if (content.dim > 0.001 && content.fade <= 0.001) {
      ctx.globalAlpha = Math.min(0.9, content.dim);
      ctx.fillStyle = content.room ? "#050404" : "#1a1030";
      ctx.fillRect(0, 0, OVERLAY_W, OVERLAY_H);
      ctx.globalAlpha = 1;
    }
    if (cctv) this.cctv(content.room!.static, seconds);
    if (content.room?.map) this.drawMap(content.room.map, seconds);
    if (content.room?.guide && !content.room.map && content.dim < 0.3)
      this.compass(content.room.guide);
    this.panels(content);
    for (const icon of content.hud) this.icon(icon, seconds);
    if (content.minimap) this.drawMinimap(content);
    for (const t of content.texts) if (t.space !== "world") this.text(t);
    if (content.fade > 0.001) {
      ctx.globalAlpha = Math.min(1, content.fade);
      ctx.fillStyle = content.room ? "#050404" : "#1a1030";
      ctx.fillRect(0, 0, OVERLAY_W, OVERLAY_H);
      ctx.globalAlpha = 1;
    }
    return true;
  }

  /** A general game's panels and meters (session 14b), as the 2D page draws them. */
  private panels(content: OverlayContent): void {
    const { ctx } = this;
    const round = (x: number, y: number, w: number, h: number, r: number): void => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
    };
    for (const p of content.panels ?? []) {
      ctx.globalAlpha = p.alpha ?? 1;
      ctx.fillStyle = p.color;
      round(p.x, p.y, p.w, p.h, p.radius ?? 0);
      ctx.fill();
      if (p.border) {
        ctx.strokeStyle = p.border;
        ctx.lineWidth = p.borderWidth ?? 2;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const b of content.bars ?? []) {
      ctx.fillStyle = b.back ?? "rgba(0, 0, 0, 0.45)";
      round(b.x, b.y, b.w, b.h, Math.min(b.h / 2, 6));
      ctx.fill();
      const w = b.w * Math.max(0, Math.min(1, b.value));
      if (w < 1) continue;
      ctx.save();
      ctx.clip();
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.y, w, b.h);
      ctx.restore();
    }
  }

  /**
   * The compass at the top of the screen: a thin rule with the task's mark on it where it lies
   * ahead, or an arrow at the end when it lies behind, and the metres to it.
   */
  private compass(g: { bearing: number; dist: number }): void {
    const { ctx } = this;
    const cx = OVERLAY_W / 2;
    const y = 30;
    const half = 170;
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#d9cdb0";
    ctx.fillRect(cx - half, y, half * 2, 2);
    for (let k = -2; k <= 2; k++) ctx.fillRect(cx + (k * half) / 2 - 1, y - 4, 2, 10);
    ctx.globalAlpha = 0.95;
    const ahead = Math.abs(g.bearing) < 1.25;
    const x = ahead ? cx + (g.bearing / 1.25) * half : cx + Math.sign(g.bearing) * (half + 18);
    ctx.fillStyle = "#ffd98a";
    ctx.strokeStyle = "#1a1208";
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (ahead) {
      ctx.moveTo(x, y - 10);
      ctx.lineTo(x + 8, y + 1);
      ctx.lineTo(x, y + 12);
      ctx.lineTo(x - 8, y + 1);
    } else {
      const s = Math.sign(g.bearing);
      ctx.moveTo(x + s * 12, y + 1);
      ctx.lineTo(x - s * 4, y - 9);
      ctx.lineTo(x - s * 4, y + 11);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.font = `600 16px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    const label = `${Math.max(0, Math.round(g.dist))} m`;
    const lx = Math.max(cx - half, Math.min(cx + half, x));
    ctx.strokeText(label, lx, y + 26);
    ctx.fillText(label, lx, y + 26);
    ctx.globalAlpha = 1;
  }

  /**
   * The map screen: the floor plan on the right half, rooms walked into lit and the rest dark,
   * doors as gaps, the keeper as an arrow and the task as a pulsing ring.
   */
  private drawMap(
    m: NonNullable<NonNullable<OverlayContent["room"]>["map"]>,
    seconds: number,
  ): void {
    const plan = this.interior;
    const fl = plan?.floors[m.floor];
    if (!plan || !fl) return;
    const { ctx } = this;
    const box = { x: 560, y: 60, w: 680, h: 600 };
    const k = Math.min(box.w / fl.w, box.h / fl.h);
    const ox = box.x + (box.w - fl.w * k) / 2;
    const oy = box.y + (box.h - fl.h * k) / 2;
    const seen = new Set(m.seen);
    const zoneAt = (x: number, y: number): number =>
      fl.zones.findIndex((z) => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#14110d";
    ctx.fillRect(box.x - 12, box.y - 12, box.w + 24, box.h + 24);
    for (let y = 0; y < fl.h; y++)
      for (let x = 0; x < fl.w; x++) {
        const ch = fl.cells[y * fl.w + x] ?? " ";
        if (ch === " " || ch === "#") continue;
        const zi = zoneAt(x, y);
        const lit = zi >= 0 ? seen.has(zi) : true;
        ctx.fillStyle =
          ch === "d" || ch === "k" || ch === "H" || ch === "S"
            ? lit
              ? "#8a6a3a"
              : "#3a2f22"
            : ch === "o" || ch === "c" || ch === "h"
              ? lit
                ? "#7a6e5a"
                : "#221e19"
              : lit
                ? "#b8a888"
                : "#2a251e";
        ctx.fillRect(ox + x * k, oy + y * k, Math.ceil(k), Math.ceil(k));
      }
    // the rooms' outlines
    ctx.strokeStyle = "#5a4c36";
    ctx.lineWidth = 1;
    for (const z of fl.zones)
      ctx.strokeRect(ox + z.x * k + 0.5, oy + z.y * k + 0.5, z.w * k - 1, z.h * k - 1);
    const cell = plan.cell;
    // the task
    const pulse = 0.5 + 0.5 * Math.sin(seconds * 5);
    for (const mk of m.marks) {
      ctx.strokeStyle = "#ffd98a";
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.6 + 0.4 * pulse;
      ctx.beginPath();
      ctx.arc(
        ox + (mk.x / cell) * k,
        oy + (mk.z / cell) * k,
        k * (0.8 + pulse * 0.4),
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    // the keeper: an arrow pointing the way they face
    ctx.globalAlpha = 1;
    const px = ox + (m.x / cell) * k;
    const py = oy + (m.z / cell) * k;
    const fx = Math.sin(m.yaw);
    const fz = Math.cos(m.yaw);
    const r = Math.max(6, k * 0.7);
    ctx.fillStyle = "#e8f0ff";
    ctx.strokeStyle = "#101418";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + fx * r * 1.4, py + fz * r * 1.4);
    ctx.lineTo(px - fz * r * 0.8 - fx * r * 0.6, py + fx * r * 0.8 - fz * r * 0.6);
    ctx.lineTo(px + fz * r * 0.8 - fx * r * 0.6, py - fx * r * 0.8 - fz * r * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** A security camera's picture: scan lines, rolling bands, static and a frame. */
  private cctv(amount: number, seconds: number): void {
    const { ctx } = this;
    ctx.fillStyle = "#000000";
    ctx.globalAlpha = 0.22;
    for (let y = 0; y < OVERLAY_H; y += 3) ctx.fillRect(0, y, OVERLAY_W, 1);
    const band = ((seconds * 90) % (OVERLAY_H + 200)) - 100;
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, band, OVERLAY_W, 60);
    // static: grey specks, more of them as `amount` rises
    let seed = Math.floor(seconds * 12) * 7919;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const specks = Math.round(400 + amount * 2400);
    for (let i = 0; i < specks; i++) {
      const v = Math.floor(rnd() * 255);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.globalAlpha = 0.25 + amount * 0.35;
      ctx.fillRect(rnd() * OVERLAY_W, rnd() * OVERLAY_H, 2 + rnd() * 3, 1 + rnd() * 2);
    }
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(0, 0, OVERLAY_W, 14);
    ctx.fillRect(0, OVERLAY_H - 14, OVERLAY_W, 14);
    ctx.globalAlpha = 1;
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
    const face = t.role ? ROLE_FONT[t.role] : undefined;
    ctx.font = face ? face(size) : `800 ${size}px ${FONT}`;
    ctx.textAlign = t.anchor === "l" ? "left" : t.anchor === "r" ? "right" : "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    // a role's text has a soft dark edge, not the racing HUD's thick outline
    ctx.lineWidth = face ? Math.max(2, size / 10) : Math.max(3, size / 7);
    ctx.strokeStyle = face ? "#0b0908" : OUTLINE;
    ctx.fillStyle = t.color ?? "#ffffff";
    ctx.globalAlpha = t.alpha ?? 1;
    const lines = wrapLines(t.text, t.wrap ?? TEXT_WIDTH, (s) => ctx.measureText(s).width);
    const lh = size * (face ? 1.4 : 1.2);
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
