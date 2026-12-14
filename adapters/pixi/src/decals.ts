/**
 * Level decals (session 13d, A2): looks laid on a level once (houses, trees, craters, piers, road
 * marks). They are posed once and cached per 16-tile chunk, so a level full of them costs nothing
 * a frame. `ground` decals lie under the sprites, `over` decals above them. A level without
 * decals builds nothing at all.
 */
import { Container } from "pixi.js";
import type { Decal } from "@forge/game-lib";
import { LookView, TILE_PX, type LookTemplate } from "./looks.ts";

const CHUNK = 16;

interface Chunk {
  readonly node: Container;
  readonly cx: number;
  readonly cy: number;
  cached: boolean;
}

export class DecalLayer {
  /** Under the sprites. */
  readonly ground = new Container();
  /** Over the sprites. */
  readonly over = new Container();
  private chunks: Chunk[] = [];

  set(
    decals: readonly Decal[] | undefined,
    templateFor: (look: string, tint?: string) => LookTemplate | null,
  ): void {
    this.clear();
    if (!decals?.length) return;
    const byKey = new Map<string, Chunk>();
    for (const d of decals) {
      const tpl = templateFor(d.look, d.tint);
      if (!tpl) continue;
      const layer = d.layer === "over" ? "over" : "ground";
      const cx = Math.floor(d.x / CHUNK);
      const cy = Math.floor(d.y / CHUNK);
      const key = `${layer}/${cx}/${cy}`;
      let c = byKey.get(key);
      if (!c) {
        c = { node: new Container(), cx, cy, cached: false };
        c.node.visible = false;
        byKey.set(key, c);
        this.chunks.push(c);
        (layer === "over" ? this.over : this.ground).addChild(c.node);
      }
      const view = new LookView(tpl);
      view.update("idle", 0);
      view.root.position.set(d.x * TILE_PX, d.y * TILE_PX);
      view.root.rotation = d.rot ?? 0;
      view.root.scale.set(d.sx ?? 1, d.sy ?? 1);
      c.node.addChild(view.root);
    }
  }

  /** Shows the chunks near the view (in tiles) and caches each the first time it shows. */
  update(x0: number, y0: number, x1: number, y1: number): void {
    // a decal may reach a little past its chunk: one chunk of margin
    for (const c of this.chunks) {
      const near =
        (c.cx + 2) * CHUNK > x0 &&
        (c.cx - 1) * CHUNK < x1 &&
        (c.cy + 2) * CHUNK > y0 &&
        (c.cy - 1) * CHUNK < y1;
      c.node.visible = near;
      if (near && !c.cached) {
        c.cached = true;
        c.node.cacheAsTexture({ resolution: 1, antialias: true });
      }
    }
  }

  clear(): void {
    for (const c of this.chunks) c.node.destroy({ children: true });
    this.chunks = [];
    this.ground.removeChildren();
    this.over.removeChildren();
  }
}
