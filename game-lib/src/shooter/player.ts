/**
 * The craft: it moves in eight directions (slower in focus), fires its weapon at its level,
 * rolls (a short pass through bullets, then a cooldown), drops bombs and carries a shield of
 * pips per life. Losing a life drops the power one level, never back to the start. Wingmates
 * fly beside it for a while and fire with it, in one of three formations.
 */
import type { Tuning, Weapon, WeaponsFile } from "./data.ts";
import type { ShotPool } from "./bullets.ts";

/** What the player (or the pilot) asks of the craft this step. */
export interface Intent {
  /** -1 to 1 each. */
  readonly mx: number;
  readonly my: number;
  readonly fire: boolean;
  readonly focus: boolean;
  /** Pressed this step. */
  readonly bomb: boolean;
  readonly roll: boolean;
  readonly formation: boolean;
}

export const NO_INTENT: Intent = {
  mx: 0,
  my: 0,
  fire: false,
  focus: false,
  bomb: false,
  roll: false,
  formation: false,
};

const UP = -Math.PI / 2;
const DEG = Math.PI / 180;
/** Where the two wingmates fly in each formation: spread, close, behind. */
export const MATE_SPOTS: readonly (readonly [number, number, number, number])[] = [
  [-1.9, 0.5, 1.9, 0.5],
  [-1.0, 0.2, 1.0, 0.2],
  [-0.7, 1.5, 0.7, 1.5],
];

export interface CraftStart {
  readonly power: number;
  readonly weapon: Weapon;
  readonly bombs: number;
  readonly lives: number;
}

export class Craft {
  x = 12;
  y = 15;
  pips: number;
  readonly maxPips: number;
  lives: number;
  bombs: number;
  power: number;
  chips = 0;
  weapon: Weapon;
  /** Seconds left in a roll, and until the next roll. */
  rollT = 0;
  rollCd = 0;
  /** Seconds of blink after a hit (nothing hurts). */
  blink = 0;
  /** Seconds of the bomb's shield. */
  shield = 0;
  bombCd = 0;
  focus = false;
  /** Seconds the wingmates have left, and their formation. */
  mates = 0;
  mateMode = 0;
  private fireCd = 0;
  private mateCd = 0;
  /** -1 to 1: how far it banks (for the look). */
  bank = 0;
  /** Steps it has fired this run. */
  shots = 0;
  /** Steps since it last fired (for the muzzle flash). */
  sinceFire = 99;

  private readonly t: Tuning;

  constructor(t: Tuning, start: CraftStart, helper: boolean) {
    this.t = t;
    this.maxPips = helper ? t.helperPips : t.pips;
    this.pips = this.maxPips;
    this.lives = start.lives;
    this.bombs = Math.min(t.maxBombs, start.bombs);
    this.power = Math.max(1, Math.min(4, start.power));
    this.weapon = start.weapon;
  }

  get rolling(): boolean {
    return this.rollT > 0;
  }
  /** Nothing hurts it now (a roll, the blink after a hit, a bomb's shield). */
  get safe(): boolean {
    return this.rollT > 0 || this.blink > 0 || this.shield > 0;
  }

  /** Speed this step, tiles a second. */
  speed(): number {
    return this.focus ? this.t.focus : this.t.speed;
  }

  timers(dt: number): void {
    this.rollT = Math.max(0, this.rollT - dt);
    this.rollCd = Math.max(0, this.rollCd - dt);
    this.blink = Math.max(0, this.blink - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.bombCd = Math.max(0, this.bombCd - dt);
    if (this.mates > 0) this.mates = Math.max(0, this.mates - dt);
  }

  /** Starts a roll if it can. */
  tryRoll(): boolean {
    if (this.rollCd > 0 || this.rollT > 0) return false;
    this.rollT = this.t.roll;
    this.rollCd = this.t.roll + this.t.rollCooldown;
    return true;
  }

  /** Uses a bomb if it has one. */
  tryBomb(): boolean {
    if (this.bombs <= 0 || this.bombCd > 0) return false;
    this.bombs--;
    this.bombCd = 1.2;
    this.shield = Math.max(this.shield, this.t.bombShield);
    return true;
  }

  /** Fires this step's shots (holding A); wingmates fire with it. */
  fire(shots: ShotPool, w: WeaponsFile, dt: number, firing: boolean): void {
    this.fireCd -= dt * 60;
    this.mateCd -= dt * 60;
    this.sinceFire++;
    if (!firing) return;
    const def = w[this.weapon];
    const level = def.levels[this.power - 1]!;
    if (this.fireCd <= 0) {
      this.fireCd += level.every;
      if (this.fireCd < 0) this.fireCd = level.every;
      this.shots++;
      this.sinceFire = 0;
      for (const s of level.shots) {
        // in focus a fan closes up, so it hits harder straight ahead
        const angle = UP + s.angle * DEG * (this.focus ? 0.45 : 1);
        shots.add(
          this.x + s.dx,
          this.y - 0.5,
          angle,
          s.speed,
          s.damage,
          0,
          def.pierce,
          def.home * DEG,
        );
      }
    }
    if (this.mates > 0 && this.mateCd <= 0) {
      this.mateCd += w.mate.every;
      if (this.mateCd < 0) this.mateCd = w.mate.every;
      const spot = MATE_SPOTS[this.mateMode]!;
      shots.add(this.x + spot[0], this.y + spot[1] - 0.4, UP, 20, w.mate.damage, 1, false, 0);
      shots.add(this.x + spot[2], this.y + spot[3] - 0.4, UP, 20, w.mate.damage, 1, false, 0);
    }
  }

  /** A hit: a pip lost (and a life when the last goes). Returns "pip", "life" or "out". */
  hit(): "pip" | "life" | "out" {
    this.pips--;
    this.mates = 0;
    if (this.pips > 0) {
      this.blink = this.t.blink;
      return "pip";
    }
    this.lives--;
    this.power = Math.max(1, this.power - 1);
    this.chips = 0;
    this.pips = this.maxPips;
    this.blink = this.t.blink + 1;
    this.bombs = Math.max(this.bombs, Math.min(this.t.maxBombs, 2));
    return this.lives > 0 ? "life" : "out";
  }

  /** A capsule: the same colour raises the level, another switches the weapon. */
  capsule(w: Weapon): "level" | "switch" | "max" {
    if (w !== this.weapon) {
      this.weapon = w;
      return "switch";
    }
    if (this.power >= 4) return "max";
    this.power++;
    this.chips = 0;
    return "level";
  }

  /** A P chip: a full bar is a level. Returns true when it levels up. */
  chip(): boolean {
    if (this.power >= 4) return false;
    this.chips++;
    if (this.chips < this.t.chips) return false;
    this.chips = 0;
    this.power++;
    return true;
  }
}
