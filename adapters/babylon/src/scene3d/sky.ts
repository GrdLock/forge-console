/**
 * The sky and the light: a gradient dome that follows the camera, the sun's disc, a few cloud
 * cards drifting round, stars at night, linear fog that the ground fades into, one sun and the
 * sky's ambient light. Everything comes from the environment's data.
 */
import {
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  type Mesh,
  type Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "./babylon3d.ts";
import { makeMesh, untoned } from "./build.ts";
import { type Environment, type Sun, darkness, sunAt } from "./lib.ts";
import { cloudData, discOnSky, domeData, starData } from "./sky-geometry.ts";
import { appendMesh, emptyMesh, transformMesh } from "./mesh-data.ts";
import { type RGB, hexRgb, luminance, mixRgb, norm3, rng, shade } from "./vec.ts";

const c3 = (c: RGB): Color3 => new Color3(c[0], c[1], c[2]);

export interface SkyOptions {
  /** The camera's far plane: the dome sits inside it. */
  readonly far: number;
  /** The sun at the level's time of day (default: the environment's own). */
  readonly sun?: Sun;
}

export class Sky {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  readonly night: boolean;
  private readonly nodes: TransformNode[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly mats: StandardMaterial[] = [];
  private readonly rig: TransformNode | null;
  private readonly dome: Mesh;
  private readonly sunDir: Vector3;

  constructor(
    private readonly scene: Scene,
    env: Environment,
    options: SkyOptions,
  ) {
    const top = hexRgb(env.sky[0]);
    const horizon = hexRgb(env.sky[1]);
    const fog = hexRgb(env.fog.color);
    this.night = luminance(top) < 0.2;
    const radius = options.far * 0.85;

    scene.clearColor = new Color4(fog[0], fog[1], fog[2], 1);
    scene.fogMode = 3; // linear
    scene.fogColor = c3(fog);
    scene.fogStart = env.fog.near;
    scene.fogEnd = env.fog.far;

    const sunNow = options.sun ?? sunAt(env, undefined);
    const dir = norm3(sunNow.dir as unknown as [number, number, number], [0.3, -1, 0.2]);
    this.sunDir = new Vector3(dir[0], dir[1], dir[2]);
    this.sun = new DirectionalLight("sun", this.sunDir, scene);
    this.sun.diffuse = c3(hexRgb(sunNow.color));
    this.sun.specular = Color3.Black();
    this.sun.intensity = sunNow.intensity * 1.3;
    this.ambient = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
    const amb = hexRgb(env.ambient);
    this.ambient.diffuse = c3(amb);
    this.ambient.groundColor = c3(shade(mixRgb(amb, hexRgb(env.ground.color), 0.35), 0.45));
    this.ambient.specular = Color3.Black();
    // the darker the world, the less sky light, so lamps and glow can show
    this.ambient.intensity = (0.72 - 0.34 * darkness(env)) * sunNow.ambient;

    const skyMat = this.unlit("sky-mat", false);
    this.dome = makeMesh(scene, "sky", domeData(top, horizon, fog), skyMat);
    this.dome.scaling.setAll(radius);
    this.dome.infiniteDistance = true;
    this.dome.renderingGroupId = 0;
    this.dome.alwaysSelectAsActiveMesh = true;
    this.meshes.push(this.dome);

    // the sun (a bright disc with a soft halo) and, at night, stars
    const sunMesh = emptyMesh();
    const toSun: [number, number, number] = [-dir[0], -dir[1], -dir[2]];
    if (toSun[1] > -0.1) {
      const sunCol = mixRgb(hexRgb(sunNow.color), [1, 1, 1], 0.5);
      appendMesh(sunMesh, discOnSky(toSun, 0.2, sunCol, 0.28, 0, 24));
      appendMesh(sunMesh, discOnSky(toSun, 0.06, sunCol, 1, 1, 20));
    }
    if (this.night) appendMesh(sunMesh, starData(7, 260));
    if (sunMesh.indices.length > 0) {
      const mat = this.unlit("sun-mat", true);
      const m = makeMesh(scene, "sun-disc", sunMesh, mat);
      m.hasVertexAlpha = true;
      m.scaling.setAll(radius * 0.95);
      m.infiniteDistance = true;
      m.alwaysSelectAsActiveMesh = true;
      this.meshes.push(m);
    }

    // clouds: flat puffs on a ring that follows the camera and drifts round it
    const count = this.night ? Math.min(env.clouds, 4) : env.clouds;
    this.rig = count > 0 ? new TransformNode("clouds", scene) : null;
    if (this.rig) {
      const r = rng(5);
      const cloudMat = this.unlit("cloud-mat", false);
      const merged = emptyMesh();
      for (let i = 0; i < count; i++) {
        const piece = cloudData(100 + i);
        const a = (i / count) * Math.PI * 2 + r() * 0.5;
        const dist = options.far * (0.45 + r() * 0.3);
        const size = options.far * (0.09 + r() * 0.08);
        for (let k = 0; k < piece.positions.length; k++)
          piece.positions[k] = piece.positions[k]! * size;
        transformMesh(piece, null, [
          Math.cos(a) * dist,
          options.far * (0.1 + r() * 0.07),
          Math.sin(a) * dist,
        ]);
        // turn each cloud to face the middle: the puffs run along x, so rotate about y
        appendMesh(merged, piece);
      }
      if (this.night) {
        // night clouds take the sky's own colour, a little lighter (a blue tint whatever the sky
        // looked like a cartoon over a sodium-lit city)
        const tint = mixRgb(horizon, [1, 1, 1], 0.22);
        for (let k = 0; k < merged.colors.length; k += 4) {
          merged.colors[k] = merged.colors[k]! * tint[0];
          merged.colors[k + 1] = merged.colors[k + 1]! * tint[1];
          merged.colors[k + 2] = merged.colors[k + 2]! * tint[2];
        }
      }
      const m = makeMesh(scene, "cloud-cards", merged, cloudMat);
      m.parent = this.rig;
      m.alwaysSelectAsActiveMesh = true;
      this.meshes.push(m);
      this.nodes.push(this.rig);
    }
  }

  private unlit(name: string, alpha: boolean): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.fogEnabled = false;
    m.backFaceCulling = true;
    m.disableDepthWrite = true;
    if (alpha) m.alpha = 0.999;
    untoned(this.scene, m);
    this.mats.push(m);
    return m;
  }

  /** Keeps the clouds round the camera and drifting. */
  update(cx: number, cy: number, cz: number, t: number): void {
    if (this.rig) {
      this.rig.position.set(cx, cy, cz);
      this.rig.rotation.y = t * 0.004;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    for (const n of this.nodes) n.dispose();
    for (const m of this.mats) m.dispose();
    this.sun.dispose();
    this.ambient.dispose();
  }
}
