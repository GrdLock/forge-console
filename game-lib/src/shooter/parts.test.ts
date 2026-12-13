/**
 * The shooter's parts on their own: motion scripts, formations, bullet patterns, the bullet pool,
 * the craft, terrain, hazards and the score. The whole-stage behaviour (bot, bosses, screens,
 * save) is in `shooter.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { createRandom } from "../core/random.ts";
import { BulletPool, ShotPool } from "./bullets.ts";
import {
  FORMATIONS,
  MOTIONS,
  type Weapon,
  hazardSchema,
  moveSchema,
  patternSchema,
  tuningSchema,
} from "./data.ts";
import { fixtureContext } from "./fixture.ts";
import { formationSlots, slotAt } from "./formations.ts";
import { Hazards } from "./hazards.ts";
import { moveAt } from "./motion.ts";
import { loadCatalog } from "./parse.ts";
import { type FireHost, LANCE_WARN, TELEGRAPH, newEmitter, stepEmitter } from "./patterns.ts";
import { Craft } from "./player.ts";
import { HIGH_ROWS, Score, betterRank, insertHigh, makesTable, rankFor } from "./score.ts";
import { Terrain } from "./terrain.ts";

const fx = fixtureContext();
const catalog = () => loadCatalog({ data: fx.data, schemas: fx.schemas });
const tuning = tuningSchema.parse({});
const DT = 1 / 60;

describe("shooter: motion", () => {
  const sample = (spec: unknown, from = 12) => {
    const m = moveSchema.parse(spec);
    const out: [number, number, boolean][] = [];
    const p = { x: 0, y: 0 };
    for (let t = 0; t <= 6; t += 0.25) {
      const alive = moveAt(m, from, t, p);
      out.push([p.x, p.y, alive]);
    }
    return out;
  };

  it("every script is pure and repeatable, and starts where it says", () => {
    const specs: Record<string, unknown> = {
      line: { kind: "line", angle: 90, speed: 4 },
      path: {
        kind: "path",
        points: [
          [2, -1],
          [12, 8],
          [22, 4],
        ],
        speed: 5,
      },
      swoop: { kind: "swoop", to: [12, 10], speed: 6 },
      sine: { kind: "sine", speed: 3 },
      hover: { kind: "hover", to: [12, 5], hold: 2, leave: "up" },
      dive: { kind: "dive", speed: 8 },
      orbit: { kind: "orbit", to: [12, 6], r: 3, spin: 90, hold: 3, leave: "up" },
      snake: { kind: "snake", speed: 4 },
      ground: { kind: "ground" },
      ride: { kind: "ride" },
      turn: { kind: "turn", speed: 5, turn: 60 },
    };
    expect(Object.keys(specs).sort()).toEqual([...MOTIONS].sort());
    for (const [kind, spec] of Object.entries(specs)) {
      const a = sample(spec);
      expect(a, kind).toEqual(sample(spec));
      for (const [x, y] of a) {
        expect(Number.isFinite(x), kind).toBe(true);
        expect(Number.isFinite(y), kind).toBe(true);
      }
    }
  });

  it("a line moves at its speed along its angle", () => {
    const m = moveSchema.parse({ kind: "line", angle: 90, speed: 4 });
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    moveAt(m, 12, 1, a);
    moveAt(m, 12, 3, b);
    expect(b.x).toBeCloseTo(a.x, 5);
    expect(b.y - a.y).toBeCloseTo(8, 5);
  });

  it("a hover comes to its spot and stays while it holds", () => {
    const m = moveSchema.parse({ kind: "hover", to: [7, 5], hold: 3, leave: "up" });
    const p = { x: 0, y: 0 };
    const q = { x: 0, y: 0 };
    let t = 0;
    for (; t < 5; t += 0.05) {
      moveAt(m, 7, t, p);
      if (Math.hypot(p.x - 7, p.y - 5) < 0.05) break;
    }
    expect(t).toBeLessThan(5);
    moveAt(m, 7, t + 1, q);
    // it bobs a little where it hovers
    expect(Math.hypot(q.x - 7, q.y - 5)).toBeLessThan(0.25);
  });
});

describe("shooter: formations", () => {
  it("every kind gives one slot a member, and repeats exactly", () => {
    for (const kind of FORMATIONS) {
      const slots = formationSlots(kind, 8, 1.4);
      expect(slots.length, kind).toBe(8);
      expect(formationSlots(kind, 8, 1.4), kind).toEqual(slots);
    }
  });

  it("a line is evenly spaced and centred on its path", () => {
    const s = formationSlots("line", 5, 2);
    expect(s.map((x) => x.dx)).toEqual([-4, -2, 0, 2, 4]);
    expect(s.every((x) => x.dy === 0 && x.delay === 0)).toBe(true);
  });

  it("a column and a snake follow one path, each a little behind the one before", () => {
    for (const kind of ["column", "snake"] as const) {
      const s = formationSlots(kind, 4, 1.5);
      expect(s.every((x) => x.dx === 0 && x.dy === 0)).toBe(true);
      for (let i = 1; i < s.length; i++) expect(s[i]!.delay).toBeGreaterThan(s[i - 1]!.delay);
    }
  });

  it("a ring's members sit at one radius round the path", () => {
    const s = formationSlots("ring", 8, 1.4);
    const r = s.map((x) => Math.hypot(x.dx, x.dy));
    for (const v of r) expect(v).toBeCloseTo(r[0]!, 5);
  });

  it("a flipped slot comes from the other side of the playfield", () => {
    const out = { x: 0, y: 0 };
    slotAt({ dx: 1, dy: 0, delay: 0, flip: true, split: 0, turn: false }, 5, 3, 0, out);
    expect(out.x).toBe(24 - 6);
    expect(out.y).toBe(3);
  });
});

describe("shooter: patterns", () => {
  function host(craftX = 12, craftY = 15) {
    const glints: number[] = [];
    const lances: number[] = [];
    let t = 0;
    const h: FireHost & { glints: number[]; lances: number[]; tick(): void } = {
      bullets: new BulletPool(400),
      rng: createRandom(1),
      craftX,
      craftY,
      lookIndex: () => 0,
      glint: () => glints.push(t),
      lance: () => lances.push(t),
      glints,
      lances,
      tick: () => (t += DT),
    };
    return h;
  }
  const run = (spec: unknown, seconds: number, h = host(), x = 12, y = 3) => {
    const p = patternSchema.parse(spec);
    const em = newEmitter("p", p);
    const fired: number[] = [];
    for (let i = 0; i < seconds * 60; i++) {
      h.tick();
      const n = stepEmitter(em, p, DT, x, y, h);
      if (n > 0) fired.push(i * DT);
    }
    return { h, fired, em };
  };

  it("every volley is telegraphed by a glint before it fires", () => {
    const { h, fired } = run(
      { kind: "ring", look: "b", count: 10, rate: 1, volleys: 3, delay: 1 },
      5,
    );
    expect(fired.length).toBe(3);
    for (const f of fired) {
      const before = h.glints.filter((g) => g <= f + DT && g >= f - TELEGRAPH - DT);
      expect(before.length, `volley at ${f.toFixed(2)}`).toBeGreaterThan(0);
    }
  });

  it("a ring fires its count evenly round, at its speed", () => {
    const { h } = run({ kind: "ring", look: "b", count: 12, speed: 5, delay: 0.5 }, 1);
    const b = h.bullets;
    expect(b.n).toBe(12);
    const angles = Array.from({ length: b.n }, (_, i) => Math.atan2(b.vy[i]!, b.vx[i]!)).sort(
      (p, q) => p - q,
    );
    for (let i = 1; i < angles.length; i++)
      expect(angles[i]! - angles[i - 1]!).toBeCloseTo((2 * Math.PI) / 12, 3);
    for (let i = 0; i < b.n; i++) expect(Math.hypot(b.vx[i]!, b.vy[i]!)).toBeCloseTo(5, 3);
  });

  it("an aimed shot flies at the craft", () => {
    const h = host(4, 15);
    run({ kind: "aimed", look: "b", aim: true, delay: 0.5 }, 1, h, 12, 3);
    const a = Math.atan2(h.bullets.vy[0]!, h.bullets.vx[0]!);
    expect(a).toBeCloseTo(Math.atan2(15 - 3, 4 - 12), 3);
  });

  it("a bloom stops, then re-aims at the craft", () => {
    const h = host(20, 15);
    run({ kind: "bloom", look: "b", count: 8, slow: 0.6, speed: 6, delay: 0.5 }, 0.55, h);
    const b = h.bullets;
    expect(b.n).toBe(8);
    for (let i = 0; i < 30; i++) b.step(DT, 20, 15);
    for (let i = 0; i < 30; i++) b.step(DT, 20, 15);
    for (let i = 0; i < b.n; i++) {
      const toCraft = Math.atan2(15 - b.y[i]!, 20 - b.x[i]!);
      const heading = Math.atan2(b.vy[i]!, b.vx[i]!);
      expect(
        Math.abs(Math.atan2(Math.sin(heading - toCraft), Math.cos(heading - toCraft))),
      ).toBeLessThan(0.15);
    }
  });

  it("a lance warns before it hits", () => {
    const { h } = run({ kind: "lance", look: "b", delay: 1 }, 2);
    expect(h.lances.length).toBe(1);
    expect(h.glints.length).toBeGreaterThan(0);
    expect(h.glints[0]!).toBeLessThan(h.lances[0]!);
    expect(LANCE_WARN).toBeGreaterThan(0.5);
  });

  it("is the same for the same seed", () => {
    const spec = { kind: "rain", look: "b", count: 4, rate: 0.5, volleys: 6, delay: 0.3 };
    const a = run(spec, 4).h.bullets;
    const b = run(spec, 4).h.bullets;
    expect(Array.from(a.x.slice(0, a.n))).toEqual(Array.from(b.x.slice(0, b.n)));
  });
});

describe("shooter: the bullet pool", () => {
  it("holds at most its cap and counts what didn't fit", () => {
    const b = new BulletPool(50);
    for (let i = 0; i < 70; i++) b.add(12, 5, Math.PI / 2, 3, 0.16, 0);
    expect(b.n).toBe(50);
    expect(b.dropped).toBe(20);
  });

  it("bullets leave the pool once off the playfield", () => {
    const b = new BulletPool(100);
    for (let i = 0; i < 8; i++) b.add(12, 9, (i * Math.PI) / 4, 8, 0.16, 0);
    for (let i = 0; i < 60 * 4; i++) b.step(DT, 12, 15);
    expect(b.n).toBe(0);
  });

  it("the shots' pool holds at most its cap", () => {
    const s = new ShotPool(40);
    for (let i = 0; i < 60; i++) s.add(12, 10, -Math.PI / 2, 20, 1, 0, false, 0);
    expect(s.n).toBe(40);
  });
});

describe("shooter: the craft", () => {
  const weapons = () => catalog().weapons;
  const craft = (
    over: Partial<{ power: number; weapon: Weapon; bombs: number }> = {},
    helper = false,
  ) => new Craft(tuning, { power: 1, weapon: "spread", bombs: 2, lives: 3, ...over }, helper);

  it("flies slower in focus", () => {
    const c = craft();
    const fast = c.speed();
    c.focus = true;
    expect(c.speed()).toBeLessThan(fast);
  });

  it("each weapon fires more as its level rises", () => {
    const w = weapons();
    for (const weapon of ["spread", "lance", "bees"] as const) {
      let last = 0;
      for (let power = 1; power <= 4; power++) {
        const c = craft({ power, weapon });
        const s = new ShotPool(800);
        let dmg = 0;
        for (let i = 0; i < 60; i++) {
          const before = s.n;
          c.fire(s, w, DT, true);
          for (let k = before; k < s.n; k++) dmg += s.damage[k]!;
        }
        expect(dmg, `${weapon} ${power}`).toBeGreaterThanOrEqual(last);
        last = dmg;
      }
      expect(last, weapon).toBeGreaterThan(0);
    }
  });

  it("a roll passes through harm, then waits out its cooldown", () => {
    const c = craft();
    expect(c.tryRoll()).toBe(true);
    expect(c.safe).toBe(true);
    expect(c.tryRoll()).toBe(false);
    for (let i = 0; i < Math.ceil(tuning.roll * 60) + 1; i++) c.timers(DT);
    expect(c.rolling).toBe(false);
    expect(c.tryRoll()).toBe(false);
    for (let i = 0; i < Math.ceil(tuning.rollCooldown * 60) + 1; i++) c.timers(DT);
    expect(c.tryRoll()).toBe(true);
  });

  it("a bomb is spent, shields the craft a while, and can't be used with none left", () => {
    const c = craft({ bombs: 1 });
    expect(c.tryBomb()).toBe(true);
    expect(c.bombs).toBe(0);
    expect(c.shield).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) c.timers(DT);
    expect(c.tryBomb()).toBe(false);
  });

  it("a hit takes a pip; the last pip costs a life and a power level, and refills the pips", () => {
    const c = craft({ power: 3 });
    expect(c.pips).toBe(tuning.pips);
    expect(c.hit()).toBe("pip");
    expect(c.blink).toBeGreaterThan(0);
    expect(c.hit()).toBe("pip");
    expect(c.hit()).toBe("life");
    expect(c.lives).toBe(2);
    expect(c.power).toBe(2);
    expect(c.pips).toBe(tuning.pips);
    expect(craft({}, true).pips).toBe(tuning.helperPips);
  });

  it("a capsule of the same colour raises the level, another switches weapon; chips fill a level", () => {
    const c = craft();
    expect(c.capsule("spread")).toBe("level");
    expect(c.power).toBe(2);
    expect(c.capsule("lance")).toBe("switch");
    expect(c.weapon).toBe("lance");
    let up = false;
    for (let i = 0; i < tuning.chips; i++) up = c.chip();
    expect(up).toBe(true);
    expect(c.power).toBe(3);
  });

  it("wingmates fire beside it while they last", () => {
    const c = craft();
    c.mates = 1;
    const s = new ShotPool(400);
    for (let i = 0; i < 60; i++) c.fire(s, weapons(), DT, true);
    let mate = 0;
    for (let i = 0; i < s.n; i++) if (s.kind[i] === 1) mate++;
    expect(mate).toBeGreaterThan(0);
  });
});

describe("shooter: terrain", () => {
  const terrain = () => {
    const st = catalog().stages.get("isle")!;
    return new Terrain(st, 1.25);
  };

  it("outside the stage's sides is a wall, and the scroll rises at the stage's speed", () => {
    const t = terrain();
    expect(t.wallAt(-1, t.top)).toBe(true);
    expect(t.wallAt(t.width, t.top)).toBe(true);
    expect(t.speed()).toBeGreaterThan(0);
  });

  it("a wall blocks the craft where it stands", () => {
    const t = terrain();
    const top = t.top;
    let found = false;
    for (let wy = top; wy < top + 18 && !found; wy++)
      for (let wx = 0; wx < t.width && !found; wx++)
        if (t.wallAt(wx + 0.5, wy + 0.5)) {
          expect(t.blocked(t.fx(wx + 0.5), t.fy(wy + 0.5), 0.2)).toBe(true);
          found = true;
        }
    // a tile knocked out is one edit, and setting it to what it is already is none
    const ty = Math.floor(top) + 2;
    const was = t.code(1, ty);
    t.setTile(1, ty, was);
    expect(t.edits.length).toBe(0);
    t.setTile(1, ty, was === 1 ? 2 : 1);
    expect(t.edits.length).toBe(1);
    expect(t.wallAt(-1, top)).toBe(true);
  });
});

describe("shooter: hazards", () => {
  const terrain = () => {
    const st = catalog().stages.get("isle")!;
    const t = new Terrain(st, 1.25);
    t.top = 100;
    return t;
  };
  const make = (spec: unknown) => new Hazards([hazardSchema.parse(spec)]);

  it("a hazard counts only while the view is over its rows", () => {
    const t = terrain();
    const h = make({ kind: "fog", row: 140, until: 120 });
    h.step(DT, t);
    expect(h.seen.has("fog")).toBe(false);
    t.top = 125;
    h.step(DT, t);
    expect(h.seen.has("fog")).toBe(true);
    expect(h.fogAt(130, t)).toBe(true);
    expect(h.fogAt(110, t)).toBe(false);
  });

  it("lightning strikes only after its warning", () => {
    const t = terrain();
    const h = make({ kind: "lightning", row: 117, until: 100, period: 4, strength: 1 });
    const x = h.strikeX(h.specs[0]!, 0, 0, t.offX);
    expect(h.danger(x, 10, 0.5, t, false)).toBe(false);
    expect(h.danger(x, 10, 1.1, t, false)).toBe(true);
    expect(h.danger(x, 10, 1.6, t, false)).toBe(false);
  });

  it("something that falls warns before it drops", () => {
    const t = terrain();
    const h = make({ kind: "fall", row: 117, until: 100, x: [t.offX + 8], period: 3 });
    expect(h.danger(8, -1.5, 0.2, t, false)).toBe(false);
  });

  it("a beam is passed with a roll", () => {
    const t = terrain();
    const h = make({
      kind: "beam",
      row: 117,
      until: 100,
      x: [t.offX + 12],
      y: 100,
      period: 4,
      on: 4,
      swing: 0,
    });
    let hurt = false;
    for (let y = 1; y < 17 && !hurt; y += 0.5) hurt = h.danger(12, y, 0, t, false);
    expect(hurt).toBe(true);
    let rolled = false;
    for (let y = 1; y < 17 && !rolled; y += 0.5) rolled = h.danger(12, y, 0, t, true);
    expect(rolled).toBe(false);
  });

  it("a whirl pulls the craft toward its middle", () => {
    const t = terrain();
    const h = make({ kind: "whirl", row: 117, until: 100, x: [t.offX + 12], y: 108, strength: 2 });
    const [px, py] = h.pull(9, 8, t);
    expect(px).toBeGreaterThan(0);
    expect(Math.abs(py)).toBeLessThan(Math.abs(px));
  });
});

describe("shooter: score", () => {
  it("the chain grows inside its window, multiplies points up to its cap, and resets", () => {
    const s = new Score(tuning);
    expect(s.kill(100)).toBe(100);
    expect(s.kill(100)).toBe(200);
    expect(s.chain).toBe(2);
    for (let i = 0; i < 40; i++) s.kill(1);
    expect(s.mult).toBe(tuning.chainMax);
    for (let i = 0; i < Math.ceil(tuning.chainWindow * 60) + 1; i++) s.tick(DT);
    expect(s.chain).toBe(0);
    s.kill(1);
    s.resetChain();
    expect(s.chain).toBe(0);
    expect(s.bestChain).toBeGreaterThan(tuning.chainMax);
  });

  it("an extra life comes at the first extend score and every so much after, once each", () => {
    const s = new Score(tuning);
    s.add(tuning.extend);
    expect(s.takeExtend()).toBe(true);
    expect(s.takeExtend()).toBe(false);
    s.add(tuning.extendEvery);
    expect(s.takeExtend()).toBe(true);
  });

  it("ranks come from the stage's lines", () => {
    const lines = { s: 300, a: 200, b: 100 };
    expect([50, 100, 250, 300].map((v) => rankFor(v, lines))).toEqual(["c", "b", "a", "s"]);
    expect(betterRank("", "c")).toBe(true);
    expect(betterRank("a", "s")).toBe(true);
    expect(betterRank("s", "a")).toBe(false);
  });

  it("the high-score table keeps the best five in order", () => {
    const table: { score: number; callsign: number; stage: number; colour: number }[] = [];
    for (const v of [500, 100, 900, 300, 700, 200])
      insertHigh(table, { score: v, callsign: 0, stage: 0, colour: 0 });
    expect(table.map((h) => h.score)).toEqual([900, 700, 500, 300, 200]);
    expect(table.length).toBe(HIGH_ROWS);
    expect(makesTable(table, 150)).toBe(false);
    expect(makesTable(table, 250)).toBe(true);
    expect(insertHigh(table, { score: 50, callsign: 0, stage: 0, colour: 0 })).toBe(-1);
  });
});
