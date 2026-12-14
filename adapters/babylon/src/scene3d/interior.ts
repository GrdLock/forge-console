/**
 * An interior on Babylon: each floor's shell (floors, walls, ceilings, cases and cabinets) as
 * textured meshes, the doors as leaves that swing (shutters roll up), the lamps as glowing
 * fittings whose light comes from the rig's pool of point lights, and the keeper's torch as a
 * spotlight. `update` takes a frame's `room`: which floor shows, which lamps are off or
 * flickering, how open each door is, where the torch points.
 */
import {
  type Mesh,
  type Scene,
  Color3,
  DirectionalLight,
  PointLight,
  RawTexture,
  SpotLight,
  Texture,
  TransformNode,
  Vector3,
} from "./babylon3d.ts";
import { type Materials, alphaMaterial, freezeStatic, makeLitMesh, makeMesh } from "./build.ts";
import { buildFurniture } from "./furniture.ts";
import {
  DOOR_HEIGHT,
  cellAt,
  ceilingAt,
  buildFloor,
  doorLeaf,
  fittingBody,
  fittingGlow,
  sightClear,
} from "./interior-geometry.ts";
import type { Fixture, LookRig } from "./lighting.ts";
import type { InteriorScene, RoomFrame } from "./lib.ts";
import { isEmpty } from "./mesh-data.ts";
import { hexRgb } from "./vec.ts";

const DEG = Math.PI / 180;

interface Door {
  readonly floor: number;
  readonly pivot: TransformNode;
  readonly kind: InteriorScene["doors"][number]["kind"];
  readonly base: number;
  open: number;
}

interface Lamp {
  readonly floor: number;
  readonly glow: Mesh;
  readonly body: Mesh | null;
  /** What the rig's light pool reads; `scale` dims it (off, flickering). */
  readonly fixture: Fixture & { scale: number };
  readonly seed: number;
}

/** A cheap smooth noise for flicker: the same lamp flickers the same way. */
function flick(t: number, seed: number): number {
  const a =
    Math.sin(t * 13.1 + seed * 7.3) +
    Math.sin(t * 31.7 + seed * 2.1) * 0.6 +
    Math.sin(t * 4.3 + seed);
  return a;
}

export class Interior {
  private readonly floors: Mesh[][] = [];
  private readonly doors: Door[] = [];
  private readonly lamps: Lamp[] = [];
  private readonly extras: { dispose(): void }[] = [];
  readonly torch: SpotLight;
  private floorShown = -1;
  private litKey = "";
  private torchFlicker = 0;
  private readonly cookie: RawTexture;
  /** The beam's direction, trailing the view a little as a hand-held light does. */
  private readonly beam = new Vector3(0, 0, 1);
  private readonly torchAt = new Vector3(0, -100, 0);
  private beamOn = false;
  private lastX = 0;
  private lastZ = 0;
  private stride = 0;
  /** Light where the beam lands, so the torch lights the room around its spot as spill does. */
  private readonly bounce: PointLight;
  /** The sun, off indoors (it would only take one of a material's light slots). */
  private readonly suns: DirectionalLight[] = [];
  private readonly lightsBefore = new Map<object, number>();
  /** Door index by "floor,x,y" cell, for sight. */
  private readonly doorAt = new Map<string, number>();

  constructor(
    private readonly scene: Scene,
    materials: Materials,
    private readonly rig: LookRig,
    readonly data: InteriorScene,
  ) {
    const cell = data.cell;
    const glassMat = alphaMaterial(scene, "case-glass", new Color3(0.55, 0.62, 0.64), 0.12);
    this.extras.push(glassMat);
    data.floors.forEach((f, i) => {
      const g = buildFloor(f, cell);
      const meshes: Mesh[] = [];
      const shell = makeLitMesh(scene, `interior-${i}`, g.shell, materials);
      freezeStatic(shell);
      rig.receive(shell);
      meshes.push(shell);
      if (!isEmpty(g.glass)) {
        const glass = makeMesh(scene, `interior-glass-${i}`, g.glass, glassMat);
        freezeStatic(glass);
        meshes.push(glass);
      }
      // the floor's furniture: one lit mesh, one for its lit screens and pilot lamps, one of glass
      const fur = buildFurniture(data.furniture ?? [], i, f.level);
      if (!isEmpty(fur.lit)) {
        const m = makeLitMesh(scene, `interior-furniture-${i}`, fur.lit, materials);
        freezeStatic(m);
        rig.receive(m);
        meshes.push(m);
      }
      if (!isEmpty(fur.glow)) {
        const m = makeMesh(scene, `interior-furniture-glow-${i}`, fur.glow, materials.glow);
        freezeStatic(m);
        rig.addGlow(m);
        meshes.push(m);
      }
      if (!isEmpty(fur.glass)) {
        const m = makeMesh(scene, `interior-furniture-glass-${i}`, fur.glass, glassMat);
        freezeStatic(m);
        meshes.push(m);
      }
      this.floors.push(meshes);
    });
    for (const d of data.doors) {
      const level = data.floors[d.floor]?.level ?? 0;
      const pivot = new TransformNode(`door-${this.doors.length}`, scene);
      const leaf = makeLitMesh(
        scene,
        `door-leaf-${this.doors.length}`,
        doorLeaf(d.kind, cell),
        materials,
        "model",
      );
      leaf.parent = pivot;
      rig.receive(leaf);
      // a door on an "x" wall lies along x; one on a "z" wall is turned to lie along z
      const base = d.axis === "x" ? 0 : -Math.PI / 2;
      if (d.axis === "x") pivot.position.set(d.x * cell, level, (d.y + 0.5) * cell);
      else pivot.position.set((d.x + 0.5) * cell, level, d.y * cell);
      pivot.rotation.y = base;
      this.doorAt.set(`${d.floor},${d.x},${d.y}`, this.doors.length);
      this.doors.push({ floor: d.floor, pivot, kind: d.kind, base, open: 0 });
    }
    data.fixtures.forEach((fx, i) => {
      const color = hexRgb(fx.color);
      const glow = makeMesh(scene, `lamp-${i}`, fittingGlow(fx.kind, color), materials.glow);
      glow.position.set(fx.x, fx.y, fx.z);
      freezeStatic(glow);
      rig.addGlow(glow);
      const bodyData = fittingBody(fx.kind);
      let body: Mesh | null = null;
      if (!isEmpty(bodyData)) {
        body = makeLitMesh(scene, `lamp-body-${i}`, bodyData, materials, "model");
        body.position.set(fx.x, fx.y, fx.z);
        freezeStatic(body);
      }
      this.lamps.push({
        floor: fx.floor,
        glow,
        body,
        // a hanging lamp lights the room below it, not the plaster it hangs from
        fixture: {
          x: fx.x,
          y: fx.y - (HANGING.has(fx.kind) ? 0.9 : fx.kind === "sconce" ? 0.35 : 0.15),
          z: fx.z,
          color,
          range: fx.range,
          scale: 1,
        },
        seed: i * 1.37,
      });
    });
    this.torch = new SpotLight(
      "torch",
      new Vector3(0, -100, 0),
      new Vector3(0, 0, 1),
      0.72,
      8,
      scene,
    );
    // a real torch: a bright middle, a soft wide spill, and no edge you can see (the cookie
    // fades the beam to nothing before the cone's own hard cut-off)
    this.torch.angle = 1.25;
    this.torch.exponent = 1.5;
    this.torch.range = 30;
    this.cookie = torchCookie(scene);
    this.torch.projectionTexture = this.cookie;
    this.torch.intensity = 0;
    this.torch.diffuse = new Color3(1, 0.93, 0.8);
    this.torch.specular = new Color3(0.35, 0.32, 0.28);
    this.bounce = new PointLight("torch-bounce", new Vector3(0, -100, 0), scene);
    this.bounce.range = 11;
    this.bounce.intensity = 0;
    this.bounce.diffuse = new Color3(1, 0.9, 0.76);
    this.bounce.specular = new Color3(0.1, 0.1, 0.08);
    // the torch and its bounce take a material's first light slots, whatever else is lit
    scene.requireLightSorting = true;
    this.torch.renderPriority = 3;
    this.bounce.renderPriority = 2;
    for (const l of scene.lights)
      if (l instanceof DirectionalLight && l.isEnabled()) {
        l.setEnabled(false);
        this.suns.push(l);
      }
    // the fill, the torch, its bounce and five lamps
    for (const m of scene.materials)
      if ("maxSimultaneousLights" in m && typeof m.maxSimultaneousLights === "number") {
        this.lightsBefore.set(m, m.maxSimultaneousLights);
        m.maxSimultaneousLights = 8;
      }
  }

  /** The fixtures for the rig's light pool: the ones lit on the floor shown. */
  private pushFixtures(room: RoomFrame): void {
    const off = new Set(room.off);
    const key = `${room.floor}|${room.off.join(",")}`;
    if (key === this.litKey) return;
    this.litKey = key;
    this.rig.setFixtures(
      this.lamps
        .filter(
          (l, i) =>
            l.floor === room.floor && !off.has(i) && this.data.fixtures[i]!.kind !== "exit-sign",
        )
        .map((l) => l.fixture),
    );
  }

  update(room: RoomFrame, seconds: number, dt: number): void {
    if (room.floor !== this.floorShown) {
      this.floorShown = room.floor;
      this.floors.forEach((meshes, i) => meshes.forEach((m) => m.setEnabled(i === room.floor)));
      this.doors.forEach((d) => d.pivot.setEnabled(d.floor === room.floor));
    }
    this.pushFixtures(room);
    const off = new Set(room.off);
    const flicker = new Set(room.flicker);
    this.lamps.forEach((l, i) => {
      const here = l.floor === room.floor;
      let on = here && !off.has(i);
      let scale = on ? 1 : 0;
      if (on && flicker.has(i)) {
        const v = flick(seconds, l.seed);
        if (v > 1.7) on = false;
        scale = on ? 0.75 + 0.25 * Math.sin(seconds * 50 + l.seed) : 0.05;
      }
      // the red door lamps of the lodge
      l.fixture.scale = scale;
      l.glow.setEnabled(on);
      l.body?.setEnabled(here);
    });
    this.doors.forEach((d, i) => {
      const want = room.doors[i] ?? 0;
      d.open += (want - d.open) * Math.min(1, dt * 12);
      if (d.kind === "shutter")
        d.pivot.position.y =
          (this.data.floors[d.floor]?.level ?? 0) + d.open * (DOOR_HEIGHT - 0.15);
      else d.pivot.rotation.y = d.base - d.open * 95 * DEG;
    });
    const t = room.torch;
    if (t.on) {
      // a weak battery dims and yellows the beam, and below a fifth it stutters
      const p = Math.max(0, Math.min(1, t.power));
      this.torchFlicker =
        p < 0.2 && Math.sin(seconds * 37) + Math.sin(seconds * 11.3) > 1.4 ? 0.25 : 1;
      // held a little right of and below the eye
      const rx = t.dz;
      const rz = -t.dx;
      const rl = Math.hypot(rx, rz) || 1;
      // a walking step sways the beam a little; standing still it settles
      const moved = Math.hypot(t.x - this.lastX, t.z - this.lastZ);
      this.lastX = t.x;
      this.lastZ = t.z;
      const walking = moved < 0.5 ? Math.min(1, moved / Math.max(dt, 1e-3) / 1.6) : 0;
      this.stride += moved * 3.4;
      const sway = 0.018 * walking;
      const lag = this.beamOn ? Math.min(1, dt * 13) : 1;
      this.beamOn = true;
      this.beam.set(
        this.beam.x + (t.dx + (rx / rl) * Math.sin(this.stride) * sway - this.beam.x) * lag,
        this.beam.y + (t.dy + Math.abs(Math.cos(this.stride)) * sway * 0.6 - this.beam.y) * lag,
        this.beam.z + (t.dz + (rz / rl) * Math.sin(this.stride) * sway - this.beam.z) * lag,
      );
      this.beam.normalize();
      // assigned, not changed in place: the light rebuilds its beam pattern's projection only then
      this.torchAt.set(t.x + (rx / rl) * 0.16, t.y - 0.14, t.z + (rz / rl) * 0.16);
      this.torch.position = this.torchAt;
      this.torch.direction = this.beam;
      const power = (2.4 + 4.8 * Math.sqrt(p)) * this.torchFlicker;
      this.torch.intensity = power;
      this.torch.diffuse.set(1, 0.88 + 0.07 * p, 0.7 + 0.14 * p);
      this.torch.range = 18 + 14 * p;
      // walk the beam through the plan until it meets a wall, the floor or the ceiling
      const fl = this.data.floors[room.floor];
      const cell = this.data.cell;
      let hx = t.x;
      let hy = t.y;
      let hz = t.z;
      if (fl) {
        const level = fl.level;
        for (let d = 0.4; d < 14; d += 0.35) {
          const x = t.x + t.dx * d;
          const y = t.y + t.dy * d;
          const z = t.z + t.dz * d;
          const cx = Math.floor(x / cell);
          const cy = Math.floor(z / cell);
          const c = cellAt(fl, cx, cy);
          if (
            c === "#" ||
            c === " " ||
            y < level + 0.05 ||
            y > level + ceilingAt(fl, cx, cy) - 0.05
          )
            break;
          hx = x;
          hy = y;
          hz = z;
        }
      }
      // just short of the spot, so it lights the surface it hit
      const back = 0.7;
      const bx = hx - t.dx * back;
      const by = hy - t.dy * back;
      const bz = hz - t.dz * back;
      const k = this.bounce.intensity <= 0.001 ? 1 : Math.min(1, dt * 10);
      const bp = this.bounce.position;
      bp.set(bp.x + (bx - bp.x) * k, bp.y + (by - bp.y) * k, bp.z + (bz - bp.z) * k);
      this.bounce.intensity = power * 0.28;
    } else {
      this.beamOn = false;
      this.torch.intensity = 0;
      this.bounce.intensity = 0;
    }
  }

  /**
   * Whether a thing at (x, y, z) can be seen from the eye: it stands on the floor being shown,
   * and a line from the eye to it (or to either side of it) passes no wall or shut door. What
   * can't be seen isn't drawn, which keeps exhibits on other floors and behind walls off the GPU
   * and the CPU.
   */
  sees(eye: { x: number; z: number }, x: number, y: number, z: number): boolean {
    const fi = this.floorShown;
    const f = this.data.floors[fi];
    if (!f) return true;
    if (y < f.level - 0.6) return false;
    const above = this.data.floors[fi + 1];
    if (above && y >= above.level - 0.3) return false;
    const dx = x - eye.x;
    const dz = z - eye.z;
    const d = Math.hypot(dx, dz);
    if (d < 3) return true;
    // to either side of it as well, so a figure half past a door frame still shows
    const sx = (-dz / d) * 0.45;
    const sz = (dx / d) * 0.45;
    return (
      this.clearTo(f, fi, eye.x, eye.z, x, z) ||
      this.clearTo(f, fi, eye.x, eye.z, x + sx, z + sz) ||
      this.clearTo(f, fi, eye.x, eye.z, x - sx, z - sz)
    );
  }

  private clearTo(
    f: InteriorScene["floors"][number],
    fi: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
  ): boolean {
    return sightClear(f, this.data.cell, ax, az, bx, bz, (x, y) => {
      const di = this.doorAt.get(`${fi},${x},${y}`);
      return di === undefined ? 1 : this.doors[di]!.open;
    });
  }

  dispose(): void {
    for (const meshes of this.floors) for (const m of meshes) m.dispose();
    for (const d of this.doors) d.pivot.dispose();
    for (const l of this.lamps) {
      l.glow.dispose();
      l.body?.dispose();
    }
    this.torch.dispose();
    this.cookie.dispose();
    this.bounce.dispose();
    for (const l of this.suns) l.setEnabled(true);
    for (const [m, n] of this.lightsBefore)
      (m as { maxSimultaneousLights: number }).maxSimultaneousLights = n;
    for (const e of this.extras) e.dispose();
  }
}

/**
 * The torch's beam pattern: a bright middle that eases into a soft spill and fades to nothing
 * well inside the square (the cone's own cut-off never shows). A touch of noise breaks up the
 * steps a smooth gradient leaves in the dark.
 */
const HANGING = new Set(["chandelier", "tube", "bulb"]);

function torchCookie(scene: Scene): RawTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 12345;
  const noise = (): number => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return ((seed >>> 8) & 0xffff) / 0xffff - 0.5;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) / 0.46;
      const fade = r >= 1 ? 0 : (1 - r * r) ** 2;
      const core = Math.exp(-((r / 0.28) ** 2));
      const v = Math.min(1, fade * (0.5 + 0.5 * core) + noise() * 0.012 * fade);
      const i = (y * size + x) * 4;
      const c = Math.round(Math.max(0, v) * 255);
      data[i] = c;
      data[i + 1] = c;
      data[i + 2] = c;
      data[i + 3] = 255;
    }
  const t = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  t.wrapU = Texture.CLAMP_ADDRESSMODE;
  t.wrapV = Texture.CLAMP_ADDRESSMODE;
  return t;
}
