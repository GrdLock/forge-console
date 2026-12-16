/**
 * The shared surface textures: each kind (asphalt, grass, brick...) is painted once, as a
 * tileable image plus a normal map (texture-paint.ts), and every material that wants that kind
 * shares it. The textures exist at their final size from the start (flat), so the materials
 * compile their shaders once; the pixels arrive one kind at a time from `pump()` (called once a
 * frame), which keeps a level's start from stalling on painting. Painted pixels are cached for
 * the session, so a kind a second level wants costs nothing.
 */
import { RawTexture, Texture, type Scene } from "./babylon3d.ts";
import type { Brush, SurfaceKind } from "./lib.ts";
import { type PaintedSurface, paintSurface } from "./texture-paint.ts";

const cache = new Map<string, PaintedSurface>();

/** Paints a kind (or takes it from the session's cache). Exported so tests and tools can time it. */
export function paintCached(
  kind: SurfaceKind,
  size: number,
  bump: boolean,
  grain: number,
  wear = 0,
  brush?: Brush,
): PaintedSurface {
  const key = `${kind}:${size}:${grain}:${wear}:${brush ?? ""}`;
  let hit = cache.get(key);
  // a cached image painted without bumps cannot serve a request for them
  if (!hit || (bump && !hit.normal)) {
    hit = paintSurface(kind, size, {
      bump,
      grain,
      ...(wear ? { wear } : {}),
      ...(brush ? { brush } : {}),
    });
    cache.set(key, hit);
  }
  return hit;
}

export interface SurfaceSet {
  readonly diffuse: Texture;
  readonly normal: Texture | null;
}

interface Slot {
  readonly kind: SurfaceKind;
  readonly diffuse: RawTexture;
  readonly normal: RawTexture | null;
  painted: boolean;
}

export interface TextureStats {
  /** Kinds painted by this library so far, and the time they took. */
  painted: number;
  paintMs: number;
  /** The longest single paint (the most one frame was held up). */
  maxPaintMs: number;
}

export class SurfaceTextures {
  private readonly slots = new Map<SurfaceKind, Slot>();
  private readonly queue: Slot[] = [];
  readonly stats: TextureStats = { painted: 0, paintMs: 0, maxPaintMs: 0 };

  constructor(
    private readonly scene: Scene,
    private readonly size: 64 | 128 | 256 | 512,
    private readonly bump: boolean,
    private readonly grain = 1,
  ) {}

  private make(size: number, fill: [number, number, number]): RawTexture {
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = 255;
    }
    const t = RawTexture.CreateRGBATexture(
      data,
      size,
      size,
      this.scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    return t;
  }

  private wear = 0;
  private brush: Brush | undefined;
  /** A world's wear and brush: every kind painted so far is painted again with them. */
  setLook(wear: number, brush?: Brush): void {
    if (wear === this.wear && brush === this.brush) return;
    this.wear = wear;
    this.brush = brush;
    for (const slot of this.slots.values()) if (!this.queue.includes(slot)) this.queue.push(slot);
  }

  /** The textures of a kind (flat white until its turn to be painted comes). */
  get(kind: SurfaceKind): SurfaceSet {
    let slot = this.slots.get(kind);
    if (!slot) {
      slot = {
        kind,
        diffuse: this.make(this.size, [230, 230, 230]),
        normal: this.bump ? this.make(this.size, [128, 128, 255]) : null,
        painted: false,
      };
      this.slots.set(kind, slot);
      this.queue.push(slot);
    }
    return { diffuse: slot.diffuse, normal: slot.normal };
  }

  /** True while kinds are waiting to be painted. */
  get pending(): boolean {
    return this.queue.length > 0;
  }

  /** Paints the next waiting kind, if any (one per call, so a frame never paints twice). */
  pump(): boolean {
    const slot = this.queue.shift();
    if (!slot) return false;
    const t0 = performance.now();
    const img = paintCached(slot.kind, this.size, this.bump, this.grain, this.wear, this.brush);
    slot.diffuse.update(img.color);
    if (slot.normal && img.normal) slot.normal.update(img.normal);
    slot.painted = true;
    const ms = performance.now() - t0;
    this.stats.painted++;
    this.stats.paintMs += ms;
    this.stats.maxPaintMs = Math.max(this.stats.maxPaintMs, ms);
    return this.queue.length > 0;
  }

  /** Paints everything waiting now (tests and tools). */
  flush(): void {
    while (this.pump());
  }

  dispose(): void {
    for (const s of this.slots.values()) {
      s.diffuse.dispose();
      s.normal?.dispose();
    }
    this.slots.clear();
    this.queue.length = 0;
  }
}
