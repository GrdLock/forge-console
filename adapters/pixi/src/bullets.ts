/**
 * Bullets, shots and other small things drawn in bulk (a scene's `bullets` groups). Each look is
 * painted once into a texture; a frame then only moves pooled sprites, so hundreds of bullets cost
 * about as much as a handful of looks. The look's origin is the bullet's centre.
 */
import { Container, Rectangle, type Renderer, Sprite, type Texture } from "pixi.js";
import type { BulletGroup, LooksFile } from "@forge/game-lib";
import { type BuildOptions, LookView, TILE_PX, buildLook } from "./looks.ts";

interface Baked {
  readonly texture: Texture;
  readonly ax: number;
  readonly ay: number;
}

export class BulletLayer {
  readonly root = new Container();
  private readonly baked = new Map<string, Baked | null>();
  private readonly pool: Sprite[] = [];
  /** How many were drawn last frame, for the dev overlay. */
  drawn = 0;
  /** Looks that baked to nothing (a picture that never loaded): a test fails on any. */
  readonly empty = new Set<string>();

  constructor(
    private readonly renderer: Renderer,
    private readonly looks: LooksFile,
    /** The look options (the picture bank above all: a picture bullet bakes empty without it). */
    private readonly options: BuildOptions = {},
  ) {}

  private bake(name: string): Baked | null {
    if (this.baked.has(name)) return this.baked.get(name)!;
    const look = this.looks[name];
    if (!look) {
      this.baked.set(name, null);
      return null;
    }
    const view = new LookView(buildLook(look, look.tint ?? "#ffffff", this.options));
    view.update("idle", 0);
    const b = view.root.getLocalBounds();
    if (!(b.width >= 1 && b.height >= 1)) this.empty.add(name);
    const pad = 2;
    const frame = new Rectangle(b.x - pad, b.y - pad, b.width + pad * 2, b.height + pad * 2);
    const texture = this.renderer.generateTexture({
      target: view.root,
      frame,
      resolution: 2,
      antialias: true,
    });
    view.destroy();
    const out = { texture, ax: -frame.x / frame.width, ay: -frame.y / frame.height };
    this.baked.set(name, out);
    return out;
  }

  draw(groups: readonly BulletGroup[] | undefined): void {
    let n = 0;
    for (const grp of groups ?? []) {
      const b = this.bake(grp.look);
      if (!b) continue;
      const xy = grp.xy;
      for (let i = 0; i < xy.length; i += 2) {
        let sp = this.pool[n];
        if (!sp) {
          sp = new Sprite();
          this.pool.push(sp);
          this.root.addChild(sp);
        }
        if (sp.texture !== b.texture) {
          sp.texture = b.texture;
          sp.anchor.set(b.ax, b.ay);
        }
        sp.visible = true;
        sp.position.set(xy[i]! * TILE_PX, xy[i + 1]! * TILE_PX);
        sp.rotation = grp.ang ? grp.ang[i / 2]! : 0;
        n++;
      }
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i]!.visible = false;
    this.drawn = n;
  }

  clear(): void {
    for (const sp of this.pool) sp.visible = false;
  }

  destroy(): void {
    for (const b of this.baked.values()) b?.texture.destroy(true);
    this.baked.clear();
    this.root.destroy({ children: true });
  }
}
