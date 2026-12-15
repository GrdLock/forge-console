/** Colours: `#rrggbb` in, linear light inside the renderer, sRGB bytes out. */
import { clamp, lerp } from "./noise.ts";

export type Rgb = readonly [number, number, number];

export const isHex = (v: unknown): v is string =>
  typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

/** 0..1 sRGB. */
export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hex = (c: Rgb): string =>
  `#${c
    .map((v) =>
      Math.round(clamp(v) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export const toLinear = (v: number): number =>
  v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
export const toSrgb = (v: number): number =>
  v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

/** Perceived lightness, 0..1 (L* / 100). */
export function lightness(c: Rgb): number {
  const y = 0.2126 * toLinear(c[0]) + 0.7152 * toLinear(c[1]) + 0.0722 * toLinear(c[2]);
  return y <= 0.008856 ? y * 9.033 : 1.16 * Math.cbrt(y) - 0.16;
}

/** WCAG contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const y = (h: string) => {
    const c = rgb(h);
    return 0.2126 * toLinear(c[0]) + 0.7152 * toLinear(c[1]) + 0.0722 * toLinear(c[2]);
  };
  const [p, q] = [y(a), y(b)];
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
}

export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export const mix = (a: string, b: string, t: number): string => hex(mixRgb(rgb(a), rgb(b), t));

export function toHsl(c: Rgb): [number, number, number] {
  const mx = Math.max(...c);
  const mn = Math.min(...c);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    mx === c[0]
      ? ((c[1] - c[2]) / d + 6) % 6
      : mx === c[1]
        ? (c[2] - c[0]) / d + 2
        : (c[0] - c[1]) / d + 4;
  return [h / 6, clamp(s), l];
}
export function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 1) + 1) % 1) * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  return [r + m, g + m, b + m];
}
/** Lighter (t over 0) or darker, keeping the hue and a little more colour in the darks. */
export function tone(c: string, t: number): string {
  const v = rgb(c);
  const [h, full, l] = toHsl(v);
  // a near-white stays quiet when it is darkened: it has hardly any colour of its own
  const s = full * Math.min(1, (Math.max(...v) - Math.min(...v)) / 0.15);
  return hex(
    t >= 0
      ? fromHsl(h, s * (1 - t * 0.2), lerp(l, 1, t))
      : fromHsl(h, clamp(s * (1 - t * 0.15)), l * (1 + t)),
  );
}
export const saturate = (c: string, k: number): string => {
  const [h, s, l] = toHsl(rgb(c));
  return hex(fromHsl(h, clamp(s * k), l));
};
/** Turns the hue by `degrees`. */
export const hue = (c: string, degrees: number): string => {
  const [h, s, l] = toHsl(rgb(c));
  return hex(fromHsl(h + degrees / 360, s, l));
};
