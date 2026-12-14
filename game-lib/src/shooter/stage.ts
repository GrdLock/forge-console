/**
 * A stage in play: the scroll carries the view up the stage while the timeline sends waves,
 * ground parts scroll into view, movers drift, hazards keep their timetables, the craft flies,
 * shoots, rolls and bombs, and at the top the scroll stops for the boss. Checkpoints mark where a
 * continue starts. Everything is seeded, so a run replays exactly. Positions are playfield tiles
 * (24 x 18, moving with the scroll); the stage's grid and ground things are world tiles.
 */
import { createRandom, type Random } from "../core/random.ts";
import { Boss, type BossHost } from "./bosses.ts";
import { BulletPool, ShotPool } from "./bullets.ts";
import type { ItemKind, PatternSpec, Tuning, WaveSpec } from "./data.ts";
import {
  type Enemy,
  type Formation,
  moveEnemy,
  spawnPart,
  spawnRider,
  spawnWave,
} from "./enemies.ts";
import { Hazards, segDist } from "./hazards.ts";
import type { Catalog, Stage } from "./parse.ts";
import { type FireHost, LANCE_LIVE, LANCE_WARN, stepEmitter } from "./patterns.ts";
import { Craft, type CraftStart, type Intent } from "./player.ts";
import { Score } from "./score.ts";
import { SpaceHash } from "./space.ts";
import { type Rect, Terrain } from "./terrain.ts";

const DT = 1 / 60;
const SHOT_CAP = 200;
const ITEM_CAP = 160;

export interface StageOptions {
  readonly seed: number;
  /** Nothing hurts (the route check); hits are still counted. */
  readonly invulnerable: boolean;
  readonly helper: boolean;
  readonly carry: CraftStart & { readonly score: number };
  /** The row of the checkpoint to start at (a continue), or undefined for the start. */
  readonly checkpoint?: number | undefined;
}

export interface Item {
  readonly kind: ItemKind;
  x: number;
  y: number;
  t: number;
}

export interface Lance {
  x: number;
  y: number;
  angle: number;
  t: number;
  readonly look: string;
}

export interface SimEffect {
  readonly name: string;
  /** Playfield tiles. */
  readonly x: number;
  readonly y: number;
}

/** A beaten plane falling away (`wreck`) or a boat going down (`sink`), drawn until it's gone. */
export interface Wreck {
  readonly uid: number;
  readonly look: string;
  readonly kind: "wreck" | "sink";
  /** Where it went down on the ground (a sinking thing stays there as the view scrolls). */
  readonly wx: number;
  readonly wy: number;
  /** Playfield tiles now. */
  x: number;
  y: number;
  readonly vx: number;
  /** Radians a second it turns as it falls. */
  readonly spin: number;
  rot: number;
  readonly lift: number;
  /** Seconds since it was beaten. */
  t: number;
  readonly crew: boolean;
}
/** Seconds a wreck falls and a boat takes to go down. */
export const WRECK_TIME = { wreck: 1.2, sink: 2 } as const;

/** What a run measured, for the results and the depth report. */
export interface StageLog {
  waves: number;
  readonly formations: Set<string>;
  readonly enemyKinds: Set<string>;
  readonly patternKinds: Set<string>;
  readonly motions: Set<string>;
  /** Each tagged beat when it began, with the enemy bullets on screen then. */
  readonly beats: { beat: string; t: number; bullets: number; row: number }[];
  /** The most enemy bullets at once, and the most fired in one second. */
  peak: number;
  busiest: number;
  /** Stretches of 4 s or more with no enemy bullets. */
  calm: number;
  hits: number;
  livesLost: number;
  bombs: number;
  rolls: number;
  readonly forks: Set<string>;
  spawned: number;
  beaten: number;
  bossTime: number;
  readonly bossUsed: Record<string, number>;
  /** Rolls made through a hot beam (a searchlight or a spinner). */
  rollsThroughBeams: number;
  /** Steps over the bullet budget (the pool was full). */
  dropped: number;
}

export type StagePhase = "play" | "boss" | "clear" | "out";

export class StageSim implements FireHost, BossHost {
  readonly cat: Catalog;
  readonly stage: Stage;
  readonly tuning: Tuning;
  readonly terrain: Terrain;
  readonly craft: Craft;
  readonly score: Score;
  readonly bullets: BulletPool;
  readonly shots = new ShotPool(SHOT_CAP);
  readonly enemies: Enemy[] = [];
  readonly formations: Formation[] = [];
  readonly items: Item[] = [];
  readonly lances: Lance[] = [];
  readonly hazards: Hazards;
  boss: Boss | null = null;
  readonly rng: Random;
  readonly log: StageLog;
  readonly opts: StageOptions;
  readonly startScore: number;
  t = 0;
  phase: StagePhase = "play";
  /** The last checkpoint row passed. */
  checkpoint: number;
  /** The golden feather was taken this run. */
  feather = false;
  /** Glints shown this step (telegraphs), playfield tiles. */
  readonly glints: { x: number; y: number }[] = [];
  readonly sounds: string[] = [];
  readonly effects: SimEffect[] = [];
  /** Planes falling away and boats going down after they are beaten (`death: wreck | sink`). */
  readonly wrecks: Wreck[] = [];
  /** Seconds since the last strike, while its flyover is passing (`tuning.flyover`). */
  strikeT = -1;
  /** The craft lost its last life this step. */
  craftOut = false;
  /** Seconds since the clear (for the results' timing). */
  clearT = 0;
  readonly startTop: number;
  private uid = 0;
  private readonly lookIdx = new Map<string, number>();
  readonly lookNames: string[] = [];
  private readonly spawnedWaves = new Set<number>();
  private readonly waveGoneAt = new Map<string, number>();
  private readonly spawnedParts = new Set<number>();
  private readonly ridersDone = new Set<string>();
  private readonly hash = new SpaceHash();
  private calmT = 0;
  private firedThisSecond = 0;
  private secondT = 0;
  private hitLock = 0;
  private featherShown = false;
  private readonly firedBy = new Map<number, number>();

  constructor(cat: Catalog, stage: Stage, opts: StageOptions) {
    this.cat = cat;
    this.stage = stage;
    this.opts = opts;
    this.tuning = cat.tuning;
    this.rng = createRandom(opts.seed * 7919 + stage.height);
    const bottom = stage.height - 18;
    this.startTop =
      opts.checkpoint !== undefined ? Math.min(bottom, Math.max(0, opts.checkpoint)) : bottom;
    this.checkpoint = opts.checkpoint ?? bottom;
    this.terrain = new Terrain(stage, this.tuning.scroll, this.startTop);
    this.craft = new Craft(this.tuning, opts.carry, opts.helper);
    this.score = new Score(this.tuning, opts.carry.score);
    this.startScore = opts.carry.score;
    this.bullets = new BulletPool(this.tuning.bulletCap);
    this.hazards = new Hazards(stage.spec.hazards);
    this.log = {
      waves: 0,
      formations: new Set(),
      enemyKinds: new Set(),
      patternKinds: new Set(),
      motions: new Set(),
      beats: [],
      peak: 0,
      busiest: 0,
      calm: 0,
      hits: 0,
      livesLost: 0,
      bombs: 0,
      rolls: 0,
      forks: new Set(),
      spawned: 0,
      beaten: 0,
      bossTime: 0,
      bossUsed: {},
      rollsThroughBeams: 0,
      dropped: 0,
    };
    // waves already passed when starting at a checkpoint don't come again
    stage.spec.waves.forEach((w, i) => {
      if (w.row !== undefined && w.row > this.startTop + 0.5) this.spawnedWaves.add(i);
    });
  }

  // ---- hosts for patterns and the boss ------------------------------------------------------
  get craftX(): number {
    return this.craft.x;
  }
  get craftY(): number {
    return this.craft.y;
  }
  get craftBombs(): number {
    return this.craft.bombs;
  }
  get patterns(): Readonly<Record<string, PatternSpec>> {
    return this.cat.patterns;
  }
  lookIndex(look: string): number {
    let i = this.lookIdx.get(look);
    if (i === undefined) {
      i = this.lookNames.length;
      this.lookNames.push(look);
      this.lookIdx.set(look, i);
    }
    return i;
  }
  glint(x: number, y: number): void {
    if (this.glints.length < 24) this.glints.push({ x, y });
  }
  lance(x: number, y: number, angle: number, spec: PatternSpec): void {
    if (this.lances.length < 12) this.lances.push({ x, y, angle, t: 0, look: spec.look });
  }
  effect(name: string, x: number, y: number): void {
    if (this.effects.length < 24) this.effects.push({ name, x, y });
  }
  get fx(): { readonly plate: string; readonly down: string } {
    return this.tuning.fx;
  }
  sound(name: string): void {
    if (!this.sounds.includes(name) && this.sounds.length < 10) this.sounds.push(name);
  }
  drop(item: "bomb" | "star" | "pip", x: number, y: number): void {
    this.addItem(item, x, y);
  }
  launch(w: WaveSpec, x: number, y: number): number {
    const index = this.formations.length;
    const list = spawnWave(
      this.spawnHost(),
      w,
      -1,
      this.formations,
      this.terrain,
      this.terrain.movers,
      true,
      { x, y },
    );
    this.addEnemies(list, w);
    return index;
  }
  formation(index: number): { alive: boolean; wiped: boolean } {
    const f = this.formations[index];
    if (!f) return { alive: false, wiped: false };
    const alive = f.beaten + f.gone < f.members.length;
    return { alive, wiped: f.beaten === f.members.length };
  }
  private spawnHost() {
    return { enemies: this.cat.enemies, patterns: this.cat.patterns, nextUid: () => ++this.uid };
  }
  private addEnemies(list: Enemy[], w?: WaveSpec): void {
    for (const e of list) {
      this.enemies.push(e);
      this.log.spawned++;
      this.log.enemyKinds.add(e.kind);
    }
    if (w) {
      this.log.formations.add(w.formation);
      this.log.motions.add(w.move.kind);
    }
  }

  /** The stage's share flown so far, then the boss's: 0 to 1 (the bot's progress). */
  progress(): number {
    const bottom = this.stage.height - 18;
    const scroll = bottom > 0 ? 1 - this.terrain.top / bottom : 1;
    const boss = this.boss ? (this.boss.defeated ? 1 : 1 - this.boss.share) : 0;
    return Math.min(1, scroll * 0.75 + boss * 0.25);
  }

  /** Solid boxes for the craft besides the walls (the boss's). */
  solids(): Rect[] {
    return this.boss ? this.boss.solids() : [];
  }

  // ---- one step -----------------------------------------------------------------------------
  step(intent: Intent): void {
    this.sounds.length = 0;
    this.effects.length = 0;
    this.glints.length = 0;
    this.terrain.edits.length = 0;
    this.craftOut = false;
    this.t += DT;
    if (this.phase === "clear") {
      this.clearT += DT;
      this.moveCraft(intent, true);
      this.stepItems();
      this.stepWrecks();
      return;
    }
    if (this.phase === "out") return;
    this.scroll();
    this.terrain.stepMovers(DT);
    this.spawn();
    this.moveCraft(intent, false);
    this.actions(intent);
    this.craft.fire(this.shots, this.cat.weapons, DT, intent.fire);
    this.stepShots();
    this.stepEnemies();
    if (this.boss) this.stepBoss();
    const pace = this.opts.helper ? this.tuning.helperBullets : 1;
    this.bullets.step(DT, this.craft.x, this.craft.y, pace, this.terrain.left, this.terrain.right);
    this.stepLances();
    this.hazards.step(DT, this.terrain);
    this.collide();
    this.stepItems();
    this.stepWrecks();
    this.score.tick(DT);
    if (this.score.takeExtend()) {
      this.craft.lives = Math.min(9, this.craft.lives + 1);
      this.sound("extend");
    }
    this.craft.timers(DT);
    this.hitLock = Math.max(0, this.hitLock - DT);
    this.measure();
  }

  private scroll(): void {
    const tr = this.terrain;
    if (this.phase === "play") {
      const before = tr.top;
      tr.top = Math.max(0, tr.top - tr.speed() * DT);
      for (const c of this.stage.spec.checkpoints)
        if (before > c && tr.top <= c) this.checkpoint = c;
      if (tr.top <= 0) this.startBoss();
    }
    // the camera swings a little with the craft on a stage wider than the playfield
    const room = tr.room;
    if (room > 0) {
      const want = Math.max(-room, Math.min(room, ((this.craft.x - 12) / 10) * room));
      tr.swing += (want - tr.swing) * Math.min(1, DT * 2.5);
    }
  }

  private startBoss(): void {
    const spec = this.cat.bosses[this.stage.spec.boss];
    if (!spec || this.boss) return;
    this.phase = "boss";
    this.boss = new Boss(this.stage.spec.boss, spec, this);
    this.sound("warn");
  }

  private spawn(): void {
    const tr = this.terrain;
    const spec = this.stage.spec;
    spec.waves.forEach((w, i) => {
      if (this.spawnedWaves.has(i)) return;
      let due = false;
      if (w.row !== undefined) due = tr.top <= w.row;
      else if (w.after !== undefined) {
        const gone = this.waveGoneAt.get(w.after);
        due = gone !== undefined && this.t - gone >= w.wait;
      }
      if (!due) return;
      this.spawnedWaves.add(i);
      this.log.waves++;
      if (w.beat)
        this.log.beats.push({
          beat: w.beat,
          t: this.t,
          bullets: this.bullets.n,
          row: Math.round(tr.top),
        });
      this.addEnemies(spawnWave(this.spawnHost(), w, i, this.formations, tr, tr.movers), w);
    });
    // waves that are over (for `after`)
    spec.waves.forEach((w, i) => {
      if (!w.id || !this.spawnedWaves.has(i) || this.waveGoneAt.has(w.id)) return;
      if (!this.enemies.some((e) => e.wave === i)) this.waveGoneAt.set(w.id, this.t);
    });
    this.stage.parts.forEach((p, i) => {
      if (this.spawnedParts.has(i)) return;
      if (p.y < tr.top - 1.5 || p.y > tr.top + 19) return;
      this.spawnedParts.add(i);
      if (p.y > this.startTop + 18.5) return;
      const e = spawnPart(this.spawnHost(), p);
      if (e) {
        this.addEnemies([e]);
        if (p.beat)
          this.log.beats.push({
            beat: p.beat,
            t: this.t,
            bullets: this.bullets.n,
            row: Math.round(tr.top),
          });
      }
    });
    for (const m of tr.movers) {
      if (!m.active || this.ridersDone.has(m.spec.id)) continue;
      this.ridersDone.add(m.spec.id);
      for (const c of m.spec.carries) {
        const e = spawnRider(this.spawnHost(), m, c.enemy, c.dx, c.dy, c.fire);
        if (e) this.addEnemies([e]);
      }
    }
    // the feather of a fork or a hidden spot shows as it comes into view
    const medal = spec.medal;
    if (
      medal &&
      !this.featherShown &&
      medal.reveal === "fork" &&
      medal.at[1] >= tr.top - 1 &&
      medal.at[1] <= tr.top + 18
    ) {
      this.featherShown = true;
      this.addItem("feather", tr.fx(medal.at[0]), tr.fy(medal.at[1]), true);
    }
  }

  private moveCraft(intent: Intent, free: boolean): void {
    const c = this.craft;
    c.focus = intent.focus;
    const len = Math.hypot(intent.mx, intent.my);
    const k = len > 1 ? 1 / len : 1;
    let vx = intent.mx * k * c.speed();
    let vy = intent.my * k * c.speed();
    c.bank += ((intent.mx === 0 ? 0 : Math.sign(intent.mx)) - c.bank) * Math.min(1, DT * 10);
    if (!free) {
      const [px, py] = this.hazards.pull(c.x, c.y, this.terrain);
      vx += px;
      vy += py;
    }
    const tr = this.terrain;
    const r = 0.35;
    const solids = this.solids();
    const minX = tr.left + 0.6;
    const maxX = tr.right - 0.6;
    const nx = Math.max(minX, Math.min(maxX, c.x + vx * DT));
    if (free || !tr.blocked(nx, c.y, r, solids)) c.x = nx;
    const ny = Math.max(1, Math.min(17.3, c.y + vy * DT));
    if (free || !tr.blocked(c.x, ny, r, solids)) c.y = ny;
    if (free) return;
    // the scroll (or a mover) pushed something into the craft: nudge it out of the way
    if (tr.blocked(c.x, c.y, r, solids)) {
      for (let d = 0.1; d <= 4; d += 0.1) {
        let moved = false;
        for (const [dx, dy] of [
          [0, d],
          [-d, 0],
          [d, 0],
          [-d, d],
          [d, d],
        ] as const) {
          const tx = c.x + dx;
          const ty = c.y + dy;
          if (tx < minX || tx > maxX || ty > 17.6) continue;
          if (!tr.blocked(tx, ty, r, solids)) {
            c.x = tx;
            c.y = ty;
            moved = true;
            break;
          }
        }
        if (moved) return;
      }
      // a true squeeze: it costs a pip, and the craft is put somewhere open
      this.hurt();
      for (let y = 16.5; y > 2; y -= 0.5)
        for (let x = minX; x <= maxX; x += 0.5)
          if (!tr.blocked(x, y, r, solids)) {
            c.x = x;
            c.y = y;
            return;
          }
    }
  }

  private actions(intent: Intent): void {
    const c = this.craft;
    if (intent.roll && c.tryRoll()) {
      this.log.rolls++;
      this.sound("graze");
      if (this.nearHotBeam(1.6)) {
        this.log.rollsThroughBeams++;
        this.boss?.use("roll");
      }
    }
    if (intent.formation && c.mates > 0) c.mateMode = (c.mateMode + 1) % 3;
    if (intent.bomb && c.tryBomb()) this.bombNow();
  }

  /** Is the craft near a hot beam (a searchlight or a spinner's)? */
  nearHotBeam(d: number): boolean {
    const c = this.craft;
    for (const b of this.boss?.beams() ?? [])
      if (b.hot && segDist(c.x, c.y, b.ax, b.ay, b.bx, b.by) < d) return true;
    for (const h of this.stage.spec.hazards) {
      if (h.kind !== "beam" || !this.hazards.active(h, this.terrain)) continue;
      if (this.hazards.t % h.period >= h.on) continue;
      const [ax, ay, bx, by] = this.hazards.beamLine(h, this.hazards.t, this.terrain);
      if (segDist(c.x, c.y, ax, ay, bx, by) < d) return true;
    }
    return false;
  }

  private bombNow(): void {
    this.log.bombs++;
    this.sound("bomb");
    if (this.tuning.flyover) this.strikeT = 0;
    this.effect("shock", this.craft.x, this.craft.y);
    // the bullets on screen turn to score stars (some of them)
    for (let i = 0; i < this.bullets.n; i++)
      if (i % 5 === 0) this.addItem("star", this.bullets.x[i]!, this.bullets.y[i]!);
    this.bullets.clear();
    this.lances.length = 0;
    for (const e of this.enemies) {
      if (e.gone || !this.onScreen(e)) continue;
      if (e.spec.armour === "shell") e.cracked = true;
      this.hitEnemy(e, this.tuning.bombDamage, true);
    }
    this.boss?.bomb(this.tuning.bombDamage);
    const medal = this.stage.spec.medal;
    if (medal && medal.reveal === "bomb" && !this.featherShown) {
      const fx = this.terrain.fx(medal.at[0]);
      const fy = this.terrain.fy(medal.at[1]);
      if (fy > 0 && fy < 18 && Math.abs(fx - this.craft.x) < 12) {
        this.featherShown = true;
        this.terrain.setTile(medal.at[0], medal.at[1], this.groundAround(medal.at[0], medal.at[1]));
        this.effect("boom-big", fx, fy);
        this.addItem("feather", fx, fy, true);
      }
    }
  }

  /** The ground a revealed spot becomes (what most of its neighbours are). */
  private groundAround(wx: number, wy: number): number {
    const counts = new Map<number, number>();
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const c = this.terrain.code(wx + dx, wy + dy);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  }

  onScreen(e: Enemy): boolean {
    return (
      e.x > this.terrain.left - 0.5 && e.x < this.terrain.right + 0.5 && e.y > -0.6 && e.y < 18.4
    );
  }

  private stepShots(): void {
    const s = this.shots;
    this.hash.clear();
    this.enemies.forEach((e, i) => {
      if (!e.gone && this.onScreen(e)) this.hash.insert(i, e.x, e.y, e.spec.size);
    });
    for (let i = 0; i < s.n; i++) {
      if (s.home[i]! > 0) this.home(i);
      s.x[i]! += s.vx[i]! * DT;
      s.y[i]! += s.vy[i]! * DT;
      const x = s.x[i]!;
      const y = s.y[i]!;
      if (y < -1.5 || y > 19 || x < this.terrain.left - 2 || x > this.terrain.right + 2) {
        s.remove(i--);
        continue;
      }
      let hit = false;
      this.hash.query(x, y, (k) => {
        const e = this.enemies[k]!;
        if (e.gone || s.last[i] === e.uid) return;
        const r = e.spec.size + 0.15;
        if ((e.x - x) ** 2 + (e.y - y) ** 2 > r * r) return;
        if (e.spec.armour === "shell" && !e.cracked) {
          this.effect("spark", x, y);
          hit = true;
          return true;
        }
        this.hitEnemy(e, s.damage[i]!, false);
        this.effect("spark", x, y);
        s.last[i] = e.uid;
        hit = s.pierce[i] === 0;
        return hit;
      });
      if (!hit && this.boss && this.boss.state === "fight") {
        for (const p of this.boss.parts) {
          if (!this.boss.live(p) || s.last[i] === -100 - p.index) continue;
          const r = p.spec.size;
          if ((p.x - x) ** 2 + (p.y - y) ** 2 > r * r) continue;
          const how = this.boss.hitMode(p);
          if (how === "none") continue;
          const pts = this.boss.damage(p, s.damage[i]!);
          if (pts) this.score.add(pts, true);
          this.effect("spark", x, y);
          s.last[i] = -100 - p.index;
          hit = s.pierce[i] === 0 || how === "absorb";
          if (hit) break;
        }
      }
      if (hit) s.remove(i--);
    }
  }

  /** A bee turns towards the nearest thing it can hurt. */
  private home(i: number): void {
    const s = this.shots;
    const x = s.x[i]!;
    const y = s.y[i]!;
    let best = 1e9;
    let tx = 0;
    let ty = 0;
    for (const e of this.enemies) {
      if (e.gone || !this.onScreen(e) || e.y > y + 1) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < best) {
        best = d;
        tx = e.x;
        ty = e.y;
      }
    }
    if (this.boss && this.boss.state === "fight") {
      const p = this.boss.target();
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < best) {
        best = d;
        tx = p.x;
        ty = p.y;
      }
    }
    if (best > 1e8) return;
    const sp = Math.hypot(s.vx[i]!, s.vy[i]!);
    const now = Math.atan2(s.vy[i]!, s.vx[i]!);
    let d = Math.atan2(ty - y, tx - x) - now;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const turn = s.home[i]! * DT;
    const a = now + Math.max(-turn, Math.min(turn, d));
    s.vx[i] = Math.cos(a) * sp;
    s.vy[i] = Math.sin(a) * sp;
  }

  hitEnemy(e: Enemy, dmg: number, bomb: boolean): void {
    if (e.gone) return;
    if (e.spec.armour === "shell" && !e.cracked && !bomb) return;
    e.hp -= dmg;
    e.flash = 0.08;
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy): void {
    e.gone = true;
    this.log.beaten++;
    const pts = this.score.kill(e.spec.score);
    void pts;
    const death = e.spec.death;
    if (death === "wreck" || death === "sink") {
      if (this.wrecks.length < 24)
        this.wrecks.push({
          uid: e.uid,
          look: e.spec.look,
          kind: death,
          // a sinking thing keeps its place on the water as the ground scrolls
          wx: this.terrain.wx(e.x),
          wy: this.terrain.wy(e.y),
          x: e.x,
          y: e.y,
          // from its id, not the stage's random numbers, so play is the same as with a burst
          vx: (((e.uid * 37) % 11) / 10 - 0.5) * 2,
          spin: (e.uid % 2 ? -1 : 1) * (1.5 + ((e.uid * 13) % 7) / 3.5),
          rot: e.rot,
          lift: e.anchor === "air" ? (e.spec.lift ?? 3) : (e.spec.lift ?? 0),
          t: 0,
          crew: e.spec.crew,
        });
      this.effect(death === "wreck" ? "smoke-trail" : "water-column", e.x, e.y);
      this.sound(death === "wreck" ? "boom" : "splash");
    } else {
      this.effect(death, e.x, e.y);
      this.sound(death === "boom-big" ? "boom-big" : "boom");
    }
    for (const d of e.spec.drops)
      if (this.rng.next() < d.chance)
        for (let k = 0; k < d.count; k++)
          this.addItem(d.item, e.x + (k - (d.count - 1) / 2) * 0.5, e.y);
    if (e.feather) {
      this.featherShown = true;
      this.addItem("feather", e.x, e.y, true);
    }
    const f = this.formations[e.formation];
    if (f) {
      f.beaten++;
      if (f.beaten === f.members.length && f.members.length > 1 && !f.bonus) {
        f.bonus = true;
        this.score.add(this.tuning.formationBonus * Math.ceil(f.members.length / 3), true);
        // a boss's own formation wiped while a chain of 5 or more is going: the chain idea
        if (e.fromBoss && this.boss && this.score.chain >= 5) this.boss.use("chain");
        this.effect("sparkle", e.x, e.y);
        this.sound("medal");
        // a whole formation gives a star or two
        this.addItem("star", e.x, e.y);
      }
    }
  }

  private stepEnemies(): void {
    const tr = this.terrain;
    for (const e of this.enemies) {
      if (e.gone) continue;
      moveEnemy(e, DT, tr, this.craft.x, this.craft.y);
      if (e.gone) {
        const f = this.formations[e.formation];
        if (f) f.gone++;
        continue;
      }
      // they fire only while on screen (and not from the very edge)
      if (e.y > 0.2 && e.y < 16.5 && e.x > tr.left && e.x < tr.right)
        for (const em of e.emitters) {
          const spec = this.cat.patterns[em.pattern];
          if (!spec) continue;
          const n = stepEmitter(em, spec, DT, e.x, e.y + 0.3, this);
          if (n > 0) {
            this.log.patternKinds.add(spec.kind);
            this.firedThisSecond += n;
            this.firedBy.set(e.uid, (this.firedBy.get(e.uid) ?? 0) + n);
          }
        }
    }
    // drop the gone ones now and then (the list stays short)
    if (this.enemies.length > 80 || (this.t * 60) % 30 < 1) {
      for (let i = this.enemies.length - 1; i >= 0; i--)
        if (this.enemies[i]!.gone) this.enemies.splice(i, 1);
    }
  }

  private stepBoss(): void {
    const b = this.boss!;
    const before = this.bullets.n;
    b.step(DT);
    if (this.bullets.n > before) {
      this.firedThisSecond += this.bullets.n - before;
      for (const p of b.parts)
        for (const em of p.emitters) {
          const spec = this.cat.patterns[em.pattern];
          if (spec) this.log.patternKinds.add(spec.kind);
        }
    }
    if (b.state === "fight" || b.state === "down") this.log.bossTime = b.fightT;
    Object.assign(this.log.bossUsed, b.used);
    if (b.defeated && this.phase === "boss") {
      this.phase = "clear";
      this.clearT = 0;
      if (this.tuning.clear) this.sound(this.tuning.clear);
      for (let i = 0; i < this.bullets.n; i++)
        if (i % 3 === 0) this.addItem("star", this.bullets.x[i]!, this.bullets.y[i]!);
      this.bullets.clear();
      this.lances.length = 0;
      for (const e of this.enemies)
        if (!e.gone) {
          e.gone = true;
          this.effect("boom", e.x, e.y);
        }
      this.score.add(Math.max(0, Math.round((b.spec.par - b.fightT) * 200)));
      this.sound("medal");
    }
  }

  private stepLances(): void {
    for (let i = this.lances.length - 1; i >= 0; i--) {
      const l = this.lances[i]!;
      l.t += DT;
      if (l.t > LANCE_WARN + LANCE_LIVE) this.lances.splice(i, 1);
      else if (l.t >= LANCE_WARN && l.t - DT < LANCE_WARN) this.sound("zap");
    }
  }

  /** Is a lance live and over (x, y), `ahead` seconds from now? */
  lanceDanger(x: number, y: number, ahead: number): boolean {
    for (const l of this.lances) {
      const t = l.t + ahead;
      if (t < LANCE_WARN || t > LANCE_WARN + LANCE_LIVE) continue;
      if (
        segDist(x, y, l.x, l.y, l.x + Math.cos(l.angle) * 30, l.y + Math.sin(l.angle) * 30) < 0.45
      )
        return true;
    }
    return false;
  }

  private collide(): void {
    const c = this.craft;
    const b = this.bullets;
    const hb = this.tuning.hitbox;
    const gz = this.tuning.graze;
    let hurt = false;
    for (let i = 0; i < b.n; i++) {
      const dx = b.x[i]! - c.x;
      const dy = b.y[i]! - c.y;
      const d2 = dx * dx + dy * dy;
      const r = hb + b.size[i]!;
      if (d2 < r * r) {
        if (!c.safe) {
          hurt = true;
          b.remove(i--);
        }
        continue;
      }
      const g = gz + b.size[i]!;
      if (d2 < g * g && b.grazed[i] === 0) {
        b.grazed[i] = 1;
        this.score.add(10);
        if ((this.t * 60) % 4 < 1) this.sound("graze");
      }
    }
    if (!c.rolling && this.lanceDanger(c.x, c.y, 0)) hurt = true;
    if (this.hazards.danger(c.x, c.y, 0, this.terrain, c.rolling)) hurt = true;
    for (const bm of this.boss?.beams() ?? [])
      if (bm.hot && !c.rolling && segDist(c.x, c.y, bm.ax, bm.ay, bm.bx, bm.by) < 0.45) hurt = true;
    // bumping into a flier hurts both
    for (const e of this.enemies) {
      if (e.gone || e.anchor !== "air") continue;
      const r = e.spec.size * 0.7 + hb;
      if ((e.x - c.x) ** 2 + (e.y - c.y) ** 2 < r * r) {
        this.hitEnemy(e, 4, false);
        hurt = true;
      }
    }
    if (this.boss && this.boss.state === "fight")
      for (const p of this.boss.parts) {
        if (!this.boss.live(p) || (this.boss.mode === "burrow" && !this.boss.up)) continue;
        const r = p.spec.size * 0.6 + hb;
        if ((p.x - c.x) ** 2 + (p.y - c.y) ** 2 < r * r) hurt = true;
      }
    if (hurt) this.hurt();
  }

  /** The craft is hit (unless something keeps it safe). */
  hurt(): void {
    const c = this.craft;
    if (c.safe || this.hitLock > 0) return;
    this.log.hits++;
    this.score.resetChain();
    if (this.opts.invulnerable) {
      this.hitLock = 1;
      return;
    }
    // helper mode: a bomb goes off by itself rather than lose the last pip
    if (this.opts.helper && c.pips === 1 && c.bombs > 0 && c.tryBomb()) {
      this.bombNow();
      return;
    }
    const r = c.hit();
    this.effect(r === "pip" ? "spark" : "boom-big", c.x, c.y);
    this.sound(r === "pip" ? "zap" : "boom-big");
    // a hit clears the bullets close by, so the next second is fair
    for (let i = 0; i < this.bullets.n; i++)
      if (Math.hypot(this.bullets.x[i]! - c.x, this.bullets.y[i]! - c.y) < 3)
        this.bullets.remove(i--);
    if (r !== "pip") {
      this.log.livesLost++;
      this.effect(this.tuning.fx.lost, c.x, c.y);
    }
    if (r === "out") {
      this.phase = "out";
      this.craftOut = true;
    }
  }

  addItem(kind: ItemKind, x: number, y: number, force = false): void {
    if (this.items.length >= ITEM_CAP && !force) return;
    this.items.push({ kind, x, y, t: 0 });
  }

  private stepWrecks(): void {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i]!;
      const before = w.t;
      w.t += DT;
      const every = (k: number) => Math.floor(w.t / k) !== Math.floor(before / k);
      if (w.kind === "wreck") {
        w.x += w.vx * DT;
        w.y += 1.6 * DT;
        w.rot += w.spin * DT;
        if (every(0.25)) this.effect("smoke-trail", w.x, w.y);
        // the crew are out early, while it is still high
        if (w.crew && before < 0.35 && w.t >= 0.35) this.effect("chute", w.x + 0.6, w.y);
        if (w.t >= WRECK_TIME.wreck) this.effect("smoke", w.x, w.y);
      } else {
        w.x = this.terrain.fx(w.wx);
        w.y = this.terrain.fy(w.wy);
        if (every(0.5)) this.effect("ripple", w.x, w.y);
        if (w.crew && before < 0.8 && w.t >= 0.8) this.effect("ripple", w.x + 1, w.y + 0.4);
      }
      if (w.t >= WRECK_TIME[w.kind] || w.y > 20) this.wrecks.splice(i, 1);
    }
    if (this.strikeT >= 0) {
      this.strikeT += DT;
      if (this.strikeT > (this.tuning.flyover?.time ?? 0)) this.strikeT = -1;
    }
  }

  private stepItems(): void {
    const c = this.craft;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]!;
      it.t += DT;
      const d = Math.hypot(it.x - c.x, it.y - c.y);
      // things drift down; close to the craft they are drawn in
      if (d < 2.4 || (it.kind === "star" && it.t > 0.6 && d < 5) || this.phase === "clear") {
        const k = Math.min(1, DT * (this.phase === "clear" ? 6 : 9));
        it.x += (c.x - it.x) * k;
        it.y += (c.y - it.y) * k;
      } else {
        it.y += (it.t < 0.4 ? -1.5 : 1.7) * DT;
        it.x += Math.sin(it.t * 2.2 + i) * 0.6 * DT;
      }
      if (d < 0.9) {
        this.items.splice(i, 1);
        this.take(it.kind, it.x, it.y);
      } else if (it.y > 19.5) this.items.splice(i, 1);
    }
  }

  private take(kind: ItemKind, x: number, y: number): void {
    const c = this.craft;
    switch (kind) {
      case "star":
        this.score.add(this.tuning.starScore, true);
        if ((this.t * 60) % 3 < 1) this.sound("graze");
        return;
      case "pchip":
        if (c.chip()) this.sound("powerup");
        this.score.add(50);
        return;
      case "cap-spread":
      case "cap-lance":
      case "cap-bees": {
        const w = kind === "cap-spread" ? "spread" : kind === "cap-lance" ? "lance" : "bees";
        c.capsule(w);
        this.sound("powerup");
        this.effect("sparkle", x, y);
        return;
      }
      case "bomb":
        c.bombs = Math.min(this.tuning.maxBombs, c.bombs + 1);
        this.sound("powerup");
        return;
      case "pip":
        c.pips = Math.min(c.maxPips, c.pips + 1);
        this.sound("powerup");
        return;
      case "mates":
        c.mates = this.tuning.wingmates;
        this.sound("powerup");
        return;
      case "feather":
        this.feather = true;
        this.score.add(this.tuning.featherBonus);
        this.sound("medal");
        this.effect("sparkle", x, y);
        return;
    }
  }

  private measure(): void {
    const n = this.bullets.n;
    this.log.peak = Math.max(this.log.peak, n);
    this.log.dropped = this.bullets.dropped;
    this.secondT += DT;
    if (this.secondT >= 1) {
      this.log.busiest = Math.max(this.log.busiest, this.firedThisSecond);
      this.firedThisSecond = 0;
      this.secondT = 0;
    }
    if (n === 0 && this.lances.length === 0) this.calmT += DT;
    else {
      if (this.calmT >= 4) this.log.calm++;
      this.calmT = 0;
    }
    const tr = this.terrain;
    this.stage.spec.forks.forEach((f, fi) => {
      if (!(tr.top + 9 <= f.row && tr.top + 9 >= f.until)) return;
      const wx = tr.wx(this.craft.x);
      f.sides.forEach((s, si) => {
        if (wx >= s.x0 && wx <= s.x1) this.log.forks.add(`${fi}:${si}`);
      });
    });
  }

  /** At the end of a run: closes the calm stretch still going. */
  finish(): void {
    if (this.calmT >= 4) this.log.calm++;
    this.calmT = 0;
  }

  /** Shares of the stage's enemies beaten (0 to 1). */
  beatenShare(): number {
    return this.log.spawned ? this.log.beaten / this.log.spawned : 1;
  }
}
