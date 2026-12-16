/**
 * Draws game-package 3D scenes with Babylon.js: the only place that touches the engine for 3D
 * packages. It implements the library's `SceneRenderer3D` (a level once, then a frame per step)
 * and knows nothing of any game: models, environments and looks are all by name from the
 * package's data, library models by `lib:` name, text and sound by key.
 *
 * `showLevel` builds the world (ground, roads, scenery, sky); `showFrame` keeps the newest frame
 * and plays its sounds and starts its effects; `render` (once per page frame, driven by the
 * engine's loop unless `autoRender` is off) poses the camera and every object, draws the overlay
 * if it changed, and renders the scene.
 */
import { isRoofed } from "./blocks.ts";
import type { Bundle } from "@forge/game-lib";
import {
  type AbstractEngine,
  ChromaticAberrationPostProcess,
  Color3,
  ColorCurves,
  Color4,
  FreeCamera,
  GrainPostProcess,
  Quaternion,
  Scene,
  Vector3,
} from "./babylon3d.ts";
import { Interior } from "./interior.ts";
import { type Materials, createMaterials } from "./build.ts";
import { SurfaceTextures } from "./textures.ts";
import { LookRig } from "./lighting.ts";
import { TIER_SETTINGS, type Tier, TierGovernor, type TierSettings, tierOf } from "./quality.ts";
import { type GameAudio3d, NO_AUDIO3D } from "./audio.ts";
import { Effects } from "./effects.ts";
import type {
  Environment,
  EnvironmentsFile,
  LevelScene3D,
  LooksFile,
  ModelsFile,
  PackageModelsFile,
  Object3D,
  RenderFrame3D,
  SceneRenderer3D,
} from "./lib.ts";
import { applyMood, primitiveModels } from "./lib.ts";
import { type LibrarySource, ModelCache } from "./models.ts";
import { ObjectLayer } from "./objects.ts";
import { Overlay, type OverlayContext } from "./overlay.ts";
import type { OverlayContent } from "./overlay-layout.ts";
import { BlobShadows, type ShadowPlace, placeShadow } from "./shadows.ts";
import { Sky } from "./sky.ts";
import { type Ball, CameraGuard, obstaclesFor, sunAt } from "./lib.ts";
import { Weather } from "./weather.ts";
import { type World, World as WorldBuilder } from "./world.ts";
import { basisQuat, cross3, norm3 } from "./vec.ts";

export type Quality = "low" | "normal" | "high";

export interface SceneRenderer3dOptions {
  readonly engine: AbstractEngine;
  /** The overlay canvas's 2D context (1280 x 720). */
  readonly overlay: OverlayContext;
  readonly bundle: Bundle;
  readonly audio?: GameAudio3d;
  /** Where the built-in library's models are served, and its manifest. */
  readonly library?: LibrarySource | null;
  readonly quality?: Quality;
  /** The look tier: Low, Medium or High (default Medium, or what `quality` says). */
  readonly tier?: Tier;
  /** Overrides of the tier's settings (tests and tuning: `{ bloom: false }`). */
  readonly settings?: Partial<TierSettings>;
  /** Step down a tier by itself when the frame times go over the budget (the device's default). */
  readonly autoTier?: boolean;
  /** Called with the new tier when the governor steps down. */
  readonly onTier?: (tier: Tier, why: string) => void;
  /** Run the engine's own render loop (default). Tests turn it off and call `render()`. */
  readonly autoRender?: boolean;
}

export interface RenderStats {
  /** Objects posed in the last frame. */
  objects: number;
  /** Scenery meshes drawn (chunks times parts). */
  sceneryMeshes: number;
  effects: number;
  /** The last level's numbers, or null before one. */
  level: World["stats"] | null;
  /** Milliseconds spent in `render()` (posing, overlay and the engine's draw submit). */
  renderMs: number;
  /** Of which the sun's shadow pass (0 when shadows are off). */
  shadowMs: number;
}

export interface SceneRenderer3d extends SceneRenderer3D {
  /** Poses everything from the newest frame and draws one image. */
  render(): void;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly audio: GameAudio3d;
  readonly stats: RenderStats;
  /** The shared surface textures (tests wait for `flush()`; tools read the paint times). */
  readonly textures: SurfaceTextures;
  /** The look tier now (it only goes down by itself), and a way to set it. */
  readonly tier: Tier;
  setTier(tier: Tier): void;
  /** The current world (null before the first level). */
  readonly world: World | null;
  /** Library models that finished loading since the last call (tests wait on this). */
  whenModelsLoaded(): Promise<void>;
  /** Why a camera at `pos` is not clear of the level's models, land or water (null if it is): for dev shots. */
  cameraProblem(pos: readonly number[]): string | null;
  destroy(): void;
}

/** One data file by its schema name (a package may name its files freely). */
export function dataBySchema<T>(bundle: Bundle, schema: string): T {
  const entry = Object.entries(bundle.manifest.data).find(([, d]) => d.schema === schema);
  return (entry ? bundle.data[entry[0]] : {}) as T;
}

export const DEFAULT_ENVIRONMENT: Environment = {
  sky: ["#6fb7ff", "#e8f4ff"],
  sun: { dir: [0.4, -1, 0.3], color: "#fff4d6", intensity: 1 },
  ambient: "#8899aa",
  fog: { color: "#d4e8ff", near: 150, far: 700 },
  ground: { color: "#6aaa55" },
  weather: "none",
  clouds: 8,
  scatter: {},
};

const EMPTY_LEVEL: LevelScene3D = {
  type: "level3d",
  environment: "",
  roads: [],
  parts: [],
  scenery: [],
  music: null,
};

const DEG = Math.PI / 180;

/** The library models a package could ask for by name, found in its data, to load before they show. */
export function libraryNames(...data: unknown[]): string[] {
  const found = new Set<string>();
  const text = data.map((d) => JSON.stringify(d ?? null)).join(" ");
  for (const m of text.matchAll(/lib:[a-z0-9][a-z0-9._-]{0,39}/g)) found.add(m[0]);
  return [...found];
}

export function createSceneRenderer3d(options: SceneRenderer3dOptions): SceneRenderer3d {
  const { engine, bundle } = options;
  const audio = options.audio ?? NO_AUDIO3D;
  let tier: Tier = options.tier ?? tierOf(options.quality) ?? "medium";
  let settings: TierSettings = { ...TIER_SETTINGS[tier], ...options.settings };
  const governor = options.autoTier ? new TierGovernor(tier) : null;
  // a package's own glTF models load through the cache; everything else reads primitives only
  const allModels = dataBySchema<PackageModelsFile>(bundle, "models");
  const models: ModelsFile = primitiveModels(allModels);
  const environments = dataBySchema<EnvironmentsFile>(bundle, "environments");
  const looks = dataBySchema<LooksFile>(bundle, "looks");

  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;
  scene.clearColor = new Color4(0.8, 0.9, 1, 1);
  scene.ambientColor = Color3.Black();
  const camera = new FreeCamera("cam", new Vector3(0, 5, -10), scene);
  camera.minZ = 0.25;
  camera.maxZ = 1200;
  camera.rotationQuaternion = new Quaternion();
  camera.inputs.clear();
  scene.activeCamera = camera;

  const textures = new SurfaceTextures(scene, settings.textureSize, settings.bump);
  const materials: Materials = createMaterials(scene, textures);
  let modelsLoaded: (() => void) | null = null;
  const rig = new LookRig(scene, settings);
  const cache = new ModelCache(
    scene,
    materials,
    allModels,
    options.library ?? null,
    () => {
      thaw();
      world?.refreshModels();
      modelsLoaded?.();
    },
    (mesh) => rig.addGlow(mesh),
    bundle.assets,
  );
  const objects = new ObjectLayer(scene, cache);
  const shadows = new BlobShadows(scene);
  const effects = new Effects(scene, settings.particles);
  const overlay = new Overlay(options.overlay);
  overlay.setLooks(looks);
  for (const name of libraryNames(models, environments)) void cache.preload(name);
  for (const [id, m] of Object.entries(allModels)) if ("gltf" in m) void cache.preload(id);

  let world: World | null = null;
  let interior: Interior | null = null;
  /** An interior's props, drawn as still objects with the frame's own. */
  let props: Object3D[] = [];
  let grain: GrainPostProcess | null = null;
  let chroma: ChromaticAberrationPostProcess | null = null;
  let ambience: string | null = null;
  let sky: Sky | null = null;
  let weather: Weather | null = null;
  let env: Environment = DEFAULT_ENVIRONMENT;
  let cullDistance = 800;
  let skidUntil = 0;
  let latest: RenderFrame3D | null = null;
  let fresh = false;
  let seconds = 0;
  let lastNow = performance.now();
  let destroyed = false;
  let guard: CameraGuard | null = null;
  const guardBalls: Ball[] = [];
  // Materials are frozen once a level has settled (their shaders compiled, their lights known):
  // the engine then skips re-deciding every sub-mesh's shader each frame, which is a large part
  // of the CPU cost of a frame. Anything that changes them (a new level, a tier, a loaded model)
  // thaws them for a while first.
  let freezeIn = 0;
  // While thawed, every mesh's shaders are made ready a few at a time, so that a chunk coming
  // into view later does not stall on its first frame once the materials are frozen again.
  let warmAt = 0;
  const warm = (count: number): void => {
    const meshes = scene.meshes;
    for (let n = 0; n < count && warmAt < meshes.length; n++, warmAt++) {
      const mesh = meshes[warmAt]!;
      if (mesh.isDisposed() || !mesh.subMeshes) continue;
      const instanced =
        mesh.hasThinInstances || ((mesh as { instances?: unknown[] }).instances?.length ?? 0) > 0;
      for (const sub of mesh.subMeshes) sub.getMaterial()?.isReadyForSubMesh(mesh, sub, instanced);
    }
  };
  const thaw = (frames = 45): void => {
    scene.unfreezeMaterials();
    warmAt = 0;
    freezeIn = frames;
  };
  const stats: RenderStats = {
    objects: 0,
    sceneryMeshes: 0,
    effects: 0,
    level: null,
    renderMs: 0,
    shadowMs: 0,
  };
  const places: ShadowPlace[] = [];
  const tmpQ: [number, number, number, number] = [0, 0, 0, 1];

  /** The room's overlay part: the compass bearing is taken from where the camera looks. */
  function overlayRoom(f: RenderFrame3D): NonNullable<OverlayContent["room"]> {
    const room = f.room!;
    const c = f.camera;
    let guide: { bearing: number; dist: number } | undefined;
    if (room.guide) {
      const look = Math.atan2(c.tx - c.x, c.tz - c.z);
      let b = Math.atan2(room.guide.x - c.x, room.guide.z - c.z) - look;
      b = Math.atan2(Math.sin(b), Math.cos(b));
      guide = { bearing: b, dist: room.guide.dist };
    }
    return {
      view: room.view,
      static: room.static,
      scare: room.scare,
      ...(guide ? { guide } : {}),
      ...(room.map ? { map: room.map } : {}),
    };
  }

  function disposeInterior(): void {
    interior?.dispose();
    interior = null;
    props = [];
    grain?.dispose();
    grain = null;
    chroma?.dispose();
    chroma = null;
    ambience = null;
    audio.loops?.([]);
    audio.drone?.(0);
  }

  function showLevel(level: LevelScene3D): void {
    disposeInterior();
    overlay.setInterior(null);
    world?.dispose();
    sky?.dispose();
    weather?.dispose();
    objects.clear();
    effects.clear();
    thaw();
    env = applyMood(environments[level.environment] ?? DEFAULT_ENVIRONMENT);
    textures.setLook(env.look?.wear ?? 0, env.look?.brush);
    const far = Math.max(600, env.fog.far * 1.35);
    camera.maxZ = far;
    cullDistance = env.fog.far * settings.reach + 30;
    sky = new Sky(scene, env, { far, sun: sunAt(env, level.look?.time) });
    weather = new Weather(scene, settings.weather ? env.weather : "none");
    rig.setLevel(sky.sun, env);
    if (isRoofed(level.blocks, level.ground, sky.night)) rig.setRoofed(env, sky.ambient);
    world = new WorldBuilder(scene, materials, cache, models, env, level, rig);
    governor?.restart();
    overlay.setRoads(level.roads);
    audio.music(level.music);
    stats.level = world.stats;
    if (level.interior) {
      rig.setIndoor(env);
      overlay.setInterior(level.interior);
      interior = new Interior(scene, materials, rig, level.interior);
      props = level.interior.props.map((p, i) => ({
        id: `prop-${i}`,
        model: p.model,
        x: p.x,
        y: p.y,
        z: p.z,
        f: [Math.sin(p.yaw * DEG), 0, Math.cos(p.yaw * DEG)],
        u: [0, 1, 0],
        ...(p.scale !== 1 ? { scale: p.scale } : {}),
        ...(p.tint ? { tint: p.tint } : {}),
        state: "idle",
        t: i * 0.7,
      }));
      camera.minZ = 0.05;
      grain = new GrainPostProcess("grain", 1, camera);
      grain.animated = true;
      grain.intensity = 12;
      if (settings.bloom) {
        chroma = new ChromaticAberrationPostProcess(
          "chroma",
          engine.getRenderWidth(),
          engine.getRenderHeight(),
          1,
          camera,
        );
        chroma.aberrationAmount = 0;
      }
      // an interior's camera is placed by the game (the keeper's eye): nothing to push it out of
      guard = null;
      fresh = latest !== null;
      return;
    }
    if (world.general) {
      // the game places its own camera, which may be close to a wall
      camera.minZ = 0.08;
      guard = null;
      fresh = latest !== null;
      return;
    }
    camera.minZ = 0.25;
    guard = new CameraGuard({
      obstacles: obstaclesFor(level.scenery, models),
      groundAt: (x, z) => world!.terrain.heightAt(x, z),
      waterY: world.terrain.waterY,
      roadGap: (x, y, z) => {
        const hit = world!.index.nearest(x, y, z, 14);
        return hit && Math.abs(hit.lat) < hit.half + 0.6 && hit.height > -0.8 ? hit.height : null;
      },
    });
    // the next frame poses the camera and everything again
    fresh = latest !== null;
  }

  /** An interior frame's room: lamps, doors and the torch; the picture's grain and colour; sounds. */
  function applyRoom(room: NonNullable<RenderFrame3D["room"]>, dt: number): void {
    interior!.update(room, seconds, dt);
    const cfg = scene.imageProcessingConfiguration;
    const cctv = room.view === "cctv";
    cfg.vignetteWeight = 1 + (cctv ? 0.9 : room.vignette) * 5;
    // a security camera sees in the dark better than an eye does
    cfg.exposure = (env.look?.exposure ?? 1) * (cctv ? 2.2 : 1);
    if (cctv || env.look?.saturation !== undefined) {
      cfg.colorCurvesEnabled = true;
      cfg.colorCurves ??= new ColorCurves();
      cfg.colorCurves.globalSaturation = cctv ? -100 : ((env.look?.saturation ?? 1) - 1) * 100;
    }
    if (grain) grain.intensity = 8 + (cctv ? 40 : room.grain * 24);
    if (chroma) chroma.aberrationAmount = room.chroma * 40 + (cctv ? 6 : 0);
    if (room.ambience !== ambience) {
      ambience = room.ambience;
      audio.music(ambience);
    }
    // loops by where they are: louder near, panned to their side of the camera
    const c = latest!.camera;
    const fx = c.tx - c.x;
    const fz = c.tz - c.z;
    const fl = Math.hypot(fx, fz) || 1;
    audio.loops?.(
      room.sounds3d.map((s) => {
        const dx = s.x - c.x;
        const dz = s.z - c.z;
        const d = Math.hypot(dx, dz) || 1;
        // the camera's right is (fz, -fx) in this left-handed world
        const pan = Math.max(-1, Math.min(1, (dx * (fz / fl) - dz * (fx / fl)) / d));
        return { name: s.name, vol: s.vol, pan: cctv ? 0 : pan };
      }),
    );
    audio.drone?.(room.tension);
  }

  /** Steps the look down to `next` (the governor's call, or a test's). */
  function applyTier(next: Tier, why: string): void {
    thaw();
    tier = next;
    settings = { ...TIER_SETTINGS[next], ...options.settings };
    materials.setBump(settings.bump);
    if (world) cullDistance = env.fog.far * settings.reach + 30;
    rig.setSettings(settings, world ? env : null);
    engine.setHardwareScalingLevel(settings.scale);
    if (!settings.weather) {
      weather?.dispose();
      weather = new Weather(scene, "none");
    }
    options.onTier?.(next, why);
  }

  function ensureWorld(): void {
    if (!world) showLevel({ ...EMPTY_LEVEL });
  }

  function showFrame(frame: RenderFrame3D): void {
    ensureWorld();
    latest = frame;
    fresh = true;
    for (const s of frame.sounds) audio.play(s);
    if (frame.music !== undefined) audio.music(frame.music);
    if (frame.musicTime !== undefined) audio.sync?.(frame.musicTime);
    audio.engine(frame.engine.pitch, frame.engine.volume);
    effects.emit(frame.effects);
    if (frame.effects.some((e) => e.name === "skid")) skidUntil = performance.now() + 160;
  }

  /** The frame's camera, pulled in or lifted if it would sit inside a model, the land, the water or a kart. */
  function guardedCamera(frame: RenderFrame3D, dt: number): RenderFrame3D["camera"] {
    if (!guard) return frame.camera;
    const balls = guardBalls;
    balls.length = 0;
    const cam = frame.camera;
    // the karts other than the one the camera looks at
    let player = -1;
    let best = Infinity;
    for (let i = 0; i < frame.objects.length; i++) {
      const o = frame.objects[i]!;
      if (!o.parts?.length) continue;
      const d = Math.hypot(o.x - cam.tx, o.z - cam.tz);
      if (d < best) {
        best = d;
        player = i;
      }
    }
    for (let i = 0; i < frame.objects.length; i++) {
      const o = frame.objects[i]!;
      if (i !== player && o.parts?.length) balls.push({ x: o.x, y: o.y + 0.6, z: o.z, r: 2.1 });
    }
    guard.setBalls(balls);
    const out = { ...cam };
    return guard.guard(out, dt) ? out : cam;
  }

  function poseCamera(frame: RenderFrame3D, dt: number): void {
    const c = guardedCamera(frame, dt);
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    let dx = c.tx - px;
    let dy = c.ty - py;
    let dz = c.tz - pz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl < 1e-6) {
      dx = 0;
      dy = 0;
      dz = 1;
    } else {
      dx /= dl;
      dy /= dl;
      dz /= dl;
    }
    // roll turns the camera's up about the view direction
    const view: [number, number, number] = [dx, dy, dz];
    const right = norm3(cross3([0, 1, 0], view), [1, 0, 0]);
    const camUp = norm3(cross3(view, right), [0, 1, 0]);
    const s = Math.sin(c.roll);
    const k = Math.cos(c.roll);
    const up: [number, number, number] = [
      right[0] * s + camUp[0] * k,
      right[1] * s + camUp[1] * k,
      right[2] * s + camUp[2] * k,
    ];
    if (c.shake > 0) {
      const j = c.shake * 0.09;
      px += (Math.random() - 0.5) * j * (right[0] + 1);
      py += (Math.random() - 0.5) * j;
      pz += (Math.random() - 0.5) * j * (right[2] + 1);
    }
    camera.position.set(px, py, pz);
    const q = basisQuat(view, up, tmpQ);
    const rq = camera.rotationQuaternion!;
    rq.x = q[0];
    rq.y = q[1];
    rq.z = q[2];
    rq.w = q[3];
    camera.fov = c.fov * DEG;
  }

  function render(): void {
    if (destroyed) return;
    const t0 = performance.now();
    const frameMs = t0 - lastNow;
    const dt = Math.min(0.05, frameMs / 1000);
    lastNow = t0;
    const stepped = governor?.push(frameMs) ?? null;
    if (stepped) applyTier(stepped, `p95 over the budget at ${stats.level ? "level" : "start"}`);
    seconds += dt;
    ensureWorld();
    const w = world!;
    if (latest && fresh) {
      fresh = false;
      poseCamera(latest, dt);
      const room = latest.room;
      if (interior && room) applyRoom(room, dt);
      objects.update(
        props.length
          ? [
              ...(room?.hiddenProps?.length
                ? props.filter((_, i) => !room.hiddenProps!.includes(i))
                : props),
              ...latest.objects,
            ]
          : latest.objects,
        latest.camera,
        cullDistance,
        seconds,
        dt,
        interior && room ? (x, y, z) => interior!.sees(latest!.camera, x, y, z) : undefined,
      );
      places.length = 0;
      for (const spot of objects.spots) {
        if (w.general) {
          const under = w.shadowUnder(spot);
          if (under) places.push(under);
          continue;
        }
        const p = placeShadow(spot, w.index, w.terrain.heightAt, (road, sample) => {
          const r = w.level.roads[road]!;
          return [r.up[sample * 3]!, r.up[sample * 3 + 1]!, r.up[sample * 3 + 2]!];
        });
        if (p) places.push(p);
      }
      // the soft disc under every object stays on with the sun's shadow map: it is the contact darkening
      shadows.update(places);
      overlay.draw(
        {
          texts: latest.texts,
          hud: latest.hud,
          markers: latest.markers,
          minimap: latest.minimap,
          fade: latest.overlay.fade,
          dim: latest.overlay.dim,
          ...(latest.panels ? { panels: latest.panels } : {}),
          ...(latest.bars ? { bars: latest.bars } : {}),
          ...(latest.room ? { room: overlayRoom(latest) } : {}),
        },
        seconds,
      );
      stats.objects = objects.drawn;
    } else if (latest) {
      overlay.draw(
        {
          texts: latest.texts,
          hud: latest.hud,
          markers: latest.markers,
          minimap: latest.minimap,
          fade: latest.overlay.fade,
          dim: latest.overlay.dim,
          ...(latest.panels ? { panels: latest.panels } : {}),
          ...(latest.bars ? { bars: latest.bars } : {}),
          ...(latest.room ? { room: overlayRoom(latest) } : {}),
        },
        seconds,
      );
      if (interior && latest.room) interior.update(latest.room, seconds, dt);
    }
    audio.skid(t0 < skidUntil);
    const cp = camera.position;
    effects.update(dt);
    weather?.update(seconds, cp.x, cp.y, cp.z);
    sky?.update(cp.x, cp.y, cp.z, seconds);
    w.scenery.update(cp.x, cp.y, cp.z, cullDistance);
    w.updateBlocks(cp.x, cp.z, cullDistance);
    if (latest) {
      // the sun's shadow follows what the camera looks at (the player), and what casts it is
      // only what is near: the objects and the tall scenery
      const c = latest.camera;
      if (rig.shadowsOn) {
        const list = rig.castList();
        const reach = settings.shadowRange * 1.35;
        objects.castersNear(c.tx, c.tz, reach, settings.shadowCasters, list);
        w.blocksNear(c.tx, c.tz, reach, list);
        if (settings.shadowScenery) w.scenery.castersNear(c.tx, c.tz, reach, list);
        rig.commitCasters();
      }
      rig.update({ x: c.tx, y: c.ty, z: c.tz }, dt);
    }
    stats.sceneryMeshes = w.scenery.instances;
    stats.effects = effects.alive;
    if (freezeIn > 0) {
      warm(24);
      // an interior's lights change slots as lamps are pooled and the torch comes on: a frozen
      // shader would keep the old order (and the torch would light nothing), so it stays thawed
      if (--freezeIn === 0 && !interior) scene.freezeMaterials();
    }
    // one waiting surface is painted per frame, so a level never stalls on painting
    textures.pump();
    scene.render();
    stats.renderMs = performance.now() - t0;
    stats.shadowMs = rig.shadowsOn ? rig.shadowMs : 0;
  }

  if (options.autoRender !== false) engine.runRenderLoop(render);

  return {
    showLevel,
    showFrame,
    render,
    scene,
    camera,
    audio,
    stats,
    textures,
    get tier() {
      return tier;
    },
    setTier(next: Tier) {
      if (next !== tier) applyTier(next, "chosen");
    },
    get world() {
      return world;
    },
    cameraProblem(pos) {
      return guard ? guard.problem(pos[0]!, pos[1]!, pos[2]!) : null;
    },
    whenModelsLoaded() {
      return new Promise((resolve) => {
        modelsLoaded = () => {
          modelsLoaded = null;
          resolve();
        };
      });
    },
    destroy() {
      destroyed = true;
      disposeInterior();
      engine.stopRenderLoop(render);
      audio.stop();
      world?.dispose();
      sky?.dispose();
      weather?.dispose();
      objects.clear();
      shadows.dispose();
      effects.dispose();
      cache.dispose();
      rig.dispose();
      materials.dispose();
      textures.dispose();
      scene.dispose();
    },
  };
}
