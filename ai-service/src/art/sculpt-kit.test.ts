import { deflateSync } from "node:zlib";
import { type GlbFacts, checkGlb } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import {
  PLANS,
  type PlanName,
  type SculptArt,
  build,
  createSculptor,
  modelSheet,
  seenOnly,
  viewSolid,
  writeGlb,
} from "@forge/art-kit";

const zip = (d: Uint8Array) => new Uint8Array(deflateSync(d));
const STYLE = { medium: "realistic", ink: "#1a1620", seed: 3 } as const;
const FIT = { size: [1, 1.5, 1] } as const;
const sculpted = (draw: (art: SculptArt) => void) => {
  const s = createSculptor(3);
  draw(s.art);
  return s.finish();
};

/** Each plan at its smallest and largest numbers (they are held in bounds). */
const EXTREMES: Readonly<Record<PlanName, readonly string[]>> = {
  biped: ["height", "head", "build", "legs", "shoulders", "arms", "hips"],
  quadruped: ["height", "length", "width", "belly", "neck", "leg", "tail", "bushy"],
  bird: ["height", "belly", "legs", "neck", "wing", "wingWidth"],
  fish: ["length", "belly", "thin"],
  insect: ["length", "belly", "height", "reach", "leg"],
  serpent: ["length", "belly"],
  blob: ["height", "width"],
  vehicle: ["length", "width", "wheel", "wheelbase"],
  thing: [],
};

describe("the sculpting kit", { timeout: 60_000 }, () => {
  for (const plan of PLANS)
    it(`makes a sound ${plan}, plain and with its numbers pushed`, () => {
      const usual = [{}, ...EXTREMES[plan].flatMap((k) => [{ [k]: 0.001 }, { [k]: 1 }])];
      for (const o of usual) {
        const s = sculpted((art) => {
          art.body(plan, { ...o, color: "#886644", material: "fur" });
          art.ball(0.1, { at: [0, 0.4, 0.3], color: "#223344" });
        });
        const solid = build(s, { ...STYLE, medium: "lowpoly" }, FIT, 512);
        expect([...solid.pos].every(Number.isFinite), JSON.stringify(o)).toBe(true);
        expect(solid.triangles).toBeLessThan(14_000);
        const facts = checkGlb(writeGlb(solid, zip, { line: "#101010" }));
        expect(facts, JSON.stringify(o)).toMatchObject({ triangles: solid.triangles });
        if (plan !== "thing")
          expect((facts as GlbFacts).animations).toEqual(expect.arrayContaining(["idle", "walk"]));
      }
    });

  it("closes the skin: every edge is shared by two faces, and faces look outwards", () => {
    const s = sculpted((art) => {
      art.body("quadruped", { color: "#886644" });
    });
    const solid = build(s, STYLE, FIT, 512);
    const key = (i: number) => [0, 1, 2].map((k) => solid.pos[i * 3 + k]!.toFixed(4)).join(",");
    const edges = new Map<string, number>();
    let volume = 0;
    for (const list of Object.values(solid.index))
      for (let t = 0; t < list.length; t += 3) {
        const c = [list[t]!, list[t + 1]!, list[t + 2]!];
        c.forEach((a, i) => {
          const e = [key(a), key(c[(i + 1) % 3]!)].sort().join("|");
          edges.set(e, (edges.get(e) ?? 0) + 1);
        });
        const [a, b, d] = c.map((i) => [0, 1, 2].map((k) => solid.pos[i * 3 + k]!)) as number[][];
        volume +=
          a![0]! * (b![1]! * d![2]! - b![2]! * d![1]!) -
          a![1]! * (b![0]! * d![2]! - b![2]! * d![0]!) +
          a![2]! * (b![0]! * d![1]! - b![1]! * d![0]!);
      }
    expect([...edges.values()].filter((n) => n % 2 !== 0)).toHaveLength(0);
    expect(volume).toBeGreaterThan(0);
  });

  it("gives the same bytes twice, and fills the box it was given from its foot up", () => {
    const make = () =>
      build(
        sculpted((art) => {
          art.body("biped", { height: 1.5, color: "#556677", material: "cloth" });
        }),
        STYLE,
        { size: [0.6, 1.5, 0.5], foot: 0.25 },
        256,
      );
    const [a, b] = [make(), make()];
    expect(writeGlb(a, zip, { line: "#000000" })).toEqual(writeGlb(b, zip, { line: "#000000" }));
    const ys = a.pos.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(0.25, 3);
    expect(Math.max(...ys)).toBeLessThan(0.25 + 1.5 * 1.07);
  });

  it("leaves out what nobody could see: buried pieces and specks", () => {
    const s = sculpted((art) => {
      art.box([1, 1, 1], { at: [0, 0.5, 0], color: "#808080" });
      art.box([0.3, 0.3, 0.3], { at: [0, 0.5, 0], color: "#ff0000" });
      art.ball(0.001, { at: [0, 1.05, 0], color: "#00ff00" });
      art.ball(0.2, { at: [0, 1.1, 0], color: "#0000ff" });
    });
    const seen = seenOnly(s, STYLE, FIT);
    expect(seen.pieces.map((p) => p.color)).toEqual(["#808080", "#0000ff"]);
  });

  it("tells a drawing's faults in words, and holds its limits", () => {
    const fails = (draw: (art: SculptArt) => void) => () => sculpted(draw);
    expect(fails(() => undefined)).toThrow("nothing was sculpted");
    expect(fails((a) => a.mass([[0, 0, NaN, 1]], { color: "#112233" }))).toThrow("number");
    expect(fails((a) => a.ball(1, { color: "red" }))).toThrow("#rrggbb");
    expect(fails((a) => a.ball(1, { color: "#112233", bone: "nose" }))).toThrow('no bone "nose"');
    expect(
      fails((a) => {
        for (let i = 0; i < 300; i++) a.ball(0.1, { color: "#112233" });
      }),
    ).toThrow("too many pieces");
  });

  it("mirrors shapes, bones and faces", () => {
    const s = sculpted((art) => {
      const j = art.body("biped");
      art.mirror(() =>
        art.box([0.1, 0.2, 0.3], { at: [...j.handL!], bone: "handL", color: "#aa0000" }),
      );
    });
    const [l, r] = s.pieces;
    expect(s.bones[l!.bone]!.name).toBe("handL");
    expect(s.bones[r!.bone]!.name).toBe("handR");
    expect(r!.mesh.p[0]![0]).toBeCloseTo(-l!.mesh.p[0]![0]);
    const solid = build(s, { ...STYLE, medium: "flat" }, FIT, 256);
    const seen = [0, 0];
    viewSolid(solid, { yaw: 20, pitch: 10 }, 200, 200, "#ffffff", (f) => seen[solid.piece[f]!]!++);
    expect(Math.min(...seen)).toBeGreaterThan(50);
  });

  it("shows a model on a sheet of one size", () => {
    const solid = build(
      sculpted((art) => {
        art.body("bird", { color: "#3377aa" });
      }),
      STYLE,
      FIT,
      256,
    );
    const p = modelSheet(solid, "#808080");
    expect([p.w, p.h]).toEqual([1470, 420]);
  });
});
