/**
 * Bosses: a machine of parts (a core, armour, a shell, guns and arms) whose phases each play
 * as one mechanic, so every boss tests an idea:
 * - `guns`: parts fire their patterns; armour guards the core until it is shot off;
 * - `launch` (the carrier): it sends out formations; wiping a whole one knocks off a plate;
 * - `burrow` (the burrower): it comes out of marked holes while the walls close in;
 * - `shell`: only a bomb cracks the shell, then shots hurt the core, until the shell grows back;
 * - `floe`: it rides a berg that splits as it is hit; the pieces are solid and drift apart;
 * - `spin` (the spinner): beams sweep round it (a roll passes through) and its armour turns,
 *   leaving gaps to shoot through.
 * The tower's phases each use a different mechanic. Bosses are never killed: parts pop off, the
 * machine sinks, and its clockwork pilot floats away under an umbrella.
 */
import type { BossMode, BossSpec, PatternSpec, WaveSpec } from "./data.ts";
import { type Emitter, type FireHost, newEmitter, stepEmitter } from "./patterns.ts";
import type { Rect } from "./terrain.ts";

const DEG = Math.PI / 180;
const BEAM_LEN = 24;
/** Every phase lasts at least this long: the core can't be hurt past its next mark sooner. */
export const MIN_PHASE_SECONDS = 8;

export interface BossPart {
  readonly spec: BossSpec["parts"][number];
  readonly index: number;
  hp: number;
  /** Beaten (it stays gone). */
  broken: boolean;
  /** Playfield position now. */
  x: number;
  y: number;
  flash: number;
  emitters: Emitter[];
}

export interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
}

export interface Beam {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  hot: boolean;
}

/** What a boss needs from the stage. */
export interface BossHost extends FireHost {
  readonly patterns: Readonly<Record<string, PatternSpec>>;
  /** Sends out a formation from (x, y); returns its index. */
  launch(w: WaveSpec, x: number, y: number): number;
  /** Is a formation still in play, and was it wiped by the craft? */
  formation(index: number): { alive: boolean; wiped: boolean };
  effect(name: string, x: number, y: number): void;
  sound(name: string): void;
  drop(item: "bomb" | "star" | "pip", x: number, y: number): void;
  readonly craftBombs: number;
  /** The bursts for a beaten armour plate and a boss going down (`tuning.fx`; gears if not given). */
  readonly fx?: { readonly plate: string; readonly down: string };
}

export type BossState = "enter" | "fight" | "down" | "gone";

export class Boss {
  readonly id: string;
  readonly spec: BossSpec;
  readonly parts: BossPart[];
  readonly core: BossPart;
  state: BossState = "enter";
  /** Body centre (playfield tiles). */
  x: number;
  y = -7;
  t = 0;
  phase = 0;
  /** Seconds in this phase. */
  phaseT = 0;
  /** Seconds the fight has taken (from the end of its entrance). */
  fightT = 0;
  downT = 0;
  /** Times its idea was used against it (the depth report's "used the signature"). */
  readonly used: Record<string, number> = {};
  // launch
  private launchT = 2;
  private launchIdx = 0;
  private readonly launched: number[] = [];
  // burrow
  private holeIdx = 0;
  private holeT = 0;
  /** Up and open to shots (burrow), or on the move between holes. */
  up = true;
  squeezeNow = 0;
  // shell
  private regrowT = 0;
  private gulpT = 0;
  private dropT = 6;
  // floe
  pieces: Piece[] = [];
  private hopT = 0;
  private onPiece = 0;
  // spin
  angle = 0;
  private readonly host: BossHost;

  constructor(id: string, spec: BossSpec, host: BossHost) {
    this.id = id;
    this.spec = spec;
    this.host = host;
    this.x = spec.at[0];
    this.parts = spec.parts.map((p, index) => ({
      spec: p,
      index,
      hp: p.hp,
      broken: false,
      x: 0,
      y: 0,
      flash: 0,
      emitters: [],
    }));
    this.core = this.parts.find((p) => p.spec.role === "core") ?? this.parts[0]!;
    this.startPhase(0);
  }

  get mode(): BossMode {
    return this.spec.phases[this.phase]!.mode;
  }
  /** The core's health left, 0 to 1. */
  get share(): number {
    return Math.max(0, this.core.hp / this.core.spec.hp);
  }
  get defeated(): boolean {
    return this.state === "gone";
  }

  /** A part is in this phase (and not beaten). */
  live(p: BossPart): boolean {
    if (p.broken) return false;
    return !p.spec.phases || p.spec.phases.includes(this.phase);
  }

  private startPhase(i: number): void {
    this.phase = i;
    this.phaseT = 0;
    const ph = this.spec.phases[i]!;
    for (const p of this.parts) {
      p.emitters = [];
      if (!this.live(p)) continue;
      p.emitters = p.spec.fire.flatMap((pid, k) => {
        const spec = this.host.patterns[pid];
        return spec ? [newEmitter(pid, spec, 0.5 + k * 0.35 + p.index * 0.11)] : [];
      });
      // a shell grows back at the start of each phase it is in
      if (p.spec.role === "shell") p.hp = p.spec.hp;
    }
    this.launchT = 1.5;
    this.holeIdx = 0;
    this.holeT = 0;
    this.up = ph.mode !== "burrow";
    this.regrowT = 0;
    if (ph.mode === "floe" && this.pieces.length === 0)
      this.pieces = [{ x: this.x, y: this.y + 0.6, vx: 0, vy: 0, w: 8, h: 3 }];
    if (ph.mode !== "floe") this.pieces = [];
  }

  /** Parts that take shots now, and how: "hit", "absorb" (armour, a closed shell) or "none". */
  hitMode(p: BossPart): "hit" | "absorb" | "none" {
    if (!this.live(p) || this.state !== "fight") return "none";
    if (this.mode === "burrow" && !this.up) return "none";
    switch (p.spec.role) {
      case "armour":
        return this.mode === "launch" || this.mode === "spin" ? "absorb" : "hit";
      case "shell":
        // a cracked shell lets shots through to the core under it
        return p.hp > 0 ? "absorb" : "none";
      case "core":
        return this.guarded() ? "absorb" : "hit";
      default:
        return "hit";
    }
  }

  /** The core is guarded while armour or a whole shell remains (in spin, the turning armour guards by place). */
  guarded(): boolean {
    for (const p of this.parts) {
      if (!this.live(p)) continue;
      if (p.spec.role === "shell" && p.hp > 0) return true;
      if (p.spec.role === "armour" && this.mode !== "spin") return true;
    }
    return false;
  }

  /** A part hit by a shot; returns the points scored (0 if it absorbed). */
  damage(p: BossPart, dmg: number): number {
    const how = this.hitMode(p);
    if (how !== "hit") {
      if (how === "absorb") p.flash = 0.05;
      return 0;
    }
    p.hp -= dmg;
    p.flash = 0.08;
    if (p.hp <= 0 && p !== this.core) return this.breakPart(p);
    if (p === this.core) {
      // no phase is skipped or cut short: the next mark (or the end) waits for the phase's time
      // (the phase after next, if this one has had its time)
      const ahead = this.phase + (this.phaseT < MIN_PHASE_SECONDS ? 1 : 2);
      const mark = this.spec.phases[ahead];
      const floor = mark ? mark.at * p.spec.hp + 0.5 : ahead <= this.spec.phases.length ? 0.5 : -1;
      if (floor > 0) p.hp = Math.max(p.hp, Math.min(floor, p.hp + dmg));
      if (this.mode === "burrow") this.use("walls");
      if (this.mode === "shell") this.use("bomb");
    }
    return 0;
  }

  private breakPart(p: BossPart): number {
    p.broken = true;
    p.hp = 0;
    p.emitters = [];
    this.host.effect(
      p.spec.role === "armour" ? (this.host.fx?.plate ?? "gears") : "boom",
      p.x,
      p.y,
    );
    this.host.sound("boom");
    return 500;
  }

  use(idea: string): void {
    this.used[idea] = (this.used[idea] ?? 0) + 1;
  }

  /** A bomb went off: it hurts what it can and cracks a shell. */
  bomb(damage: number): void {
    if (this.state !== "fight") return;
    for (const p of this.parts) {
      if (!this.live(p)) continue;
      if (p.spec.role === "shell") {
        if (p.hp > 0) {
          p.hp = Math.max(0, p.hp - 1);
          p.flash = 0.2;
          if (p.hp === 0) {
            this.regrowT = 9;
            this.use("bomb");
            this.host.effect("boom-big", p.x, p.y);
            this.host.sound("boom-big");
          }
        }
        continue;
      }
      if (this.hitMode(p) === "hit") this.damage(p, p === this.core ? damage * 0.5 : damage);
    }
  }

  /** Solid boxes the craft can't fly through (a berg's pieces, closing walls). */
  solids(): Rect[] {
    const out: Rect[] = [];
    if (this.state === "gone") return out;
    for (const pc of this.pieces)
      out.push({
        x0: pc.x - pc.w / 2,
        y0: pc.y - pc.h / 2,
        x1: pc.x + pc.w / 2,
        y1: pc.y + pc.h / 2,
      });
    if (this.squeezeNow > 0) {
      out.push({ x0: -4, y0: -4, x1: this.squeezeNow, y1: 22 });
      out.push({ x0: 24 - this.squeezeNow, y0: -4, x1: 28, y1: 22 });
    }
    return out;
  }

  /** The spinner's beams now. */
  beams(): Beam[] {
    const ph = this.spec.phases[this.phase]!;
    if (ph.mode !== "spin" || this.state !== "fight" || ph.beams === 0) return [];
    // hot for 3.5 s, cool for 1.6 s (dim: a warning that it is coming round)
    const hot = this.phaseT % 5.1 < 3.5 && this.phaseT > 1.6;
    const out: Beam[] = [];
    for (let i = 0; i < ph.beams; i++) {
      const a = this.angle + (2 * Math.PI * i) / ph.beams;
      out.push({
        ax: this.core.x,
        ay: this.core.y,
        bx: this.core.x + Math.cos(a) * BEAM_LEN,
        by: this.core.y + Math.sin(a) * BEAM_LEN,
        hot,
      });
    }
    return out;
  }

  /** Where the boss will be (for the pilot): its core now. */
  target(): BossPart {
    const open = this.parts.filter((p) => this.hitMode(p) === "hit");
    if (open.includes(this.core)) return this.core;
    return open.find((p) => p.spec.role === "gun" || p.spec.role === "arm") ?? open[0] ?? this.core;
  }

  step(dt: number): void {
    this.t += dt;
    for (const p of this.parts) p.flash = Math.max(0, p.flash - dt);
    const [hx, hy] = this.spec.at;
    if (this.state === "enter") {
      this.y = Math.min(hy, this.y + dt * 4.5);
      this.place();
      if (this.y >= hy) {
        this.state = "fight";
        this.host.sound("warn");
      }
      return;
    }
    if (this.state === "down") {
      this.downT += dt;
      this.y += dt * 0.8;
      this.place();
      if (Math.floor(this.downT * 5) !== Math.floor((this.downT - dt) * 5)) {
        const p = this.parts[Math.floor(this.downT * 5) % this.parts.length]!;
        this.host.effect(
          this.downT < 2 ? "boom" : (this.host.fx?.down ?? "gears"),
          p.x + Math.sin(this.downT * 9) * 1.5,
          p.y,
        );
        this.host.sound("boom");
      }
      if (this.downT > 3.6) this.state = "gone";
      return;
    }
    if (this.state === "gone") return;
    this.fightT += dt;
    this.phaseT += dt;
    const ph = this.spec.phases[this.phase]!;
    // the body sways, except where the mechanic places it
    this.x = hx + this.spec.sway * Math.sin(this.t * 0.45);
    this.y = hy + Math.sin(this.t * 0.9) * 0.3;
    switch (ph.mode) {
      case "launch":
        this.stepLaunch(dt, ph.launch);
        break;
      case "burrow":
        this.stepBurrow(dt, ph.holes, ph.squeeze);
        break;
      case "shell":
        this.stepShell(dt);
        break;
      case "floe":
        this.stepFloe(dt, ph.pieces);
        break;
      case "spin":
        this.x = hx;
        this.angle += ph.spin * DEG * dt;
        break;
      default:
        break;
    }
    this.place();
    // fire: parts in play with their patterns (a burrower only while up)
    if (this.mode !== "burrow" || this.up)
      for (const p of this.parts) {
        if (!this.live(p)) continue;
        for (const em of p.emitters) {
          const spec = this.host.patterns[em.pattern];
          if (spec) stepEmitter(em, spec, dt, p.x, p.y + 0.4, this.host);
        }
      }
    // the next phase when the core's health falls to its mark
    const next = this.spec.phases.findIndex((q, i) => i > this.phase && this.share <= q.at);
    if (next > this.phase) {
      this.host.effect("shock", this.core.x, this.core.y);
      this.host.sound("warn");
      this.startPhase(next);
    }
    if (this.core.hp <= 0) {
      this.state = "down";
      this.downT = 0;
      this.pieces = [];
      this.squeezeNow = 0;
      this.host.effect("boom-big", this.core.x, this.core.y);
      this.host.sound("boom-big");
    }
  }

  /** Puts the parts where the body (and the mechanic) holds them. */
  private place(): void {
    const spin = this.mode === "spin";
    for (const p of this.parts) {
      let dx = p.spec.x;
      let dy = p.spec.y;
      if (spin && p.spec.role === "armour") {
        const c = Math.cos(this.angle * 0.6);
        const s = Math.sin(this.angle * 0.6);
        const ox = dx;
        dx = ox * c - dy * s;
        dy = ox * s + dy * c;
      }
      if (this.pieces.length > 1 && p.spec.role !== "core") {
        // on a split berg each part rides a piece
        const pc = this.pieces[p.index % this.pieces.length]!;
        p.x = pc.x + dx * 0.3;
        p.y = pc.y - 0.4 + dy * 0.2;
        continue;
      }
      if (this.pieces.length > 1 && p.spec.role === "core") {
        const pc = this.pieces[this.onPiece % this.pieces.length]!;
        p.x = pc.x;
        p.y = pc.y - 0.6;
        continue;
      }
      p.x = this.x + dx;
      p.y = this.y + dy;
    }
  }

  private stepLaunch(dt: number, launch: readonly WaveSpec[]): void {
    // a whole formation beaten knocks off a plate
    for (let i = this.launched.length - 1; i >= 0; i--) {
      const f = this.host.formation(this.launched[i]!);
      if (f.alive) continue;
      this.launched.splice(i, 1);
      if (!f.wiped) continue;
      const plate = this.parts.find((p) => this.live(p) && p.spec.role === "armour");
      if (plate) {
        this.breakPart(plate);
        this.use("formation");
      }
    }
    if (!launch.length) return;
    this.launchT -= dt;
    if (this.launchT <= 0 && this.launched.length < 2) {
      const w = launch[this.launchIdx++ % launch.length]!;
      this.launched.push(this.host.launch(w, this.x, this.y + 1));
      this.launchT = 4.5;
      this.host.sound("warn");
    }
  }

  private stepBurrow(
    dt: number,
    holes: readonly (readonly [number, number])[],
    squeeze: number,
  ): void {
    // the walls close in as it weakens
    const phStart = this.spec.phases[this.phase]!.at;
    const phEnd = this.spec.phases[this.phase + 1]?.at ?? 0;
    const k =
      phStart > phEnd ? Math.min(1, Math.max(0, (phStart - this.share) / (phStart - phEnd))) : 0;
    this.squeezeNow = squeeze * (0.35 + 0.65 * k);
    if (!holes.length) return;
    this.holeT += dt;
    const hole = holes[this.holeIdx % holes.length]!;
    // 1 s of rumble at the hole, 3.2 s up, 0.6 s down
    const at = this.holeT;
    this.x = hole[0];
    this.y = hole[1];
    if (at < 1) {
      this.up = false;
      if (Math.floor(at * 6) !== Math.floor((at - dt) * 6))
        this.host.effect("smoke", hole[0], hole[1]);
    } else if (at < 4.2) {
      if (!this.up) this.host.sound("boom");
      this.up = true;
    } else if (at < 4.8) this.up = false;
    else {
      this.holeT = 0;
      this.holeIdx++;
    }
  }

  private stepShell(dt: number): void {
    const shell = this.parts.find((p) => this.live(p) && p.spec.role === "shell");
    if (shell && shell.hp <= 0) {
      this.regrowT -= dt;
      if (this.regrowT <= 0) {
        shell.hp = shell.spec.hp;
        this.host.effect("sparkle", shell.x, shell.y);
      }
    }
    // it gulps now and then (its look), and keeps a bomb coming so the player can always crack it
    this.gulpT += dt;
    this.dropT -= dt;
    if (this.dropT <= 0) {
      this.dropT = 9;
      if (this.host.craftBombs < 2)
        this.host.drop("bomb", this.x + (this.t % 2 < 1 ? -4 : 4), this.y + 3);
    }
  }

  /** Gulping (its mouth open): a look state for the shell boss. */
  get gulping(): boolean {
    return this.mode === "shell" && this.gulpT % 6 > 4.5;
  }

  private stepFloe(dt: number, pieces: number): void {
    // the berg splits as the core weakens: one, then two, then all its pieces
    const phStart = this.spec.phases[this.phase]!.at;
    const phEnd = this.spec.phases[this.phase + 1]?.at ?? 0;
    const k = phStart > phEnd ? (phStart - this.share) / (phStart - phEnd) : 0;
    const want = k > 0.6 ? Math.max(2, pieces) : k > 0.2 ? 2 : 1;
    if (this.pieces.length < want) {
      const n = want;
      const old = this.pieces;
      this.pieces = [];
      for (let i = 0; i < n; i++) {
        const src = old[i % old.length] ?? { x: this.x, y: this.y };
        const a = (2 * Math.PI * i) / n + 0.4;
        this.pieces.push({
          x: src.x + Math.cos(a) * 1.5,
          y: src.y + Math.sin(a) * 0.6,
          vx: Math.cos(a) * 1.6,
          vy: Math.sin(a) * 0.6,
          w: n > 2 ? 3.2 : 5,
          h: n > 2 ? 1.8 : 2.4,
        });
      }
      this.use("floes");
      this.host.effect("shock", this.x, this.y);
      this.host.sound("boom-big");
    }
    for (const pc of this.pieces) {
      pc.x += pc.vx * dt;
      pc.y += pc.vy * dt;
      if (pc.x < 1 + pc.w / 2 || pc.x > 23 - pc.w / 2) pc.vx = -pc.vx;
      if (pc.y < 1.5 + pc.h / 2 || pc.y > 11 - pc.h / 2) pc.vy = -pc.vy;
      pc.x = Math.max(1 + pc.w / 2, Math.min(23 - pc.w / 2, pc.x));
      pc.y = Math.max(1.5 + pc.h / 2, Math.min(11 - pc.h / 2, pc.y));
    }
    if (this.pieces.length === 1) {
      const pc = this.pieces[0]!;
      pc.x = this.x;
      pc.y = this.y + 0.6;
    }
    this.hopT += dt;
    if (this.pieces.length > 1 && this.hopT > 4) {
      this.hopT = 0;
      this.onPiece = (this.onPiece + 1) % this.pieces.length;
      this.host.effect("sparkle", this.core.x, this.core.y);
    }
  }
}
