import { describe, expect, it } from "vitest";
import { applyMood } from "./mood.ts";
import { environmentSchema } from "./schema.ts";
import { modelSchema } from "../models/schema.ts";
import {
  SURFACE_KINDS,
  darkness,
  defaultGroundKind,
  defaultLights,
  worldLookSchema,
  resolveKinds,
  sunAt,
} from "./look.ts";

const env = (over: Record<string, unknown> = {}) =>
  environmentSchema.parse({
    sky: ["#5db7ff", "#e8f6ff"],
    sun: { dir: [0.45, -0.8, 0.4], color: "#fff4d6", intensity: 1.1 },
    ambient: "#9fb4d4",
    fog: { color: "#d4ecff", near: 140, far: 620 },
    ground: { color: "#6cc45c" },
    ...over,
  });

describe("surface kinds", () => {
  it("a look names only kinds from the list, and only known keys", () => {
    expect(worldLookSchema.safeParse({ ground: "grass", road: { road: "asphalt" } }).success).toBe(
      true,
    );
    expect(worldLookSchema.safeParse({ ground: "lava" }).success).toBe(false);
    expect(worldLookSchema.safeParse({ road: { road: "url(x.png)" } }).success).toBe(false);
    expect(worldLookSchema.safeParse({ shader: "void main(){}" }).success).toBe(false);
    expect(worldLookSchema.safeParse({ exposure: 9 }).success).toBe(false);
    expect(worldLookSchema.safeParse({ lights: 9 }).success).toBe(false);
  });

  it("a model's part may name a kind or none, and nothing else", () => {
    const part = { s: "box", c: "#ffffff" };
    const model = (surface: unknown) =>
      modelSchema.safeParse({ size: [1, 1, 1], parts: [{ ...part, surface }] }).success;
    for (const k of SURFACE_KINDS) expect(model(k)).toBe(true);
    expect(model("none")).toBe(true);
    expect(model("lava")).toBe(false);
    expect(
      modelSchema.safeParse({ size: [1, 1, 1], surface: "fabric", parts: [part] }).success,
    ).toBe(true);
    expect(
      modelSchema.safeParse({ size: [1, 1, 1], surface: "bogus", parts: [part] }).success,
    ).toBe(false);
  });

  it("the environment keeps a look and refuses a bad one", () => {
    expect(env({ look: { ground: "sand" } }).look?.ground).toBe("sand");
    expect(() => env({ look: { ground: "sky-blue" } })).toThrow();
  });
});

describe("defaults", () => {
  it("guess the ground from its colour", () => {
    expect(defaultGroundKind("#6cc45c")).toBe("grass");
    expect(defaultGroundKind("#f4fbff")).toBe("snow");
    expect(defaultGroundKind("#f0dca0")).toBe("sand");
    expect(defaultGroundKind("#8a6a40")).toBe("dirt");
    expect(defaultGroundKind("#7a7a80")).toBe("rock");
  });

  it("resolve a kind for every road surface, with the named ones winning", () => {
    const k = resolveKinds(env({ look: { road: { road: "brick" }, wall: "metal" } }));
    expect(k.road.road).toBe("brick");
    expect(k.road.dirt).toBe("dirt");
    expect(k.road.boardwalk).toBe("wood");
    expect(k.road.glow).toBe("none");
    expect(k.wall).toBe("metal");
    expect(k.ground).toBe("grass");
    expect(resolveKinds(env(), { ground: "sand" }).ground).toBe("sand");
  });

  it("give lamp lights to dark worlds only, unless the look says", () => {
    expect(defaultLights(env())).toBe(0);
    // a night is dark, and not so dark that a road can't be seen in it
    const moonlit = applyMood(env({ look: { mood: "night" } }));
    expect(darkness(moonlit)).toBeGreaterThan(darkness(env()));
    expect(parseInt(moonlit.ambient.slice(1, 3), 16)).toBeGreaterThan(0x50);
    const night = env({ sky: ["#14103a", "#6a4ac8"], ambient: "#8a80d0" });
    expect(darkness(night)).toBeGreaterThan(darkness(env()));
    expect(defaultLights(night)).toBeGreaterThan(0);
    expect(defaultLights({ ...night, look: { lights: 1 } })).toBe(1);
    expect(defaultLights({ ...env(), look: { lights: 4 } })).toBe(4);
  });
});

describe("time of day", () => {
  it("leaves the sun alone with no time", () => {
    const e = env();
    expect(sunAt(e, undefined)).toMatchObject({ dir: e.sun.dir, color: e.sun.color });
  });

  it("is high and white at noon, low and warm and weaker at the ends, same heading", () => {
    const e = env();
    const noon = sunAt(e, 0.5);
    const dusk = sunAt(e, 0.95);
    expect(-noon.dir[1]).toBeGreaterThan(-dusk.dir[1]);
    expect(noon.intensity).toBeGreaterThan(dusk.intensity);
    expect(noon.ambient).toBeGreaterThan(dusk.ambient);
    const red = (h: string) => parseInt(h.slice(1, 3), 16);
    const blue = (h: string) => parseInt(h.slice(5, 7), 16);
    expect(red(dusk.color) - blue(dusk.color)).toBeGreaterThan(red(noon.color) - blue(noon.color));
    // the heading (the sign of x and z) is the environment's, and the vector is a unit one
    expect(Math.sign(dusk.dir[0])).toBe(Math.sign(e.sun.dir[0]));
    expect(Math.sign(dusk.dir[2])).toBe(Math.sign(e.sun.dir[2]));
    expect(Math.hypot(...dusk.dir)).toBeCloseTo(1, 5);
  });
});
