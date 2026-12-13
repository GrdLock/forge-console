/**
 * Stage 1, Harbour Isles (challenge 1, signature `formation`). Turquoise sea, sandy islets,
 * docks and a lighthouse. The gliders teach formations: a calm V with no fire, V's that shoot,
 * V's together with the boats, then Tugtug, whose plates fall only to whole formations. The set
 * piece is the Cog Barge sailing up under the craft.
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

const line = (angle = 90, speed = 4) => ({ kind: "line", angle, speed });

export function harbour() {
  const p = new Plan("harbour", 26, 228, "~");
  const g = p.grid;
  const H = p.height;
  // the sea: shallows over sandbanks, a few islets with beaches and villages
  g.where(0, H, (x, y) => fbm(x, y, 8, 1) > 0.62, "-");
  const islet = (cx: number, cy: number, rx: number, ry: number, seed: number, village = false) => {
    g.blob(cx, cy, rx + 1.2, ry + 1.2, "-", seed, 0.3, "~");
    g.blob(cx, cy, rx, ry, ".", seed);
    g.ring(".", "~-", ":", Math.floor(cy - ry - 3), Math.ceil(cy + ry + 3));
    g.where(
      Math.floor(cy - ry),
      Math.ceil(cy + ry),
      (x, y) => g.get(x, y) === "." && fbm(x, y, 3, seed + 3) > 0.62,
      "T",
    );
    if (village) {
      g.rect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2, "+");
      g.rect(Math.round(cx) + 2, Math.round(cy), 1, 2, "+");
    }
  };
  islet(5, 200, 4, 5, 3, true);
  islet(21, 180, 4, 4, 4);
  islet(8, 150, 3, 3, 5);
  islet(19, 122, 5, 6, 6, true);
  islet(6, 92, 4, 5, 7);
  islet(20, 60, 3, 4, 8, true);
  islet(7, 34, 5, 4, 9);
  // the home harbour at the start: a quay with docks
  g.rect(0, 216, 7, 12, ".").rect(0, 214, 8, 2, ":").rect(7, 216, 1, 12, ":");
  g.rect(8, 218, 5, 1, "w").rect(8, 223, 4, 1, "w").rect(1, 218, 3, 3, "+").rect(2, 223, 3, 3, "+");
  // the lighthouse islet in the middle of the sea, with lanes either side
  g.blob(13, 104, 2.5, 2.5, ":", 11);
  g.blob(13, 104, 1.5, 1.5, ".", 12);
  g.rect(12, 103, 2, 2, "+");
  // little piers off the islets
  g.rect(9, 150, 4, 1, "w").rect(14, 122, 4, 1, "w").rect(16, 60, 4, 1, "w");
  g.where(0, H, (x, y) => g.get(x, y) === "~" && noise(x, y, 2, 13) > 0.93, "-");

  // ---- the timeline (seconds) ----
  // teach: a calm V with no fire
  p.wave(4, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    move: line(90, 3.5),
    beat: "teach",
  });
  p.wave(10, {
    formation: "line",
    enemy: "glider",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 9], speed: 6 },
  });
  p.wave(17, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 7,
    move: line(90, 4),
    mirror: true,
  });
  // danger: V's that shoot
  p.wave(25, {
    formation: "v",
    enemy: "redglider",
    count: 5,
    from: 13,
    move: line(90, 3.5),
    beat: "danger",
  });
  p.partAt(29, "buoy", 5, 2).partAt(29, "buoy", 20, 4);
  p.wave(33, {
    formation: "column",
    enemy: "redglider",
    count: 4,
    from: 6,
    move: { kind: "sine", amp: 3, freq: 0.35, speed: 3.2 },
  });
  p.wave(40, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  // mix: V's together with the boats
  p.partAt(45, "duckboat", 4, 1).partAt(45, "duckboat", 21, 3);
  p.wave(46, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    leader: "redglider",
    move: line(90, 4),
    beat: "mix",
  });
  p.wave(52, { formation: "pincer", enemy: "glider", count: 6, move: { kind: "dive", speed: 8 } });
  p.checkpoint(57);
  // the Cog Barge: a long ship sailing up under you, with six turrets and a crane
  const bargeRow = p.row(61) + 4;
  p.mover({
    id: "cog-barge",
    look: "barge-hull",
    rect: [5.2, 14],
    path: [
      [13, bargeRow],
      [13, bargeRow - 30],
    ],
    period: 90,
    row: p.row(61),
    carries: [
      { enemy: "bargegun", dx: -1.3, dy: -4.5 },
      { enemy: "bargegun", dx: 1.3, dy: -4.5 },
      { enemy: "bargegun", dx: -1.3, dy: 0.5 },
      { enemy: "bargegun", dx: 1.3, dy: 0.5 },
      { enemy: "bargegun", dx: -1.3, dy: 4.8 },
      { enemy: "bargegun", dx: 1.3, dy: 4.8 },
      { enemy: "bargecrane", dx: 0, dy: -1.8 },
    ],
  });
  p.setpiece("big-ship", 60, 92);
  p.wave(66, {
    formation: "line",
    enemy: "glider",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [6, 12], speed: 6 },
  });
  p.wave(74, {
    formation: "line",
    enemy: "glider",
    count: 5,
    from: 25,
    move: { kind: "swoop", to: [18, 12], speed: 6 },
  });
  p.wave(84, {
    formation: "snake",
    enemy: "redglider",
    count: 5,
    from: 2,
    move: {
      kind: "path",
      points: [
        [2, -1],
        [6, 8],
        [18, 6],
        [22, 14],
        [26, 16],
      ],
      speed: 5.5,
    },
  });
  p.wave(96, { formation: "box", enemy: "glider", count: 4, from: 13, move: line(90, 4) });
  p.partAt(100, "buoy", 4, 2).partAt(100, "buoy", 22, 2);
  p.checkpoint(106);
  // more V's, faster now
  p.wave(110, { formation: "wall", enemy: "glider", count: 6, from: 13, move: line(90, 4.5) });
  p.wave(117, {
    formation: "ring",
    enemy: "redglider",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: 90, hold: 5, leave: "up" },
  });
  p.partAt(122, "duckboat", 6, 2).partAt(122, "duckboat", 19, 1);
  p.wave(126, {
    enemy: "cache",
    from: 6,
    move: { kind: "hover", to: [6, 5], hold: 3, leave: "up" },
  });
  p.wave(132, {
    formation: "v",
    enemy: "glider",
    count: 7,
    from: 13,
    leader: "redglider",
    move: line(90, 4.2),
    mirror: true,
  });
  p.wave(140, { formation: "stack", enemy: "redglider", count: 4, from: 20, move: line(100, 4.5) });
  p.wave(147, {
    formation: "pincer",
    enemy: "glider",
    count: 6,
    move: { kind: "swoop", to: [13, 11], speed: 7 },
  });
  p.wave(153, {
    formation: "line",
    enemy: "tugpup",
    count: 6,
    from: 8,
    move: { kind: "sine", amp: 2, freq: 0.4, speed: 4 },
  });

  return p.build({
    title: "stage.harbour",
    goal: "stage.harbour-goal",
    radio: "stage.harbour-radio",
    theme: "harbour",
    background: "harbour",
    music: "sky-harbour",
    bossMusic: "sky-boss",
    challenge: 1,
    signature: "formation",
    medal: { reveal: "bomb", at: [19, 120], hint: "glint" },
    boss: "tugtug",
    start: { power: 1, weapon: "spread", bombs: 3 },
    ranks: { s: 360000, a: 230000, b: 125000 },
    after: "after-harbour",
  });
}
