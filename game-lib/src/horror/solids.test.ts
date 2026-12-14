import { describe, expect, it } from "vitest";
import { INTERIOR_FURNITURE } from "../scene/protocol3d.ts";
import { parseBuilding } from "./building.ts";
import { buildingSchema, DEFAULT_TUNING, nightSchema } from "./data.ts";
import { NightSim, NO_INTENT } from "./night.ts";
import { FURNITURE_FOOTPRINT, overlap, type Solid } from "./solids.ts";

const KEEPER = 0.32;
const SIZE = 13;
const rows = Array.from({ length: SIZE }, (_, y) =>
  y === 0 || y === SIZE - 1 ? "#".repeat(SIZE) : `#${".".repeat(SIZE - 2)}#`,
);
const night = nightSchema.parse({
  title: "t",
  subtitle: "t",
  adds: "t",
  challenge: 1,
  signature: "watch",
  new: {},
  hourSeconds: 60,
  rounds: 1,
  start: { at: "start", facing: 0 },
  tasks: [{ id: "a", text: "t", hint: "t" }],
  interact: [],
  threats: [],
  lastHour: null,
  dawn: "t",
});

/** A room with one piece (or one prop) in the middle, and the keeper in it. */
function room(extra: { furniture?: unknown[]; props?: unknown[] }) {
  const building = parseBuilding(
    buildingSchema.parse({
      floors: [{ id: "g", level: 0, rows, zones: [] }],
      points: { start: [2, 2] },
      environment: "hall",
      ...extra,
    }),
  );
  const sim = new NightSim({
    building,
    night,
    threats: {},
    tuning: DEFAULT_TUNING,
    seed: 1,
    puzzleSeed: 1,
    helper: false,
    gentle: false,
    invulnerable: true,
  });
  return { building, sim };
}

/** Walks the keeper at a solid along each of its own axes, from three metres out. */
function walkInto(make: () => ReturnType<typeof room>, headOn: boolean): void {
  const { building } = make();
  const s: Solid = building.solids[0]!;
  // the solid's own axes in the world
  const ax: [number, number] = [s.cos, -s.sin];
  const az: [number, number] = [s.sin, s.cos];
  for (const [dir, half] of [
    [ax, s.hx],
    [[-ax[0], -ax[1]], s.hx],
    [az, s.hz],
    [[-az[0], -az[1]], s.hz],
  ] as const) {
    const { sim } = make();
    for (let k = 0; k < 5; k++) sim.step(NO_INTENT);
    sim.f = 0;
    sim.x = s.x + dir[0] * (half + 3);
    sim.z = s.z + dir[1] * (half + 3);
    sim.yaw = Math.atan2(s.x - sim.x, s.z - sim.z);
    let closest = -Infinity;
    for (let k = 0; k < 60 * 5; k++) {
      sim.step({ ...NO_INTENT, move: 1 });
      closest = Math.max(closest, overlap(s, sim.x, sim.z, KEEPER));
    }
    // never inside it, and stopped right at its edge
    expect(closest).toBeLessThan(0.01);
    if (headOn) expect(overlap(s, sim.x, sim.z, KEEPER)).toBeGreaterThan(-0.12);
  }
}

describe("furniture and props stop the keeper", () => {
  const kinds = INTERIOR_FURNITURE.filter((k) => FURNITURE_FOOTPRINT[k]);

  it("gives every piece you could walk into a footprint", () => {
    const open = INTERIOR_FURNITURE.filter((k) => !FURNITURE_FOOTPRINT[k]);
    expect(open.sort()).toEqual(
      [
        "breaker-panel",
        "crt",
        "curtains",
        "fuse-box",
        "keypad",
        "landscape",
        "mirror",
        "notice-board",
        "plaque",
        "portrait",
        "rug",
        "stairs-down",
        "stairs-up",
        "telephone",
        "wall-clock",
      ].filter((k) => !FURNITURE_FOOTPRINT[k as never]),
    );
  });

  it.each(kinds)("the keeper walks into a %s and stops at its edge", (kind) => {
    for (const yaw of [0, 90, -135]) {
      const square = yaw % 90 === 0;
      walkInto(() => room({ furniture: [{ kind, at: [6, 6], yaw }] }), square);
    }
  });

  it("a prop with a size stops the keeper; one without lets them through", () => {
    walkInto(() => room({ props: [{ model: "x", at: [6, 6], yaw: 90, solid: [0.6, 0.5] }] }), true);
    const { building } = room({ props: [{ model: "x", at: [6, 6] }] });
    expect(building.solids).toEqual([]);
  });

  it("a cell whose middle a piece covers is blocked for paths", () => {
    const { building } = room({ furniture: [{ kind: "table", at: [6, 6], yaw: 0 }] });
    expect(building.solidCell(0, 6, 6)).toBe(true);
    expect(building.solidCell(0, 4, 4)).toBe(false);
  });
});
