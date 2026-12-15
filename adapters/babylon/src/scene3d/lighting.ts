/**
 * The light and the finish of a level, from its environment's look: tone mapping, contrast and
 * exposure and a light vignette; one sun with a soft shadow map that follows the player; a small
 * pool of lamp lights moved to the nearest fixtures (a world's glowing lamps and crystals); and
 * bloom on the glowing parts. All of it is tier-aware (Low has none of the shadow, bump and
 * bloom costs) and none of it is written by a game.
 */
import {
  type AbstractMesh,
  Color3,
  type DirectionalLight,
  GlowLayer,
  ImageProcessingConfiguration,
  type Mesh,
  type HemisphericLight,
  PointLight,
  type Scene,
  ShadowGenerator,
  Vector3,
  ColorCurves,
} from "./babylon3d.ts";
import type { Environment } from "./lib.ts";
import { LOOK_DEFAULTS, defaultLights } from "./lib.ts";
import type { TierSettings } from "./quality.ts";
import { hexRgb } from "./vec.ts";

/**
 * A lamp that is off still shines this little: a light that has been at exactly 0 when the
 * materials were frozen is left out of their shaders, and would then never light anything.
 */
const LAMP_OFF = 0.001;

/** A place a lamp light may stand: a glowing lamp, crystal or sign in the scenery. */
export interface Fixture {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: readonly [number, number, number];
  /** How far its light reaches, in metres. */
  readonly range: number;
  /** A dimmer read every frame (an interior's lamp that is off or flickering); 1 when absent. */
  readonly scale?: number;
}

interface Lamp {
  readonly light: PointLight;
  fixture: Fixture | null;
  level: number;
  target: number;
}

/** Everything the rig asks the renderer's layers for each frame. */
export interface RigFocus {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** How strong the bloom of glowing parts is (times the look's `glow`). */
const GLOW_INTENSITY = 0.3;

/** Under a roof: the least fill light, and the light that goes along with the camera. */
const ROOFED_FILL = 0.42;
const CARRIED_LIGHT = 1.6;
const CARRIED_RANGE = 14;

export class LookRig {
  private shadows: ShadowGenerator | null = null;
  private sun: DirectionalLight | null = null;
  private lamps: Lamp[] = [];
  private indoor = false;
  private carried: PointLight | null = null;
  private fixtures: readonly Fixture[] = [];
  private glow: GlowLayer | null = null;
  private lampClock = 0;
  private glowClock = 1;
  /** Milliseconds the last shadow pass took on the CPU (a tuning number). */
  shadowMs = 0;
  private glowStrength = 1;
  private readonly casters: AbstractMesh[] = [];
  private committed: AbstractMesh[] = [];
  private glowListStale = true;
  /** Meshes that glow, registered as they are built (the layer outlives levels, so does this). */
  private readonly glowing = new Set<Mesh>();

  constructor(
    private readonly scene: Scene,
    private settings: TierSettings,
  ) {
    this.buildGlow();
  }

  /** Sets the finishing touches that do not depend on a level (tone mapping, contrast, vignette). */
  applyLook(env: Environment): void {
    const look = env.look ?? {};
    const cfg = this.scene.imageProcessingConfiguration;
    cfg.toneMappingEnabled = true;
    cfg.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    cfg.exposure = look.exposure ?? LOOK_DEFAULTS.exposure;
    cfg.contrast = look.contrast ?? LOOK_DEFAULTS.contrast;
    const vignette = look.vignette ?? LOOK_DEFAULTS.vignette;
    cfg.vignetteEnabled = vignette > 0.01;
    cfg.vignetteWeight = 1 + vignette * 5;
    cfg.vignetteStretch = 0.5;
    cfg.vignetteColor.set(0, 0, 0, 0);
    // colour strength (session 13d): only a look that asks for it changes the curves
    if (look.saturation !== undefined) {
      cfg.colorCurvesEnabled = true;
      cfg.colorCurves ??= new ColorCurves();
      cfg.colorCurves.globalSaturation = (look.saturation - 1) * 100;
    } else cfg.colorCurvesEnabled = false;
    this.glowStrength = look.glow ?? LOOK_DEFAULTS.glow;
  }

  /** A new level: its sun gets the shadow map, and its lamps the point lights. */
  setLevel(sun: DirectionalLight, env: Environment): void {
    this.disposeLevel();
    this.indoor = false;
    this.sun = sun;
    this.applyLook(env);
    this.buildShadows();
    this.buildLamps(Math.min(defaultLights(env), this.settings.lights));
    if (this.glow) this.glow.intensity = GLOW_INTENSITY * this.glowStrength;
  }

  /**
   * An interior (session 13c) is lit by its lamps alone, room by room, so it gets a bigger pool:
   * twice the tier's lights plus two, at most five (with the fill, the torch and its bounce,
   * eight: the most an interior's materials take).
   */
  setIndoor(env: Environment): void {
    this.indoor = true;
    this.buildLamps(this.indoorLights(env));
  }

  /**
   * A general game's world under a roof (a maze, a cellar): no sun gets in, so the fill light is
   * raised until walls can be read, and a soft light goes along with the camera.
   */
  setRoofed(env: Environment, fill: HemisphericLight): void {
    const amb = hexRgb(env.ambient);
    fill.intensity = Math.max(fill.intensity, ROOFED_FILL);
    fill.groundColor.set(amb[0] * 0.75, amb[1] * 0.75, amb[2] * 0.75);
    const light = new PointLight("carried", new Vector3(0, -1000, 0), this.scene);
    light.diffuse.set(0.6 + amb[0] * 0.4, 0.46 + amb[1] * 0.4, 0.3 + amb[2] * 0.4);
    light.specular.set(0, 0, 0);
    light.range = CARRIED_RANGE;
    light.intensity = CARRIED_LIGHT;
    light.renderPriority = 2;
    this.carried = light;
  }

  private indoorLights(env: Environment): number {
    return Math.min(5, Math.max(defaultLights(env), this.settings.lights * 2 + 2));
  }

  /** The lamps a level may light (its scenery's glowing fixtures). */
  setFixtures(fixtures: readonly Fixture[]): void {
    this.fixtures = fixtures;
    this.lampClock = 1;
  }

  /** Meshes that receive the sun's shadows. */
  receive(mesh: AbstractMesh): void {
    mesh.receiveShadows = this.shadows !== null;
  }

  /** Meshes that glow (not shaded: bloom adds to them). */
  addGlow(mesh: Mesh): void {
    this.glowing.add(mesh);
    this.glow?.addIncludedOnlyMesh(mesh);
    this.glowListStale = true;
    mesh.onDisposeObservable.addOnce(() => {
      this.glowing.delete(mesh);
      this.glow?.removeIncludedOnlyMesh(mesh);
      this.glowListStale = true;
    });
  }

  /**
   * The glow layer draws only the meshes it is given as a list, rather than testing every mesh
   * in the scene each frame. The list is replaced, never edited (the engine re-checks every
   * shader when a render list is edited).
   */
  private syncGlowList(): void {
    if (!this.glowListStale || !this.glow) return;
    this.glowListStale = false;
    this.glow.mainTexture.renderList = [...this.glowing];
  }

  /** Whether tall scenery casts shadows (then it is chunked small, so only what is near is drawn into the map). */
  get sceneryShadows(): boolean {
    return this.shadows !== null && this.settings.shadowScenery;
  }

  get shadowsOn(): boolean {
    return this.shadows !== null;
  }

  /** The tier changed (the governor stepped down): shadows, lamps and glow follow. */
  setSettings(settings: TierSettings, env: Environment | null): void {
    this.settings = settings;
    if (!this.sun || !env) return;
    this.buildShadows();
    this.buildLamps(
      this.indoor ? this.indoorLights(env) : Math.min(defaultLights(env), settings.lights),
    );
    this.buildGlow();
  }

  private buildShadows(): void {
    this.shadows?.dispose();
    this.shadows = null;
    const sun = this.sun;
    const size = this.settings.shadowMap;
    if (!sun || size === 0) return;
    const g = new ShadowGenerator(size, sun);
    g.usePercentageCloserFiltering = true;
    g.filteringQuality = ShadowGenerator.QUALITY_LOW;
    g.bias = 0.0006;
    g.normalBias = 0.03;
    g.setDarkness(0.25);
    g.transparencyShadow = false;
    sun.autoUpdateExtends = false;
    sun.autoCalcShadowZBounds = false;
    const r = this.settings.shadowRange;
    sun.orthoLeft = -r;
    sun.orthoRight = r;
    sun.orthoTop = r;
    sun.orthoBottom = -r;
    sun.shadowMinZ = 1;
    sun.shadowMaxZ = 220;
    this.shadows = g;
    const map = g.getShadowMap()!;
    map.refreshRate = this.settings.shadowEvery;
    let began = 0;
    map.onBeforeRenderObservable.add(() => (began = performance.now()));
    map.onAfterRenderObservable.add(() => (this.shadowMs = performance.now() - began));
  }

  /** Meshes that cast the sun's shadow this frame (the render list is rebuilt from `out`). */
  castList(): AbstractMesh[] {
    this.casters.length = 0;
    return this.casters;
  }

  private buildLamps(count: number): void {
    for (const l of this.lamps) l.light.dispose();
    this.lamps = [];
    for (let i = 0; i < count; i++) {
      const light = new PointLight(`lamp-${i}`, new Vector3(0, -1000, 0), this.scene);
      light.intensity = LAMP_OFF;
      light.specular = Color3.Black();
      this.lamps.push({ light, fixture: null, level: 0, target: 0 });
    }
    this.lampClock = 1;
  }

  private buildGlow(): void {
    this.glow?.dispose();
    this.glow = null;
    if (!this.settings.bloom) return;
    const g = new GlowLayer("glow", this.scene, {
      mainTextureRatio: this.settings.bloomScale,
      blurKernelSize: 16,
    });
    g.intensity = GLOW_INTENSITY * this.glowStrength;
    // a glowing mesh blooms in its own colour (the mean of its vertex tints), not in white
    g.customEmissiveColorSelector = (mesh, _sub, _mat, result) => {
      const c = (mesh.metadata as { color?: readonly number[] } | null)?.color;
      if (c) result.set(c[0]!, c[1]!, c[2]!, 1);
      else result.set(1, 1, 1, 1);
    };
    for (const m of this.glowing) g.addIncludedOnlyMesh(m);
    // the glow is drawn and blurred every other frame (the merge into the picture is every frame):
    // a one-frame lag in a soft halo cannot be seen, and it halves the cost
    g.mainTexture.refreshRate = 2;
    this.glow = g;
    this.glowListStale = true;
  }

  /** Per frame: the sun's box and the lamp lights follow `focus`. */
  update(focus: RigFocus, dt: number): void {
    this.updateShadowBox(focus);
    this.updateLamps(focus, dt);
    const eye = this.scene.activeCamera?.globalPosition;
    if (this.carried && eye) this.carried.position.set(eye.x, eye.y, eye.z);
    this.syncGlowList();
    this.updateGlowVisible(dt);
  }

  /** The bloom costs a pass only while something that glows is on screen (checked four times a second). */
  private updateGlowVisible(dt: number): void {
    const g = this.glow;
    if (!g) return;
    this.glowClock += dt;
    if (this.glowClock < 0.25) return;
    this.glowClock = 0;
    const planes = this.scene.frustumPlanes;
    let seen = false;
    for (const m of this.glowing) {
      if (m.isEnabled() && (planes ? m.isInFrustum(planes) : true)) {
        seen = true;
        break;
      }
    }
    if (g.isEnabled !== seen) g.isEnabled = seen;
  }

  private updateShadowBox(focus: RigFocus): void {
    const sun = this.sun;
    const g = this.shadows;
    if (!sun || !g) return;
    const dir = sun.direction;
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len;
    const dy = dir.y / len;
    const dz = dir.z / len;
    // light-space axes, to snap the box to whole texels so the shadows do not shimmer
    let rx = dz;
    let rz = -dx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    const ux = dy * rz;
    const uy = dz * rx - dx * rz;
    const uz = -dy * rx;
    const texel = (2 * this.settings.shadowRange) / this.settings.shadowMap;
    const along = (x: number, y: number, z: number, ax: number, ay: number, az: number) =>
      x * ax + y * ay + z * az;
    const a = Math.round(along(focus.x, focus.y, focus.z, rx, 0, rz) / texel) * texel;
    const b = Math.round(along(focus.x, focus.y, focus.z, ux, uy, uz) / texel) * texel;
    const c = along(focus.x, focus.y, focus.z, dx, dy, dz);
    const dist = 110;
    sun.position.set(
      rx * a + ux * b + dx * (c - dist),
      uy * b + dy * (c - dist),
      rz * a + uz * b + dz * (c - dist),
    );
  }

  /**
   * Sets what casts shadows this frame: call after `castList()` has been filled. The engine
   * watches the list it is given and re-checks every shader in the scene whenever it is edited,
   * so the list is never edited: a new one is handed over, and only when its contents changed.
   */
  commitCasters(): void {
    const map = this.shadows?.getShadowMap();
    if (!map) return;
    const next = this.casters;
    const now = this.committed;
    let same = next.length === now.length;
    for (let i = 0; same && i < next.length; i++) same = next[i] === now[i];
    if (same) return;
    this.committed = next.slice();
    map.renderList = this.committed;
  }

  private updateLamps(focus: RigFocus, dt: number): void {
    if (this.lamps.length === 0) return;
    this.lampClock += dt;
    if (this.lampClock >= 0.25) {
      this.lampClock = 0;
      // the nearest fixtures within reach want a light
      const near = this.fixtures
        .map((f) => ({ f, d: Math.hypot(f.x - focus.x, f.y - focus.y, f.z - focus.z) }))
        .filter((e) => e.d < e.f.range * 2.2)
        .sort((p, q) => p.d - q.d)
        .slice(0, this.lamps.length)
        .map((e) => e.f);
      for (const lamp of this.lamps) lamp.target = near.includes(lamp.fixture!) ? 1 : 0;
      for (const f of near) {
        if (this.lamps.some((l) => l.fixture === f)) continue;
        // a free lamp (dark enough to move unseen) goes to the fixture
        const free = this.lamps.find((l) => l.target === 0 && l.level < 0.05);
        if (free) {
          free.fixture = f;
          free.target = 1;
          free.light.position.set(f.x, f.y, f.z);
          free.light.diffuse.set(f.color[0], f.color[1], f.color[2]);
          free.light.range = f.range;
        }
      }
    }
    for (const lamp of this.lamps) {
      lamp.level += (lamp.target - lamp.level) * Math.min(1, dt * 5);
      lamp.light.intensity = lamp.fixture
        ? Math.max(LAMP_OFF, lamp.level * 12 * (lamp.fixture.scale ?? 1))
        : LAMP_OFF;
    }
  }

  /** The fixtures' colour from a hex string (for scenery that names its glow). */
  static colorOf(hex: string): readonly [number, number, number] {
    return hexRgb(hex);
  }

  private disposeLevel(): void {
    this.carried?.dispose();
    this.carried = null;
    this.shadows?.dispose();
    this.shadows = null;
    for (const l of this.lamps) l.light.dispose();
    this.lamps = [];
    this.fixtures = [];
  }

  dispose(): void {
    this.disposeLevel();
    this.glow?.dispose();
    this.glow = null;
    this.glowing.clear();
  }
}
