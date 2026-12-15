/**
 * The drawing under the paint: for every pixel its own colour, which way the surface faces, its
 * fine texture, how shaded it is by things near it, what it is made of and which shape it belongs
 * to. A medium (render/) turns this into ink, gouache, a realistic picture and so on, so the same
 * drawing can be shown in every style.
 */
import { bevel, blur, inflate, type Form } from "../core/field.ts";
import { toLinear, type Rgb } from "../core/color.ts";
import type { Mask } from "../core/raster.ts";
import { MATERIALS, SURFACES, type Material, materialIndex, texture } from "./materials.ts";

export interface Layer {
  readonly color: (x: number, y: number) => Rgb;
  readonly material: Material;
  /** `on` is detail laid on the surface below; the others are things of their own. */
  readonly form: "round" | "flat" | "bevel" | "on";
  readonly depth: number;
  /** Bevel width, pixels. */
  readonly bevel: number;
  /** How far it stands off what is below, pixels: sets its shadow. */
  readonly lift: number;
  readonly alpha: number;
  readonly line: boolean;
  readonly seed: number;
  /** -1 a groove, 1 a ridge, 0 neither. */
  readonly groove: number;
}

export class Canvas {
  readonly w: number;
  readonly h: number;
  /** Pixels per drawing unit. */
  readonly scale: number;
  /** Colour, linear light. */
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly a: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  /** Fine heights as a tilt, and fine texture as a value around 0. */
  readonly bx: Float32Array;
  readonly by: Float32Array;
  readonly tex: Float32Array;
  /** Open to the light: 1, or less where something stands close. */
  readonly open: Float32Array;
  readonly mat: Uint8Array;
  readonly id: Int32Array;
  /** Its own light, linear. */
  readonly er: Float32Array;
  readonly eg: Float32Array;
  readonly eb: Float32Array;
  /** Drawn marks (a whisker, a seam): kept crisp by line media. */
  readonly mark: Float32Array;
  /** Where the player's colour goes, 0 to 1. */
  readonly tint: Float32Array;
  private nextId = 1;
  /** The direction shadows fall, in pixels a pixel of lift. */
  readonly fall: readonly [number, number];

  constructor(w: number, h: number, scale: number, fall: readonly [number, number] = [0.5, 0.75]) {
    this.w = w;
    this.h = h;
    this.scale = scale;
    this.fall = fall;
    const f = () => new Float32Array(w * h);
    this.r = f();
    this.g = f();
    this.b = f();
    this.a = f();
    this.nx = f();
    this.ny = f();
    this.bx = f();
    this.by = f();
    this.tex = f();
    this.open = f().fill(1);
    this.mat = new Uint8Array(w * h);
    this.id = new Int32Array(w * h);
    this.er = f();
    this.eg = f();
    this.eb = f();
    this.mark = f();
    this.tint = f();
  }

  add(m: Mask, o: Layer, tint = false): void {
    if (m.w === 0) return;
    const { w, scale } = this;
    const form: Form | undefined =
      o.form === "round"
        ? inflate(m, o.depth)
        : o.form === "bevel" || o.groove !== 0
          ? bevel(m, Math.max(1, o.bevel))
          : undefined;
    const stands = o.form !== "on";
    if (stands && o.lift > 0.4) this.shade(m, o.lift, 0.62 * o.alpha);
    const id = stands && o.line ? this.nextId++ : 0;
    const mat = materialIndex.get(o.material) ?? 0;
    const surface = SURFACES[o.material];
    const e = 0.45;
    for (let y = 0; y < m.h; y++)
      for (let x = 0; x < m.w; x++) {
        const j = y * m.w + x;
        const c = m.data[j]! * o.alpha;
        if (c <= 0.003) continue;
        const i = (y + m.y0) * w + x + m.x0;
        const ux = (x + m.x0 + 0.5) / scale;
        const uy = (y + m.y0 + 0.5) / scale;
        const col = o.color(ux, uy);
        const was = this.a[i]!;
        const now = c + was * (1 - c);
        const k = c / now;
        this.r[i]! += (toLinear(col[0]) - this.r[i]!) * k;
        this.g[i]! += (toLinear(col[1]) - this.g[i]!) * k;
        this.b[i]! += (toLinear(col[2]) - this.b[i]!) * k;
        this.tint[i]! += ((tint ? 1 : 0) - this.tint[i]!) * k;
        this.a[i] = now;
        if (!stands) {
          if (o.groove !== 0 && form) {
            this.bx[i]! += form.nx[j]! * c * o.groove * 0.9;
            this.by[i]! += form.ny[j]! * c * o.groove * 0.9;
          }
          this.mark[i] = Math.max(this.mark[i]! * (1 - c), o.line ? c : 0);
          continue;
        }
        const nx = form ? form.nx[j]! : 0;
        const ny = form ? form.ny[j]! : 0;
        this.nx[i]! += (nx - this.nx[i]!) * k;
        this.ny[i]! += (ny - this.ny[i]!) * k;
        const [v, height] = texture(o.material, ux, uy, o.seed);
        let dx = 0;
        let dy = 0;
        if (surface.bump > 0.1) {
          dx = (height - texture(o.material, ux + e, uy, o.seed)[1]) * surface.bump;
          dy = (height - texture(o.material, ux, uy + e, o.seed)[1]) * surface.bump;
        }
        this.bx[i]! += (dx - this.bx[i]!) * k;
        this.by[i]! += (dy - this.by[i]!) * k;
        this.tex[i]! += (v - this.tex[i]!) * k;
        this.open[i]! += (1 - this.open[i]!) * k;
        this.er[i]! *= 1 - k;
        this.eg[i]! *= 1 - k;
        this.eb[i]! *= 1 - k;
        this.mark[i]! *= 1 - k;
        if (c >= 0.5) {
          this.mat[i] = mat;
          if (id) this.id[i] = id;
        }
      }
  }

  /** The soft shadow a shape drops on what is already there. */
  private shade(m: Mask, lift: number, strength: number): void {
    const pad = Math.ceil(lift * 2.4) + 1;
    const x0 = Math.max(0, m.x0 - pad);
    const y0 = Math.max(0, m.y0 - pad);
    const x1 = Math.min(this.w, m.x0 + m.w + pad);
    const y1 = Math.min(this.h, m.y0 + m.h + pad);
    const w = x1 - x0;
    const h = y1 - y0;
    const s = new Float32Array(w * h);
    const ox = Math.round(this.fall[0] * lift) + m.x0 - x0;
    const oy = Math.round(this.fall[1] * lift) + m.y0 - y0;
    for (let y = 0; y < m.h; y++) {
      const ty = y + oy;
      if (ty < 0 || ty >= h) continue;
      for (let x = 0; x < m.w; x++) {
        const tx = x + ox;
        if (tx >= 0 && tx < w) s[ty * w + tx] = m.data[y * m.w + x]!;
      }
    }
    blur(s, w, h, lift);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y + y0) * this.w + x + x0;
        if (this.a[i]! > 0) this.open[i]! *= 1 - strength * s[y * w + x]!;
      }
  }
}

export const surfaceAt = (index: number) => SURFACES[MATERIALS[index] ?? "plain"];
