/** The recipe's built-in materials and hex colours, as Babylon materials (one per look). */
import { MATERIALS } from "@forge/game-kit";
import { Color3, type Scene, StandardMaterial } from "../babylon.ts";
import { hash } from "./convert.ts";

interface Look {
  readonly colour: string;
  readonly alpha?: number;
  readonly glow?: number;
  readonly shine?: number;
}

const LOOKS: Record<(typeof MATERIALS)[number], Look> = {
  grass: { colour: "#5fae4a" },
  stone: { colour: "#8d8f94" },
  sand: { colour: "#e8d39a" },
  water: { colour: "#3a8fd8", alpha: 0.75, shine: 0.6 },
  ice: { colour: "#cdeeff", alpha: 0.9, shine: 0.8 },
  wood: { colour: "#a06a3c" },
  cloud: { colour: "#f7f9ff", glow: 0.15 },
  road: { colour: "#4a4a52" },
  lava: { colour: "#ff5a1f", glow: 0.8 },
  metal: { colour: "#b8c0c8", shine: 0.9 },
  snow: { colour: "#ffffff", glow: 0.1 },
  brick: { colour: "#b04a3a" },
};

export class Materials {
  private readonly cache = new Map<string, StandardMaterial>();
  constructor(private readonly scene: Scene) {}

  /** A built-in material name, or a colour like #ff8800. Unknown names fall back to stone. */
  get(name: string): StandardMaterial {
    const look: Look = /^#[0-9a-fA-F]{6}$/.test(name)
      ? { colour: name }
      : (LOOKS[name as keyof typeof LOOKS] ?? LOOKS.stone);
    return this.make(`mat:${name}`, look);
  }

  /** A stand-in colour for an asset the adapter can't show yet, the same every time. */
  forAsset(asset: string, alpha = 1): StandardMaterial {
    const hue = hash(asset) % 360;
    return this.make(`asset:${asset}:${alpha}`, { colour: hsl(hue, 0.65, 0.55), alpha });
  }

  private make(key: string, look: Look): StandardMaterial {
    const cached = this.cache.get(key);
    if (cached) return cached;
    const m = new StandardMaterial(key, this.scene);
    const c = Color3.FromHexString(look.colour);
    m.diffuseColor = c;
    m.specularColor = new Color3(1, 1, 1).scale(look.shine ?? 0.05);
    m.emissiveColor = c.scale(look.glow ?? 0);
    if (look.alpha !== undefined && look.alpha < 1) m.alpha = look.alpha;
    this.cache.set(key, m);
    return m;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
  }
}

function hsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}
