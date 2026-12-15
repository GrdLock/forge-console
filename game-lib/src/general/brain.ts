/**
 * Opponents (session 14b): a utility pick (score each option, choose the best, with a
 * difficulty dial that sometimes picks a worse one) and a small game-tree search for turn games
 * with a hard cap on the positions it looks at, so a turn never stalls the step budget.
 */
import { rand } from "./state.ts";

/**
 * Picks an option by score. `skill` 1 always takes the best; 0 picks almost at random; in
 * between it picks from the better options more often. Uses the state's seeded random.
 */
export function choose<T>(
  state: object,
  options: readonly T[],
  score: (o: T) => number,
  skill = 1,
): T | undefined {
  if (!options.length) return undefined;
  const scored = options.map((o) => ({ o, s: score(o) })).sort((a, b) => b.s - a.s);
  if (skill >= 1) return scored[0]!.o;
  const k = Math.max(0, Math.min(1, skill));
  // the chance of skipping each better option falls as skill rises
  for (const it of scored) if (rand(state) < 0.35 + 0.65 * k) return it.o;
  return scored[scored.length - 1]!.o;
}

/** What a game-tree search needs to know about a turn game. Positions are plain data. */
export interface TurnGame<P, M> {
  /** The moves the side to play has. */
  moves(position: P): readonly M[];
  /** The position after a move (must not change `position`). */
  play(position: P, move: M): P;
  /** How good the position is for the side that moved first in the search (bigger is better). */
  value(position: P): number;
  /** True when the game is over in this position. */
  over(position: P): boolean;
}

export interface SearchResult<M> {
  readonly move: M | undefined;
  readonly value: number;
  readonly looked: number;
}

/**
 * The best move by minimax with alpha-beta to `depth` turns, looking at no more than `limit`
 * positions (then it answers with the best found so far). The side to move maximises `value`.
 */
export function bestMove<P, M>(
  game: TurnGame<P, M>,
  position: P,
  depth = 2,
  limit = 2000,
): SearchResult<M> {
  let looked = 0;
  const search = (p: P, d: number, maximise: boolean, alpha: number, beta: number): number => {
    looked++;
    if (d === 0 || game.over(p) || looked >= limit) return game.value(p);
    const ms = game.moves(p);
    if (!ms.length) return game.value(p);
    if (maximise) {
      let best = -Infinity;
      for (const m of ms) {
        best = Math.max(best, search(game.play(p, m), d - 1, false, alpha, beta));
        alpha = Math.max(alpha, best);
        if (alpha >= beta || looked >= limit) break;
      }
      return best;
    }
    let best = Infinity;
    for (const m of ms) {
      best = Math.min(best, search(game.play(p, m), d - 1, true, alpha, beta));
      beta = Math.min(beta, best);
      if (alpha >= beta || looked >= limit) break;
    }
    return best;
  };
  const ms = game.moves(position);
  let move: M | undefined;
  let value = -Infinity;
  for (const m of ms) {
    const v = search(game.play(position, m), depth - 1, false, -Infinity, Infinity);
    if (move === undefined || v > value) {
      value = v;
      move = m;
    }
    if (looked >= limit) break;
  }
  return { move, value: move === undefined ? game.value(position) : value, looked };
}
