/**
 * Score and chains: each enemy beaten within the chain window of the last adds one to the chain
 * (x1 up to the cap), and its score is multiplied by it. A hit or a continue resets the chain.
 * Extra lives come at the first extend score and every so much after. Ranks come from the
 * stage's score lines; the high-score table keeps five rows of score, callsign, stage and colour.
 */
import type { Rank, Tuning } from "./data.ts";

export class Score {
  score: number;
  chain = 0;
  /** Seconds left in the chain window. */
  chainT = 0;
  bestChain = 0;
  /** Score at which the next extra life comes. */
  nextExtend: number;
  private readonly window: number;
  private readonly cap: number;
  private readonly every: number;

  constructor(t: Pick<Tuning, "chainWindow" | "chainMax" | "extend" | "extendEvery">, start = 0) {
    this.score = start;
    this.window = t.chainWindow;
    this.cap = t.chainMax;
    this.every = t.extendEvery;
    this.nextExtend = t.extend;
    while (this.nextExtend <= start) this.nextExtend += this.every;
  }

  /** The multiplier now. */
  get mult(): number {
    return Math.max(1, Math.min(this.cap, this.chain));
  }

  /** An enemy beaten: the chain grows, and its points (base times the multiplier) are added. */
  kill(base: number): number {
    this.chain = this.chainT > 0 ? Math.min(this.cap * 4, this.chain + 1) : 1;
    this.chainT = this.window;
    this.bestChain = Math.max(this.bestChain, this.chain);
    const pts = base * this.mult;
    this.score += pts;
    return pts;
  }

  /** A score star or a bonus: worth more the longer the chain, when `chained`. */
  add(points: number, chained = false): number {
    const pts = Math.round(chained ? points * this.mult : points);
    this.score += pts;
    return pts;
  }

  tick(dt: number): void {
    if (this.chainT > 0) {
      this.chainT -= dt;
      if (this.chainT <= 0) {
        this.chainT = 0;
        this.chain = 0;
      }
    }
  }

  resetChain(): void {
    this.chain = 0;
    this.chainT = 0;
  }

  /** True once for each extra life earned. */
  takeExtend(): boolean {
    if (this.score < this.nextExtend) return false;
    this.nextExtend += this.every;
    return true;
  }

  /** The share of the chain window left, 0 to 1 (the HUD's draining bar). */
  chainShare(): number {
    return this.window > 0 ? this.chainT / this.window : 0;
  }
}

/** The rank a score earns against a stage's lines. */
export function rankFor(
  score: number,
  ranks: { readonly s: number; readonly a: number; readonly b: number },
): Rank {
  if (score >= ranks.s) return "s";
  if (score >= ranks.a) return "a";
  if (score >= ranks.b) return "b";
  return "c";
}

const RANK_ORDER: Readonly<Record<Rank, number>> = { s: 4, a: 3, b: 2, c: 1 };
export const betterRank = (a: Rank | "", b: Rank): boolean =>
  (a === "" ? 0 : RANK_ORDER[a]) < RANK_ORDER[b];

export interface HighScore {
  readonly score: number;
  /** Index into the world's callsigns (never a typed name). */
  readonly callsign: number;
  /** The stage reached (index in the story order). */
  readonly stage: number;
  /** The craft colour (index in the hangar). */
  readonly colour: number;
}

export const HIGH_ROWS = 5;

/** Puts a score in the table if it makes it; returns its row (or -1). The table stays sorted. */
export function insertHigh(table: HighScore[], entry: HighScore): number {
  let at = table.findIndex((h) => entry.score > h.score);
  if (at === -1) at = table.length;
  if (at >= HIGH_ROWS) return -1;
  table.splice(at, 0, entry);
  table.length = Math.min(table.length, HIGH_ROWS);
  return at;
}

/** Whether a score would make the table. */
export function makesTable(table: readonly HighScore[], score: number): boolean {
  return score > 0 && (table.length < HIGH_ROWS || score > table[table.length - 1]!.score);
}
