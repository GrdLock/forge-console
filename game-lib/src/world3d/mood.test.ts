import { describe, expect, it } from "vitest";
import { worldLookSchema } from "./look.ts";
import { MOODS, applyMood } from "./mood.ts";
import { type Environment, environmentSchema } from "./schema.ts";

const env: Environment = environmentSchema.parse({
  sky: ["#4aa0ff", "#cfe8ff"],
  sun: { dir: [-1, -2, 1], color: "#fff4e0", intensity: 1 },
  ambient: "#8090a0",
  fog: { color: "#cfe8ff", near: 80, far: 600 },
  ground: { color: "#6aa84f" },
});

describe("moods", () => {
  it("gives back the very same environment when there is no mood", () => {
    expect(applyMood(env)).toBe(env);
    const withLook = { ...env, look: { exposure: 1.4 } };
    expect(applyMood(withLook)).toBe(withLook);
  });

  it("are the same seven names in the look schema and the mood table", () => {
    for (const m of MOODS) expect(worldLookSchema.safeParse({ mood: m }).success).toBe(true);
    expect(worldLookSchema.safeParse({ mood: "sparkly" }).success).toBe(false);
  });

  it("darkens and greys a world for gloom, and the world's own look fields win", () => {
    const g = applyMood({ ...env, look: { mood: "gloom", exposure: 1.5 } });
    expect(g.sun.intensity).toBeLessThan(env.sun.intensity);
    expect(g.fog.far).toBeLessThan(env.fog.far);
    expect(g.look?.exposure).toBe(1.5);
    expect(g.look?.saturation).toBeLessThan(1);
    expect(g.look?.wear).toBeGreaterThan(0);
  });

  it("brings rain with a storm only to a world with no weather of its own", () => {
    expect(applyMood({ ...env, look: { mood: "storm" } }).weather).toBe("rain");
    expect(applyMood({ ...env, weather: "snow", look: { mood: "storm" } }).weather).toBe("snow");
  });

  it("makes every mood a valid environment", () => {
    for (const mood of MOODS)
      expect(environmentSchema.safeParse(applyMood({ ...env, look: { mood } })).success).toBe(true);
  });
});
