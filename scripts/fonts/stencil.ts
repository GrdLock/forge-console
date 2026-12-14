/**
 * Forge Stencil: a heavy, condensed capital stencil drawn for Forge (session 13d), the lettering
 * of crates, hangars and aircraft noses. Letters are bars, slanted strokes and ring arcs on a
 * 700-unit cap height; the gaps are the stencil's bridges. Lower case draws as capitals.
 */
import type { Contour, FontSpec, Glyph } from "./ttf.ts";

const C = 700; // cap height
const T = 128; // vertical stem
const H = 112; // horizontal bar
const G = 44; // stencil gap
const SB = 46; // side bearing

type Piece = Contour;

const r = (x0: number, y0: number, x1: number, y1: number): Piece => [
  [x0, y0],
  [x0, y1],
  [x1, y1],
  [x1, y0],
];

/** A slanted stroke with level ends: centre xb at yb, centre xt at yt, w wide across. */
const d = (xb: number, xt: number, w: number, yb = 0, yt = C): Piece => [
  [xb - w / 2, yb],
  [xt - w / 2, yt],
  [xt + w / 2, yt],
  [xb + w / 2, yb],
];

const rad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * A ring arc from a0 to a1 degrees (anticlockwise from +x): rx and ry outside, the ring tx thick
 * at the sides and ty at the top and bottom.
 */
function ring(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  tx = T,
  ty = H,
): Piece[] {
  const steps = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 5));
  const at = (a: number, ox: number, oy: number): [number, number] => [
    cx + ox * Math.cos(rad(a)),
    cy + oy * Math.sin(rad(a)),
  ];
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    outer.push(at(a, rx, ry));
    inner.push(at(a, rx - tx, ry - ty));
  }
  return [[...outer, ...inner.reverse()]];
}

/** The angle a stencil gap takes on a ring of this size. */
const gapDeg = (rx: number, ry: number): number => ((G / ((rx + ry) / 2 - T / 4)) * 180) / Math.PI;

/** A ring split by stencil gaps centred on the given angles. */
function ringGaps(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  gaps: number[],
): Piece[] {
  const g = gapDeg(rx, ry) / 2;
  const cuts = [...gaps].sort((a, b) => a - b);
  const out: Piece[] = [];
  let from = a0;
  for (const c of cuts) {
    out.push(...ring(cx, cy, rx, ry, from, c - g));
    from = c + g;
  }
  out.push(...ring(cx, cy, rx, ry, from, a1));
  return out;
}

/** A whole ring cut by stencil gaps at the given angles. */
function ringCut(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  gaps: number[],
  tx = T,
  ty = H,
): Piece[] {
  const g = gapDeg(rx, ry) / 2;
  const cuts = [...gaps].sort((a, b) => a - b);
  return cuts.flatMap((c, i) =>
    ring(cx, cy, rx, ry, c + g, (cuts[i + 1] ?? cuts[0]! + 360) - g, tx, ty),
  );
}

const mirrorX = (w: number, pieces: Piece[]): Piece[] =>
  pieces.map((p) => p.map(([x, y]) => [w - x, y] as [number, number]));
const rotate180 = (w: number, pieces: Piece[]): Piece[] =>
  pieces.map((p) => p.map(([x, y]) => [w - x, C - y] as [number, number]));
const shift = (dx: number, dy: number, pieces: Piece[]): Piece[] =>
  pieces.map((p) => p.map(([x, y]) => [x + dx, y + dy] as [number, number]));

/** A centre x of slanted stroke (xb at 0, xt at C) at height y. */
const along = (xb: number, xt: number, y: number, yb = 0, yt = C): number =>
  xb + ((xt - xb) * (y - yb)) / (yt - yb);

function six(): Piece[] {
  const W = 480;
  return [
    ...ringCut(W / 2, 230, W / 2, 230, [90]),
    ...ring(W / 2, 470, W / 2, 230, 35, 180),
    r(0, 230, T, 470),
  ];
}

const COMMA: Piece = [
  [0, T],
  [T, T],
  [T, 0],
  [40, -150],
  [0, -150],
];
const CLOSE: Piece = COMMA.map(([x, y]) => [x, y + 560] as [number, number]);
const OPEN: Piece = COMMA.map(([x, y]) => [T - x, 538 - y] as [number, number]);

const GLYPHS: Record<string, () => Piece[]> = {
  A: () => {
    const W = 540;
    const w = 150;
    const lb = w / 2;
    const lt = W / 2 - G / 2 - w / 2;
    const y = 225;
    return [
      d(lb, lt, w),
      ...mirrorX(W, [d(lb, lt, w)]),
      r(along(lb, lt, y), y - H / 2, W - along(lb, lt, y), y + H / 2),
    ];
  },
  B: () => {
    const W = 500;
    return [
      r(0, 0, T, C),
      r(T + G, C - H, 300, C),
      r(T + G, 300, 300, 300 + H),
      r(T + G, 0, 284, H),
      ...ring(300, 500, 170, 200, -90, 90),
      ...ring(284, 206, W - 284, 206, -90, 90),
    ];
  },
  C: () => {
    const W = 500;
    return ringGaps(W / 2, C / 2, W / 2, C / 2, 42, 318, [180]);
  },
  D: () => {
    const W = 520;
    const cx = W - 260;
    return [
      r(0, 0, T, C),
      r(T + G, C - H, cx, C),
      r(T + G, 0, cx, H),
      ...ring(cx, C / 2, 260, C / 2, -90, 90),
    ];
  },
  E: () => {
    const W = 420;
    return [
      r(0, 0, T, C),
      r(T + G, C - H, W, C),
      r(T + G, 300, W - 40, 300 + H),
      r(T + G, 0, W, H),
    ];
  },
  F: () => {
    const W = 410;
    return [r(0, 0, T, C), r(T + G, C - H, W, C), r(T + G, 290, W - 40, 290 + H)];
  },
  G: () => {
    const W = 520;
    const cx = W / 2;
    return [
      ...ringGaps(cx, C / 2, cx, C / 2, 40, 330, [180]),
      r(290, 290, W, 290 + H),
      r(W - T, 150, W, 290 + H),
    ];
  },
  H: () => {
    const W = 500;
    return [r(0, 0, T, C), r(W - T, 0, W, C), r(T + G, 300, W - T - G, 300 + H)];
  },
  I: () => [r(0, 0, T, C)],
  J: () => {
    const W = 420;
    return [r(W - T, 210 + G, W, C), ...ring(W / 2, 210, W / 2, 210, 195, 360)];
  },
  K: () => {
    const W = 500;
    const w = 150;
    return [
      r(0, 0, T, C),
      d(T + G + 70, W - w / 2, w, 320, C),
      d(W - w / 2, T + G + 110, w, 0, 380),
    ];
  },
  L: () => [r(0, 0, T, C), r(T + G, 0, 400, H)],
  M: () => {
    const W = 700;
    const w = 150;
    // the diagonals hang from the stems' tops and part at the bottom of the V
    const xt = T / 2 + 20;
    const xb = W / 2 - G / 2 - w / 2;
    return [
      r(0, 0, T, C),
      r(W - T, 0, W, C),
      d(xb, xt, w, 140, C),
      ...mirrorX(W, [d(xb, xt, w, 140, C)]),
    ];
  },

  N: () => {
    const W = 540;
    const w = 150;
    return [r(0, 0, T, C), r(W - T, 0, W, C), d(W - T / 2 - 20, T / 2 + 20, w)];
  },

  O: () => {
    const W = 520;
    return ringCut(W / 2, C / 2, W / 2, C / 2, [90, 270]);
  },
  P: () => {
    const W = 480;
    const cx = W - 210;
    return [
      r(0, 0, T, C),
      r(T + G, C - H, cx, C),
      r(T + G, 280, cx, 280 + H),
      ...ring(cx, 490, 210, 210, -90, 90),
    ];
  },
  Q: () => {
    const W = 520;
    return [...ringCut(W / 2, C / 2, W / 2, C / 2, [90, 270]), d(W - 70, W - 180, 120, -70, 180)];
  },
  R: () => {
    const W = 500;
    const cx = W - 220;
    return [
      r(0, 0, T, C),
      r(T + G, C - H, cx, C),
      r(T + G, 280, cx, 280 + H),
      ...ring(cx, 490, 220, 210, -90, 90),
      d(W - 75, T + G + 140, 150, 0, 300),
    ];
  },
  S: () => {
    const W = 480;
    return [
      ...ring(W / 2, 500, W / 2, 200, 12, 270 - gapDeg(W / 2, 200)),
      ...ring(W / 2, 206, W / 2, 206, 192, 450),
    ];
  },
  T: () => {
    const W = 480;
    return [r(0, C - H, W, C), r(W / 2 - T / 2, 0, W / 2 + T / 2, C - H - G)];
  },
  U: () => {
    const W = 500;
    return [
      r(0, 250, T, C),
      r(W - T, 250, W, C),
      ...ringGaps(W / 2, 250, W / 2, 250, 180, 360, [270]),
    ];
  },
  V: () => {
    const W = 520;
    const w = 150;
    const left = d(W / 2 - G / 2 - w / 2, w / 2, w);
    return [left, ...mirrorX(W, [left])];
  },
  W: () => {
    const W = 1000;
    const w = 118;
    const v1 = W * 0.3;
    const out: Piece[] = [
      d(v1 - G / 2 - w / 2, w / 2, w),
      d(v1 + G / 2 + w / 2, W / 2 - G / 2 - w / 2, w, 0, 560),
    ];
    return [...out, ...mirrorX(W, out)];
  },

  X: () => {
    const W = 520;
    const w = 145;
    const ym = C / 2;
    const a = d(w / 2, W - w / 2, w);
    const lo = d(W - w / 2, along(W - w / 2, w / 2, ym - G / 2 - 40), w, 0, ym - G / 2 - 40);
    const hi = d(along(W - w / 2, w / 2, ym + G / 2 + 40), w / 2, w, ym + G / 2 + 40, C);
    return [a, lo, hi];
  },
  Y: () => {
    const W = 520;
    const w = 145;
    const arm = d(W / 2 - G / 2 - w / 2, w / 2, w, 330, C);
    return [arm, ...mirrorX(W, [arm]), r(W / 2 - T / 2, 0, W / 2 + T / 2, 330 - G)];
  },
  Z: () => {
    const W = 480;
    const w = 150;
    return [r(0, C - H, W, C), r(0, 0, W, H), d(w / 2 + 10, W - w / 2 - 10, w, H + G, C - H - G)];
  },
  "0": () => {
    const W = 480;
    return ringCut(W / 2, C / 2, W / 2, C / 2, [90, 270]);
  },
  "1": () => {
    const x = 150;
    return [
      r(x, 0, x + T, C),
      [
        [0, 520],
        [0, 630],
        [x - G, C],
        [x - G, C - 110],
      ],
    ];
  },
  "2": () => {
    const W = 480;
    const w = 150;
    return [
      ...ring(W / 2, 490, W / 2, 210, -28, 165),
      d(w / 2 + 20, W - 110, w, H + G, 400),
      r(0, 0, W, H),
    ];
  },
  "3": () => {
    const W = 460;
    const cx = 220;
    return [
      ...ring(cx, 500, W - cx, 200, -90, 160),
      ...ring(cx, 206, W - cx, 206, -160, 90 - gapDeg(240, 206)),
      r(130, 300, cx, 300 + H),
    ];
  },
  "4": () => {
    const W = 480;
    const x = 300;
    return [r(x, 0, x + T, C), r(0, 170, W, 170 + H), d(75, x - G - 70, 140, 170 + H, C)];
  },
  "5": () => {
    const W = 480;
    const cx = 230;
    return [
      r(40, C - H, W, C),
      r(40, 400, 40 + T, C - H - G),
      r(40, 358, cx, 470),
      ...ring(cx, 235, W - cx, 235, -150, 90),
    ];
  },
  "6": six,
  "7": () => {
    const W = 480;
    return [r(0, C - H, W, C), d(150, W - 75, 150, 0, C - H - G)];
  },
  "8": () => {
    const W = 480;
    return [
      ...ringCut(W / 2, 500, 210, 200, [0, 180]),
      ...ringCut(W / 2, 206, W / 2, 206, [0, 180]),
    ];
  },
  "9": () => rotate180(480, six()),
  " ": () => [],
  ".": () => [r(0, 0, T, T)],
  ",": () => [COMMA],
  ":": () => [r(0, 0, T, T), r(0, 380, T, 380 + T)],
  ";": () => [COMMA, r(0, 380, T, 380 + T)],
  "!": () => [r(0, T + G, T, C), r(0, 0, T, T)],
  "?": () => {
    const W = 440;
    return [
      ...ring(W / 2, 500, W / 2, 200, -55, 160),
      d(W / 2, 330, T, T + G, 360),
      r(W / 2 - T / 2, 0, W / 2 + T / 2, T),
    ];
  },
  "'": () => [r(0, 460, 100, C)],
  '"': () => [r(0, 460, 100, C), r(160, 460, 260, C)],
  "’": () => [CLOSE],
  "‘": () => [OPEN],
  "”": () => [CLOSE, ...shift(T + 60, 0, [CLOSE])],
  "“": () => [OPEN, ...shift(T + 60, 0, [OPEN])],
  "-": () => [r(0, 290, 300, 290 + H)],
  "–": () => [r(0, 290, 500, 290 + H)],
  "—": () => [r(0, 290, 900, 290 + H)],
  "/": () => [d(65, 315, 130)],
  "(": () => ring(300, C / 2, 300, 470, 125, 235),
  ")": () => mirrorX(0, ring(300, C / 2, 300, 470, 125, 235)),
  "+": () => [r(0, 290, 420, 290 + H), r(146, 120, 274, 570)],
  "=": () => [r(0, 170, 420, 170 + H), r(0, 400, 420, 400 + H)],
  "&": () => [
    ...ringGaps(220, 206, 220, 206, 40, 330, [180]),
    ...ring(200, 530, 150, 170, -20, 230),
    d(440, 150, 140, 0, 420),
  ],
  "#": () => [
    d(120, 200, 110),
    d(300, 380, 110),
    r(0, 190, 480, 190 + 90),
    r(0, 420, 480, 420 + 90),
  ],
  "%": () => [
    ...ringCut(110, 560, 110, 140, [90, 270], 70, 60),
    d(110, 450, 110),
    ...ringCut(450, 140, 110, 140, [90, 270], 70, 60),
  ],
};

/** The glyph a character draws: lower case as the capital. */
const ALIASES: Record<string, string> = { "×": "X" };

function bounds(pieces: Piece[]): { x0: number; x1: number } {
  const xs = pieces.flat().map((p) => p[0]);
  return { x0: Math.min(...xs), x1: Math.max(...xs) };
}

export function stencilFont(): FontSpec {
  const glyphs: Glyph[] = [];
  for (const [ch, make] of Object.entries(GLYPHS)) {
    const pieces = make();
    let chars = ch;
    if (/[A-Z]/.test(ch)) chars += ch.toLowerCase();
    for (const [from, to] of Object.entries(ALIASES)) if (to === ch) chars += from;
    if (ch === " ") {
      glyphs.push({ chars: "  ", advance: 230, contours: [] });
      continue;
    }
    const { x0, x1 } = bounds(pieces);
    glyphs.push({
      chars,
      advance: x1 - x0 + 2 * SB,
      contours: shift(SB - x0, 0, pieces),
    });
  }
  return {
    family: "Forge Stencil",
    unitsPerEm: 1000,
    ascender: 860,
    descender: -240,
    capHeight: C,
    xHeight: C,
    weight: 700,
    version: "1.000",
    copyright: "Forge Stencil, made for Forge. Public domain (CC0 1.0).",
    glyphs,
  };
}
