/**
 * Stage 2, Redrock Canyon (challenge 2, signature `walls`). Red mesas over a dry river: the
 * gorge's walls push the craft along. A wide gorge with nothing in it; a gorge with turret nests
 * on the ledges; rock gates sliding across with snake formations; then Rattlerock, who bores
 * out of marked holes while the walls close in. The fork: the left gorge has a cache, the right
 * gorge the feather. The set piece is the canyon run, at double speed through a narrow gorge.
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

export function canyon() {
  const p = new Plan("canyon", 28, 262, "#");
  const g = p.grid;
  const W = p.width;
  // the canyon run: the scroll doubles for a stretch (set first: rows depend on it)
  p.speed(112, 2.5).speed(130, 1.25);
  const R = (t: number) => p.row(t);

  /** The gorge: its centre and width at each row, by the time the view's top reaches it. */
  const shape: { t: number; cx: number; w: number }[] = [
    { t: -20, cx: 14, w: 22 },
    { t: 4, cx: 14, w: 20 },
    { t: 14, cx: 14, w: 16 },
    { t: 24, cx: 13, w: 13 },
    { t: 40, cx: 15, w: 13 },
    { t: 54, cx: 14, w: 15 },
    { t: 62, cx: 14, w: 21 },
    { t: 106, cx: 14, w: 21 },
    { t: 111, cx: 14, w: 9 },
    { t: 120, cx: 11, w: 8 },
    { t: 126, cx: 17, w: 8 },
    { t: 131, cx: 14, w: 9 },
    { t: 140, cx: 14, w: 14 },
    { t: 160, cx: 13, w: 13 },
    { t: 176, cx: 14, w: 22 },
    { t: 400, cx: 14, w: 26 },
  ];
  const rows = shape.map((s) => ({ ...s, row: R(s.t) }));
  for (let y = 0; y < p.height; y++) {
    // rows count down as time goes on: find the two keys either side
    let a = rows[0]!;
    let b = rows[rows.length - 1]!;
    for (let i = 0; i < rows.length - 1; i++)
      if (y <= rows[i]!.row && y >= rows[i + 1]!.row) {
        a = rows[i]!;
        b = rows[i + 1]!;
        break;
      }
    const u = a.row === b.row ? 0 : (a.row - y) / (a.row - b.row);
    const e = u * u * (3 - 2 * u);
    const wob = (noise(0, y, 6, 3) - 0.5) * 2.2;
    const cx = a.cx + (b.cx - a.cx) * e + wob;
    const w = a.w + (b.w - a.w) * e + (noise(1, y, 4, 4) - 0.5) * 1.4;
    for (let x = 0; x < W; x++) {
      const inside = Math.abs(x + 0.5 - cx) < w / 2;
      if (inside) g.set(x, y, fbm(x, y, 5, 6) > 0.72 ? ":" : ",");
    }
  }
  // the dry river down the middle of the floor, and orchards and mesa tops on the rims
  for (let y = 0; y < p.height; y++) {
    const cx = 14 + (noise(0, y, 9, 7) - 0.5) * 6;
    for (let x = Math.round(cx - 1); x <= Math.round(cx); x++)
      if (g.get(x, y) === "," || g.get(x, y) === ":") g.set(x, y, "r");
  }
  // (no mesa tops in the canyon run or by the fork: a mesa is flyable, and those walls must hold)
  const plain = (y: number) =>
    (y >= R(131) - 2 && y <= R(112) + 20) || (y >= R(104) - 2 && y <= R(80) + 20);
  g.where(0, p.height, (x, y) => !plain(y) && g.get(x, y) === "#" && fbm(x, y, 6, 8) > 0.6, "M");
  g.where(0, p.height, (x, y) => g.get(x, y) === "M" && noise(x, y, 2, 9) > 0.62, "T");
  // a mesa is a plateau: keep a cliff ring round each one, so the gorge is always walled
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < W; x++) {
      const c = g.get(x, y);
      if (c !== "M" && c !== "T") continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const n = g.get(x + dx, y + dy);
        if (n === "," || n === ":" || n === "r") g.set(x, y, "#");
      }
    }
  // the fork: a rock spine splits the gorge, left (a cache) and right (the feather)
  const f0 = R(80);
  const f1 = R(104);
  for (let y = f1; y <= f0 + 18; y++) {
    const k = Math.min(1, Math.min(y - f1, f0 + 18 - y) / 5);
    const half = 1 + k * 2.5;
    for (let x = Math.round(14 - half); x < Math.round(14 + half); x++) g.set(x, y, "#");
  }
  for (let y = f1; y <= f0 + 18; y++)
    for (let x = 0; x < W; x++)
      if (g.get(x, y) === "M" && (g.get(x - 1, y) === "," || g.get(x + 1, y) === ","))
        g.set(x, y, "#");
  p.forks.push({
    row: f0 + 18,
    until: f1,
    sides: [
      { x0: 2, x1: 11, reason: "cache" },
      { x0: 17, x1: 26, reason: "medal" },
    ],
  });

  // ---- the timeline ----
  // teach: the wide gorge, quiet
  p.wave(6, {
    formation: "v",
    enemy: "hopkite",
    count: 5,
    from: 14,
    move: { kind: "line", angle: 90, speed: 4 },
    fire: [],
    beat: "teach",
  });
  p.wave(12, {
    formation: "line",
    enemy: "hopkite",
    count: 4,
    from: 4,
    move: { kind: "swoop", to: [12, 10], speed: 6 },
    fire: [],
  });
  p.wave(18, {
    formation: "line",
    enemy: "hopkite",
    count: 4,
    from: 20,
    move: { kind: "swoop", to: [12, 10], speed: 6 },
    mirror: true,
  });
  // danger: the narrower gorge, nests on the ledges
  const ledge = (t: number, side: -1 | 1, dy = 2, extra = {}) => {
    const y = R(t) + dy;
    let x = side < 0 ? 0 : W - 1;
    while (
      x > 0 &&
      x < W - 1 &&
      (g.get(x, y) === "#" || g.get(x, y) === "M" || g.get(x, y) === "T")
    )
      x -= side;
    p.part("nest", x + 0.5 + side * 0.1, y + 0.5, extra);
  };
  ledge(26, -1, 2, { beat: "danger" });
  ledge(29, 1, 1);
  p.wave(31, {
    formation: "column",
    enemy: "tumbletop",
    count: 3,
    from: 14,
    move: { kind: "hover", to: [14, 5], hold: 3, leave: "up" },
  });
  ledge(36, -1, 3);
  ledge(38, 1, 2);
  p.wave(42, {
    formation: "v",
    enemy: "hopkite",
    count: 5,
    from: 13,
    move: { kind: "swoop", to: [14, 11], speed: 6.5 },
  });
  p.wave(47, {
    enemy: "cache",
    from: 8,
    move: { kind: "hover", to: [8, 5], hold: 3, leave: "up" },
  });
  p.checkpoint(52);
  // mix: rock gates sliding across, with snakes threading them
  const gate = (t: number, id: string, x0: number, x1: number, period: number) =>
    p.mover({
      id,
      look: "rockgate",
      rect: [4, 1.2],
      solid: true,
      path: [
        [x0, R(t) + 4],
        [x1, R(t) + 4],
      ],
      period,
      row: R(t) + 20,
    });
  gate(58, "gate-1", 9, 19, 5);
  gate(63, "gate-2", 19, 9, 6);
  gate(68, "gate-3", 8, 20, 5.5);
  p.wave(58, {
    formation: "snake",
    enemy: "hopkite",
    count: 6,
    from: 4,
    move: {
      kind: "path",
      points: [
        [4, -1],
        [8, 6],
        [20, 8],
        [10, 14],
        [14, 20],
      ],
      speed: 6,
    },
    beat: "mix",
  });
  p.wave(66, {
    formation: "snake",
    enemy: "hopkite",
    count: 6,
    from: 24,
    move: {
      kind: "path",
      points: [
        [24, -1],
        [18, 6],
        [6, 8],
        [16, 14],
        [12, 20],
      ],
      speed: 6,
    },
  });
  p.wave(72, {
    formation: "pincer",
    enemy: "redglider",
    count: 6,
    move: { kind: "swoop", to: [14, 12], speed: 7 },
  });
  // the fork: each side has its own
  p.wave(84, {
    enemy: "cache",
    from: 6,
    move: { kind: "hover", to: [6, 6], hold: 4, leave: "up" },
    fork: [0, 0],
  });
  p.part("drillmole", 4.5, R(86) + 4, { fork: [0, 0] });
  p.part("drillmole", 23.5, R(88) + 3, { fork: [0, 1] });
  p.wave(92, {
    formation: "column",
    enemy: "tumbletop",
    count: 2,
    from: 6,
    move: { kind: "hover", to: [6, 6], hold: 2, leave: "up" },
  });
  p.wave(92, {
    formation: "column",
    enemy: "tumbletop",
    count: 2,
    from: 22,
    move: { kind: "hover", to: [22, 6], hold: 2, leave: "up" },
  });
  p.wave(99, {
    formation: "line",
    enemy: "hopkite",
    count: 5,
    from: 14,
    move: { kind: "line", angle: 90, speed: 5 },
  });
  p.checkpoint(108);
  // the canyon run: double speed through a narrow, winding gorge
  p.setpiece("canyon", 112, 131);
  p.wave(114, {
    formation: "column",
    enemy: "hopkite",
    count: 4,
    from: 12,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(120, {
    formation: "column",
    enemy: "redglider",
    count: 3,
    from: 11,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(126, {
    formation: "column",
    enemy: "hopkite",
    count: 4,
    from: 17,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  // the wider gorge after the run: everything together
  ledge(136, -1, 2);
  ledge(137, 1, 3);
  p.wave(139, {
    formation: "box",
    enemy: "tumbletop",
    count: 4,
    from: 14,
    move: { kind: "hover", to: [14, 5], hold: 3, leave: "up" },
  });
  p.part("drillmole", 0, 0);
  p.wave(146, {
    formation: "v",
    enemy: "hopkite",
    count: 7,
    from: 14,
    leader: "redglider",
    move: { kind: "line", angle: 90, speed: 4.5 },
    mirror: true,
  });
  ledge(150, -1, 1);
  ledge(152, 1, 2);
  p.wave(156, {
    formation: "pincer",
    enemy: "hopkite",
    count: 6,
    move: { kind: "dive", speed: 9 },
  });
  p.wave(162, {
    formation: "ring",
    enemy: "tumbletop",
    count: 5,
    from: 14,
    move: { kind: "orbit", to: [14, 6], r: 3, spin: 70, hold: 5, leave: "up" },
  });
  p.wave(170, {
    formation: "wall",
    enemy: "hopkite",
    count: 6,
    from: 14,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.wave(176, {
    enemy: "cache",
    from: 20,
    move: { kind: "hover", to: [20, 5], hold: 3, leave: "up" },
  });
  // drill moles poke out of the walls all along
  for (const t of [22, 34, 44, 60, 76, 142, 158, 166]) {
    const y = R(t) + 3;
    for (const side of [-1, 1] as const) {
      if ((t + side) % 2) continue;
      let x = side < 0 ? 1 : W - 2;
      while (
        x > 1 &&
        x < W - 2 &&
        g.get(x, y) !== "," &&
        g.get(x, y) !== ":" &&
        g.get(x, y) !== "r"
      )
        x -= side;
      p.part("drillmole", x + 0.5, y + 0.5);
    }
  }
  // remove the placeholder (kept the list readable above)
  p.parts.splice(
    p.parts.findIndex((q) => q.x === 0 && q.y === 0),
    1,
  );

  return p.build({
    title: "stage.canyon",
    goal: "stage.canyon-goal",
    radio: "stage.canyon-radio",
    theme: "canyon",
    background: "canyon",
    music: "sky-canyon",
    bossMusic: "sky-boss",
    challenge: 2,
    signature: "walls",
    medal: { reveal: "fork", at: [22, f1 + 8], hint: "bell" },
    boss: "rattlerock",
    start: { power: 2, weapon: "spread", bombs: 3 },
    ranks: { s: 235000, a: 150000, b: 85000 },
    after: "after-canyon",
  });
}
