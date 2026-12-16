/**
 * Moods (session 13d, B2): one word in a world's look that sets the feel of its light. A mood
 * shifts the environment's own sky, sun, ambient and fog toward its feel, and fills look fields
 * (exposure, contrast, saturation, vignette, wear, lamps) the environment leaves out: the
 * environment's own look fields always win. With no mood, the environment comes back unchanged
 * (the same object), so every world made before moods looks exactly as it did.
 */
import type { WorldLook } from "./look.ts";
import type { Environment } from "./schema.ts";

export const MOODS = ["bright", "overcast", "dusk", "night", "fog", "storm", "gloom"] as const;
export type Mood = (typeof MOODS)[number];

interface MoodSpec {
  /** Sky top and bottom mixed toward these by `skyMix`. */
  readonly sky?: readonly [string, string];
  readonly skyMix?: number;
  readonly sunColor?: string;
  readonly sunMix?: number;
  readonly sunScale?: number;
  readonly ambient?: string;
  readonly ambientMix?: number;
  readonly fogColor?: string;
  readonly fogMix?: number;
  readonly fogNear?: number;
  readonly fogFar?: number;
  readonly rain?: boolean;
  readonly look: WorldLook;
}

const SPECS: Readonly<Record<Mood, MoodSpec>> = {
  bright: { sunScale: 1.1, look: { exposure: 2, contrast: 1.12, saturation: 1.1 } },
  overcast: {
    sky: ["#8e979c", "#b9bfc2"],
    skyMix: 0.65,
    sunColor: "#d8dde0",
    sunMix: 0.6,
    sunScale: 0.45,
    ambient: "#8f989c",
    ambientMix: 0.3,
    fogColor: "#aab1b5",
    fogMix: 0.5,
    fogFar: 0.8,
    look: { exposure: 1.7, contrast: 1.02, saturation: 0.8, vignette: 0.18 },
  },
  dusk: {
    sky: ["#3b3a5e", "#e8935a"],
    skyMix: 0.55,
    sunColor: "#ff9a5a",
    sunMix: 0.6,
    sunScale: 0.7,
    fogColor: "#b9806a",
    fogMix: 0.4,
    look: { exposure: 1.6, saturation: 0.95, vignette: 0.22, lights: 2, time: 0.95 },
  },
  night: {
    sky: ["#05070f", "#121a2e"],
    skyMix: 0.85,
    sunColor: "#8fa6d8",
    sunMix: 0.8,
    // moonlight: dark, and a player still sees the road and what stands beside it
    sunScale: 0.6,
    ambient: "#56689a",
    ambientMix: 0.6,
    fogColor: "#0b1020",
    fogMix: 0.8,
    look: { exposure: 1.35, saturation: 0.8, vignette: 0.3, lights: 4 },
  },
  fog: {
    sky: ["#c4c9cc", "#d6dadc"],
    skyMix: 0.7,
    sunScale: 0.6,
    fogColor: "#c9ced0",
    fogMix: 0.75,
    fogNear: 0.3,
    fogFar: 0.35,
    look: { exposure: 1.75, contrast: 1.0, saturation: 0.8 },
  },
  storm: {
    sky: ["#2a2e33", "#4a5056"],
    skyMix: 0.75,
    sunColor: "#b8c0c8",
    sunMix: 0.5,
    sunScale: 0.35,
    fogColor: "#4c5258",
    fogMix: 0.6,
    fogFar: 0.6,
    rain: true,
    look: { exposure: 1.5, contrast: 1.15, saturation: 0.75, vignette: 0.25 },
  },
  gloom: {
    sky: ["#141518", "#2a2b2d"],
    skyMix: 0.8,
    sunColor: "#9aa0a6",
    sunMix: 0.5,
    sunScale: 0.3,
    ambient: "#2a2c30",
    ambientMix: 0.6,
    fogColor: "#1a1b1e",
    fogMix: 0.7,
    fogFar: 0.5,
    look: { exposure: 1.2, contrast: 1.2, saturation: 0.6, vignette: 0.45, wear: 0.4, lights: 3 },
  },
};

function mix(a: string, b: string, t: number): string {
  const p = (h: string, s: number) => parseInt(h.slice(s, s + 2), 16);
  const out = [1, 3, 5].map((s) =>
    Math.round(p(a, s) + (p(b, s) - p(a, s)) * t)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${out.join("")}`;
}

/** The environment with its mood applied; with no mood, the very same object. */
export function applyMood(env: Environment): Environment {
  const mood = env.look?.mood;
  if (!mood) return env;
  const m = SPECS[mood];
  const sky: [string, string] = m.sky
    ? [mix(env.sky[0], m.sky[0], m.skyMix ?? 0.5), mix(env.sky[1], m.sky[1], m.skyMix ?? 0.5)]
    : [env.sky[0], env.sky[1]];
  return {
    ...env,
    sky,
    sun: {
      ...env.sun,
      color: m.sunColor ? mix(env.sun.color, m.sunColor, m.sunMix ?? 0.5) : env.sun.color,
      intensity: Math.min(3, env.sun.intensity * (m.sunScale ?? 1)),
    },
    ambient: m.ambient ? mix(env.ambient, m.ambient, m.ambientMix ?? 0.5) : env.ambient,
    fog: {
      color: m.fogColor ? mix(env.fog.color, m.fogColor, m.fogMix ?? 0.5) : env.fog.color,
      near: env.fog.near * (m.fogNear ?? 1),
      far: Math.max(10, env.fog.far * (m.fogFar ?? 1)),
    },
    weather: m.rain && env.weather === "none" ? "rain" : env.weather,
    // the environment's own look fields win over the mood's
    look: { ...m.look, ...env.look },
  };
}
