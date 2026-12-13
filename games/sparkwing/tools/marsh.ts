/**
 * Stage 3, Mistmere Marsh (challenge 3, signature `bomb`). Reeds, ponds and a slow river under
 * banks of mist. Frog tanks wear shells that only a bomb cracks: one alone and quiet; frogs that
 * fire rings; frogs on drifting lily rafts with moths about. Two set pieces: a convoy of lantern
 * barges down the river, and a gauntlet of moth swarms back to back. Then Bogwallow, whose shell
 * only bombs crack (it drops bombs when you're short).
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

export function marsh() {
  const p = new Plan("marsh", 26, 284, "%");
  const g = p.grid;
  const H = p.height;
  const R = (t: number) => p.row(t);
  // dry grass, reeds and woods on the hummocks; ponds between
  g.where(0, H, (x, y) => fbm(x, y, 7, 21) > 0.6, ".");
  g.where(0, H, (x, y) => g.get(x, y) === "." && fbm(x, y, 3, 22) > 0.6, "T");
  g.where(0, H, (x, y) => fbm(x, y, 6, 23) < 0.33, "o");
  // the river winds up the middle, wider in the convoy stretch
  const conv0 = R(96);
  const conv1 = R(124);
  for (let y = 0; y < H; y++) {
    const wide = y <= conv0 + 18 && y >= conv1 - 6;
    const cx = 13 + Math.sin(y / 23) * 5 + (noise(0, y, 8, 24) - 0.5) * 2;
    const half = wide ? 2.6 : 1.4;
    for (let x = 0; x < p.width; x++)
      if (Math.abs(x + 0.5 - cx) < half) g.set(x, y, "r");
      else if (Math.abs(x + 0.5 - cx) < half + 1 && g.get(x, y) === "o") g.set(x, y, "%");
  }
  // a few jetties and huts
  for (const [x, y] of [
    [4, 260],
    [20, 200],
    [6, 140],
    [19, 70],
  ] as const) {
    g.rect(x, y, 3, 2, "+").rect(x + 3, y + 1, 3, 1, "w");
  }
  g.where(0, H, (x, y) => g.get(x, y) === "%" && noise(x, y, 2, 25) > 0.9, ".");

  // mist over two stretches: things under it show only when near (they glint)
  p.hazard({ kind: "fog", row: R(40) + 18, until: R(62) });
  p.hazard({ kind: "fog", row: R(150) + 18, until: R(176) });

  const riverX = (y: number) => 13 + Math.sin(y / 23) * 5 + (noise(0, y, 8, 24) - 0.5) * 2;

  // ---- the timeline ----
  p.wave(4, {
    formation: "v",
    enemy: "moth",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3.5 },
    fire: [],
  });
  // teach: one frog tank, alone and quiet; a bomb pops its shell
  p.partAt(9, "frogtank", 13, 3, { fire: [], beat: "teach" });
  p.wave(14, {
    formation: "line",
    enemy: "moth",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [12, 10], speed: 6 },
  });
  p.wave(20, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  p.wave(24, {
    formation: "column",
    enemy: "moth",
    count: 4,
    from: 6,
    move: { kind: "sine", amp: 3, freq: 0.4, speed: 3 },
  });
  // danger: frogs that fire rings
  p.partAt(29, "frogtank", 7, 2, { beat: "danger" });
  p.partAt(32, "duckboat", riverX(R(32) + 3), 3, { fire: ["wave"] });
  p.wave(35, {
    formation: "pincer",
    enemy: "hopkite",
    count: 6,
    move: { kind: "swoop", to: [13, 11], speed: 7 },
  });
  // in the mist: boats and frogs only show close up
  p.partAt(42, "duckboat", 5, 2, { fire: ["wave"] }).partAt(44, "duckboat", 20, 3);
  p.partAt(48, "frogtank", 18, 2);
  p.wave(50, {
    formation: "v",
    enemy: "moth",
    count: 7,
    from: 13,
    leader: "redglider",
    move: { kind: "line", angle: 90, speed: 4 },
  });
  p.partAt(55, "duckboat", 8, 3, { fire: ["wave"] });
  p.wave(58, {
    formation: "line",
    enemy: "moth",
    count: 6,
    from: 25,
    move: { kind: "swoop", to: [10, 12], speed: 6 },
  });
  p.checkpoint(66);
  // mix: frogs riding drifting lily rafts, moths about
  const raft = (t: number, id: string, x0: number, x1: number, frog = true) =>
    p.mover({
      id,
      look: "lilyraft",
      rect: [1.8, 1.4],
      path: [
        [x0, R(t) + 5],
        [x1, R(t) + 3],
      ],
      period: 9,
      row: R(t) + 18,
      carries: frog ? [{ enemy: "frogtank", dx: 0, dy: 0, fire: ["burst", "ring6"] }] : [],
    });
  raft(70, "raft-1", 5, 12);
  raft(76, "raft-2", 20, 13);
  p.wave(72, {
    formation: "ring",
    enemy: "moth",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: 90, hold: 5, leave: "up" },
    beat: "mix",
  });
  p.wave(80, {
    formation: "snake",
    enemy: "moth",
    count: 6,
    from: 2,
    move: {
      kind: "path",
      points: [
        [2, -1],
        [8, 8],
        [18, 6],
        [22, 14],
        [26, 16],
      ],
      speed: 5.5,
    },
  });
  raft(84, "raft-3", 8, 18);
  p.wave(88, {
    enemy: "cache",
    from: 6,
    move: { kind: "hover", to: [6, 5], hold: 3, leave: "up" },
  });
  // the convoy: six lantern barges and frogs down the wide river
  p.setpiece("convoy", 96, 124);
  for (let k = 0; k < 6; k++) {
    const y = R(100) - k * 4.5 + 2;
    p.part(k % 2 ? "frogtank" : "lanternbarge", riverX(y), y + 0.5);
  }
  p.wave(102, {
    formation: "line",
    enemy: "moth",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [6, 12], speed: 6 },
  });
  p.wave(110, {
    formation: "line",
    enemy: "moth",
    count: 5,
    from: 25,
    move: { kind: "swoop", to: [18, 12], speed: 6 },
  });
  p.wave(118, {
    formation: "box",
    enemy: "hopkite",
    count: 4,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
    fire: [],
  });
  p.checkpoint(130);
  // the gauntlet: moth swarms back to back
  p.setpiece("gauntlet", 134, 150);
  p.wave(134, {
    id: "g1",
    formation: "wall",
    enemy: "moth",
    count: 6,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g1", 0.5, {
    id: "g2",
    formation: "v",
    enemy: "moth",
    count: 7,
    from: 13,
    leader: "redglider",
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g2", 0.5, {
    id: "g3",
    formation: "pincer",
    enemy: "moth",
    count: 6,
    move: { kind: "dive", speed: 8 },
  });
  p.after("g3", 0.5, {
    formation: "stack",
    enemy: "redglider",
    count: 4,
    from: 8,
    move: { kind: "line", angle: 95, speed: 4.5 },
  });
  // the second mist: everything together
  p.partAt(159, "frogtank", 6, 2).partAt(161, "frogtank", 19, 3);
  p.partAt(164, "lanternbarge", riverX(R(164) + 2), 2);
  p.wave(162, {
    formation: "column",
    enemy: "moth",
    count: 5,
    from: 13,
    move: { kind: "sine", amp: 4, freq: 0.3, speed: 3.2 },
  });
  p.partAt(166, "duckboat", 4, 2, { fire: ["wave"] }).partAt(167, "duckboat", 22, 3);
  p.wave(170, {
    formation: "v",
    enemy: "moth",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
    mirror: true,
  });
  raft(174, "raft-4", 18, 8);
  p.wave(178, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  p.wave(184, {
    formation: "ring",
    enemy: "moth",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: -90, hold: 5, leave: "up" },
  });
  p.wave(190, {
    formation: "line",
    enemy: "hopkite",
    count: 6,
    from: 8,
    move: { kind: "sine", amp: 2, freq: 0.4, speed: 4 },
    fire: [],
  });

  // the golden feather: inside a frog tank's shell by the far jetty
  p.part("frogtank", 19.5, 71.5, { feather: true });

  return p.build({
    title: "stage.marsh",
    goal: "stage.marsh-goal",
    radio: "stage.marsh-radio",
    theme: "marsh",
    background: "marsh",
    music: "sky-marsh",
    bossMusic: "sky-boss",
    challenge: 3,
    signature: "bomb",
    medal: { reveal: "shoot", at: [19.5, 71.5], hint: "crack" },
    boss: "bogwallow",
    start: { power: 2, weapon: "spread", bombs: 3 },
    ranks: { s: 230000, a: 145000, b: 80000 },
    after: "after-marsh",
  });
}
