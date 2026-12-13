/**
 * Stage 5, Gearworks Town (challenge 4, signature `roll`). Roofs, decks, cobbled roads and a
 * canal, all Gristle's factories. Searchlights sweep the streets: dim while cool, hot for a
 * moment each turn, and a roll passes straight through. Steam vents blow from the roofs.
 * Searchlights teach on their own, then with rivets turning after the craft, then with cranes
 * and pistons firing too. Set pieces: the Dreadnought flying under the craft (its guns ride it),
 * and a gauntlet of rivet swarms. Then the Whirligig, whose arms throw hot beams round.
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

export function gears() {
  const p = new Plan("gears", 26, 286, "+");
  const g = p.grid;
  const H = p.height;
  const W = p.width;
  const R = (t: number) => p.row(t);
  // town blocks of roofs, decks between, roads in a grid, a canal down one side
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const road = y % 11 === 0 || y % 11 === 1 || x === 8 || x === 17;
      if (road) g.set(x, y, "=");
      else if (fbm(x, y, 5, 41) > 0.62) g.set(x, y, "_");
      else if (noise(x, y, 3, 42) > 0.86) g.set(x, y, ",");
    }
  for (let y = 0; y < H; y++) {
    const cx = 3 + Math.sin(y / 17) * 1.5;
    for (let x = 0; x < W; x++) if (Math.abs(x + 0.5 - cx) < 1.4) g.set(x, y, "r");
  }
  // a little park at the start
  g.blob(18, H - 8, 4, 4, ".", 43);

  // searchlights: towers on the roadside, sweeping; hot for 1.2 s of every 3
  const beam = (t: number, x: number, swing: number, period = 3, on = 1.2) =>
    p.hazard({
      kind: "beam",
      row: R(t) + 18,
      until: R(t + 22),
      x: [x],
      y: R(t) + 2,
      swing,
      period,
      on,
    });
  // steam vents on the roofs
  const vent = (t: number, xs: number[], period = 3.4) =>
    p.hazard({ kind: "vent", row: R(t) + 18, until: R(t + 18), x: xs, period, on: 1 });

  // ---- the timeline ----
  p.wave(4, {
    formation: "v",
    enemy: "rivet",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3.5 },
    fire: [],
  });
  p.wave(10, {
    formation: "line",
    enemy: "hopkite",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
  });
  p.partAt(36, "piston", 6, 2).partAt(37, "piston", 20, 3);
  // teach: one searchlight sweeping an empty street
  beam(20, 13, 50, 3, 1);
  p.wave(22, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3 },
    beat: "teach",
  });
  p.wave(30, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  vent(32, [6, 20]);
  p.wave(34, {
    formation: "pincer",
    enemy: "rivet",
    count: 6,
    move: { kind: "turn", speed: 5, turn: 70 },
  });
  // danger: searchlights with rivets turning after the craft
  beam(42, 6, 40, 3, 1.2);
  beam(44, 20, 40, 3.4, 1.2);
  p.wave(44, {
    formation: "column",
    enemy: "rivet",
    count: 4,
    from: 13,
    move: { kind: "turn", speed: 5, turn: 80 },
    beat: "danger",
  });
  p.partAt(50, "cranearm", 13, 2);
  p.wave(54, {
    formation: "line",
    enemy: "redglider",
    count: 5,
    from: 25,
    move: { kind: "swoop", to: [10, 12], speed: 6.5 },
  });
  p.wave(58, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
  });
  p.checkpoint(62);
  // the Dreadnought: a flying fortress passing under the craft, its guns riding it
  const dreadRow = R(66) + 6;
  p.mover({
    id: "dread",
    look: "dread-hull",
    rect: [9.2, 18],
    path: [
      [13, dreadRow],
      [13, dreadRow - 36],
    ],
    period: 100,
    row: R(65),
    carries: [
      { enemy: "dreadgun", dx: -2.4, dy: -5 },
      { enemy: "dreadgun", dx: 2.4, dy: -5 },
      { enemy: "dreadgun", dx: -2.4, dy: 1 },
      { enemy: "dreadgun", dx: 2.4, dy: 1 },
      { enemy: "dreadstack", dx: 0, dy: -2 },
      { enemy: "dreadstack", dx: 0, dy: 4.5 },
      { enemy: "dreadgun", dx: -2.4, dy: 6.5 },
      { enemy: "dreadgun", dx: 2.4, dy: 6.5 },
    ],
  });
  p.setpiece("big-ship", 64, 100);
  p.wave(70, {
    formation: "line",
    enemy: "hopkite",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [5, 12], speed: 6 },
  });
  p.wave(78, {
    formation: "line",
    enemy: "hopkite",
    count: 5,
    from: 25,
    move: { kind: "swoop", to: [20, 12], speed: 6 },
  });
  p.wave(88, {
    formation: "snake",
    enemy: "rivet",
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
      speed: 6,
    },
  });
  p.wave(96, {
    formation: "column",
    enemy: "redglider",
    count: 4,
    from: 20,
    move: { kind: "sine", amp: 3, freq: 0.35, speed: 3.2 },
  });
  p.checkpoint(104);
  // mix: searchlights, vents, cranes and pistons, all at once
  beam(108, 7, 45, 3, 1.2);
  beam(110, 19, 45, 3.2, 1.2);
  vent(112, [10, 16], 3);
  p.partAt(110, "cranearm", 4, 2).partAt(112, "piston", 21, 3);
  p.wave(114, {
    formation: "v",
    enemy: "rivet",
    count: 5,
    from: 13,
    move: { kind: "turn", speed: 5.5, turn: 80 },
    beat: "mix",
  });
  p.wave(122, {
    enemy: "cache",
    from: 6,
    move: { kind: "hover", to: [6, 5], hold: 3, leave: "up" },
  });
  p.partAt(126, "piston", 9, 2).partAt(127, "piston", 17, 2);
  p.wave(130, {
    formation: "ring",
    enemy: "tumbletop",
    count: 5,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: 80, hold: 5, leave: "up" },
  });
  p.wave(135, {
    formation: "line",
    enemy: "hopkite",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 9], speed: 6 },
  });
  p.checkpoint(140);
  // the gauntlet: rivet swarms back to back
  p.setpiece("gauntlet", 144, 160);
  p.wave(144, {
    id: "g1",
    formation: "wall",
    enemy: "rivet",
    count: 6,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g1", 0.5, {
    id: "g2",
    formation: "pincer",
    enemy: "rivet",
    count: 6,
    move: { kind: "turn", speed: 5.5, turn: 90 },
  });
  p.after("g2", 0.5, {
    id: "g3",
    formation: "v",
    enemy: "rivet",
    count: 7,
    from: 13,
    leader: "redglider",
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g3", 0.5, {
    formation: "stack",
    enemy: "hopkite",
    count: 4,
    from: 18,
    move: { kind: "line", angle: 95, speed: 4.5 },
  });
  // the last streets
  beam(164, 13, 55, 2.8, 1.2);
  vent(168, [5, 21], 2.8);
  p.partAt(166, "cranearm", 5, 2).partAt(168, "cranearm", 20, 3);
  p.wave(170, {
    formation: "column",
    enemy: "rivet",
    count: 5,
    from: 13,
    move: { kind: "turn", speed: 5, turn: 80 },
  });
  p.wave(176, {
    formation: "box",
    enemy: "tumbletop",
    count: 4,
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 3, leave: "up" },
  });
  p.wave(182, {
    enemy: "cache",
    from: 19,
    move: { kind: "hover", to: [19, 5], hold: 3, leave: "up" },
  });
  p.wave(180, {
    formation: "pincer",
    enemy: "hopkite",
    count: 6,
    move: { kind: "dive", speed: 8 },
  });
  p.wave(186, {
    formation: "v",
    enemy: "glider",
    count: 7,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
    mirror: true,
  });
  p.wave(198, {
    formation: "ring",
    enemy: "rivet",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: -90, hold: 4, leave: "up" },
  });
  p.wave(192, {
    formation: "line",
    enemy: "rivet",
    count: 6,
    from: 8,
    move: { kind: "sine", amp: 2, freq: 0.4, speed: 4 },
  });

  return p.build({
    title: "stage.gears",
    goal: "stage.gears-goal",
    radio: "stage.gears-radio",
    theme: "gears",
    background: "gears",
    music: "sky-gears",
    bossMusic: "sky-boss",
    challenge: 4,
    signature: "roll",
    medal: { reveal: "bomb", at: [17.5, R(128) + 4], hint: "crack" },
    boss: "whirligig",
    start: { power: 3, weapon: "spread", bombs: 3 },
    ranks: { s: 465000, a: 300000, b: 165000 },
    after: "after-gears",
  });
}
