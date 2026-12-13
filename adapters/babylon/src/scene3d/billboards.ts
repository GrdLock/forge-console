/**
 * A pool of camera-facing discs drawn as one mesh (a solid particle system): the effects and the
 * weather put their particles through it. Each frame: `begin`, `put` per particle, `end`.
 */
import { untoned } from "./build.ts";
import {
  Color3,
  Color4,
  CreateDisc,
  type Mesh,
  type Scene,
  SolidParticleSystem,
  StandardMaterial,
} from "./babylon3d.ts";

export class Billboards {
  readonly mesh: Mesh;
  private readonly sps: SolidParticleSystem;
  private n = 0;
  private shown = 0;

  constructor(
    scene: Scene,
    name: string,
    readonly cap: number,
    sides = 6,
  ) {
    this.sps = new SolidParticleSystem(name, scene, { updatable: true, isPickable: false });
    const disc = CreateDisc(`${name}-shape`, { radius: 0.5, tessellation: sides }, scene);
    this.sps.addShape(disc, cap);
    disc.dispose();
    this.mesh = this.sps.buildMesh();
    this.sps.billboard = true;
    for (const p of this.sps.particles) {
      p.color = new Color4(1, 1, 1, 1);
      p.isVisible = false;
    }
    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.White();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    this.mesh.material = untoned(scene, mat);
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.sps.setParticles();
  }

  begin(): void {
    this.n = 0;
  }

  put(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    if (this.n >= this.cap) return;
    const p = this.sps.particles[this.n++]!;
    p.isVisible = true;
    p.position.set(x, y, z);
    p.scaling.set(sx, sy, 1);
    const c = p.color!;
    c.r = r;
    c.g = g;
    c.b = b;
    c.a = a;
  }

  end(): void {
    for (let i = this.n; i < this.shown; i++) this.sps.particles[i]!.isVisible = false;
    if (this.n === 0 && this.shown === 0) return;
    this.shown = this.n;
    this.sps.setParticles();
  }

  dispose(): void {
    this.sps.dispose();
  }
}
