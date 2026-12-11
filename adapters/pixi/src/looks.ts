/**
 * Draws a "look" (vector art as data, from the package's `looks.json`) with PixiJS and animates
 * it: a little sine wiggle per part and state, plus blinking eyes. A look is built once into
 * shared graphics contexts; every sprite using it is a cheap set of containers around them.
 */
import { Container, Graphics, GraphicsContext } from "pixi.js";
import type { Look, LookState, Part, Shape } from "@forge/game-lib";

/** Pixels per tile at 1280 x 720. */
export const TILE_PX = 40;

type Fill = string | undefined;

interface PartTemplate {
  readonly part: Part;
  readonly contexts: GraphicsContext[];
  readonly eyes: { x: number; y: number; r: number }[];
}
export interface LookTemplate {
  readonly look: Look;
  readonly parts: PartTemplate[];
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
      return; // drawn live, so it can blink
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

export function buildLook(look: Look, tint: string): LookTemplate {
  const parts: PartTemplate[] = look.parts.map((part) => {
    const contexts: GraphicsContext[] = [];
    const eyes: PartTemplate["eyes"] = [];
    for (const shape of part.shapes) {
      if (shape.t === "eye") {
        eyes.push({ x: shape.x * TILE_PX, y: shape.y * TILE_PX, r: shape.r * TILE_PX });
        continue;
      }
      const ctx = new GraphicsContext();
      drawShape(ctx, shape, tint);
      contexts.push(ctx);
    }
    return { part, contexts, eyes };
  });
  parts.sort((a, b) => (a.part.z ?? 0) - (b.part.z ?? 0));
  return { look, parts };
}

interface PartView {
  readonly node: Container;
  readonly part: Part;
  readonly eyes: Container[];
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
      for (const ctx of p.contexts) node.addChild(new Graphics(ctx));
      const eyes = p.eyes.map((e) => {
        const eye = new Container();
        eye.position.set(e.x, e.y);
        const white = new Graphics()
          .circle(0, 0, e.r)
          .fill("#ffffff")
          .stroke({ color: "#2b2140", width: Math.max(1, e.r * 0.18) });
        const pupil = new Graphics().circle(e.r * 0.28, e.r * 0.05, e.r * 0.55).fill("#2b2140");
        const shine = new Graphics().circle(e.r * 0.45, -e.r * 0.25, e.r * 0.18).fill("#ffffff");
        eye.addChild(white, pupil, shine);
        node.addChild(eye);
        return eye;
      });
      this.inner.addChild(node);
      this.views.push({ node, part: p.part, eyes });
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
        if (w.sx) sx += w.sx[0] * Math.sin(w.sx[1] * t);
        if (w.sy) sy += w.sy[0] * Math.sin(w.sy[1] * t);
      }
      v.node.position.set(baseX + ox, baseY + oy);
      v.node.rotation = rot;
      v.node.scale.set(sx, sy);
      for (const eye of v.eyes) eye.scale.y = blinking || state === "sleep" ? 0.12 : 1;
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
