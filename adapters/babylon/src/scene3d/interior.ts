/**
 * An interior on Babylon: each floor's shell (floors, walls, ceilings, cases and cabinets) as
 * textured meshes, the doors as leaves that swing (shutters roll up), the lamps as glowing
 * fittings whose light comes from the rig's pool of point lights, and the keeper's torch as a
 * spotlight. `update` takes a frame's `room`: which floor shows, which lamps are off or
 * flickering, how open each door is, where the torch points.
 */
import { type Mesh, type Scene, Color3, SpotLight, TransformNode, Vector3 } from "./babylon3d.ts";
import { type Materials, alphaMaterial, freezeStatic, makeLitMesh, makeMesh } from "./build.ts";
import {
  DOOR_HEIGHT,
  buildFloor,
  doorLeaf,
  fittingBody,
  fittingGlow,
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
      this.doors.push({ floor: d.floor, pivot, kind: d.kind, base, open: 0 });
    }
    data.fixtures.forEach((fx, i) => {
      const color = hexRgb(fx.color);
      const glow = makeMesh(scene, `lamp-${i}`, fittingGlow(fx.kind, color), materials.glow);
      glow.position.set(fx.x, fx.y, fx.z);
      rig.addGlow(glow);
      const bodyData = fittingBody(fx.kind);
      let body: Mesh | null = null;
      if (!isEmpty(bodyData)) {
        body = makeLitMesh(scene, `lamp-body-${i}`, bodyData, materials, "model");
        body.position.set(fx.x, fx.y, fx.z);
      }
      this.lamps.push({
        floor: fx.floor,
        glow,
        body,
        fixture: { x: fx.x, y: fx.y - 0.15, z: fx.z, color, range: fx.range, scale: 1 },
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
    this.torch.range = 18;
    this.torch.intensity = 0;
    this.torch.diffuse = new Color3(1, 0.92, 0.78);
    this.torch.specular = new Color3(0.25, 0.22, 0.18);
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
      this.torch.position.set(t.x, t.y, t.z);
      this.torch.direction.set(t.dx, t.dy, t.dz);
      this.torch.intensity = (0.6 + 2.2 * Math.sqrt(p)) * this.torchFlicker;
      this.torch.diffuse.set(1, 0.85 + 0.08 * p, 0.62 + 0.18 * p);
      this.torch.range = 9 + 10 * p;
    } else this.torch.intensity = 0;
  }

  dispose(): void {
    for (const meshes of this.floors) for (const m of meshes) m.dispose();
    for (const d of this.doors) d.pivot.dispose();
    for (const l of this.lamps) {
      l.glow.dispose();
      l.body?.dispose();
    }
    this.torch.dispose();
    for (const e of this.extras) e.dispose();
  }
}
