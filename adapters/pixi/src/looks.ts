/**
 * Draws a "look" (vector art as data, from the package's `looks.json`) with PixiJS and animates
 * it: a little sine wiggle per part and state, plus blinking eyes. A look is built once into
 * shared graphics contexts; every sprite using it is a cheap set of containers around them.
 */
import { Container, Graphics, GraphicsContext, Sprite } from "pixi.js";
import type { Look, LookState, Part, Shape } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";

/** Pixels per tile at 1280 x 720. */
export const TILE_PX = 40;

type Fill = string | undefined;

/** An image shape, drawn as a sprite so a flipbook can change its frame. */
interface ImagePiece {
  readonly img: string;
  readonly frame: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tint: boolean;
  /** Its place among the part's drawn pieces (vector contexts and images keep their order). */
  readonly order: number;
}
interface PartTemplate {
  readonly part: Part;
  readonly contexts: { ctx: GraphicsContext; order: number }[];
  readonly images: ImagePiece[];
  readonly eyes: { x: number; y: number; r: number }[];
}
export interface LookTemplate {
  readonly look: Look;
  readonly parts: PartTemplate[];
  readonly tint: string;
  readonly bank: ImageBank | null;
  /** Set for a hit flash or a ground shadow: images draw as this one colour. */
  readonly silhouette: string | null;
  /** How eyes are drawn (the style file's `eye`). */
  readonly eye: EyeStyle;
}
export type EyeStyle = "cartoon" | "simple" | "none";

export interface BuildOptions {
  readonly bank?: ImageBank | null;
  readonly silhouette?: string | null;
  readonly eye?: EyeStyle;
}

const resolve = (c: Fill, tint: string): string | undefined => (c === "$tint" ? tint : c);

function drawShape(ctx: GraphicsContext, shape: Shape, tint: string): void {
  const k = TILE_PX;
  const fill = "fill" in shape ? resolve(shape.fill, tint) : undefined;
  const stroke = "stroke" in shape ? shape.stroke : undefined;
  switch (shape.t) {
    case "ellipse":
      ctx.ellipse(shape.x * k, shape.y * k, shape.rx * k, shape.ry * k);
      break;
    case "circle":
      ctx.circle(shape.x * k, shape.y * k, shape.r * k);
      break;
    case "rect":
      if (shape.r) ctx.roundRect(shape.x * k, shape.y * k, shape.w * k, shape.h * k, shape.r * k);
      else ctx.rect(shape.x * k, shape.y * k, shape.w * k, shape.h * k);
      break;
    case "poly": {
      const pts = shape.pts.map((v) => v * k);
      ctx.poly(pts, shape.closed !== false);
      break;
    }
    case "line": {
      const p = shape.pts.map((v) => v * k);
      ctx.moveTo(p[0]!, p[1]!);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
      ctx.stroke({
        color: resolve(shape.color, tint) ?? "#000000",
        width: shape.width * k,
        cap: "round",
        join: "round",
      });
      return;
    }
    case "eye":
    case "image":
      return; // drawn live: an eye blinks, an image may change frame
  }
  if (fill) ctx.fill({ color: fill });
  if (stroke) {
    ctx.stroke({
      color: resolve(stroke.color, tint) ?? "#000000",
      width: stroke.width * k,
      join: "round",
      cap: "round",
    });
  }
}

export function buildLook(look: Look, tint: string, o: BuildOptions = {}): LookTemplate {
  const parts: PartTemplate[] = look.parts.map((part) => {
    const contexts: PartTemplate["contexts"] = [];
    const images: ImagePiece[] = [];
    const eyes: PartTemplate["eyes"] = [];
    let order = 0;
    for (const shape of part.shapes) {
      if (shape.t === "eye") {
        eyes.push({ x: shape.x * TILE_PX, y: shape.y * TILE_PX, r: shape.r * TILE_PX });
        continue;
      }
      if (shape.t === "image") {
        images.push({
          img: shape.img,
          frame: shape.frame ?? 0,
          x: shape.x * TILE_PX,
          y: shape.y * TILE_PX,
          w: shape.w * TILE_PX,
          h: shape.h * TILE_PX,
          tint: shape.tint === true,
          order: order++,
        });
        continue;
      }
      // one context per shape, as before
      const ctx = new GraphicsContext();
      drawShape(ctx, shape, tint);
      contexts.push({ ctx, order: order++ });
    }
    return { part, contexts, images, eyes };
  });
  parts.sort((a, b) => (a.part.z ?? 0) - (b.part.z ?? 0));
  return {
    look,
    parts,
    tint,
    bank: o.bank ?? null,
    silhouette: o.silhouette ?? null,
    eye: o.eye ?? "cartoon",
  };
}

interface PartView {
  readonly node: Container;
  readonly part: Part;
  readonly eyes: Container[];
  readonly images: { sprite: Sprite; piece: ImagePiece; shown: number }[];
}

function makeEye(e: { x: number; y: number; r: number }, style: EyeStyle): Container {
  const eye = new Container();
  eye.position.set(e.x, e.y);
  if (style === "simple") {
    eye.addChild(new Graphics().circle(0, 0, e.r * 0.6).fill("#1a1712"));
    return eye;
  }
  const white = new Graphics()
    .circle(0, 0, e.r)
    .fill("#ffffff")
    .stroke({ color: "#2b2140", width: Math.max(1, e.r * 0.18) });
  const pupil = new Graphics().circle(e.r * 0.28, e.r * 0.05, e.r * 0.55).fill("#2b2140");
  const shine = new Graphics().circle(e.r * 0.45, -e.r * 0.25, e.r * 0.18).fill("#ffffff");
  eye.addChild(white, pupil, shine);
  return eye;
}

/** One sprite's worth of a look. Origin is the feet; `update` poses it. */
export class LookView {
  readonly root = new Container();
  private readonly inner = new Container();
  private readonly views: PartView[] = [];
  private readonly float: number;
  private readonly blinkOffset = Math.random() * 3;

  constructor(readonly template: LookTemplate) {
    this.root.addChild(this.inner);
    this.float = template.look.float ?? 0;
    for (const p of template.parts) {
      const node = new Container();
      const pivot = p.part.pivot;
      if (pivot) node.pivot.set(pivot[0] * TILE_PX, pivot[1] * TILE_PX);
      const rest = pivot ? { x: pivot[0] * TILE_PX, y: pivot[1] * TILE_PX } : { x: 0, y: 0 };
      node.position.set(rest.x, rest.y);
      const pieces: { order: number; view: Container }[] = p.contexts.map((c) => ({
        order: c.order,
        view: new Graphics(c.ctx),
      }));
      const images: PartView["images"] = [];
      for (const piece of p.images) {
        const sprite = new Sprite();
        sprite.position.set(piece.x, piece.y);
        images.push({ sprite, piece, shown: -1 });
        pieces.push({ order: piece.order, view: sprite });
      }
      pieces.sort((a, b) => a.order - b.order);
      for (const piece of pieces) node.addChild(piece.view);
      const eyes = template.eye === "none" ? [] : p.eyes.map((e) => makeEye(e, template.eye));
      for (const eye of eyes) node.addChild(eye);
      this.inner.addChild(node);
      const view = { node, part: p.part, eyes, images };
      this.views.push(view);
      this.showFrames(view, "idle", 0);
    }
  }

  update(state: LookState, t: number): void {
    const bob = this.float ? Math.sin(t * 3 + this.blinkOffset) * this.float * TILE_PX : 0;
    this.inner.y = bob;
    const blinking = (t + this.blinkOffset) % 3.6 < 0.12;
    for (const v of this.views) {
      const w = v.part.anim?.[state] ?? undefined;
      const pivot = v.part.pivot;
      const baseX = pivot ? pivot[0] * TILE_PX : 0;
      const baseY = pivot ? pivot[1] * TILE_PX : 0;
      let rot = 0;
      let ox = 0;
      let oy = 0;
      let sx = 1;
      let sy = 1;
      if (w) {
        if (w.rot) rot += w.rot[0] * Math.sin(w.rot[1] * t);
        if (w.hold) rot += w.hold;
        if (w.x) ox = w.x[0] * Math.sin(w.x[1] * t) * TILE_PX;
        if (w.y) oy = w.y[0] * Math.sin(w.y[1] * t) * TILE_PX;
        if (w.at) {
          ox += w.at[0] * TILE_PX;
          oy += w.at[1] * TILE_PX;
        }
        if (w.sx) sx += w.sx[0] * Math.sin(w.sx[1] * t);
        if (w.sy) sy += w.sy[0] * Math.sin(w.sy[1] * t);
      }
      v.node.position.set(baseX + ox, baseY + oy);
      v.node.rotation = rot;
      v.node.scale.set(sx, sy);
      for (const eye of v.eyes) eye.scale.y = blinking || state === "sleep" ? 0.12 : 1;
      if (v.images.length) this.showFrames(v, state, t);
    }
  }

  /** Points each image sprite at its frame: the part's flipbook for the state, or the shape's own. */
  private showFrames(v: PartView, state: LookState, t: number): void {
    const { bank, silhouette, tint } = this.template;
    if (!bank) return;
    const book = v.part.frames?.[state];
    const flip = book ? book.list[Math.floor(t * (book.fps ?? 8)) % book.list.length] : undefined;
    for (const im of v.images) {
      const f = flip ?? im.piece.frame;
      if (f === im.shown) continue;
      im.shown = f;
      // a silhouette is the frame in white, tinted to its colour (a Pixi tint can't make white)
      const tex = silhouette
        ? bank.silhouette(im.piece.img, f, "#ffffff")
        : bank.frame(im.piece.img, f);
      im.sprite.visible = tex !== undefined;
      if (!tex) continue;
      im.sprite.texture = tex;
      im.sprite.width = im.piece.w;
      im.sprite.height = im.piece.h;
      im.sprite.tint = silhouette ?? (im.piece.tint ? tint : 0xffffff);
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
