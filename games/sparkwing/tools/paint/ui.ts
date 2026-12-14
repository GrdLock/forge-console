/**
 * Sparkwing's panels, HUD marks, bullets and clouds (session 13d): riveted olive-drab plate for the
 * side panels and gauges, aged paper for the story box, period tracers and flak, and seamless
 * cloud layers with soft lit tops. All at twice native size (80 px a tile).
 */
import {
  type Ctx,
  type Surface,
  bevel,
  castShadow,
  chips,
  clamp,
  fbm,
  grain,
  grime,
  mask,
  paintThrough,
  pixels,
  rgb,
  rivets,
  rng,
  shade,
  smooth,
  surface,
} from "./kit.ts";

const T = 80;

/** A riveted metal plate, w by h tiles, with a recessed face for words. */
export function plate(
  wt: number,
  ht: number,
  seed: number,
  color = "#4e5038",
  face = "#1c1e18",
): Surface {
  const w = Math.round(wt * T);
  const h = Math.round(ht * T);
  const s = surface(w, h);
  const g = s.g;
  const r = Math.min(10, w * 0.04);
  const body = (gg: Ctx) => gg.roundRect(3, 3, w - 6, h - 6, r);
  g.beginPath();
  body(g);
  g.fillStyle = color;
  g.fill();
  paintThrough(
    g,
    mask(w, h, (x, y) => fbm(x / 60, y / 60, seed, 4) * 0.5),
    shade(color, 0.25),
    0.5,
  );
  paintThrough(
    g,
    mask(w, h, (x, y) => smooth(0.6, 0.75, fbm(x / 6, y / 90, seed + 1, 3)) * 0.35),
    "#151510",
  );
  bevel(g, body, 6, 0.6, 0.35);
  // the recessed face
  const m = Math.max(14, Math.min(w, h) * 0.09);
  const inner = (gg: Ctx) => gg.roundRect(m, m, w - m * 2, h - m * 2, r * 0.6);
  g.beginPath();
  inner(g);
  g.fillStyle = face;
  g.fill();
  paintThrough(
    g,
    mask(w, h, (x, y) => fbm(x / 40, y / 40, seed + 2, 3) * 0.4),
    "#3a3c30",
    0.4,
  );
  bevel(g, inner, 5, 0.1, 0.1, [0.7, 0.7]);
  g.save();
  g.beginPath();
  inner(g);
  g.clip();
  g.lineWidth = 8;
  g.filter = "blur(4px)";
  g.strokeStyle = "rgba(0,0,0,0.7)";
  g.beginPath();
  inner(g);
  g.stroke();
  g.restore();
  // rivets round the rim
  const rm = m * 0.45;
  rivets(g, [rm, rm], [w - rm, rm], 26, 2.6, 0.55);
  rivets(g, [rm, h - rm], [w - rm, h - rm], 26, 2.6, 0.55);
  rivets(g, [rm, rm], [rm, h - rm], 26, 2.6, 0.55);
  rivets(g, [w - rm, rm], [w - rm, h - rm], 26, 2.6, 0.55);
  chips(
    s,
    seed + 3,
    Math.round((w * h) / 1500),
    (x, y) => (x < m * 1.2 || y < m * 1.2 || x > w - m * 1.2 || y > h - m * 1.2 ? 0.9 : 0),
    1.6,
  );
  grain(s, seed + 4, 0.03);
  return s;
}

/** Aged paper for the story and briefings. */
export function paper(wt: number, ht: number, seed: number): Surface {
  const w = Math.round(wt * T);
  const h = Math.round(ht * T);
  const s = surface(w, h);
  const base = rgb("#d8ceb0");
  const r = rng(seed);
  void r;
  pixels(s, (x, y) => {
    const a = fbm(x / 90, y / 90, seed, 4);
    const fib = fbm(x / 3, y / 40, seed + 1, 2);
    const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
    const burn = smooth(30, 0, edge) * 0.25;
    const k = 0.86 + a * 0.16 + (fib - 0.5) * 0.05 - burn;
    const stain = smooth(0.68, 0.72, fbm(x / 50, y / 50, seed + 2, 3)) * 0.06;
    return [base[0] * (k - stain), base[1] * (k - stain * 1.2), base[2] * (k - stain * 2)];
  });
  // a soft deckled edge
  const g = s.g;
  g.globalCompositeOperation = "destination-in";
  g.filter = "blur(1.5px)";
  g.fillStyle = "#fff";
  g.beginPath();
  g.roundRect(4, 4, w - 8, h - 8, 3);
  g.fill();
  g.filter = "none";
  g.globalCompositeOperation = "source-over";
  grain(s, seed + 3, 0.025);
  return s;
}

/** Small HUD marks, square frames of `n` tiles. */
export function mark(n: number, draw: (g: Ctx, k: number) => void, seed: number): Surface {
  const sz = Math.round(n * T);
  const s = surface(sz, sz);
  s.g.translate(sz / 2, sz / 2);
  draw(s.g, sz / 2);
  s.g.setTransform(1, 0, 0, 1, 0, 0);
  grime(s, seed, 0.1, 10);
  return s;
}

export const MARKS: { id: string; n: number; seed: number; draw: (g: Ctx, k: number) => void }[] = [
  {
    // an armour pip: a small steel shield plate
    id: "pip",
    n: 0.6,
    seed: 91,
    draw: (g, k) => {
      const p = (gg: Ctx) => {
        gg.moveTo(-k * 0.6, -k * 0.75);
        gg.lineTo(k * 0.6, -k * 0.75);
        gg.lineTo(k * 0.6, 0);
        gg.quadraticCurveTo(k * 0.55, k * 0.6, 0, k * 0.85);
        gg.quadraticCurveTo(-k * 0.55, k * 0.6, -k * 0.6, 0);
        gg.closePath();
      };
      castShadow(g, p, 2, 3, 2, 0.6);
      g.beginPath();
      p(g);
      g.fillStyle = "#9aa2a2";
      g.fill();
      bevel(g, p, k * 0.14, 0.55, 0.6);
    },
  },
  {
    id: "pip-empty",
    n: 0.6,
    seed: 92,
    draw: (g, k) => {
      g.strokeStyle = "rgba(200,200,180,0.45)";
      g.lineWidth = k * 0.1;
      g.beginPath();
      g.moveTo(-k * 0.6, -k * 0.75);
      g.lineTo(k * 0.6, -k * 0.75);
      g.lineTo(k * 0.6, 0);
      g.quadraticCurveTo(k * 0.55, k * 0.6, 0, k * 0.85);
      g.quadraticCurveTo(-k * 0.55, k * 0.6, -k * 0.6, 0);
      g.closePath();
      g.stroke();
    },
  },
  {
    // a strike (bomb) left
    id: "bomb",
    n: 0.6,
    seed: 93,
    draw: (g, k) => {
      const p = (gg: Ctx) => gg.ellipse(0, -k * 0.05, k * 0.3, k * 0.62, 0, 0, Math.PI * 2);
      g.fillStyle = "#3e4438";
      g.fillRect(-k * 0.42, k * 0.45, k * 0.84, k * 0.36);
      castShadow(g, p, 2, 3, 2, 0.6);
      g.beginPath();
      p(g);
      g.fillStyle = "#5a6440";
      g.fill();
      bevel(g, p, k * 0.12, 0.55, 0.5);
      g.fillStyle = "#c9a640";
      g.fillRect(-k * 0.3, -k * 0.36, k * 0.6, k * 0.1);
    },
  },
  {
    // a life: a small swift badge
    id: "life",
    n: 0.8,
    seed: 94,
    draw: (g, k) => {
      g.fillStyle = "#d8d6c6";
      g.beginPath();
      g.arc(0, 0, k * 0.82, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#22324f";
      g.beginPath();
      g.arc(0, 0, k * 0.7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#e2e0d2";
      g.beginPath();
      g.moveTo(0, -k * 0.4);
      g.quadraticCurveTo(k * 0.24, -k * 0.18, k * 0.6, k * 0.08);
      g.quadraticCurveTo(k * 0.3, 0, k * 0.1, k * 0.08);
      g.lineTo(k * 0.22, k * 0.5);
      g.lineTo(0, k * 0.24);
      g.lineTo(-k * 0.22, k * 0.5);
      g.lineTo(-k * 0.1, k * 0.08);
      g.quadraticCurveTo(-k * 0.3, 0, -k * 0.6, k * 0.08);
      g.quadraticCurveTo(-k * 0.24, -k * 0.18, 0, -k * 0.4);
      g.fill();
    },
  },
];

// ---- bullets ---------------------------------------------------------------------------------

function streak(w: number, h: number, core: string, glow: string): Surface {
  const s = surface(w, h);
  const g = s.g;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.55, glow);
  grad.addColorStop(1, glow);
  g.filter = `blur(${w * 0.16}px)`;
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(w / 2, h * 0.55, w * 0.32, h * 0.42, 0, 0, Math.PI * 2);
  g.fill();
  g.filter = "none";
  const c = g.createLinearGradient(0, 0, 0, h);
  c.addColorStop(0, "rgba(255,255,255,0)");
  c.addColorStop(0.5, core);
  c.addColorStop(0.85, "#ffffff");
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(w / 2, h * 0.6, w * 0.13, h * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  return s;
}

function flakOrb(d: number, body: string, ring: string): Surface {
  const s = surface(d, d);
  const g = s.g;
  const c = d / 2;
  g.filter = `blur(${d * 0.06}px)`;
  g.fillStyle = ring;
  g.beginPath();
  g.arc(c, c, d * 0.44, 0, Math.PI * 2);
  g.fill();
  g.filter = "none";
  const grad = g.createRadialGradient(c - d * 0.1, c - d * 0.1, 0, c, c, d * 0.32);
  grad.addColorStop(0, shade(body, 0.55));
  grad.addColorStop(0.6, body);
  grad.addColorStop(1, shade(body, -0.4));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(c, c, d * 0.32, 0, Math.PI * 2);
  g.fill();
  return s;
}

export const BULLETS: { id: string; paint: () => Surface }[] = [
  // the Swift's guns: pale yellow tracer
  { id: "s-tracer", paint: () => streak(16, 48, "#fff2a8", "rgba(255,200,80,0.55)") },
  // enemy machine guns: warm orange tracer
  { id: "tracer", paint: () => streak(16, 40, "#ffc070", "rgba(255,120,40,0.6)") },
  // flak: a dull orb with a soft dark ring and a hot centre
  { id: "flak", paint: () => flakOrb(36, "#c9773a", "rgba(20,16,14,0.75)") },
  { id: "flak-big", paint: () => flakOrb(56, "#d0603a", "rgba(20,14,12,0.8)") },
  // cannon shells: a pale hot slug
  { id: "shell", paint: () => flakOrb(28, "#f0d890", "rgba(60,30,10,0.6)") },
];

// ---- clouds ----------------------------------------------------------------------------------

/** A seamless cloud layer, `size` px, lit from the top left; alpha is the cloud. */
export function clouds(
  size: number,
  seed: number,
  cover: number,
  tint: string,
  shadowTint: string,
  cellsAcross = 4,
): Surface {
  const s = surface(size, size);
  const top = rgb(tint);
  const und = rgb(shadowTint);
  const f = (x: number, y: number) =>
    fbm((x / size) * cellsAcross, (y / size) * cellsAcross, seed, 6, cellsAcross);
  pixels(s, (x, y) => {
    const v = f(x, y);
    const a = smooth(cover, cover + 0.16, v);
    // light: the density a little toward the sun is thinner where this side is lit
    const lit = clamp(0.5 + (v - f((x - 6 + size) % size, (y - 6 + size) % size)) * 6);
    const k = clamp(0.35 + lit * 0.65);
    return [
      und[0] + (top[0] - und[0]) * k,
      und[1] + (top[1] - und[1]) * k,
      und[2] + (top[2] - und[2]) * k,
      a * 235,
    ];
  });
  return s;
}

/**
 * A bank of low mist, wider than tall, feathered on every side so it has no edge: a lit top and a
 * cooler underside, thicker in the middle and torn at the ends.
 */
export function fogBank(w: number, h: number, seed: number): Surface {
  const s = surface(w, h);
  const top = rgb("#e6ebe4");
  const und = rgb("#9aa69c");
  pixels(s, (x, y) => {
    const u = (x / w) * 2 - 1;
    const v = (y / h) * 2 - 1;
    // an oval that fades to nothing at its rim
    const body = clamp(1 - (u * u * 0.9 + v * v * 1.15));
    const n = fbm((x / w) * 5, (y / h) * 2.2, seed, 5);
    const wisp = fbm((x / w) * 11 + 3, (y / h) * 5, seed + 9, 4);
    const d = body * smooth(0.28, 0.72, n * 0.75 + wisp * 0.35);
    const a = smooth(0.03, 0.5, d);
    const k = clamp(0.45 + (0.5 - v) * 0.35 + (n - 0.5) * 0.6);
    return [
      und[0] + (top[0] - und[0]) * k,
      und[1] + (top[1] - und[1]) * k,
      und[2] + (top[2] - und[2]) * k,
      a * 232,
    ];
  });
  return s;
}
