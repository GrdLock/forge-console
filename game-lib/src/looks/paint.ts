/**
 * Paints a look (vector art as data, looks/schema.ts) through a tiny drawing interface that
 * matches the canvas 2D context, so a 3D adapter can draw HUD icons, menus, portraits and story
 * panels on a plain canvas without bringing a second engine in. No DOM types here: the
 * adapter passes its real context, tests pass a recorder.
 */
import type { Look, LookState, Part, Shape } from "./schema.ts";

/** The part of the canvas 2D context the painter uses. */
export interface PaintContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(a: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
}

export interface PaintOptions {
  /** Pixels per look unit (a tile). */
  readonly unit: number;
  readonly state?: LookState;
  /** Seconds into the animation. */
  readonly t?: number;
  readonly tint?: string;
  readonly flip?: boolean;
  readonly alpha?: number;
  /**
   * Draws one of the package's images in the box (pixels, in the part's current transform); the
   * host has decoded them. Without it, image shapes are left out.
   */
  readonly image?: (
    img: string,
    frame: number,
    box: { x: number; y: number; w: number; h: number },
    tint: string | null,
  ) => void;
}

const resolveColor = (c: string | undefined, tint: string): string | undefined =>
  c === "$tint" ? tint : c;

function roundedRect(ctx: PaintContext, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
  ctx.lineTo(x + rr, y + h);
  ctx.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + rr);
  ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

function paintShape(
  ctx: PaintContext,
  shape: Shape,
  k: number,
  tint: string,
  blink: boolean,
  o: PaintOptions,
  frame: number | undefined,
) {
  if (shape.t === "image") {
    o.image?.(
      shape.img,
      frame ?? shape.frame ?? 0,
      { x: shape.x * k, y: shape.y * k, w: shape.w * k, h: shape.h * k },
      shape.tint ? tint : null,
    );
    return;
  }
  const fill = "fill" in shape ? resolveColor(shape.fill, tint) : undefined;
  const stroke = "stroke" in shape ? shape.stroke : undefined;
  ctx.beginPath();
  switch (shape.t) {
    case "ellipse":
      ctx.ellipse(
        shape.x * k,
        shape.y * k,
        Math.abs(shape.rx * k),
        Math.abs(shape.ry * k),
        0,
        0,
        7,
      );
      break;
    case "circle":
      ctx.arc(shape.x * k, shape.y * k, Math.abs(shape.r * k), 0, Math.PI * 2);
      break;
    case "rect":
      if (shape.r)
        roundedRect(ctx, shape.x * k, shape.y * k, shape.w * k, shape.h * k, shape.r * k);
      else ctx.rect(shape.x * k, shape.y * k, shape.w * k, shape.h * k);
      break;
    case "poly":
      for (let i = 0; i + 1 < shape.pts.length; i += 2) {
        const x = shape.pts[i]! * k;
        const y = shape.pts[i + 1]! * k;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (shape.closed !== false) ctx.closePath();
      break;
    case "line":
      for (let i = 0; i + 1 < shape.pts.length; i += 2) {
        const x = shape.pts[i]! * k;
        const y = shape.pts[i + 1]! * k;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = resolveColor(shape.color, tint) ?? "#000000";
      ctx.lineWidth = shape.width * k;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      return;
    case "eye": {
      const r = shape.r * k;
      const ry = blink ? r * 0.12 : r;
      ctx.ellipse(shape.x * k, shape.y * k, r, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#2b2140";
      ctx.lineWidth = Math.max(1, r * 0.18);
      ctx.stroke();
      if (!blink) {
        ctx.beginPath();
        ctx.arc(shape.x * k + r * 0.28, shape.y * k + r * 0.05, r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = "#2b2140";
        ctx.fill();
      }
      return;
    }
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = resolveColor(stroke.color, tint) ?? "#000000";
    ctx.lineWidth = stroke.width * k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

/** How one part is posed in a state at time t: the same sine wiggles the 2D adapter uses. */
export function posePart(part: Part, state: LookState, t: number) {
  const w = part.anim?.[state];
  let rot = 0;
  let ox = 0;
  let oy = 0;
  let sx = 1;
  let sy = 1;
  if (w) {
    if (w.rot) rot += w.rot[0] * Math.sin(w.rot[1] * t);
    if (w.hold) rot += w.hold;
    if (w.x) ox = w.x[0] * Math.sin(w.x[1] * t);
    if (w.y) oy = w.y[0] * Math.sin(w.y[1] * t);
    if (w.at) {
      ox += w.at[0];
      oy += w.at[1];
    }
    if (w.sx) sx += w.sx[0] * Math.sin(w.sx[1] * t);
    if (w.sy) sy += w.sy[0] * Math.sin(w.sy[1] * t);
  }
  return { rot, ox, oy, sx, sy };
}

/** Paints `look` with its origin (the feet) at (0, 0) of the context's current transform. */
export function paintLook(ctx: PaintContext, look: Look, o: PaintOptions): void {
  const k = o.unit;
  const state = o.state ?? "idle";
  const t = o.t ?? 0;
  const tint = o.tint ?? look.tint ?? "#ffffff";
  const parts = [...look.parts].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  const blink = state === "sleep" || (t + 0.7) % 3.6 < 0.12;
  ctx.save();
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  if (o.flip) ctx.scale(-1, 1);
  if (look.float) ctx.translate(0, Math.sin(t * 3) * look.float * k);
  for (const part of parts) {
    const p = posePart(part, state, t);
    const px = (part.pivot?.[0] ?? 0) * k;
    const py = (part.pivot?.[1] ?? 0) * k;
    ctx.save();
    ctx.translate(px + p.ox * k, py + p.oy * k);
    ctx.rotate(p.rot);
    ctx.scale(p.sx, p.sy);
    ctx.translate(-px, -py);
    const book = part.frames?.[state];
    const frame = book ? book.list[Math.floor(t * book.fps) % book.list.length] : undefined;
    for (const shape of part.shapes) paintShape(ctx, shape, k, tint, blink, o, frame);
    ctx.restore();
  }
  ctx.restore();
}
