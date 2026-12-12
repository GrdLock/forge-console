/** The named effects of a frame (dust, sparks, boost, splash, confetti, puff, skid, snow-spray, leaves, stars) as particles. */
import { Billboards } from "./billboards.ts";
import type { Scene } from "./babylon3d.ts";
import type { SceneEffect3D } from "./lib.ts";
import {
  type Particles,
  createParticles,
  particleLook,
  spawn,
  stepParticles,
} from "./particles.ts";

export class Effects {
  private readonly p: Particles;
  private readonly cursor = { next: 0 };
  private readonly view: Billboards;
  /** Particles alive after the last update. */
  alive = 0;

  constructor(scene: Scene, cap = 480) {
    this.p = createParticles(cap);
    this.view = new Billboards(scene, "effects", cap, 6);
  }

  emit(effects: readonly SceneEffect3D[]): void {
    for (const e of effects) spawn(this.p, this.cursor, e.name, e.x, e.y, e.z, e.color);
  }

  update(dt: number): void {
    this.alive = stepParticles(this.p, dt);
    const p = this.p;
    this.view.begin();
    if (this.alive > 0) {
      for (let i = 0; i < p.cap; i++) {
        if (p.life[i]! <= 0) continue;
        const look = particleLook(p, i);
        if (look.alpha < 0.01) continue;
        this.view.put(
          p.x[i]!,
          p.y[i]!,
          p.z[i]!,
          look.size,
          look.size,
          p.color[i * 3]!,
          p.color[i * 3 + 1]!,
          p.color[i * 3 + 2]!,
          look.alpha,
        );
      }
    }
    this.view.end();
  }

  clear(): void {
    this.p.life.fill(0);
    this.alive = 0;
    this.view.begin();
    this.view.end();
  }

  dispose(): void {
    this.view.dispose();
  }
}
